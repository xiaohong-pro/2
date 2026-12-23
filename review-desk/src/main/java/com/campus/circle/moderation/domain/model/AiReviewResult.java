package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.enums.RiskLevel;
import com.campus.circle.moderation.domain.enums.Verdict;
import com.campus.circle.moderation.domain.value.Evidence;

import java.time.LocalDateTime;
import java.util.List;

/**
 * AI 初审结果（AiReviewResult）——一次推理的结构化产物。
 * <p>多重度：ReviewTask 1 — 1 AiReviewResult（组合，随任务一并销毁）；
 * 引用 1..* ViolationLabel、1..* ReviewRule，并指向推理所用的 ModelVersion。</p>
 * <p>三类判定：命中 P0/P1 标签 → 自动拦截；最高标签风险 P3 且 confidence ≥ 0.90 → 自动放行；
 * 其余（P2、置信度不足）→ 转人工（图 6 AI_REVIEWING 的三条出边）。</p>
 */
public class AiReviewResult {

    /** 自动放行的置信度下限（状态图守卫条件：P3 且 confidence ≥ 0.90）。 */
    public static final float PASS_CONFIDENCE = 0.90f;
    /** 默认引擎标识（兼容旧数据与词典规则引擎）。 */
    public static final String DEFAULT_ENGINE = "LEXICON";

    private final Long resultId;
    private final Long taskId;
    /** 推理所用模型版本号（冗余自 model.versionId，便于落库与检索）。 */
    private final String modelVersion;
    private final float confidence;
    /** 命中的规则表达式或规则 ID 文本列表。 */
    private final List<String> hitRules;
    private final List<ViolationLabel> labels;
    private final ModelVersion model;
    private final List<ReviewRule> matchedRules;
    /** 实际完成推理的引擎：LEXICON / LLM / LEXICON_FALLBACK。 */
    private final String engine;

    public AiReviewResult(Long resultId, Long taskId, float confidence, ModelVersion model,
                          List<ViolationLabel> labels, List<String> hitRules, List<ReviewRule> matchedRules) {
        this(resultId, taskId, confidence, model, labels, hitRules, matchedRules, DEFAULT_ENGINE, true);
    }

    public AiReviewResult(Long resultId, Long taskId, float confidence, ModelVersion model,
                          List<ViolationLabel> labels, List<String> hitRules, List<ReviewRule> matchedRules,
                          String engine) {
        this(resultId, taskId, confidence, model, labels, hitRules, matchedRules, engine, true);
    }

    private AiReviewResult(Long resultId, Long taskId, float confidence, ModelVersion model,
                           List<ViolationLabel> labels, List<String> hitRules, List<ReviewRule> matchedRules,
                           String engine, boolean validate) {
        if (resultId == null || taskId == null) {
            throw new IllegalArgumentException("resultId / taskId 不能为空");
        }
        if (model == null) {
            throw new IllegalArgumentException("初审结果必须记录模型版本（SR-10 可追溯要求）");
        }
        if (validate) {
            if (Float.isNaN(confidence) || confidence < 0f || confidence > 1f) {
                throw new IllegalArgumentException("confidence 必须在 [0, 1] 内：" + confidence);
            }
            if (!model.isAvailable()) {
                throw new IllegalStateException("模型版本 " + model.getVersionId() + " 当前不可用，不能产生新的初审结果");
            }
        }
        this.resultId = resultId;
        this.taskId = taskId;
        this.confidence = confidence;
        this.model = model;
        this.modelVersion = model.getVersionId();
        this.labels = labels == null ? List.of() : List.copyOf(labels);
        this.hitRules = hitRules == null ? List.of() : List.copyOf(hitRules);
        this.matchedRules = matchedRules == null ? List.of() : List.copyOf(matchedRules);
        this.engine = engine == null || engine.isBlank() ? DEFAULT_ENGINE : engine.trim();
    }

    /**
     * 仓储重建初审结果：不校验模型版本当前是否可用（结果产生于当时可用的版本，
     * 版本日后下线不影响历史结果回读）。
     */
    public static AiReviewResult restore(Long resultId, Long taskId, float confidence, ModelVersion model,
                                         List<ViolationLabel> labels, List<String> hitRules,
                                         List<ReviewRule> matchedRules) {
        return restore(resultId, taskId, confidence, model, labels, hitRules, matchedRules, DEFAULT_ENGINE);
    }

    /** 仓储重建初审结果（带引擎标识）；同样不校验模型版本当前可用性。 */
    public static AiReviewResult restore(Long resultId, Long taskId, float confidence, ModelVersion model,
                                         List<ViolationLabel> labels, List<String> hitRules,
                                         List<ReviewRule> matchedRules, String engine) {
        return new AiReviewResult(resultId, taskId, confidence, model, labels, hitRules, matchedRules, engine, false);
    }

    /** 命中标签中的最高风险等级；未命中任何标签时视为 P3。 */
    public RiskLevel peakLabelLevel() {
        RiskLevel peak = null;
        for (ViolationLabel label : labels) {
            peak = RiskLevel.mostSevere(peak, label.severityLevel());
        }
        return peak == null ? RiskLevel.P3 : peak;
    }

    /**
     * 自动判定结论（图 6 三条出边的守卫）：
     * <ol>
     *   <li>最高标签风险为 P0/P1 → {@link Verdict#BLOCK}；</li>
     *   <li>最高标签风险为 P3 且 confidence ≥ 0.90 → {@link Verdict#PASS}；</li>
     *   <li>其余（P2 或置信度不足）→ {@link Verdict#MANUAL}。</li>
     * </ol>
     */
    public Verdict autoVerdict() {
        RiskLevel peak = peakLabelLevel();
        if (peak.mustBlockByAi()) {
            return Verdict.BLOCK;
        }
        if (peak == RiskLevel.P3 && confidence >= PASS_CONFIDENCE) {
            return Verdict.PASS;
        }
        return Verdict.MANUAL;
    }

    /** 导出初审证据（顺序图图 3 中回调主系统时随结论一并留存的材料）。 */
    public Evidence exportEvidence() {
        return new Evidence(taskId, modelVersion, confidence, hitRules, LocalDateTime.now());
    }

    public Long getResultId() {
        return resultId;
    }

    public Long getTaskId() {
        return taskId;
    }

    public String getModelVersion() {
        return modelVersion;
    }

    public float getConfidence() {
        return confidence;
    }

    public List<String> getHitRules() {
        return hitRules;
    }

    public List<ViolationLabel> getLabels() {
        return labels;
    }

    public ModelVersion getModel() {
        return model;
    }

    public List<ReviewRule> getMatchedRules() {
        return matchedRules;
    }

    public String getEngine() {
        return engine;
    }
}
