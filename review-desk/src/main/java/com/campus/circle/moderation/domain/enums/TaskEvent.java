package com.campus.circle.moderation.domain.enums;

/**
 * 审核任务状态机事件（ReviewTask.transit(event) 的入参，逐条对应图 6 的 15 条迁移）。
 * <p>AI 初审完成的三种结果拆成三个事件，守卫条件由 ReviewTask 依据 AiReviewResult 结果判定，
 * 避免调用方自行判断后传错事件。</p>
 */
public enum TaskEvent {

    /** 投递成功：CREATED → AI_REVIEWING。 */
    DELIVERED("投递成功"),
    /** 初审完成且守卫"P3 且 confidence ≥ 0.90"成立：AI_REVIEWING → RESOLVED（自动放行）。 */
    AI_PASSED("初审完成·自动放行"),
    /** 初审完成且命中 P0/P1 标签：AI_REVIEWING → RESOLVED（自动拦截）。 */
    AI_BLOCKED("初审完成·自动拦截"),
    /** 初审完成但为 P2 / 置信度不足 / 超时 / 异常：AI_REVIEWING → PENDING_MANUAL。 */
    AI_MANUAL("初审完成·转人工"),
    /** 超时未领取（停留 ≥ 4 h）：PENDING_MANUAL → PENDING_MANUAL，升级至复核组长。 */
    ESCALATE("超时未领取·升级"),
    /** 审核员领取：PENDING_MANUAL → IN_REVIEW（须已绑定领取人）。 */
    CLAIM("审核员领取"),
    /** 提交处置：IN_REVIEW → RESOLVED（须存在已提交且未撤回的处置记录）。 */
    SUBMIT_ACTION("提交处置"),
    /** 退回补充：IN_REVIEW → PENDING_MANUAL，解绑领取人。 */
    RETURN("退回补充"),
    /** 学生申诉 / 申诉受理：RESOLVED（含自动拦截）→ APPEALING。 */
    APPEAL("申诉受理"),
    /** 计时到期（24 h 无申诉）：RESOLVED → ARCHIVED。 */
    EXPIRE_ARCHIVE("计时到期·归档"),
    /** 终审完成：APPEALING → FINAL。 */
    FINALIZE("终审完成"),
    /** 到期归档（30 日后）：FINAL → ARCHIVED。 */
    ARCHIVE("终审归档");

    private final String label;

    TaskEvent(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }
}
