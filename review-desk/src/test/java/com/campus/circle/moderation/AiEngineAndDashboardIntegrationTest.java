package com.campus.circle.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * v1.3.0 新增能力集成测试：初审引擎信息、引擎标识落库、近 7 日运行看板。postId 号段：5101+。
 */
class AiEngineAndDashboardIntegrationTest extends IntegrationTestSupport {

    @Test
    void engineInfoIsAdminOnlyAndReportsLexiconByDefault() throws Exception {
        call(HttpMethod.GET, "/api/v1/models/engine", REVIEWER_ZHANG, null, 403);
        call(HttpMethod.GET, "/api/v1/models/engine", null, null, 401);

        JsonNode engine = json(call(HttpMethod.GET, "/api/v1/models/engine", ADMIN, null, 200));
        assertEquals("lexicon", engine.path("provider").asText());
        assertEquals(800, engine.path("timeoutMs").asInt());
        assertEquals(0.6, engine.path("minConfidence").asDouble(), 0.0001);
        assertFalse(engine.path("llmConfigured").asBoolean());
        assertTrue(engine.path("description").asText().contains("词典"));
        assertFalse(engine.has("apiKey") || engine.path("llmApiKey").isTextual(), "不得暴露模型密钥");
    }

    @Test
    void intakePersistsEngineAndDashboardAggregates() throws Exception {
        call(HttpMethod.GET, "/api/v1/stats/dashboard", REVIEWER_ZHANG, null, 403);

        JsonNode created = createPendingTask(5601L);
        assertEquals("LEXICON", created.path("aiResult").path("engine").asText());
        long taskId = created.path("taskId").asLong();

        JsonNode detail = detail(taskId, REVIEWER_ZHANG);
        assertEquals("LEXICON", detail.path("aiResult").path("engine").asText());

        JsonNode dashboard = json(call(HttpMethod.GET, "/api/v1/stats/dashboard", ADMIN, null, 200));
        assertEquals(7, dashboard.path("days").size(), "近 7 日趋势应有 7 个数据点");
        assertTrue(dashboard.path("verdicts").path("MANUAL").asLong() >= 1);
        assertTrue(dashboard.path("engines").path("LEXICON").asLong() >= 1);
        assertTrue(dashboard.path("actions").isObject());
        assertTrue(dashboard.path("reviewerLoad").isArray());

        JsonNode today = dashboard.path("days").get(6);
        assertTrue(today.has("created") && today.has("decided"), "每天应包含新建与处置两个指标");
        assertTrue(today.path("created").asLong() >= 1, "刚接入的任务应计入今日新建");
        assertTrue(today.path("date").asText().length() == 10);
    }
}
