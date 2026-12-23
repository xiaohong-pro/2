package com.campus.circle.moderation.interfaces.rest.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;

import java.time.LocalDateTime;
import java.util.List;

/** 人工复审接口的请求/响应体。 */
public final class ReviewDtos {

    private ReviewDtos() {
    }

    public record TaskSummaryResponse(Long taskId, Long postId, Integer contentVersion, String riskLevel,
                                      String status, String aiVerdict, String fallbackReason, Long assigneeId,
                                      LocalDateTime deadline, LocalDateTime createdAt, boolean claimable,
                                      boolean escalated) {
    }

    public record TaskPageResponse(long total, int page, int size, List<TaskSummaryResponse> items) {
    }

    public record LabelItem(Long labelId, String name, String category, String severity, String lawBasis) {
    }

    public record AiResultResponse(Long resultId, String modelVersion, Double confidence, List<LabelItem> labels,
                                   List<String> hitRules, List<Long> matchedRuleIds, String engine) {
    }

    public record SnapshotResponse(Long evidenceId, String contentHash, String storageKey, LocalDateTime captureAt) {
    }

    public record RecordResponse(Long recordId, Long reviewerId, String action, String actionLabel, String reason,
                                 LocalDateTime submitTime, boolean submitted, boolean revoked) {
    }

    public record PostResponse(Long postId, Integer contentVersion, Long authorId, String contentType, String content,
                               LocalDateTime publishTime, boolean visible) {
    }

    public record TaskDetailResponse(TaskSummaryResponse task, int version, PostResponse post,
                                     AiResultResponse aiResult, SnapshotResponse snapshot,
                                     List<RecordResponse> records) {
    }

    public record ClaimRequest(@NotNull(message = "expectedVersion 不能为空") Integer expectedVersion) {
    }

    public record ClaimResponse(Long taskId, String status, Long assigneeId, int lockVersion) {
    }

    public record ActionRequest(@NotBlank(message = "action 不能为空") String action, String reason,
                                @NotNull(message = "expectedVersion 不能为空") Integer expectedVersion) {
    }

    public record ActionResultResponse(Long recordId, Long taskId, String action, String actionLabel, String status,
                                       LocalDateTime decidedAt, int lockVersion) {
    }

    public record BatchActionRequest(@NotEmpty(message = "taskIds 不能为空") List<Long> taskIds,
                                     @NotBlank(message = "action 不能为空") String action, String reason,
                                     Boolean confirmed) {
    }

    public record BatchItemResponse(Long taskId, boolean success, Long recordId, String message) {
    }

    public record BatchActionResponse(String batchNo, int total, int successCount, int failureCount,
                                      List<BatchItemResponse> items) {
    }

    public record RevokeFailureResponse(Long taskId, String reason) {
    }

    public record BatchRevokeResponse(String batchNo, int total, int revokedCount, int failureCount,
                                      List<RevokeFailureResponse> failures) {
    }
}
