package com.campus.circle.moderation.domain.enums;

/**
 * 风险等级 P0~P3（术语见需求分析报告 1.3 节）。
 * <p>P0/P1 为红线内容：AI 初审阶段必须直接拦截，不得进入人工待审队列（不变式 INV-2）。</p>
 */
public enum RiskLevel {

    P0(0, "红线·立即处置"),
    P1(1, "高风险"),
    P2(2, "中风险·需人工复审"),
    P3(3, "低风险");

    private final int priority;
    private final String label;

    RiskLevel(int priority, String label) {
        this.priority = priority;
        this.label = label;
    }

    /** 待审队列排序用：数值越小越优先（PR-04 复合排序的第一关键字）。 */
    public int priority() {
        return priority;
    }

    public String label() {
        return label;
    }

    /** INV-2：P0/P1 必须由 AI 阶段直接拦截，不得进入 PENDING_MANUAL。 */
    public boolean mustBlockByAi() {
        return this == P0 || this == P1;
    }

    /** 是否比 another 更严重；another 为 null 时返回 false。 */
    public boolean moreSevereThan(RiskLevel another) {
        return another != null && this.priority < another.priority;
    }

    /** 取两者中更严重的等级；null 视为"无约束"。 */
    public static RiskLevel mostSevere(RiskLevel a, RiskLevel b) {
        if (a == null) {
            return b;
        }
        if (b == null) {
            return a;
        }
        return a.priority <= b.priority ? a : b;
    }
}
