package com.campus.circle.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * auto 模式端到端集成测试：LLM 接口不可达时自动回退词典引擎，任务照常流转且标记 LEXICON_FALLBACK。
 * 独立 Spring 上下文（覆盖 provider / LLM 地址），不共享默认词典上下文。postId 号段：5201+。
 */
@SpringBootTest(properties = {
        "moderation.ai.provider=auto",
        "moderation.ai.llm.base-url=http://127.0.0.1:1/v1",
        "moderation.ai.llm.api-key=test-key",
        "moderation.ai.llm.model=test-model",
        "moderation.ai.timeout-ms=400"
})
@AutoConfigureMockMvc
class AiAutoFallbackIntegrationTest {

    @Autowired
    MockMvc mockMvc;
    @Autowired
    ObjectMapper objectMapper;

    @Test
    void autoProviderFallsBackToLexiconWhenLlmUnreachable() throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("postId", 5701L);
        body.put("authorId", 85701L);
        body.put("contentType", "TEXT");
        body.put("content", "加微信 abc12345 领取免费学习资料，先到先得");
        body.put("contentVersion", 1);

        MvcResult created = mockMvc.perform(post("/api/v1/internal/tasks")
                        .header("X-Internal-Token", "campus-circle-internal-dev")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode result = objectMapper.readTree(created.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertEquals("PENDING_MANUAL", result.path("status").asText());
        assertEquals("LEXICON_FALLBACK", result.path("aiResult").path("engine").asText(),
                "LLM 不可达时应回退词典引擎并标注 LEXICON_FALLBACK");
        assertEquals("广告引流", result.path("aiResult").path("labels").get(0).asText());

        long taskId = result.path("taskId").asLong();
        MvcResult detail = mockMvc.perform(get("/api/v1/review/tasks/" + taskId).header("X-User-Id", "2001"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode detailJson = objectMapper.readTree(detail.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertEquals("LEXICON_FALLBACK", detailJson.path("aiResult").path("engine").asText(),
                "引擎标识应随初审结果落库并可回读");
    }
}
