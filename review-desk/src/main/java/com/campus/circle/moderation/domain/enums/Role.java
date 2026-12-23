package com.campus.circle.moderation.domain.enums;

import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

/**
 * 审核台角色（初审审核员 / 复核审核员 / 平台管理员）。
 * <p>按最小权限原则划分：初审审核员只领取 P2、P3 队列；复核审核员可处理全部等级
 * 并承担申诉复核；平台管理员只负责规则配置与审计查询，不领取审核任务（职责分离）。</p>
 */
public enum Role {

    REVIEWER("初审审核员"),
    SENIOR_REVIEWER("复核审核员"),
    ADMIN("平台管理员");

    private static final Map<Role, Set<RiskLevel>> QUEUE_SCOPE = new EnumMap<>(Role.class);

    static {
        QUEUE_SCOPE.put(REVIEWER, EnumSet.of(RiskLevel.P2, RiskLevel.P3));
        QUEUE_SCOPE.put(SENIOR_REVIEWER, EnumSet.allOf(RiskLevel.class));
        QUEUE_SCOPE.put(ADMIN, EnumSet.noneOf(RiskLevel.class));
    }

    private final String label;

    Role(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }

    /** 该角色是否有权限领取指定风险等级的任务。 */
    public boolean canHandle(RiskLevel level) {
        return level != null && QUEUE_SCOPE.get(this).contains(level);
    }

    /** 复核角色须对原审核员的处置结论做二次判断（申诉复核按"原审核员回避"派单）。 */
    public boolean isReviewerOfReview() {
        return this == SENIOR_REVIEWER;
    }
}
