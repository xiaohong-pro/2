package com.campus.circle.moderation.application.service;

import com.campus.circle.moderation.application.exception.BadRequestException;
import com.campus.circle.moderation.application.exception.ConflictException;
import com.campus.circle.moderation.application.exception.ForbiddenException;
import com.campus.circle.moderation.application.exception.NotFoundException;
import com.campus.circle.moderation.application.port.out.EventPublisher;
import com.campus.circle.moderation.application.port.out.IdGenerator;
import com.campus.circle.moderation.application.port.out.PostRepository;
import com.campus.circle.moderation.application.port.out.ReviewerRepository;
import com.campus.circle.moderation.application.port.out.TaskRepository;
import com.campus.circle.moderation.application.port.out.TaskRepository.TaskSearchResult;
import com.campus.circle.moderation.domain.enums.Action;
import com.campus.circle.moderation.domain.enums.RiskLevel;
import com.campus.circle.moderation.domain.enums.TaskEvent;
import com.campus.circle.moderation.domain.enums.TaskStatus;
import com.campus.circle.moderation.domain.model.Post;
import com.campus.circle.moderation.domain.model.ReviewRecord;
import com.campus.circle.moderation.domain.model.ReviewTask;
import com.campus.circle.moderation.domain.model.Reviewer;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 人工复审应用服务（FR-04）：待审列表、任务详情、领取、提交处置。
 */
@Service
public class ReviewService {

    private final TaskRepository taskRepository;
    private final PostRepository postRepository;
    private final ReviewerRepository reviewerRepository;
    private final ActorService actorService;
    private final AuditService auditService;
    private final EventPublisher eventPublisher;
    private final IdGenerator idGenerator;
    private final Clock clock;

    public ReviewService(TaskRepository taskRepository, PostRepository postRepository,
                         ReviewerRepository reviewerRepository, ActorService actorService,
                         AuditService auditService, EventPublisher eventPublisher,
                         IdGenerator idGenerator, Clock clock) {
        this.taskRepository = taskRepository;
        this.postRepository = postRepository;
        this.reviewerRepository = reviewerRepository;
        this.actorService = actorService;
        this.auditService = auditService;
        this.eventPublisher = eventPublisher;
        this.idGenerator = idGenerator;
        this.clock = clock;
    }

    /** 待审工作台列表：默认查待人工复审（PENDING_MANUAL），按优先级分值倒序。 */
    @Transactional(readOnly = true)
    public TaskPage listTasks(Long actorId, RiskLevel riskLevel, String label, TaskStatus status, int page, int size) {
        actorService.requireReviewer(actorId);
        validatePaging(page, size);
        TaskStatus effectiveStatus = status == null ? TaskStatus.PENDING_MANUAL : status;
        TaskSearchResult result = taskRepository.search(riskLevel, label, effectiveStatus, (page - 1) * size, size);
        return new TaskPage(result.total(), page, size, result.items());
    }

    /** 任务详情：任务聚合 + 当前内容版本快照 + 乐观锁版本号。 */
    @Transactional(readOnly = true)
    public TaskBundle getTask(Long actorId, Long taskId) {
        actorService.requireReviewer(actorId);
        ReviewTask task = loadTask(taskId);
        Post post = postRepository.find(task.getPostId(), task.getContentVersion())
                .orElseThrow(() -> new NotFoundException("任务关联的帖子内容不存在：postId=" + task.getPostId()
                        + ",contentVersion=" + task.getContentVersion()));
        return new TaskBundle(task, post, taskRepository.versionOf(taskId));
    }

    /** 领取任务：绑定领取人并 PENDING_MANUAL → IN_REVIEW，审核员在办负载 +1。 */
    @Transactional
    public ClaimResult claim(Long taskId, Long reviewerId, int expectedVersion) {
        Reviewer reviewer = actorService.requireReviewer(reviewerId);
        ReviewTask task = loadTask(taskId);
        requireVersion(taskId, expectedVersion);
        try {
            reviewer.pick(task);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage());
        } catch (IllegalStateException e) {
            throw new ConflictException(e.getMessage());
        }
        if (!taskRepository.update(task, expectedVersion)) {
            throw new ConflictException("任务已被其他审核员领取或更新，请刷新后重试");
        }
        reviewerRepository.save(reviewer);
        auditService.append(taskId, "TASK_CLAIMED", "reviewerId=" + reviewerId
                + ",from=PENDING_MANUAL,to=IN_REVIEW,workload=" + reviewer.getWorkload());
        return new ClaimResult(taskId, task.getStatus(), task.getAssigneeId(), expectedVersion + 1);
    }

    /**
     * 提交处置（FR-05 / UR-04）：校验领取人、动作与风险等级匹配、理由不少于 10 字，
     * 写处置记录 + 任务转 RESOLVED + 更新帖子可见性 + 审计 + outbox 事件，同一事务提交。
     */
    @Transactional
    public SubmitResult submitAction(Long taskId, Long reviewerId, Action action, String reason, int expectedVersion) {
        Reviewer reviewer = actorService.requireReviewer(reviewerId);
        if (action == null) {
            throw new BadRequestException("action 不能为空（PASS / REJECT / DELETE / BAN）");
        }
        String normalizedReason = reason == null ? "" : reason.strip();
        if (normalizedReason.codePointCount(0, normalizedReason.length()) > 500) {
            throw new BadRequestException("处置理由不能超过 500 字");
        }
        ReviewTask task = loadTask(taskId);
        requireVersion(taskId, expectedVersion);
        if (task.getStatus() != TaskStatus.IN_REVIEW) {
            throw new ConflictException("任务当前状态为 " + task.getStatus() + "，请先领取任务后再提交处置");
        }
        if (task.getAssigneeId() == null || !task.getAssigneeId().equals(reviewerId)) {
            throw new ForbiddenException("只有任务领取人才能提交处置（当前领取人 reviewerId=" + task.getAssigneeId() + "）");
        }

        LocalDateTime now = LocalDateTime.now(clock);
        long recordId = idGenerator.next("review_record");
        ReviewRecord record = new ReviewRecord(recordId, taskId, reviewerId, action, normalizedReason);
        try {
            record.submit(task.grade(), now);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage());
        }
        try {
            task.addRecord(record);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage());
        } catch (IllegalStateException e) {
            throw new ConflictException(e.getMessage());
        }
        if (!task.transit(TaskEvent.SUBMIT_ACTION, now)) {
            throw new ConflictException("当前任务状态不允许提交处置（" + task.getStatus() + "）");
        }

        Post post = postRepository.find(task.getPostId(), task.getContentVersion())
                .orElseThrow(() -> new NotFoundException("任务关联的帖子内容不存在：" + task.getPostId()));
        post.applyDisposition(action);
        postRepository.updateVisibility(post, task.getContentVersion());

        reviewer.release(task);
        reviewerRepository.save(reviewer);

        if (!taskRepository.update(task, expectedVersion)) {
            throw new ConflictException("任务已被其他请求更新（当前版本 " + taskRepository.versionOf(taskId) + "），请刷新后重试");
        }

        int reasonLength = normalizedReason.codePointCount(0, normalizedReason.length());
        auditService.append(taskId, "ACTION_SUBMITTED", "recordId=" + recordId + ",reviewerId=" + reviewerId
                + ",action=" + action + ",reasonLen=" + reasonLength);
        auditService.append(taskId, "TASK_TRANSIT", "IN_REVIEW->RESOLVED(action=" + action + ",recordId=" + recordId + ")");

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("taskId", taskId);
        payload.put("postId", task.getPostId());
        payload.put("contentVersion", task.getContentVersion());
        payload.put("recordId", recordId);
        payload.put("action", action.name());
        payload.put("riskLevel", task.getRiskLevel() == null ? null : task.getRiskLevel().name());
        payload.put("decidedAt", task.getDecidedAt());
        eventPublisher.publish("moderation.decided", payload);

        return new SubmitResult(recordId, taskId, action, task.getStatus(), task.getDecidedAt(), expectedVersion + 1);
    }

    /** 任务当前版本号（批次撤销等场景读取）。 */
    @Transactional(readOnly = true)
    public int currentVersion(Long taskId) {
        return taskRepository.versionOf(taskId);
    }

    private ReviewTask loadTask(Long taskId) {
        if (taskId == null) {
            throw new BadRequestException("taskId 不能为空");
        }
        return taskRepository.findById(taskId)
                .orElseThrow(() -> new NotFoundException("审核任务不存在：" + taskId));
    }

    private void requireVersion(Long taskId, int expectedVersion) {
        int current = taskRepository.versionOf(taskId);
        if (current != expectedVersion) {
            throw new ConflictException("任务已被更新（期望版本 " + expectedVersion + "，当前版本 " + current + "），请刷新后重试");
        }
    }

    private void validatePaging(int page, int size) {
        if (page < 1) {
            throw new BadRequestException("page 必须 ≥ 1");
        }
        if (size < 1 || size > 100) {
            throw new BadRequestException("size 必须在 1～100 之间");
        }
    }

    public record TaskPage(long total, int page, int size, List<ReviewTask> items) {
    }

    public record TaskBundle(ReviewTask task, Post post, int version) {
    }

    public record ClaimResult(Long taskId, TaskStatus status, Long assigneeId, int lockVersion) {
    }

    public record SubmitResult(Long recordId, Long taskId, Action action, TaskStatus status,
                               LocalDateTime decidedAt, int lockVersion) {
    }
}
