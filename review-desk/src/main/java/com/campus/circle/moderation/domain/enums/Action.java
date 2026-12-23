package com.campus.circle.moderation.domain.enums;

import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

/**
 * 人工处置动作（对应 review_record.action：1 通过、2 驳回、3 删除、4 禁言建议）。
 * <p>{@link #allowedFor(RiskLevel)} 固化 FR-05"动作与风险等级匹配"默认矩阵，
 * 对应顺序图图 4 中 RuleEngine.validate(action) 的静态部分；规则库动态校验由审核规则承担。</p>
 */
public enum Action {

    PASS("通过", 1),
    REJECT("驳回", 2),
    DELETE("删除", 3),
    BAN("禁言建议", 4);

    private static final Map<RiskLevel, Set<Action>> ALLOWED = new EnumMap<>(RiskLevel.class);

    static {
        ALLOWED.put(RiskLevel.P0, EnumSet.of(DELETE, BAN));
        ALLOWED.put(RiskLevel.P1, EnumSet.of(REJECT, DELETE, BAN));
        ALLOWED.put(RiskLevel.P2, EnumSet.of(PASS, REJECT, DELETE));
        ALLOWED.put(RiskLevel.P3, EnumSet.of(PASS, REJECT));
    }

    private final String label;
    private final int code;

    Action(String label, int code) {
        this.label = label;
        this.code = code;
    }

    public String label() {
        return label;
    }

    /** 与数据库 review_record.action 列一致的编码。 */
    public int code() {
        return code;
    }

    /** 该动作是否允许用于给定的风险等级（P0 不允许"放行"，P3 不允许"删除/封禁"）。 */
    public boolean allowedFor(RiskLevel level) {
        return level != null && ALLOWED.getOrDefault(level, Set.of()).contains(this);
    }

    /** 是否必须填写处置理由（不少于 10 个字）：放行可不填，其余动作必填。 */
    public boolean needsReason() {
        return this != PASS;
    }

    /** 是否为不可逆动作：删除、封禁须二次确认（UR-04）。 */
    public boolean irreversible() {
        return this == DELETE || this == BAN;
    }
}
