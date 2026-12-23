package com.campus.circle.moderation.domain.enums;

/**
 * 申诉单状态（AppealOrder.status）。
 * <p>一次终审：待受理 → 复核中 → 维持原判 / 降级 / 撤销 / 改判删除（后四者为终态，不可再申诉）。
 * 复核人认为材料不足时可置为"需补充"，学生 48 小时内补交，超时自动维持原判（异常流程 A4）。</p>
 */
public enum AppealStatus {

    SUBMITTED("待受理", false),
    SUPPLEMENT_REQUIRED("需补充材料", false),
    REVIEWING("复核中", false),
    UPHELD("维持原判", true),
    DOWNGRADED("降级", true),
    REVOKED("撤销原判", true),
    UPGRADED_DELETE("改判删除", true);

    private final String label;
    private final boolean finalized;

    AppealStatus(String label, boolean finalized) {
        this.label = label;
        this.finalized = finalized;
    }

    public String label() {
        return label;
    }

    /** 是否已终结（终审结论已写入）。 */
    public boolean finalized() {
        return finalized;
    }

    /** 是否属于改判（改变原处置）：需填写违规依据条款；其中改判删除还须二次确认（A5）。 */
    public boolean changed() {
        return this == DOWNGRADED || this == REVOKED || this == UPGRADED_DELETE;
    }
}
