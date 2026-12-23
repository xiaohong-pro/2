package com.campus.circle.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 任务接入 + AI 初审集成测试（FR-01 / FR-02 / FR-03）。postId 号段：1101+。
 */
class TaskIntakeFlowIntegrationTest extends IntegrationTestSupport {

    @Test
    void p0ContentIsAutoBlockedAndHidden() throws Exception {
        JsonNode result = intake(1101L, 8801L, "TEXT", "出售冰毒，有意者私聊，价格好商量", 1, 201);
        long taskId = result.path("taskId").asLong();
        assertEquals("RESOLVED", result.path("status").asText());
        assertEquals("P0", result.path("riskLevel").asText());
        assertEquals("BLOCK", result.path("aiVerdict").asText());
        assertTrue(result.path("aiResult").path("labels").toString().contains("涉毒涉枪"));
        assertTrue(result.path("version").isInt());

        JsonNode detail = detail(taskId, REVIEWER_ZHANG);
        assertEquals("P0", detail.path("task").path("riskLevel").asText());
        assertEquals("RESOLVED", detail.path("task").path("status").asText());
        assertFalse(detail.path("post").path("visible").asBoolean(), "自动拦截后帖子应不可见");
        assertEquals(64, detail.path("snapshot").path("contentHash").asText().length());
        assertTrue(detail.path("snapshot").path("contentHash").asText().matches("[0-9a-f]{64}"));

        JsonNode queue = json(call(HttpMethod.GET, "/api/v1/review/tasks?status=PENDING_MANUAL&size=100",
                REVIEWER_ZHANG, null, 200));
        assertFalse(containsTask(queue, taskId), "自动拦截任务不应进入人工待审队列");
    }

    @Test
    void p3HighConfidenceContentIsAutoPassed() throws Exception {
        JsonNode result = intake(1102L, 8802L, "TEXT", "今天在图书馆自习了一整天，复习了数据结构，感觉很充实。", 1, 201);
        long taskId = result.path("taskId").asLong();
        assertEquals("RESOLVED", result.path("status").asText());
        assertEquals("P3", result.path("riskLevel").asText());
        assertEquals("PASS", result.path("aiVerdict").asText());
        assertEquals("m-mm-1.4.0", result.path("aiResult").path("modelVersion").asText());
        assertEquals(0.96, result.path("aiResult").path("confidence").asDouble(), 0.0001);

        JsonNode detail = detail(taskId, REVIEWER_WANG);
        assertTrue(detail.path("post").path("visible").asBoolean());
        assertTrue(detail.path("records").isEmpty());
    }

    @Test
    void p2LabelContentGoesToManualQueue() throws Exception {
        JsonNode result = createPendingTask(1103L);
        long taskId = result.path("taskId").asLong();
        assertEquals("PENDING_MANUAL", result.path("status").asText());
        assertEquals("P2", result.path("riskLevel").asText());
        String fallback = result.path("fallbackReason").asText();
        assertTrue(fallback.startsWith("AI_MANUAL"), fallback);
        assertTrue(result.path("aiResult").path("labels").toString().contains("广告引流"));

        JsonNode detail = detail(taskId, REVIEWER_ZHANG);
        assertEquals(0, detail.path("version").asInt(), "新建任务乐观锁版本应为 0");
        assertTrue(detail.path("task").path("claimable").asBoolean());
        assertEquals(0, detail.path("records").size());

        JsonNode queue = json(call(HttpMethod.GET, "/api/v1/review/tasks?label=广告引流&size=100",
                REVIEWER_ZHANG, null, 200));
        assertTrue(containsTask(queue, taskId));
        JsonNode otherLabel = json(call(HttpMethod.GET, "/api/v1/review/tasks?label=网络赌博&size=100",
                REVIEWER_ZHANG, null, 200));
        assertFalse(containsTask(otherLabel, taskId));
    }

    @Test
    void shortContentLowConfidenceGoesToManualWithAiResult() throws Exception {
        JsonNode result = intake(1104L, 8804L, "TEXT", "你好呀", 1, 201);
        assertEquals("PENDING_MANUAL", result.path("status").asText());
        assertEquals("P2", result.path("riskLevel").asText(), "置信度不足时保守按 P2 定级");
        assertTrue(result.path("fallbackReason").asText().startsWith("LOW_CONFIDENCE"));
        assertEquals(0.72, result.path("aiResult").path("confidence").asDouble(), 0.0001);
    }

    @Test
    void duplicatePushIsIdempotentAndNewVersionCreatesNewTask() throws Exception {
        JsonNode first = intake(1105L, 8805L, "TEXT", "今天在图书馆自习了一整天，复习了数据结构，感觉很充实。", 1, 201);
        long taskId = first.path("taskId").asLong();
        assertFalse(first.path("idempotentHit").asBoolean());

        JsonNode duplicate = intake(1105L, 8805L, "TEXT", "内容不同也没关系，幂等键是 postId + contentVersion", 1, 200);
        assertTrue(duplicate.path("idempotentHit").asBoolean());
        assertEquals(taskId, duplicate.path("taskId").asLong());

        JsonNode nextVersion = intake(1105L, 8805L, "TEXT", "编辑后的新版本内容：补充了图书推荐清单，仅供参考。", 2, 201);
        assertFalse(nextVersion.path("idempotentHit").asBoolean());
        assertNotEquals(taskId, nextVersion.path("taskId").asLong());
        assertEquals(2, nextVersion.path("contentVersion").asInt());
    }

    @Test
    void missingOrWrongInternalTokenIsRejected() throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("postId", 1106L, "authorId", 8806L,
                "contentType", "TEXT", "content", "今天在图书馆自习了一整天，收获很多。", "contentVersion", 1));
        MockHttpServletResponse noToken = mockMvc.perform(MockMvcRequestBuilders.post("/api/v1/internal/tasks")
                .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse();
        assertEquals(401, noToken.getStatus());
        assertEquals("UNAUTHORIZED", json(noToken).path("code").asText());

        MockHttpServletResponse wrong = mockMvc.perform(MockMvcRequestBuilders.post("/api/v1/internal/tasks")
                .header("X-Internal-Token", "wrong-token")
                .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse();
        assertEquals(401, wrong.getStatus());
    }

    @Test
    void invalidIntakeRequestsReturn400() throws Exception {
        // 非法 contentType（携带正确令牌，走 controller 校验）
        Map<String, Object> body = Map.of("postId", 1107L, "authorId", 8807L, "contentType", "AUDIO",
                "content", "一段语音", "contentVersion", 1);
        MockHttpServletResponse resp = mockMvc.perform(MockMvcRequestBuilders.post("/api/v1/internal/tasks")
                .header("X-Internal-Token", INTERNAL_TOKEN)
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body)))
                .andReturn().getResponse();
        assertEquals(400, resp.getStatus());
        assertEquals("BAD_REQUEST", json(resp).path("code").asText());

        Map<String, Object> missing = Map.of("postId", 1107L, "authorId", 8807L, "contentType", "TEXT",
                "content", " ", "contentVersion", 1);
        MockHttpServletResponse validated = mockMvc.perform(MockMvcRequestBuilders.post("/api/v1/internal/tasks")
                .header("X-Internal-Token", INTERNAL_TOKEN)
                .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(missing)))
                .andReturn().getResponse();
        assertEquals(400, validated.getStatus());
        assertEquals("VALIDATION_ERROR", json(validated).path("code").asText());
    }
}
