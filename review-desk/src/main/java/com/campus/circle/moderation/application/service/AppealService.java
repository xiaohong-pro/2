package com.campus.circle.moderation.application.service;

import com.campus.circle.moderation.application.exception.BadRequestException;
import com.campus.circle.moderation.application.exception.ConflictException;
import com.campus.circle.moderation.application.exception.ForbiddenException;
import com.campus.circle.moderation.application.exception.NotFoundException;
import com.campus.circle.moderation.application.exception.UnauthorizedException;
import com.campus.circle.moderation.application.port.out.AppealRepository;
import com.campus.circle.moderation.application.port.out.AppealRepository.AppealSearchResult;
import com.campus.circle.moderation.application.port.out.EventPublisher;
import com.campus.circle.moderation.application.port.out.IdGenerator;
import com.campus.circle.moderation.application.port.out.PostRepository;
import com.campus.circle.moderation.application.port.out.TaskRepository;
import com.campus.circle.moderation.domain.enums.Action;
import com.campus.circle.moderation.domain.enums.AppealStatus;
import com.campus.circle.moderation.domain.enums.TaskEvent;
import com.campus.circle.moderation.domain.enums.TaskStatus;
import com.campus.circle.moderation.domain.model.AppealOrder;
import com.campus.circle.moderation.domain.model.Post;
import com.campus.circle.moderation.domain.model.ReviewRecord;
import com.campus.circle.moderation.domain.model.ReviewTask;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 申诉复核应用服务（FR-06 / FR-07）：学生提交申诉 → 复核审核员受理（原审核员回避）→ 终审；
 * 24 小时未处理由巡检标记超时并升级告警。
 */
@Service
public class AppealService {

    private final TaskRepository taskRepository;
    private final PostRepository postRepository;
    private final AppealRepository appealRepository;
    private final ActorService actorService;
    private final AuditService auditService;
    private final EventPublisher eventPublisher;
    private final IdGenerator idGenerator;
    private final Clock clock;

    public AppealService(TaskRepository taskRepository, PostRepository postRepository,
                         AppealRepository appealRepository, ActorService actorService,
                         AuditService auditService, EventPublisher eventPublisher,
                         IdGenerator idGenerator, Clock clock) {
        this.taskRepository = taskRepository;
        this.postRepository = postRepository;
        this.appealRepository = appealRepository;
        this.actorService = actorService;
        this.auditService = auditService;
        this.eventPublisher = eventPublisher;
        this.idGenerator = idGenerator;
        this.clock = clock;
    }

    /**
     * 学生提交申诉：仅对 RESOLVED 任务、7 日内、原处置记录有效时受理；同一帖子同一原处置重复提交返回既有申诉单。
     */
    @Transactional
    public AppealResult create(Long applicantId, Long postId, String reason) {
        if (applicantId == null) {
            throw new UnauthorizedException("缺少身份请求头 X-User-Id");
        }
        if (postId == null) {
            throw new BadRequestException("postId 不能为空");
        }
        String normalizedReason = reason == null ? "" : reason.strip();
        if (normalizedReason.isEmpty()) {
            throw new BadRequestException("申诉理由不能为空");
        }
        if (normalizedReason.length() > 1000) {
            throw new BadRequestException("申诉理由不能超过 1000 字");
        }
        LocalDateTime now = LocalDateTime.now(clock);
        ReviewTask task = taskRepository.findLatestByPost(postId)
                .orElseThrow(() -> new NotFoundException("该帖子当前没有可申诉的处置结果（需已处置 RESOLVED）"));
        ReviewRecord original = null;
        for (ReviewRecord record : task.getRecords()) {
            if (record.isSubmitted() && !record.isRevoked()) {
                original = record;
            }
        }
        // 幂等：同一帖子 + 同一原处置记录已受理过申诉，直接返回既有申诉单（即使任务已进入 APPEALING）
        if (original != null) {
            Optional<AppealOrder> existing = appealRepository.findByPostAndRecord(postId, original.getRecordId());
            if (existing.isPresent()) {
                return new AppealResult(existing.get(), true);
            }
        }
        if (task.getStatus() != TaskStatus.RESOLVED || !task.getStatus().appealable()) {
            throw new NotFoundException("该帖子当前没有可申诉的处置结果（需已处置 RESOLVED）");
        }
        if (original == null) {
            throw new ConflictException("该任务没有已提交且未撤回的处置记录，无法受理申诉");
        }

        long appealId = idGenerator.next("appeal_order");
        AppealOrder order;
        try {
            order = AppealOrder.create(appealId, task, original, normalizedReason, now);
        } catch (IllegalStateException e) {
            throw new ConflictException(e.getMessage());
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage());
        }
        int version = taskRepository.versionOf(task.getTaskId());
        if (!task.transit(TaskEvent.APPEAL, now)) {
            throw new ConflictException("任务状态不允许申诉（需 RESOLVED 且未超过 7 日申诉期）");
        }
        if (!taskRepository.update(task, version)) {
            throw new ConflictException("任务已被并发更新，请重试");
        }
        appealRepository.insert(order);
        auditService.append(task.getTaskId(), "APPEAL_CREATED", "appealId=" + appealId + ",postId=" + postId
                + ",originalRecordId=" + original.getRecordId() + ",originalReviewerId=" + original.getReviewerId()
                + ",applicantId=" + applicantId);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("appealId", appealId);
        payload.put("postId", postId);
        payload.put("taskId", task.getTaskId());
        payload.put("submitTime", order.getSubmitTime());
        payload.put("acceptDeadline", order.getSubmitTime().plusHours(AppealOrder.ACCEPT_SLA_HOURS));
        eventPublisher.publish("moderation.appeal.created", payload);
        return new AppealResult(order, false);
    }

    @Transactional(readOnly = true)
    public AppealPage list(Long actorId, AppealStatus status, boolean overdueOnly, int page, int size) {
        actorService.requireReviewer(actorId);
        if (page < 1) {
            throw new BadRequestException("page 必须 ≥ 1");
        }
        if (size < 1 || size > 100) {
            throw new BadRequestException("size 必须在 1～100 之间");
        }
        LocalDateTime cutoff = LocalDateTime.now(clock).minusHours(AppealOrder.ACCEPT_SLA_HOURS);
        AppealSearchResult result = appealRepository.search(status, overdueOnly, cutoff, (page - 1) * size, size);
        return new AppealPage(result.total(), page, size, result.items());
    }

    @Transactional(readOnly = true)
    public AppealOrder get(Long actorId, Long appealId) {
        actorService.requireReviewer(actorId);
        return loadAppeal(appealId);
    }

    /** 复核受理：仅复核审核员、且不得是原处置审核员（回避）。 */
    @Transactional
    public AppealOrder claim(Long appealId, Long reviewerId) {
        actorService.requireSeniorReviewer(reviewerId);
        AppealOrder order = loadAppeal(appealId);
        if (order.getOriginalReviewerId() != null && order.getOriginalReviewerId().equals(reviewerId)) {
            throw new ForbiddenException("原审核员回避：不能受理自己处置过的申诉单");
        }
        try {
            order.startReview(reviewerId);
        } catch (IllegalStateException e) {
            throw new ConflictException(e.getMessage());
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage());
        }
        appealRepository.update(order);
        auditService.append(order.getTaskId(), "APPEAL_CLAIMED", "appealId=" + appealId + ",handlerId=" + reviewerId);
        return order;
    }

    /** 要求补充材料。 */
    @Transactional
    public AppealOrder requireSupplement(Long appealId, Long reviewerId, String note) {
        actorService.requireSeniorReviewer(reviewerId);
        AppealOrder order = loadAppeal(appealId);
        requireHandler(order, reviewerId);
        String normalized = note == null ? "" : note.strip();
        if (normalized.length() > 500) {
            throw new BadRequestException("补充材料说明不能超过 500 字");
        }
        try {
            order.requireSupplement(normalized);
        } catch (IllegalStateException e) {
            throw new ConflictException(e.getMessage());
        }
        appealRepository.update(order);
        auditService.append(order.getTaskId(), "APPEAL_SUPPLEMENT_REQUIRED", "appealId=" + appealId + ",handlerId=" + reviewerId);
        return order;
    }

    /**
     * 终审：结论必须为终态；改判类结论必须填写违规依据条款；任务 APPEALING → FINAL，并同步帖子可见性。
     */
    @Transactional
    public AppealOrder finalizeAppeal(Long appealId, Long reviewerId, AppealStatus conclusion, String lawBasis) {
        actorService.requireSeniorReviewer(reviewerId);
        if (conclusion == null || !conclusion.finalized()) {
            throw new BadRequestException("终审结论必须是 UPHELD / DOWNGRADED / REVOKED / UPGRADED_DELETE 之一");
        }
        AppealOrder order = loadAppeal(appealId);
        requireHandler(order, reviewerId);
        if (order.getStatus() != AppealStatus.REVIEWING) {
            throw new ConflictException("仅复核中（REVIEWING）的申诉单可终审，当前状态：" + order.getStatus());
        }
        String normalizedBasis = lawBasis == null ? "" : lawBasis.strip();
        if (normalizedBasis.length() > 500) {
            throw new BadRequestException("依据条款不能超过 500 字");
        }
        try {
            order.escalate(conclusion, normalizedBasis);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage());
        } catch (IllegalStateException e) {
            throw new ConflictException(e.getMessage());
        }

        LocalDateTime now = LocalDateTime.now(clock);
        ReviewTask task = taskRepository.findById(order.getTaskId())
                .orElseThrow(() -> new NotFoundException("申诉关联的审核任务不存在：" + order.getTaskId()));
        int version = taskRepository.versionOf(task.getTaskId());
        if (!task.transit(TaskEvent.FINALIZE, now)) {
            throw new ConflictException("任务当前状态为 " + task.getStatus() + "，不允许终审");
        }
        Post post = postRepository.find(task.getPostId(), task.getContentVersion()).orElse(null);
        if (post != null) {
            if (conclusion == AppealStatus.UPGRADED_DELETE) {
                post.applyDisposition(Action.DELETE);
            } else if (conclusion.changed()) {
                post.restoreVisibility();
            }
            postRepository.updateVisibility(post, task.getContentVersion());
        }
        if (!taskRepository.update(task, version)) {
            throw new ConflictException("任务已被并发更新，请重试");
        }
        appealRepository.update(order);
        auditService.append(task.getTaskId(), "APPEAL_FINALIZED", "appealId=" + appealId + ",conclusion=" + conclusion
                + ",lawBasis=" + (normalizedBasis.isEmpty() ? "-" : normalizedBasis));

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("appealId", appealId);
        payload.put("taskId", task.getTaskId());
        payload.put("postId", task.getPostId());
        payload.put("conclusion", conclusion.name());
        payload.put("finalizedAt", now);
        eventPublisher.publish("moderation.appeal.finalized", payload);
        return order;
    }

    /**
     * 巡检：超过 24 小时未终结的申诉单标记超时并发出升级告警事件（同一申诉单只标记一次）。
     */
    @Transactional
    public int flagOverdueAppeals() {
        LocalDateTime cutoff = LocalDateTime.now(clock).minusHours(AppealOrder.ACCEPT_SLA_HOURS);
        List<AppealOrder> overdue = appealRepository.findOverdueUnflagged(cutoff);
        for (AppealOrder order : overdue) {
            appealRepository.markOverdueFlagged(order.getAppealId());
            auditService.append(order.getTaskId(), "APPEAL_OVERDUE", "appealId=" + order.getAppealId()
                    + ",submitTime=" + order.getSubmitTime() + ",slaHours=" + AppealOrder.ACCEPT_SLA_HOURS
                    + ",handlerId=" + order.getHandlerId());
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("appealId", order.getAppealId());
            payload.put("taskId", order.getTaskId());
            payload.put("postId", order.getPostId());
            payload.put("submitTime", order.getSubmitTime());
            payload.put("status", order.getStatus().name());
            eventPublisher.publish("moderation.appeal.overdue", payload);
        }
        return overdue.size();
    }

    private AppealOrder loadAppeal(Long appealId) {
        if (appealId == null) {
            throw new BadRequestException("appealId 不能为空");
        }
        return appealRepository.findById(appealId)
                .orElseThrow(() -> new NotFoundException("申诉单不存在：" + appealId));
    }

    private void requireHandler(AppealOrder order, Long reviewerId) {
        if (order.getHandlerId() == null || !order.getHandlerId().equals(reviewerId)) {
            throw new ForbiddenException("只有当前复核人可执行该操作");
        }
    }

    public record AppealResult(AppealOrder order, boolean duplicate) {
    }

    public record AppealPage(long total, int page, int size, List<AppealOrder> items) {
    }
}
