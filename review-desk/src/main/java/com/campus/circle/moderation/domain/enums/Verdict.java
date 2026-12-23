package com.campus.circle.moderation.domain.enums;

/**
 * AI 初审的判定结论（三分支，对应图 6 中 AI_REVIEWING 的三条出边）。
 * <ul>
 *   <li>{@link #PASS}：未命中 P0/P1 标签，最高标签风险为 P3 且置信度 ≥ 0.90 → 自动放行；</li>
 *   <li>{@link #BLOCK}：命中 P0/P1 标签 → 自动拦截并留存证据；</li>
 *   <li>{@link #MANUAL}：P2、置信度不足、推理超时或异常 → 转人工待审队列。</li>
 * </ul>
 */
public enum Verdict {

    PASS("自动放行"),
    BLOCK("自动拦截"),
    MANUAL("转人工");

    private final String label;

    Verdict(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }
}
