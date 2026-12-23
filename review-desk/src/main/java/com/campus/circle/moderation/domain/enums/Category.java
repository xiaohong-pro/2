package com.campus.circle.moderation.domain.enums;

/**
 * 违规标签类别（ViolationLabel.category）。
 * <p>{@code illegal=true} 表示该类别触及法律法规红线（对应需求报告 SR-06 合规处置），
 * 判定违法违规定性时必须给出 {@code lawBasis} 法条依据。</p>
 */
public enum Category {

    PORNOGRAPHY("色情低俗", true),
    VIOLENCE("暴力血腥", true),
    GAMBLING("赌博", true),
    FRAUD("诈骗", true),
    ILLEGAL_GOODS("违禁品交易", true),
    ADVERTISING("广告引流", false),
    ABUSE("辱骂攻击", false),
    OTHER("其他", false);

    private final String label;
    private final boolean illegal;

    Category(String label, boolean illegal) {
        this.label = label;
        this.illegal = illegal;
    }

    public String label() {
        return label;
    }

    public boolean illegal() {
        return illegal;
    }
}
