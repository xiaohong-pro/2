package com.campuswall.qa.domain.model;

import java.util.List;

/**
 * 审核结果。
 * 对应数据结构 AuditResult：audit_status + risk_label + hit_words + provider + cost_ms；
 * 数据流 F14 审核结果（E4 → P5）。
 */
public class AuditResult {

    private AuditStatus status;
    /** 风险标签，如 POLITICAL / PORN / ABUSE / NONE。 */
    private String riskLabel;
    private List<String> hitWords;
    /** 审核供应商，便于 A/B 与成本核算。 */
    private String provider;
    private Long costMs;

    public AuditResult() {
    }

    public AuditResult(AuditStatus status, String riskLabel, List<String> hitWords) {
        this.status = status;
        this.riskLabel = riskLabel;
        this.hitWords = hitWords;
    }

    /** 便捷判定：是否放行。 */
    public boolean isPassed() {
        return status == AuditStatus.PASS;
    }

    public AuditStatus getStatus() {
        return status;
    }

    public void setStatus(AuditStatus status) {
        this.status = status;
    }

    public String getRiskLabel() {
        return riskLabel;
    }

    public void setRiskLabel(String riskLabel) {
        this.riskLabel = riskLabel;
    }

    public List<String> getHitWords() {
        return hitWords;
    }

    public void setHitWords(List<String> hitWords) {
        this.hitWords = hitWords;
    }

    public String getProvider() {
        return provider;
    }

    public void setProvider(String provider) {
        this.provider = provider;
    }

    public Long getCostMs() {
        return costMs;
    }

    public void setCostMs(Long costMs) {
        this.costMs = costMs;
    }
}
