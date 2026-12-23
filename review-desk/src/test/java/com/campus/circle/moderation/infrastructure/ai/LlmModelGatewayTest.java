package com.campus.circle.moderation.infrastructure.ai;

import com.campus.circle.moderation.application.port.out.ModelGateway.InferenceCommand;
import com.campus.circle.moderation.application.port.out.ModelGateway.InferenceResult;
import com.campus.circle.moderation.application.port.out.ModelGateway.ModelCallException;
import com.campus.circle.moderation.application.port.out.ModelGateway.ModelTimeoutException;
import com.campus.circle.moderation.config.ModerationProperties;
import com.campus.circle.moderation.domain.enums.Category;
import com.campus.circle.moderation.domain.enums.ModelStatus;
import com.campus.circle.moderation.domain.enums.RuleType;
import com.campus.circle.moderation.domain.model.ModelVersion;
import com.campus.circle.moderation.domain.model.ReviewRule;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 真实大模型适配器（OpenAI 兼容接口）单元测试：本地起 HttpServer 模拟模型服务，
 * 覆盖成功解析、超时、非 JSON 返回与 HTTP 错误四类分支，不依赖外网与密钥。
 */
class LlmModelGatewayTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final LocalDateTime T0 = LocalDateTime.of(2026, 12, 1, 9, 0);

    private HttpServer server;
    private ModerationProperties properties;
    private LlmModelGateway gateway;

    private final ViolationLabel adLabel = new ViolationLabel(107L, "广告引流", Category.ADVERTISING, "P2", "");
    private final ViolationLabel drugLabel = new ViolationLabel(101L, "涉毒涉枪", Category.ILLEGAL_GOODS, "P0", "《刑法》第347条");
    private final ModelVersion model = new ModelVersion("m-mm-1.4.0", "CampusVision", T0, Map.of("accuracy", 0.96), ModelStatus.ONLINE);
    private final ReviewRule regexRule = new ReviewRule(1002L, RuleType.REGEX,
            "(加|联系|扫码)[ ]*(微信|QQ|VX|V)[：: ]*[A-Za-z0-9_-]{4,}", 0f, 1);

    @BeforeEach
    void setUp() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(Executors.newCachedThreadPool());
        server.start();
        properties = new ModerationProperties();
        properties.getAi().setProvider("llm");
        properties.getAi().setTimeoutMs(1000);
        properties.getAi().getLlm().setBaseUrl("http://127.0.0.1:" + server.getAddress().getPort() + "/v1");
        properties.getAi().getLlm().setApiKey("test-api-key");
        properties.getAi().getLlm().setModel("test-chat-model");
        gateway = new LlmModelGateway(properties);
    }

    @AfterEach
    void tearDown() {
        server.stop(0);
    }

    private InferenceCommand command(String content) {
        return new InferenceCommand("TEXT", content, List.of(regexRule), List.of(drugLabel, adLabel), model);
    }

    private void respondWithModelContent(String content, AtomicReference<String> capturedBody) {
        server.createContext("/v1/chat/completions", exchange -> {
            capturedBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            try {
                String envelope = MAPPER.writeValueAsString(Map.of("choices",
                        List.of(Map.of("message", Map.of("role", "assistant", "content", content)))));
                writeJson(exchange, 200, envelope);
            } catch (IOException e) {
                exchange.close();
            }
        });
    }

    @Test
    void parsesStructuredModelOutputIntoInferenceResult() throws Exception {
        String modelContent = "```json\n{\"confidence\":0.94,\"labelIds\":[107],\"hitRules\":[\"1002:微信 abc12345\"],\"reason\":\"正文含引流联系方式\"}\n```";
        AtomicReference<String> captured = new AtomicReference<>();
        respondWithModelContent(modelContent, captured);

        InferenceResult result = gateway.infer(command("加微信 abc12345 领取免费学习资料"));

        assertEquals(0.94f, result.confidence(), 0.0001f);
        assertEquals(1, result.labels().size());
        assertEquals("广告引流", result.labels().get(0).getName());
        assertEquals(List.of("1002:微信 abc12345"), result.hitRules());
        assertEquals(1, result.matchedRules().size());
        assertEquals(1002L, result.matchedRules().get(0).getRuleId());
        assertEquals("LLM", result.engine());

        String requestBody = captured.get();
        assertNotNull(requestBody);
        assertTrue(requestBody.contains("test-chat-model"), "请求应携带配置的模型名");
        assertTrue(requestBody.contains("广告引流"), "提示词应包含违规标签词表");
        assertTrue(requestBody.contains("加微信 abc12345"), "提示词应包含待审内容");
    }

    @Test
    void slowModelRaisesTimeoutException() {
        properties.getAi().setTimeoutMs(150);
        server.createContext("/v1/chat/completions", exchange -> {
            try {
                Thread.sleep(800);
                writeJson(exchange, 200, "{}");
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } catch (IOException ignored) {
                // 客户端已超时断开
            }
        });

        assertThrows(ModelTimeoutException.class, () -> gateway.infer(command("今天图书馆人好多")));
    }

    @Test
    void nonJsonModelContentRaisesCallException() {
        respondWithModelContent("我认为这条内容没问题", new AtomicReference<>());

        assertThrows(ModelCallException.class, () -> gateway.infer(command("今天图书馆人好多")));
    }

    @Test
    void outOfRangeConfidenceRaisesCallException() {
        respondWithModelContent("{\"confidence\":1.7,\"labelIds\":[],\"hitRules\":[]}", new AtomicReference<>());

        assertThrows(ModelCallException.class, () -> gateway.infer(command("今天图书馆人好多")));
    }

    @Test
    void httpErrorStatusRaisesCallException() {
        server.createContext("/v1/chat/completions", exchange -> {
            try {
                writeJson(exchange, 429, "{\"error\":\"rate limited\"}");
            } catch (IOException ignored) {
                // ignore
            }
        });

        assertThrows(ModelCallException.class, () -> gateway.infer(command("今天图书馆人好多")));
    }

    @Test
    void missingBaseUrlRaisesCallException() {
        properties.getAi().getLlm().setBaseUrl("");

        assertThrows(ModelCallException.class, () -> gateway.infer(command("今天图书馆人好多")));
    }

    private static void writeJson(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json; charset=utf-8");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }
}
