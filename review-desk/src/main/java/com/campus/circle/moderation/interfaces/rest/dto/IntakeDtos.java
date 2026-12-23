package com.campus.circle.moderation.interfaces.rest.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.time.LocalDateTime;
import java.util.List;

/** 任务接入接口的请求/响应体。 */
public final class IntakeDtos {

    private IntakeDtos() {
    }

    public record TaskIntakeRequest(
            @NotNull(message = "postId 不能为空") Long postId,
            @NotNull(message = "authorId 不能为空") Long authorId,
            @NotBlank(message = "contentType 不能为空") String contentType,
            @NotBlank(message = "content 不能为空") String content,
            @NotNull(message = "contentVersion 不能为空") @Min(value = 1, message = "contentVersion 必须 ≥ 1") Integer contentVersion) {
    }

    public record TaskIntakeResponse(
            Long taskId, Long postId, Integer contentVersion, String status, String riskLevel, String aiVerdict,
            String fallbackReason, boolean idempotentHit, int version, LocalDateTime deadline,
            AiSummary aiResult) {
    }

    public record AiSummary(Long resultId, String modelVersion, String engine, Double confidence,
                            List<String> labels, List<String> hitRules, List<Long> matchedRuleIds) {
    }
}
