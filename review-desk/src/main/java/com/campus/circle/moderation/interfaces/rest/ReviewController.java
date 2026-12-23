package com.campus.circle.moderation.interfaces.rest;

import com.campus.circle.moderation.application.exception.BadRequestException;
import com.campus.circle.moderation.application.service.BatchReviewService;
import com.campus.circle.moderation.application.service.BatchReviewService.BatchResult;
import com.campus.circle.moderation.application.service.BatchReviewService.BatchRevokeResult;
import com.campus.circle.moderation.application.service.ReviewService;
import com.campus.circle.moderation.application.service.ReviewService.ClaimResult;
import com.campus.circle.moderation.application.service.ReviewService.SubmitResult;
import com.campus.circle.moderation.application.service.ReviewService.TaskBundle;
import com.campus.circle.moderation.application.service.ReviewService.TaskPage;
import com.campus.circle.moderation.domain.enums.Action;
import com.campus.circle.moderation.domain.enums.RiskLevel;
import com.campus.circle.moderation.domain.enums.TaskStatus;
import com.campus.circle.moderation.domain.model.AiReviewResult;
import com.campus.circle.moderation.domain.model.EvidenceSnapshot;
import com.campus.circle.moderation.domain.model.Post;
import com.campus.circle.moderation.domain.model.ReviewRecord;
import com.campus.circle.moderation.domain.model.ReviewRule;
import com.campus.circle.moderation.domain.model.ReviewTask;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.ActionRequest;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.ActionResultResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.AiResultResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.BatchActionRequest;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.BatchActionResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.BatchItemResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.BatchRevokeResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.ClaimRequest;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.ClaimResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.LabelItem;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.PostResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.RecordResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.RevokeFailureResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.SnapshotResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.TaskDetailResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.TaskPageResponse;
import com.campus.circle.moderation.interfaces.rest.dto.ReviewDtos.TaskSummaryResponse;
import com.campus.circle.moderation.interfaces.rest.support.EnumParams;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** 人工复审工作台接口（FR-04 / FR-05）。 */
@RestController
@RequestMapping("/api/v1/review")
public class ReviewController {

    private final ReviewService reviewService;
    private final BatchReviewService batchReviewService;

    public ReviewController(ReviewService reviewService, BatchReviewService batchReviewService) {
        this.reviewService = reviewService;
        this.batchReviewService = batchReviewService;
    }

    /** 待审列表：riskLevel / label / status / page / size；默认查询 PENDING_MANUAL。 */
    @GetMapping("/tasks")
    public TaskPageResponse listTasks(
            @RequestHeader("X-User-Id") Long userId,
            @RequestParam(required = false) String riskLevel,
            @RequestParam(required = false) String label,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size) {
        RiskLevel risk = EnumParams.parse(RiskLevel.class, riskLevel, "riskLevel");
        TaskStatus taskStatus = EnumParams.parse(TaskStatus.class, status, "status");
        TaskPage result = reviewService.listTasks(userId, risk, label, taskStatus, page, size);
        List<TaskSummaryResponse> items = result.items().stream().map(ReviewController::toSummary).toList();
        return new TaskPageResponse(result.total(), result.page(), result.size(), items);
    }

    /** 任务详情：内容、AI 证据、历史处置、当前乐观锁版本号。 */
    @GetMapping("/tasks/{taskId}")
    public TaskDetailResponse getTask(@RequestHeader("X-User-Id") Long userId, @PathVariable Long taskId) {
        TaskBundle bundle = reviewService.getTask(userId, taskId);
        ReviewTask task = bundle.task();
        AiReviewResult ai = task.getAiResult();
        AiResultResponse aiResponse = ai == null ? null : new AiResultResponse(ai.getResultId(),
                ai.getModelVersion(), Math.round(ai.getConfidence() * 1000.0) / 1000.0,
                ai.getLabels().stream().map(ReviewController::toLabel).toList(),
                ai.getHitRules(),
                ai.getMatchedRules().stream().map(ReviewRule::getRuleId).toList(),
                ai.getEngine());
        EvidenceSnapshot snapshot = task.getSnapshot();
        SnapshotResponse snapshotResponse = snapshot == null ? null : new SnapshotResponse(snapshot.getEvidenceId(),
                snapshot.getContentHash(), snapshot.getStorageKey(), snapshot.getCaptureAt());
        Post post = bundle.post();
        PostResponse postResponse = new PostResponse(post.getPostId(), task.getContentVersion(), post.getAuthorId(),
                post.getContentType(), post.getContent(), post.getPublishTime(), post.isVisible());
        List<RecordResponse> records = task.getRecords().stream().map(ReviewController::toRecord).toList();
        return new TaskDetailResponse(toSummary(task), bundle.version(), postResponse, aiResponse, snapshotResponse,
                records);
    }

    /** 领取任务（PENDING_MANUAL → IN_REVIEW）。 */
    @PostMapping("/tasks/{taskId}/claim")
    public ClaimResponse claim(@RequestHeader("X-User-Id") Long userId, @PathVariable Long taskId,
                               @Valid @RequestBody ClaimRequest request) {
        ClaimResult result = reviewService.claim(taskId, userId, request.expectedVersion());
        return new ClaimResponse(result.taskId(), result.status().name(), result.assigneeId(), result.lockVersion());
    }

    /** 提交处置（IN_REVIEW → RESOLVED）。 */
    @PostMapping("/tasks/{taskId}/actions")
    public ActionResultResponse submitAction(@RequestHeader("X-User-Id") Long userId, @PathVariable Long taskId,
                                             @Valid @RequestBody ActionRequest request) {
        Action action = EnumParams.parse(Action.class, request.action(), "action");
        if (action == null) {
            throw new BadRequestException("action 不能为空（PASS / REJECT / DELETE / BAN）");
        }
        SubmitResult result = reviewService.submitAction(taskId, userId, action, request.reason(),
                request.expectedVersion());
        return new ActionResultResponse(result.recordId(), result.taskId(), result.action().name(),
                result.action().label(), result.status().name(), result.decidedAt(), result.lockVersion());
    }

    /** 批量处置（需 confirmed=true 二次确认）。 */
    @PostMapping("/batch-actions")
    public BatchActionResponse batchActions(@RequestHeader("X-User-Id") Long userId,
                                            @Valid @RequestBody BatchActionRequest request) {
        Action action = EnumParams.parse(Action.class, request.action(), "action");
        if (action == null) {
            throw new BadRequestException("action 不能为空（PASS / REJECT / DELETE / BAN）");
        }
        BatchResult result = batchReviewService.batchActions(userId, request.taskIds(), action, request.reason(),
                Boolean.TRUE.equals(request.confirmed()));
        List<BatchItemResponse> items = result.items().stream()
                .map(i -> new BatchItemResponse(i.taskId(), i.success(), i.recordId(), i.message())).toList();
        return new BatchActionResponse(result.batchNo(), result.total(), result.successCount(),
                result.total() - result.successCount(), items);
    }

    /** 按批次撤销（5 分钟内、任务未进入申诉/终态）。 */
    @PostMapping("/batches/{batchNo}/revoke")
    public BatchRevokeResponse revokeBatch(@RequestHeader("X-User-Id") Long userId,
                                           @PathVariable String batchNo) {
        BatchRevokeResult result = batchReviewService.revokeBatch(batchNo, userId);
        List<RevokeFailureResponse> failures = result.failures().stream()
                .map(f -> new RevokeFailureResponse(f.taskId(), f.reason())).toList();
        return new BatchRevokeResponse(result.batchNo(), result.total(), result.revokedCount(),
                result.failures().size(), failures);
    }

    // ------------------------------ 映射 ------------------------------

    private static TaskSummaryResponse toSummary(ReviewTask task) {
        return new TaskSummaryResponse(task.getTaskId(), task.getPostId(), task.getContentVersion(),
                task.getRiskLevel() == null ? null : task.getRiskLevel().name(), task.getStatus().name(),
                task.getAiVerdict() == null ? null : task.getAiVerdict().name(), task.getFallbackReason(),
                task.getAssigneeId(), task.getDeadline(), task.getCreatedAt(), task.isClaimable(),
                task.isEscalated());
    }

    private static LabelItem toLabel(ViolationLabel label) {
        return new LabelItem(label.getLabelId(), label.getName(), label.getCategory().name(), label.getSeverity(),
                label.getLawBasis());
    }

    private static RecordResponse toRecord(ReviewRecord record) {
        return new RecordResponse(record.getRecordId(), record.getReviewerId(), record.getAction().name(),
                record.getAction().label(), record.getReason(), record.getSubmitTime(), record.isSubmitted(),
                record.isRevoked());
    }
}
