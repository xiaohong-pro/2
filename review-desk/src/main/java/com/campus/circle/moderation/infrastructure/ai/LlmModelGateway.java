package com.campus.circle.moderation.infrastructure.ai;

import com.campus.circle.moderation.application.port.out.ModelGateway;
import com.campus.circle.moderation.config.ModerationProperties;
import com.campus.circle.moderation.domain.model.ReviewRule;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 真实大模型网关适配器（OpenAI 兼容 /chat/completions，适配 DeepSeek、通义、本地 vLLM 等）。
 * <p>只做一件事：把「内容 + 标签词表 + 生效规则」发给模型，要求返回结构化 JSON，
 * 再翻译成 {@link InferenceResult}。超时或返回异常分别抛 {@link ModelTimeoutException} /
 * {@link ModelCallException}，由编排层按 ADR-03 降级转人工（或由 auto 路由回退词典引擎）。</p>
 */
@Component("llmModelGateway")
public class LlmModelGateway implements ModelGateway {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final int MAX_CONTENT_CHARS = 2000;
    private static final int MAX_PROMPT_RULES = 40;

    private static final String SYSTEM_PROMPT = String.join("\n",
            "你是校园论坛的内容安全初审模型，只能依据给定的违规标签与审核规则判断帖子内容。",
            "只输出一个 JSON 对象，不要输出解释、Markdown 或代码块标记。格式：",
            "{\"confidence\": 0到1之间的小数, \"labelIds\": [命中的违规标签ID整数数组], ",
            "\"hitRules\": [\"规则ID:命中文本\"], \"reason\": \"不超过50字的判定依据\"}",
            "判定要求：",
            "1. 仅当内容明确命中标签含义或规则时才列入 labelIds / hitRules，不要臆测；",
            "2. 语义隐晦、反讽、疑似引流但证据不足时，降低 confidence 并且不要硬凑标签；",
            "3. 内容正常、与违规无关时，labelIds 与 hitRules 返回空数组，confidence 表示内容合规的把握；",
            "4. hitRules 只能引用输入里列出的规则 ID；confidence 必须是 0 到 1 的数字。");

    private final ModerationProperties properties;
    private final HttpClient httpClient;

    public LlmModelGateway(ModerationProperties properties) {
        this.properties = properties;
        this.httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    }

    @Override
    public InferenceResult infer(InferenceCommand command) {
        ModerationProperties.Ai ai = properties.getAi();
        ModerationProperties.Ai.Llm llm = ai.getLlm();
        if (ai.isSimulateTimeout()) {
            throw new ModelTimeoutException("模拟模型网关超时（moderation.ai.simulate-timeout=true）");
        }
        if (llm.getBaseUrl() == null || llm.getBaseUrl().isBlank()) {
            throw new ModelCallException("未配置大模型接口地址（moderation.ai.llm.base-url）");
        }
        int timeoutMs = Math.max(100, ai.getTimeoutMs());
        HttpRequest request;
        try {
            String url = stripTrailingSlash(llm.getBaseUrl().trim()) + "/chat/completions";
            request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofMillis(timeoutMs))
                    .header("Content-Type", "application/json")
                    .header("Authorization", "Bearer " + safe(llm.getApiKey()))
                    .POST(HttpRequest.BodyPublishers.ofString(buildRequestBody(command, llm), StandardCharsets.UTF_8))
                    .build();
        } catch (IllegalArgumentException e) {
            throw new ModelCallException("大模型接口地址不合法：" + e.getMessage(), e);
        }

        HttpResponse<String> response;
        try {
            response = httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (HttpTimeoutException e) {
            throw new ModelTimeoutException("大模型推理超时（>" + timeoutMs + "ms）");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ModelCallException("大模型调用被中断", e);
        } catch (IOException e) {
            throw new ModelCallException("大模型服务网络异常：" + e.getMessage(), e);
        }

        if (response.statusCode() / 100 != 2) {
            throw new ModelCallException("大模型服务返回 HTTP " + response.statusCode());
        }
        return parse(response.body(), command);
    }

    // ------------------------------ 请求构造 ------------------------------

    private String buildRequestBody(InferenceCommand command, ModerationProperties.Ai.Llm llm) {
        ObjectNode root = MAPPER.createObjectNode();
        root.put("model", llm.getModel() == null || llm.getModel().isBlank() ? "deepseek-chat" : llm.getModel().trim());
        root.put("temperature", 0);
        root.put("stream", false);
        ArrayNode messages = root.putArray("messages");
        messages.addObject().put("role", "system").put("content", SYSTEM_PROMPT);
        messages.addObject().put("role", "user").put("content", buildUserPrompt(command));
        try {
            return MAPPER.writeValueAsString(root);
        } catch (IOException e) {
            throw new ModelCallException("构造大模型请求失败：" + e.getMessage(), e);
        }
    }

    private String buildUserPrompt(InferenceCommand command) {
        StringBuilder sb = new StringBuilder(512);
        sb.append("【违规标签】\n");
        if (command.labels() != null) {
            for (ViolationLabel label : command.labels()) {
                sb.append(label.getLabelId()).append(' ').append(label.getName())
                        .append("（等级 ").append(label.severityLevel()).append("，类别 ").append(label.getCategory()).append("）\n");
            }
        }
        sb.append("【审核规则】\n");
        int ruleCount = 0;
        if (command.activeRules() != null) {
            for (ReviewRule rule : command.activeRules()) {
                if (ruleCount >= MAX_PROMPT_RULES) {
                    break;
                }
                if (rule.getRuleType() == null || !rule.getRuleType().textMatchable()) {
                    continue;
                }
                String expression = rule.getExpression() == null ? "" : rule.getExpression();
                if (expression.length() > 120) {
                    expression = expression.substring(0, 120) + "…";
                }
                sb.append(rule.getRuleId()).append(' ').append(rule.getRuleType()).append(' ').append(expression).append('\n');
                ruleCount++;
            }
        }
        if (ruleCount == 0) {
            sb.append("（无）\n");
        }
        sb.append("【内容类型】").append(safe(command.contentType())).append('\n');
        String content = safe(command.content());
        if (content.codePointCount(0, content.length()) > MAX_CONTENT_CHARS) {
            content = content.substring(0, content.offsetByCodePoints(0, MAX_CONTENT_CHARS));
        }
        sb.append("【待审内容】\n---\n").append(content).append("\n---\n");
        sb.append("请判断并只输出 JSON。");
        return sb.toString();
    }

    // ------------------------------ 响应解析 ------------------------------

    private InferenceResult parse(String responseBody, InferenceCommand command) {
        JsonNode contentNode;
        try {
            JsonNode root = MAPPER.readTree(responseBody == null ? "" : responseBody);
            contentNode = root.path("choices").path(0).path("message").path("content");
            if (contentNode.isMissingNode() || contentNode.isNull() || !contentNode.isTextual()) {
                throw new ModelCallException("大模型响应缺少 choices[0].message.content");
            }
        } catch (IOException e) {
            throw new ModelCallException("大模型响应不是合法 JSON：" + e.getMessage(), e);
        }

        JsonNode out;
        try {
            out = MAPPER.readTree(stripCodeFence(contentNode.asText()));
        } catch (IOException e) {
            throw new ModelCallException("大模型返回的判定内容不是合法 JSON", e);
        }
        if (out == null || !out.isObject()) {
            throw new ModelCallException("大模型返回的判定内容不是 JSON 对象");
        }

        JsonNode confNode = out.get("confidence");
        if (confNode == null || !confNode.isNumber()) {
            throw new ModelCallException("大模型返回缺少数字类型的 confidence");
        }
        float confidence = (float) confNode.asDouble();
        if (Float.isNaN(confidence) || confidence < 0f || confidence > 1f) {
            throw new ModelCallException("大模型返回的置信度超出 [0,1]：" + confidence);
        }

        Map<Long, ViolationLabel> byId = new LinkedHashMap<>();
        Map<String, ViolationLabel> byName = new LinkedHashMap<>();
        if (command.labels() != null) {
            for (ViolationLabel label : command.labels()) {
                byId.put(label.getLabelId(), label);
                byName.put(label.getName(), label);
            }
        }
        Map<Long, ViolationLabel> detected = new LinkedHashMap<>();
        for (JsonNode item : out.path("labelIds")) {
            ViolationLabel label = item.isNumber() ? byId.get(item.asLong()) : byId.get(parseLongOrNull(item.asText()));
            if (label != null) {
                detected.put(label.getLabelId(), label);
            }
        }
        for (JsonNode item : out.path("labels")) {
            ViolationLabel label = item.isNumber() ? byId.get(item.asLong())
                    : byName.get(item.asText().trim());
            if (label != null) {
                detected.put(label.getLabelId(), label);
            }
        }

        List<String> hitRules = new ArrayList<>();
        for (JsonNode item : out.path("hitRules")) {
            String text = item.asText("").trim();
            if (!text.isEmpty() && hitRules.size() < 20) {
                hitRules.add(text.length() > 160 ? text.substring(0, 160) : text);
            }
        }

        List<ReviewRule> matchedRules = new ArrayList<>();
        if (command.activeRules() != null) {
            for (String hit : hitRules) {
                Long ruleId = parseLongOrNull(hit.contains(":") ? hit.substring(0, hit.indexOf(':')) : "");
                if (ruleId == null) {
                    continue;
                }
                for (ReviewRule rule : command.activeRules()) {
                    if (rule.getRuleId().equals(ruleId) && !matchedRules.contains(rule)) {
                        matchedRules.add(rule);
                        break;
                    }
                }
            }
        }

        return new InferenceResult(confidence, new ArrayList<>(detected.values()), hitRules, matchedRules, ENGINE_LLM);
    }

    /** 去掉模型偶尔包裹的 ```json 代码块，并截取最外层花括号之间的内容。 */
    private static String stripCodeFence(String raw) {
        String text = raw == null ? "" : raw.trim();
        if (text.startsWith("```")) {
            int firstLineEnd = text.indexOf('\n');
            text = firstLineEnd >= 0 ? text.substring(firstLineEnd + 1) : text.substring(3);
            int fenceEnd = text.lastIndexOf("```");
            if (fenceEnd >= 0) {
                text = text.substring(0, fenceEnd);
            }
            text = text.trim();
        }
        int start = text.indexOf('{');
        int end = text.lastIndexOf('}');
        if (start >= 0 && end > start) {
            text = text.substring(start, end + 1);
        }
        return text.trim();
    }

    private static String stripTrailingSlash(String url) {
        String result = url;
        while (result.endsWith("/")) {
            result = result.substring(0, result.length() - 1);
        }
        return result;
    }

    private static Long parseLongOrNull(String text) {
        if (text == null) {
            return null;
        }
        try {
            return Long.parseLong(text.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String safe(String text) {
        return text == null ? "" : text;
    }
}
