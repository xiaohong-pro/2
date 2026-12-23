package com.campus.circle.moderation.interfaces.rest.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.time.LocalDateTime;
import java.util.List;

/** 申诉复核接口的请求/响应体。 */
public final class AppealDtos {

    private AppealDtos() {
    }

    public record CreateAppealRequest(@NotNull(message = "postId 不能为空") Long postId,
                                      @NotBlank(message = "reason 不能为空") String reason) {
    }

    public record AppealCreateResponse(Long appealId, Long postId, Long taskId, String status, String statusLabel,
                                       LocalDateTime submitTime, LocalDateTime acceptDeadline, boolean duplicate) {
    }

    public record AppealResponse(Long appealId, Long postId, Long taskId, Long originalRecordId,
                                 Long originalReviewerId, String reason, String status, String statusLabel,
                                 LocalDateTime submitTime, LocalDateTime acceptDeadline, boolean overdue,
                                 Long handlerId, String supplementNote, String lawBasis) {
    }

    public record AppealPageResponse(long total, int page, int size, List<AppealResponse> items) {
    }

    public record SupplementRequest(String note) {
    }

    public record FinalizeRequest(@NotBlank(message = "conclusion 不能为空") String conclusion, String lawBasis) {
    }
}
