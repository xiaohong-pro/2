package com.campus.circle.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * AI 网关超时降级集成测试（ADR-03 / PR-01 兜底）：独立上下文，开启品牌模型模拟超时。postId 号段：6101+。
 */
@SpringBootTest(properties = "moderation.ai.simulate-timeout=true")
class AiTimeoutFallbackIntegrationTest extends IntegrationTestSupport {

    @Test
    void modelTimeoutDegradesToManualWithoutAiResult() throws Exception {
        JsonNode result = intake(6101L, 8601L, "TEXT", "今天在图书馆自习了一整天，复习了数据结构，感觉很充实。", 1, 201);
        long taskId = result.path("taskId").asLong();
        assertEquals("PENDING_MANUAL", result.path("status").asText());
        assertEquals("P2", result.path("riskLevel").asText(), "降级时无初审结果，按 P2 保守定级");
        assertTrue(result.path("fallbackReason").asText().startsWith("MODEL_TIMEOUT"),
                result.path("fallbackReason").asText());
        assertFalse(result.has("aiResult"), "超时降级不应产生初审结果");

        JsonNode detail = detail(taskId, REVIEWER_ZHANG);
        assertFalse(detail.has("aiResult"));
        assertTrue(detail.path("task").path("claimable").asBoolean());
        assertTrue(detail.path("snapshot").path("contentHash").asText().length() == 64);

        JsonNode logs = json(call(HttpMethod.GET, "/api/v1/audit/logs?taskId=" + taskId, ADMIN, null, 200));
        boolean fallbackLogged = false;
        for (JsonNode item : logs.path("items")) {
            if ("AI_FALLBACK".equals(item.path("operation").asText())
                    && item.path("content").asText().contains("MODEL_TIMEOUT")) {
                fallbackLogged = true;
            }
        }
        assertTrue(fallbackLogged, "审计日志应记录 AI_FALLBACK");
    }
}
