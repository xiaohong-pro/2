package com.campus.circle.moderation.infrastructure.ai;

import com.campus.circle.moderation.application.port.out.ModelGateway.InferenceCommand;
import com.campus.circle.moderation.application.port.out.ModelGateway.InferenceResult;
import com.campus.circle.moderation.application.port.out.ModelGateway.ModelTimeoutException;
import com.campus.circle.moderation.config.ModerationProperties;
import com.campus.circle.moderation.domain.enums.Category;
import com.campus.circle.moderation.domain.enums.ModelStatus;
import com.campus.circle.moderation.domain.model.ModelVersion;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 模型网关路由单元测试：lexicon / llm / auto 三种 provider 的选择与回退语义。
 */
class RoutingModelGatewayTest {

    private LexiconModelGateway lexicon;
    private LlmModelGateway llm;
    private ModerationProperties properties;
    private RoutingModelGateway routing;

    private final ViolationLabel ad = new ViolationLabel(107L, "广告引流", Category.ADVERTISING, "P2", "");
    private final InferenceCommand command = new InferenceCommand("TEXT", "加微信 abc12345",
            List.of(), List.of(ad), new ModelVersion("m-mm-1.4.0", "CampusVision",
            LocalDateTime.of(2026, 12, 1, 9, 0), Map.of("accuracy", 0.96), ModelStatus.ONLINE));

    @BeforeEach
    void setUp() {
        lexicon = mock(LexiconModelGateway.class);
        llm = mock(LlmModelGateway.class);
        properties = new ModerationProperties();
        routing = new RoutingModelGateway(lexicon, llm, properties);
    }

    @Test
    void lexiconProviderOnlyUsesLexiconGateway() {
        properties.getAi().setProvider("lexicon");
        InferenceResult expected = new InferenceResult(0.92f, List.of(ad), List.of(), List.of(), "LEXICON");
        when(lexicon.infer(command)).thenReturn(expected);

        assertSame(expected, routing.infer(command));
        verify(llm, never()).infer(any());
    }

    @Test
    void llmProviderUsesLlmGateway() {
        properties.getAi().setProvider("LLM");
        InferenceResult expected = new InferenceResult(0.95f, List.of(ad), List.of("1002:微信 abc12345"), List.of(), "LLM");
        when(llm.infer(command)).thenReturn(expected);

        assertSame(expected, routing.infer(command));
        verify(lexicon, never()).infer(any());
    }

    @Test
    void autoProviderReturnsLlmResultWhenLlmSucceeds() {
        properties.getAi().setProvider("auto");
        InferenceResult expected = new InferenceResult(0.95f, List.of(ad), List.of(), List.of(), "LLM");
        when(llm.infer(command)).thenReturn(expected);

        assertSame(expected, routing.infer(command));
        verify(lexicon, never()).infer(any());
    }

    @Test
    void autoProviderFallsBackToLexiconWhenLlmTimesOut() {
        properties.getAi().setProvider("auto");
        when(llm.infer(command)).thenThrow(new ModelTimeoutException("timeout"));
        InferenceResult lexiconResult = new InferenceResult(0.92f, List.of(ad), List.of("1002:微信 abc12345"),
                List.of(), "LEXICON");
        when(lexicon.infer(command)).thenReturn(lexiconResult);

        InferenceResult actual = routing.infer(command);

        assertEquals("LEXICON_FALLBACK", actual.engine(), "回退词典引擎时应标记 LEXICON_FALLBACK");
        assertEquals(0.92f, actual.confidence(), 0.0001f);
        assertEquals(List.of(ad), actual.labels());
        assertEquals(List.of("1002:微信 abc12345"), actual.hitRules());
    }

    @Test
    void autoProviderPropagatesLexiconTimeoutWhenSimulated() {
        properties.getAi().setProvider("auto");
        when(llm.infer(command)).thenThrow(new ModelTimeoutException("timeout"));
        when(lexicon.infer(command)).thenThrow(new ModelTimeoutException("simulated"));

        assertThrows(ModelTimeoutException.class, () -> routing.infer(command));
    }

    @Test
    void unknownProviderFallsBackToLexicon() {
        properties.getAi().setProvider("someone-else");
        InferenceResult expected = new InferenceResult(0.92f, List.of(ad), List.of(), List.of(), "LEXICON");
        when(lexicon.infer(command)).thenReturn(expected);

        assertSame(expected, routing.infer(command));
        verify(llm, never()).infer(any());
    }
}
