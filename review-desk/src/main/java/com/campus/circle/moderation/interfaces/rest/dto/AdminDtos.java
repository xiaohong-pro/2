package com.campus.circle.moderation.interfaces.rest.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.time.LocalDateTime;
import java.util.Map;

/** 规则配置与模型版本管理接口的请求/响应体。 */
public final class AdminDtos {

    private AdminDtos() {
    }

    public record RuleResponse(Long ruleId, String ruleType, String expression, float threshold, int version,
                               boolean enabled, boolean active) {
    }

    public record CreateRuleRequest(@NotBlank(message = "ruleType 不能为空") String ruleType, String expression,
                                    Float threshold) {
    }

    public record ToggleRuleRequest(@NotNull(message = "enabled 不能为空") Boolean enabled) {
    }

    public record ModelResponse(String versionId, String provider, LocalDateTime releasedAt,
                                Map<String, Double> metrics, String status, boolean available) {
    }

    public record UpdateModelStatusRequest(@NotBlank(message = "status 不能为空") String status) {
    }
}
