package com.campus.circle.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 与主系统对接能力验证：
 * 1. 审核结论事件通过 webhook 回写主系统（首次 503 后重试成功，eventId 不变）；
 * 2. 配置 allowed-origin-patterns 后允许指定前端来源跨域调用。
 */
@SpringBootTest(properties = {
        "moderation.scheduler.enabled=false",
        "moderation.outbox.relay-interval-ms=100",
        "moderation.cors.allowed-origin-patterns=http://localhost:5173"
})
@AutoConfigureMockMvc
class PlatformWebhookIntegrationTest {

    private static final String WEBHOOK_TOKEN = "group-forum-webhook-token";
    private static final AtomicInteger ATTEMPTS = new AtomicInteger();
    private static final BlockingQueue<String> RECEIVED = new LinkedBlockingQueue<>();
    private static final HttpServer SERVER;

    static {
        try {
            SERVER = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            SERVER.createContext("/moderation/events", exchange -> {
                byte[] body = exchange.getRequestBody().readAllBytes();
                int attempt = ATTEMPTS.incrementAndGet();
                String token = exchange.getRequestHeaders().getFirst("X-Webhook-Token");
                if (!WEBHOOK_TOKEN.equals(token)) {
                    exchange.sendResponseHeaders(401, -1);
                } else if (attempt == 1) {
                    // 第一次模拟主系统暂不可用：返回 503，事件应保留 PENDING 并在下一轮重试
                    exchange.sendResponseHeaders(503, -1);
                } else {
                    RECEIVED.add(new String(body, StandardCharsets.UTF_8));
                    exchange.sendResponseHeaders(200, -1);
                }
                exchange.close();
            });
            SERVER.start();
        } catch (IOException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    @DynamicPropertySource
    static void webhookProperties(DynamicPropertyRegistry registry) {
        registry.add("moderation.outbox.webhook-url",
                () -> "http://127.0.0.1:" + SERVER.getAddress().getPort() + "/moderation/events");
        registry.add("moderation.outbox.webhook-token", () -> WEBHOOK_TOKEN);
    }

    @AfterAll
    static void stopServer() {
        SERVER.stop(0);
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;
    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void 审核结论通过webhook回写主系统且失败可重试() throws Exception {
        mockMvc.perform(post("/api/v1/internal/tasks")
                        .header("X-Internal-Token", "campus-circle-internal-dev")
                        .contentType("application/json")
                        .content("{\"postId\":7101,\"authorId\":3101,\"contentType\":\"TEXT\",\"contentVersion\":1,"
                                + "\"content\":\"出冰毒 私聊报价 同城可送\"}"))
                .andExpect(status().isCreated());

        String raw = RECEIVED.poll(8, TimeUnit.SECONDS);
        assertNotNull(raw, "主系统 webhook 应收到审核事件");
        JsonNode envelope = objectMapper.readTree(raw);
        assertEquals("moderation.decided", envelope.path("topic").asText());
        assertTrue(envelope.path("eventId").asLong() > 0);
        assertEquals(7101, envelope.path("payload").path("postId").asLong());
        assertEquals("AUTO_BLOCK", envelope.path("payload").path("decision").asText());
        assertEquals("P0", envelope.path("payload").path("riskLevel").asText());
        assertTrue(ATTEMPTS.get() >= 2, "首次 503 后应重试");

        String outboxStatus = jdbcTemplate.queryForObject(
                "SELECT status FROM event_outbox WHERE topic='moderation.decided' AND payload LIKE '%7101%'",
                String.class);
        assertEquals("SENT", outboxStatus);
    }

    @Test
    void 配置后允许指定前端跨域访问() throws Exception {
        mockMvc.perform(options("/api/v1/review/tasks")
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "GET")
                        .header("Access-Control-Request-Headers", "X-User-Id"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"));
    }
}
