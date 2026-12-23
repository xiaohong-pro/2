package com.campus.circle.moderation.application.service;

import com.campus.circle.moderation.application.exception.BadRequestException;
import com.campus.circle.moderation.application.port.out.EventPublisher;
import com.campus.circle.moderation.application.port.out.IdGenerator;
import com.campus.circle.moderation.application.port.out.PostRepository;
import com.campus.circle.moderation.application.port.out.TaskRepository;
import com.campus.circle.moderation.config.ModerationProperties;
import com.campus.circle.moderation.domain.enums.Action;
import com.campus.circle.moderation.domain.enums.RiskLevel;
import com.campus.circle.moderation.domain.enums.TaskEvent;
import com.campus.circle.moderation.domain.enums.TaskStatus;
import com.campus.circle.moderation.domain.enums.Verdict;
import com.campus.circle.moderation.domain.model.AiReviewResult;
import com.campus.circle.moderation.domain.model.EvidenceSnapshot;
import com.campus.circle.moderation.domain.model.Post;
import com.campus.circle.moderation.domain.model.ReviewTask;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import com.campus.circle.moderation.domain.value.Hashes;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 任务接入（FR-01）：主系统推送帖子内容 → 幂等校验 → 证据快照 → AI 初审编排 → 自动放行/拦截/转人工。
 */
@Service
public class TaskIntakeService {

    private static final Set<String> CONTENT_TYPES = Set.of("TEXT", "IMAGE", "VIDEO");
    private static final int MAX_CONTENT_LENGTH = 4000;

    private final TaskRepository taskRepository;
    private final PostRepository postRepository;
    private final AiReviewOrchestrator orchestrator;
    private final AuditService auditService;
    private final EventPublisher eventPublisher;
    private final IdGenerator idGenerator;
    private final ModerationProperties properties;
    private final Clock clock;

    public TaskIntakeService(TaskRepository taskRepository, PostRepository postRepository,
                             AiReviewOrchestrator orchestrator, AuditService auditService,
                             EventPublisher eventPublisher, IdGenerator idGenerator,
                             ModerationProperties properties, Clock clock) {
        this.taskRepository = taskRepository;
        this.postRepository = postRepository;
        this.orchestrator = orchestrator;
        this.auditService = auditService;
        this.eventPublisher = eventPublisher;
        this.idGenerator = idGenerator;
        this.properties = properties;
        this.clock = clock;
    }

    /**
     * 受理一条审核任务：同一 (postId, contentVersion) 重复推送直接返回已建任务（幂等命中），不重复建任务。
     */
    @Transactional
    public IntakeResult intake(IntakeCommand cmd) {
        if (cmd == null || cmd.postId() == null || cmd.authorId() == null) {
            throw new BadRequestException("postId / authorId 不能为空");
        }
        if (cmd.contentVersion() < 1) {
            throw new BadRequestException("contentVersion 必须 ≥ 1");
        }
        String contentType = cmd.contentType() == null ? "" : cmd.contentType().trim().toUpperCase();
        if (!CONTENT_TYPES.contains(contentType)) {
            throw new BadRequestException("contentType 只能是 TEXT / IMAGE / VIDEO");
        }
        String content = cmd.content();
        if (content == null || content.isBlank()) {
            throw new BadRequestException("content 不能为空");
        }
        if (content.length() > MAX_CONTENT_LENGTH) {
            throw new BadRequestException("content 长度不能超过 " + MAX_CONTENT_LENGTH + " 字符");
        }

        Optional<ReviewTask> existing = taskRepository.findByPostAndVersion(cmd.postId(), cmd.contentVersion());
        if (existing.isPresent()) {
            ReviewTask task = existing.get();
            return new IntakeResult(task, true, taskRepository.versionOf(task.getTaskId()));
        }

        LocalDateTime now = LocalDateTime.now(clock);
        long taskId = idGenerator.next("review_task");
        Post post = new Post(cmd.postId(), cmd.authorId(), contentType, content, now);
        postRepository.insert(post, cmd.contentVersion());

        ReviewTask task = new ReviewTask(taskId, cmd.postId(), cmd.contentVersion(), now);
        task.attachSnapshot(buildSnapshot(task, content, now));
        task.transit(TaskEvent.DELIVERED, now);
        auditService.append(taskId, "TASK_DELIVERED", "postId=" + cmd.postId() + ",contentVersion=" + cmd.contentVersion()
                + ",contentType=" + contentType + ",evidence=" + task.getSnapshot().getStorageKey());

        AiReviewOrchestrator.Outcome outcome = orchestrator.review(task, post, now);
        if (outcome.result() != null) {
            task.attachAiResult(outcome.result());
        }
        RiskLevel riskLevel = task.grade();
        task.scheduleDeadline(now.plusMinutes(properties.getSla().minutesFor(riskLevel)));

        if (outcome.verdict() == Verdict.MANUAL) {
            task.setFallbackReason(outcome.fallbackReason());
        }
        TaskEvent event = toEvent(outcome.verdict());
        if (!task.transit(event, now)) {
            throw new IllegalStateException("任务状态迁移失败：" + event + "（当前状态 " + task.getStatus() + "）");
        }

        // 自动拦截：同步收敛帖子可见性；自动放行 / 转人工保持可见
        if (outcome.verdict() == Verdict.BLOCK) {
            post.applyDisposition(Action.DELETE);
            postRepository.updateVisibility(post, cmd.contentVersion());
        }

        taskRepository.insert(task);
        writeAuditAndEvents(task, outcome, event, now);
        return new IntakeResult(task, false, 0);
    }

    private EvidenceSnapshot buildSnapshot(ReviewTask task, String content, LocalDateTime now) {
        long evidenceId = idGenerator.next("evidence_snapshot");
        String hash = Hashes.sha256Hex(content);
        String storageKey = "oss://campus-circle-evidence/" + task.getPostId() + "/" + task.getContentVersion()
                + "/" + hash.substring(0, 16) + ".txt";
        return new EvidenceSnapshot(evidenceId, task.getTaskId(), hash, storageKey, now);
    }

    private TaskEvent toEvent(Verdict verdict) {
        return switch (verdict) {
            case PASS -> TaskEvent.AI_PASSED;
            case BLOCK -> TaskEvent.AI_BLOCKED;
            case MANUAL -> TaskEvent.AI_MANUAL;
        };
    }

    private void writeAuditAndEvents(ReviewTask task, AiReviewOrchestrator.Outcome outcome, TaskEvent event,
                                     LocalDateTime now) {
        long taskId = task.getTaskId();
        if (outcome.fallback()) {
            auditService.append(taskId, "AI_FALLBACK", outcome.fallbackReason());
        } else {
            AiReviewResult result = outcome.result();
            String labelNames = result.getLabels().isEmpty() ? "-"
                    : result.getLabels().stream().map(ViolationLabel::getName).collect(Collectors.joining("/"));
            auditService.append(taskId, "AI_REVIEWED", "resultId=" + result.getResultId()
                    + ",model=" + result.getModelVersion() + ",engine=" + result.getEngine()
                    + ",confidence=" + result.getConfidence()
                    + ",labels=" + labelNames + ",hitRules=" + outcome.hitRuleSummary()
                    + ",verdict=" + outcome.verdict());
        }
        auditService.append(taskId, "TASK_TRANSIT", "AI_REVIEWING->" + task.getStatus() + "(" + event + ")"
                + (task.getFallbackReason() == null ? "" : ",fallbackReason=" + task.getFallbackReason()));
        if (task.getStatus() == TaskStatus.RESOLVED) {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("taskId", taskId);
            payload.put("postId", task.getPostId());
            payload.put("contentVersion", task.getContentVersion());
            payload.put("riskLevel", task.getRiskLevel() == null ? null : task.getRiskLevel().name());
            payload.put("decision", outcome.verdict() == Verdict.BLOCK ? "AUTO_BLOCK" : "AUTO_PASS");
            payload.put("decidedAt", now);
            eventPublisher.publish("moderation.decided", payload);
        }
    }

    /** 接入命令。 */
    public record IntakeCommand(Long postId, Long authorId, String contentType, String content, int contentVersion) {
    }

    /** 接入结果：task 为最终聚合；idempotentHit=true 表示命中幂等，未新建任务。 */
    public record IntakeResult(ReviewTask task, boolean idempotentHit, int lockVersion) {
    }
}
