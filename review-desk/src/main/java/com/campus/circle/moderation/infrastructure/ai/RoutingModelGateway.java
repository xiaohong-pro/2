package com.campus.circle.moderation.infrastructure.ai;

import com.campus.circle.moderation.application.port.out.ModelGateway;
import com.campus.circle.moderation.config.ModerationProperties;
import org.springframework.context.annotation.Primary;
import org.springframework.stereotype.Component;

import java.util.Locale;

/**
 * 模型网关路由器（{@code moderation.ai.provider}）：
 * <ul>
 *   <li>{@code lexicon}：内置词典 + 规则引擎（默认，离线可用）；</li>
 *   <li>{@code llm}：OpenAI 兼容大模型，超时/异常直接降级转人工；</li>
 *   <li>{@code auto}：先调大模型，超时/异常时自动回退词典引擎（结果的 engine 标记为
 *       {@code LEXICON_FALLBACK}，流程继续而不阻塞审核）。</li>
 * </ul>
 * 编排层只依赖 {@link ModelGateway}，不知道具体由谁完成推理（TR-03）。
 */
@Primary
@Component
public class RoutingModelGateway implements ModelGateway {

    private final LexiconModelGateway lexiconGateway;
    private final LlmModelGateway llmGateway;
    private final ModerationProperties properties;

    public RoutingModelGateway(LexiconModelGateway lexiconGateway, LlmModelGateway llmGateway,
                               ModerationProperties properties) {
        this.lexiconGateway = lexiconGateway;
        this.llmGateway = llmGateway;
        this.properties = properties;
    }

    @Override
    public InferenceResult infer(InferenceCommand command) {
        String provider = properties.getAi().getProvider();
        String mode = provider == null ? "lexicon" : provider.trim().toLowerCase(Locale.ROOT);
        return switch (mode) {
            case "llm" -> llmGateway.infer(command);
            case "auto" -> inferWithFallback(command);
            default -> lexiconGateway.infer(command);
        };
    }

    private InferenceResult inferWithFallback(InferenceCommand command) {
        try {
            return llmGateway.infer(command);
        } catch (ModelTimeoutException | ModelCallException e) {
            // 词典引擎自身也会检查 simulate-timeout；此处不吞异常，保证演示超时降级仍然生效
            InferenceResult fallback = lexiconGateway.infer(command);
            return new InferenceResult(fallback.confidence(), fallback.labels(), fallback.hitRules(),
                    fallback.matchedRules(), ENGINE_LEXICON_FALLBACK);
        }
    }
}
