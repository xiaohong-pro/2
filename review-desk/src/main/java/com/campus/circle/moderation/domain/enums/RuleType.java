package com.campus.circle.moderation.domain.enums;

/**
 * 审核规则类型（ReviewRule.ruleType，对应 FR-06 规则配置）。
 * <ul>
 *   <li>{@link #KEYWORD}：关键词命中，expression 为逗号分隔的关键词表；</li>
 *   <li>{@link #REGEX}：正则表达式匹配，expression 为正则正文；</li>
 *   <li>{@link #MODEL_THRESHOLD}：模型分阈值规则，由 AI 编排侧拿模型打分与 threshold 比较，
 *       不参与文本匹配，{@code match()} 对其返回空命中。</li>
 * </ul>
 */
public enum RuleType {

    KEYWORD("关键词"),
    REGEX("正则表达式"),
    MODEL_THRESHOLD("模型分阈值");

    private final String label;

    RuleType(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }

    /** 是否参与文本匹配。 */
    public boolean textMatchable() {
        return this == KEYWORD || this == REGEX;
    }
}
