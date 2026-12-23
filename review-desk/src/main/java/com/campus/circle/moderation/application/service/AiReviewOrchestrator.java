package com.campus.circle.moderation.application.service;

import com.campus.circle.moderation.application.exception.BadRequestException;
import com.campus.circle.moderation.application.port.out.IdGenerator;
import com.campus.circle.moderation.application.port.out.LabelRepository;
import com.campus.circle.moderation.application.port.out.ModelGateway;
import com.campus.circle.moderation.application.port.out.ModelGateway.InferenceCommand;
import com.campus.circle.moderation.application.port.out.ModelGateway.InferenceResult;
import com.campus.circle.moderation.application.port.out.ModelRepository;
import com.campus.circle.moderation.application.port.out.RuleRepository;
import com.campus.circle.moderation.config.ModerationProperties;
import com.campus.circle.moderation.domain.enums.ModelStatus;
import com.campus.circle.moderation.domain.enums.RiskLevel;
import com.campus.circle.moderation.domain.enums.RuleType;
import com.campus.circle.moderation.domain.enums.Verdict;
import com.campus.circle.moderation.domain.model.AiReviewResult;
import com.campus.circle.moderation.domain.model.ModelVersion;
import com.campus.circle.moderation.domain.model.Post;
import com.campus.circle.moderation.domain.model.ReviewRule;
import com.campus.circle.moderation.domain.model.ReviewTask;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;

/**
 * AI 初审编排（FR-02 / ADR-03）：
 * 选取可用模型版本 → 调用模型网关（超时/异常即降级转人工，不重试）→ 应用阈值规则 → 生成 {@link AiReviewResult}。
 */
@Service
public class AiReviewOrchestrator {

    private final ModelGateway modelGateway;
    private final RuleRepository ruleRepository;
    private final LabelRepository labelRepository;
    private final ModelRepository modelRepository;
    private final IdGenerator idGenerator;
    private final ModerationProperties properties;

    public AiReviewOrchestrator(ModelGateway modelGateway, RuleRepository ruleRepository,
                                LabelRepository labelRepository, ModelRepository modelRepository,
                                IdGenerator idGenerator, ModerationProperties properties) {
        this.modelGateway = modelGateway;
        this.ruleRepository = ruleRepository;
        this.labelRepository = labelRepository;
        this.modelRepository = modelRepository;
        this.idGenerator = idGenerator;
        this.properties = properties;
    }

    /**
     * 执行一次初审编排，返回初审结果与最终判定（PASS 自动放行 / BLOCK 自动拦截 / MANUAL 转人工）。
     * 模型超时或异常时 result 为 null，由调用方写入 fallbackReason 并降级转人工。
     */
    public Outcome review(ReviewTask task, Post post, LocalDateTime now) {
        List<ReviewRule> activeRules = ruleRepository.findActive();
        List<ViolationLabel> labels = labelRepository.findAll();
        Optional<ModelVersion> chosen = pickModel(modelRepository.findAll());
        if (chosen.isEmpty()) {
            return fallback("MODEL_UNAVAILABLE：无可用模型版本（ONLINE/GRAYSCALE），降级转人工");
        }
        ModelVersion model = chosen.get();
        try {
            InferenceResult inference = modelGateway.infer(new InferenceCommand(
                    post.getContentType(), post.getContent(), activeRules, labels, model));
            return judge(task.getTaskId(), inference, model, activeRules);
        } catch (ModelGateway.ModelTimeoutException e) {
            return fallback("MODEL_TIMEOUT：初审推理超时（>" + properties.getAi().getTimeoutMs() + "ms），" + e.getMessage());
        } catch (ModelGateway.ModelCallException e) {
            return fallback("MODEL_ERROR：模型服务异常（" + e.getMessage() + "），降级转人工");
        }
    }

    private Outcome judge(Long taskId, InferenceResult inference, ModelVersion model, List<ReviewRule> activeRules) {
        float confidence = inference.confidence();
        if (Float.isNaN(confidence) || confidence < 0f || confidence > 1f) {
            throw new BadRequestException("模型返回非法置信度：" + confidence);
        }
        List<ReviewRule> matched = new ArrayList<>(inference.matchedRules() == null ? List.of() : inference.matchedRules());
        AiReviewResult result = new AiReviewResult(idGenerator.next("ai_review_result"), taskId, confidence,
                model, inference.labels(), inference.hitRules(), matched, inference.engine());
        Verdict verdict = result.autoVerdict();

        // 阈值规则：PASS 但置信度低于阈值（含 0.6 硬底线）时改判转人工
        float threshold = Math.max(properties.getAi().getMinConfidence(), maxThreshold(activeRules));
        if (verdict == Verdict.PASS && confidence < threshold) {
            ReviewRule thresholdRule = highestThresholdRule(activeRules);
            if (thresholdRule != null && !matched.contains(thresholdRule)) {
                matched.add(thresholdRule);
                result = new AiReviewResult(result.getResultId(), taskId, confidence, model,
                        inference.labels(), inference.hitRules(), matched, inference.engine());
            }
            return new Outcome(result, Verdict.MANUAL,
                    "LOW_CONFIDENCE：置信度 " + confidence + " 低于阈值 " + threshold + "，转人工", false);
        }
        if (verdict == Verdict.PASS) {
            return new Outcome(result, Verdict.PASS, null, false);
        }
        if (verdict == Verdict.BLOCK) {
            return new Outcome(result, Verdict.BLOCK, null, false);
        }
        if (result.peakLabelLevel() == RiskLevel.P3) {
            return new Outcome(result, Verdict.MANUAL, "LOW_CONFIDENCE：置信度 " + confidence
                    + " 低于自动放行阈值 " + AiReviewResult.PASS_CONFIDENCE + "，转人工", false);
        }
        return new Outcome(result, Verdict.MANUAL,
                "AI_MANUAL：标签风险等级 " + result.peakLabelLevel() + "，需人工复审（置信度 " + confidence + "）", false);
    }

    private Outcome fallback(String reason) {
        return new Outcome(null, Verdict.MANUAL, reason, true);
    }

    /** 优先 ONLINE 版本；同状态取发布时间较新的版本。 */
    private Optional<ModelVersion> pickModel(List<ModelVersion> models) {
        return models.stream()
                .filter(ModelVersion::isAvailable)
                .sorted(Comparator.<ModelVersion>comparingInt(m -> m.getStatus() == ModelStatus.ONLINE ? 0 : 1)
                        .thenComparing(m -> m.getReleasedAt() == null ? LocalDateTime.MIN : m.getReleasedAt(),
                                Comparator.reverseOrder()))
                .findFirst();
    }

    private float maxThreshold(List<ReviewRule> rules) {
        float max = 0f;
        for (ReviewRule rule : rules) {
            if (rule.getRuleType() == RuleType.MODEL_THRESHOLD && rule.active()) {
                max = Math.max(max, rule.getThreshold());
            }
        }
        return max;
    }

    private ReviewRule highestThresholdRule(List<ReviewRule> rules) {
        ReviewRule best = null;
        for (ReviewRule rule : rules) {
            if (rule.getRuleType() == RuleType.MODEL_THRESHOLD && rule.active()
                    && (best == null || rule.getThreshold() > best.getThreshold())) {
                best = rule;
            }
        }
        return best;
    }

    /** 编排结果：result 为 null 表示降级（未产生初审结果）。 */
    public record Outcome(AiReviewResult result, Verdict verdict, String fallbackReason, boolean fallback) {

        public String hitRuleSummary() {
            if (result == null || result.getHitRules().isEmpty()) {
                return "-";
            }
            return result.getHitRules().stream().limit(5).collect(Collectors.joining(";"));
        }
    }
}
