package com.campus.circle.moderation.application.service;

import com.campus.circle.moderation.application.exception.BadRequestException;
import com.campus.circle.moderation.application.exception.ConflictException;
import com.campus.circle.moderation.application.exception.ModerationException;
import com.campus.circle.moderation.application.exception.NotFoundException;
import com.campus.circle.moderation.application.port.out.BatchRepository;
import com.campus.circle.moderation.application.port.out.BatchRepository.BatchItem;
import com.campus.circle.moderation.application.port.out.IdGenerator;
import com.campus.circle.moderation.application.port.out.PostRepository;
import com.campus.circle.moderation.application.port.out.TaskRepository;
import com.campus.circle.moderation.application.service.ReviewService.SubmitResult;
import com.campus.circle.moderation.domain.enums.Action;
import com.campus.circle.moderation.domain.enums.TaskStatus;
import com.campus.circle.moderation.domain.model.Post;
import com.campus.circle.moderation.domain.model.ReviewRecord;
import com.campus.circle.moderation.domain.model.ReviewTask;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

/**
 * 批量处置与批次撤销（FR-05 / UR-04）：二次确认、逐条独立事务、按批次 5 分钟内撤销。
 */
@Service
public class BatchReviewService {

    /** 单次批量处置上限（对应 PR-06 的 100 条批量场景）。 */
    public static final int MAX_BATCH_SIZE = 100;
    private static final DateTimeFormatter BATCH_TIME = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");

    private final ReviewService reviewService;
    private final TaskRepository taskRepository;
    private final PostRepository postRepository;
    private final BatchRepository batchRepository;
    private final AuditService auditService;
    private final ActorService actorService;
    private final IdGenerator idGenerator;
    private final Clock clock;

    public BatchReviewService(ReviewService reviewService, TaskRepository taskRepository,
                              PostRepository postRepository, BatchRepository batchRepository,
                              AuditService auditService, ActorService actorService,
                              IdGenerator idGenerator, Clock clock) {
        this.reviewService = reviewService;
        this.taskRepository = taskRepository;
        this.postRepository = postRepository;
        this.batchRepository = batchRepository;
        this.auditService = auditService;
        this.actorService = actorService;
        this.idGenerator = idGenerator;
        this.clock = clock;
    }

    /**
     * 批量处置：必须 confirmed=true（二次确认）；逐条独立事务执行，部分成功可追溯，失败项返回原因。
     */
    public BatchResult batchActions(Long reviewerId, List<Long> taskIds, Action action, String reason, boolean confirmed) {
        if (!confirmed) {
            throw new BadRequestException("批量处置需二次确认：确认影响条目数后携带 confirmed=true 再提交（UR-04）");
        }
        if (taskIds == null || taskIds.isEmpty()) {
            throw new BadRequestException("taskIds 不能为空");
        }
        LinkedHashSet<Long> unique = new LinkedHashSet<>(taskIds);
        if (unique.size() > MAX_BATCH_SIZE) {
            throw new BadRequestException("单次批量处置最多 " + MAX_BATCH_SIZE + " 条");
        }
        actorService.requireReviewer(reviewerId);

        LocalDateTime now = LocalDateTime.now(clock);
        String batchNo = "B" + now.format(BATCH_TIME) + "-" + String.format("%04d", idGenerator.next("batch_seq"));
        List<BatchItemResult> items = new ArrayList<>();
        int success = 0;
        for (Long taskId : unique) {
            try {
                int version = taskRepository.versionOf(taskId);
                SubmitResult result = reviewService.submitAction(taskId, reviewerId, action, reason, version);
                batchRepository.insertItem(batchNo, taskId, result.recordId(), reviewerId);
                items.add(new BatchItemResult(taskId, true, result.recordId(), null));
                success++;
            } catch (ModerationException e) {
                items.add(new BatchItemResult(taskId, false, null, e.getMessage()));
            } catch (RuntimeException e) {
                items.add(new BatchItemResult(taskId, false, null, "处置异常：" + e.getMessage()));
            }
        }
        return new BatchResult(batchNo, unique.size(), success, items);
    }

    /**
     * 按批次撤销：仅提交人本人、距提交 ≤ 5 分钟、任务仍为 RESOLVED（未申诉/未归档）的记录可撤销；
     * 撤销后处置记录保留为"已撤回"，任务回到 PENDING_MANUAL 等待重新处置。
     */
    @Transactional
    public BatchRevokeResult revokeBatch(String batchNo, Long reviewerId) {
        actorService.requireReviewer(reviewerId);
        List<BatchItem> items = batchRepository.findByBatchNo(batchNo);
        if (items.isEmpty()) {
            throw new NotFoundException("批次不存在或尚无成功条目：" + batchNo);
        }
        LocalDateTime now = LocalDateTime.now(clock);
        int revoked = 0;
        List<RevokeFailure> failures = new ArrayList<>();
        for (BatchItem item : items) {
            if (!item.reviewerId().equals(reviewerId)) {
                failures.add(new RevokeFailure(item.taskId(), "只能由该批次提交人本人撤销"));
                continue;
            }
            if (item.revoked()) {
                failures.add(new RevokeFailure(item.taskId(), "该条记录已撤销"));
                continue;
            }
            ReviewTask task = taskRepository.findById(item.taskId()).orElse(null);
            if (task == null) {
                failures.add(new RevokeFailure(item.taskId(), "任务不存在"));
                continue;
            }
            if (task.getStatus() != TaskStatus.RESOLVED) {
                failures.add(new RevokeFailure(item.taskId(), "任务当前状态为 " + task.getStatus() + "，不可撤销"));
                continue;
            }
            ReviewRecord record = null;
            for (ReviewRecord candidate : task.getRecords()) {
                if (candidate.getRecordId().equals(item.recordId())) {
                    record = candidate;
                }
            }
            if (record == null) {
                failures.add(new RevokeFailure(item.taskId(), "处置记录不存在"));
                continue;
            }
            if (!record.revoke(now)) {
                failures.add(new RevokeFailure(item.taskId(), "已超过 5 分钟撤回时限，或记录状态不允许撤回"));
                continue;
            }
            if (!task.reopenAfterRevoke(now)) {
                failures.add(new RevokeFailure(item.taskId(), "任务状态不允许回退"));
                continue;
            }
            Post post = postRepository.find(task.getPostId(), task.getContentVersion()).orElse(null);
            if (post != null) {
                post.restoreVisibility();
                postRepository.updateVisibility(post, task.getContentVersion());
            }
            int version = taskRepository.versionOf(task.getTaskId());
            if (!taskRepository.update(task, version)) {
                failures.add(new RevokeFailure(item.taskId(), "任务已被并发更新，撤销失败"));
                continue;
            }
            batchRepository.markRevoked(batchNo, item.taskId());
            auditService.append(task.getTaskId(), "BATCH_REVOKED", "batchNo=" + batchNo + ",recordId=" + item.recordId()
                    + ",reviewerId=" + reviewerId + ",RESOLVED->PENDING_MANUAL");
            revoked++;
        }
        return new BatchRevokeResult(batchNo, items.size(), revoked, failures);
    }

    public record BatchItemResult(Long taskId, boolean success, Long recordId, String message) {
    }

    public record BatchResult(String batchNo, int total, int successCount, List<BatchItemResult> items) {
    }

    public record RevokeFailure(Long taskId, String reason) {
    }

    public record BatchRevokeResult(String batchNo, int total, int revokedCount, List<RevokeFailure> failures) {
    }
}
