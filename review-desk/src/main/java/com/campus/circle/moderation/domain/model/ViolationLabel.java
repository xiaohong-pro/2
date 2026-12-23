package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.enums.Category;
import com.campus.circle.moderation.domain.enums.RiskLevel;

/**
 * 违规标签（ViolationLabel）——规则库与模型标签体系中的最小判定单元。
 * <p>被 AiReviewResult 以 1..* 多重度引用，用于说明"依据哪条标签判违规"。</p>
 */
public class ViolationLabel {

    private final Long labelId;
    private final String name;
    private final Category category;
    /** 标签对应的严重级别，取 "P0"~"P3" 的字符串形式。 */
    private final String severity;
    /** 法条依据：判定为违法违规（{@link #isIllegal()} 为 true）时必填（SR-06）。 */
    private final String lawBasis;

    public ViolationLabel(Long labelId, String name, Category category, String severity, String lawBasis) {
        if (labelId == null || name == null || category == null) {
            throw new IllegalArgumentException("labelId / name / category 不能为空");
        }
        this.labelId = labelId;
        this.name = name;
        this.category = category;
        this.severity = severity == null ? RiskLevel.P2.name() : severity.trim();
        this.lawBasis = lawBasis == null ? "" : lawBasis.trim();
    }

    public Long getLabelId() {
        return labelId;
    }

    public String getName() {
        return name;
    }

    public Category getCategory() {
        return category;
    }

    public String getSeverity() {
        return severity;
    }

    public String getLawBasis() {
        return lawBasis;
    }

    /** 将字符串型 severity 解析为等级枚举；空值或非法值按 P2 保守处理（转人工）。 */
    public RiskLevel severityLevel() {
        if (severity == null || severity.isBlank()) {
            return RiskLevel.P2;
        }
        try {
            return RiskLevel.valueOf(severity.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            return RiskLevel.P2;
        }
    }

    /** 是否触及法律法规红线；为 true 时 lawBasis 不应为空。 */
    public boolean isIllegal() {
        return category.illegal();
    }
}
