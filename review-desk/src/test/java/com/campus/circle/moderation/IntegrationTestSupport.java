package com.campus.circle.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Assertions;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

/**
 * 集成测试基类：真实 Spring 容器 + H2(MySQL 模式) + MockMvc（不启动真实端口）。
 * 每个测试类使用独立的 postId 号段，避免共享上下文中互相干扰。
 */
@SpringBootTest
@AutoConfigureMockMvc
public abstract class IntegrationTestSupport {

    protected static final String INTERNAL_TOKEN = "campus-circle-internal-dev";
    /** 预置角色：2001/2002 初审审核员，2003/2004 复核审核员，2005 平台管理员。 */
    protected static final long REVIEWER_ZHANG = 2001L;
    protected static final long REVIEWER_WANG = 2002L;
    protected static final long SENIOR_LI = 2003L;
    protected static final long SENIOR_ZHOU = 2004L;
    protected static final long ADMIN = 2005L;

    @Autowired
    protected MockMvc mockMvc;
    @Autowired
    protected ObjectMapper objectMapper;
    @Autowired
    protected JdbcTemplate jdbcTemplate;

    protected MockHttpServletResponse call(HttpMethod method, String url, Long userId, Object body, int expectedStatus)
            throws Exception {
        MockHttpServletRequestBuilder builder = request(method, url);
        if (userId != null) {
            builder.header("X-User-Id", userId);
        }
        if (body != null) {
            builder.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(body));
        }
        MockHttpServletResponse response = mockMvc.perform(builder).andReturn().getResponse();
        String text = utf8(response);
        Assertions.assertEquals(expectedStatus, response.getStatus(), () -> "请求 " + method + " " + url + " 响应体: " + text);
        return response;
    }

    protected JsonNode json(MockHttpServletResponse response) throws Exception {
        return objectMapper.readTree(utf8(response));
    }

    protected String utf8(MockHttpServletResponse response) throws Exception {
        return response.getContentAsString(StandardCharsets.UTF_8);
    }

    /** 主系统推送审核任务（携带内部令牌）。 */
    protected JsonNode intake(long postId, long authorId, String contentType, String content, int contentVersion,
                              int expectedStatus) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("postId", postId);
        body.put("authorId", authorId);
        body.put("contentType", contentType);
        body.put("content", content);
        body.put("contentVersion", contentVersion);
        String payload = objectMapper.writeValueAsString(body);
        MockHttpServletResponse response = mockMvc.perform(
                        org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                                .post("/api/v1/internal/tasks")
                                .header("X-Internal-Token", INTERNAL_TOKEN)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(payload))
                .andReturn().getResponse();
        Assertions.assertEquals(expectedStatus, response.getStatus(), () -> "接入响应体: " + safeText(response));
        return objectMapper.readTree(utf8(response));
    }

    private String safeText(MockHttpServletResponse response) {
        try {
            return utf8(response);
        } catch (Exception e) {
            return "<unreadable>";
        }
    }

    /** 造一条 P2 待人工复审任务（命中"广告引流"，置信度 0.92 → AI_MANUAL → PENDING_MANUAL）。 */
    protected JsonNode createPendingTask(long postId) throws Exception {
        return intake(postId, 9100L + (postId % 100), "TEXT", "加微信 abc12345 领取免费学习资料，先到先得", 1, 201);
    }

    protected JsonNode detail(long taskId, long userId) throws Exception {
        return json(call(HttpMethod.GET, "/api/v1/review/tasks/" + taskId, userId, null, 200));
    }

    /** 读取 JSON 字段；字段缺失或为 null 时返回 null（全局配置了 non_null 序列化）。 */
    protected String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? null : value.asText();
    }

    protected boolean containsTask(JsonNode page, long taskId) {
        for (JsonNode item : page.path("items")) {
            if (item.path("taskId").asLong() == taskId) {
                return true;
            }
        }
        return false;
    }

    protected JsonNode claim(long taskId, long userId, int expectedVersion) throws Exception {
        return json(call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/claim", userId,
                Map.of("expectedVersion", expectedVersion), 200));
    }

    protected JsonNode submit(long taskId, long userId, String action, String reason, int expectedVersion)
            throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("action", action);
        body.put("reason", reason);
        body.put("expectedVersion", expectedVersion);
        return json(call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/actions", userId, body, 200));
    }
}
