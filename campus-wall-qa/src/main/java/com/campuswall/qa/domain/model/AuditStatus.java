package com.campuswall.qa.domain.model;

/**
 * 内容审核状态。
 * 对应数据项 audit_status Enum：PASS / REJECT / REVIEW；数据流 F14 审核结果（AuditResult）。
 */
public enum AuditStatus {
    PASS,
    REJECT,
    REVIEW
}
