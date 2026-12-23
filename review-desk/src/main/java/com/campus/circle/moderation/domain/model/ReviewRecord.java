package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.enums.Action;
import com.campus.circle.moderation.domain.enums.RiskLevel;

import java.time.LocalDateTime;

/**
 * 处置记录（ReviewRecord）——一次人工处置的留痕，回答"谁在何时对哪条任务做了什么处置、理由是什么"。
 * <p>多重度：ReviewTask 1 — 0..* ReviewRecord（组合）；每条记录由 1 名 Reviewer 提交；
 * 进入 RESOLVED 后生成 0..1 份 EvidenceSnapshot。</p>
 */
public class ReviewRecord {

    /** 处置理由最少字数（FR-05 / 校验规则：理由不少于 10 字）。 */
    public static final int MIN_REASON_LENGTH = 10;
    /** 误提交可撤回时限：提交后 5 分钟内（UR-04 用户差错防止）。 */
    public static final int REVOKE_WINDOW_MINUTES = 5;

    private final Long recordId;
    private final Long taskId;
    private final Long reviewerId;
    private final Action action;
    /** 处置理由：放行可为空，其余动作提交时必填且不少于 10 个字。 */
    private String reason;
    private LocalDateTime submitTime;
    private boolean submitted;
    private boolean revoked;

    public ReviewRecord(Long recordId, Long taskId, Long reviewerId, Action action, String reason) {
        if (recordId == null || taskId == null || reviewerId == null || action == null) {
            throw new IllegalArgumentException("recordId / taskId / reviewerId / action 不能为空");
        }
        this.recordId = recordId;
        this.taskId = taskId;
        this.reviewerId = reviewerId;
        this.action = action;
        this.reason = reason == null ? "" : reason.strip();
    }

    /**
     * 仓储重建处置记录（不重放提交守卫）。
     */
    public static ReviewRecord restore(Long recordId, Long taskId, Long reviewerId, Action action, String reason,
                                       LocalDateTime submitTime, boolean submitted, boolean revoked) {
        ReviewRecord record = new ReviewRecord(recordId, taskId, reviewerId, action, reason);
        record.submitTime = submitTime;
        record.submitted = submitted;
        record.revoked = revoked;
        return record;
    }

    public Long getRecordId() {
        return recordId;
    }

    public Long getTaskId() {
        return taskId;
    }

    public Long getReviewerId() {
        return reviewerId;
    }

    public Action getAction() {
        return action;
    }

    public String getReason() {
        return reason;
    }

    public LocalDateTime getSubmitTime() {
        return submitTime;
    }

    public boolean isSubmitted() {
        return submitted;
    }

    public boolean isRevoked() {
        return revoked;
    }

    /**
     * 提交处置记录（不改任务风险等级匹配，由服务层另行调用 {@link #submit(RiskLevel, LocalDateTime)}）。
     */
    public void submit() {
        submit(null, LocalDateTime.now());
    }

    /**
     * 提交处置记录：校验动作与风险等级匹配（{@code taskRiskLevel} 非空时）以及理由字数，
     * 通过后写入提交时刻并置为已提交。
     *
     * @param taskRiskLevel 任务当前风险等级；为 null 表示跳过等级匹配校验
     * @param now           提交时刻
     */
    public void submit(RiskLevel taskRiskLevel, LocalDateTime now) {
        if (submitted) {
            throw new IllegalStateException("处置记录 " + recordId + " 已提交，不能重复提交");
        }
        if (now == null) {
            throw new IllegalArgumentException("提交时刻不能为空");
        }
        if (taskRiskLevel != null && !action.allowedFor(taskRiskLevel)) {
            throw new IllegalArgumentException("动作「" + action.label() + "」与风险等级 " + taskRiskLevel + " 不匹配");
        }
        String normalized = reason == null ? "" : reason.strip();
        int length = normalized.codePointCount(0, normalized.length());
        if (action.needsReason() && length < MIN_REASON_LENGTH) {
            throw new IllegalArgumentException("处置理由不少于 " + MIN_REASON_LENGTH + " 个字（当前 " + length + " 字）");
        }
        this.reason = normalized;
        this.submitTime = now;
        this.submitted = true;
    }

    /**
     * 撤回误提交（UR-04）：仅"已提交、未撤回且在 5 分钟内"的记录可撤回。
     *
     * @return 撤回成功返回 true；超时或状态不符返回 false
     */
    public boolean revoke() {
        return revoke(LocalDateTime.now());
    }

    public boolean revoke(LocalDateTime now) {
        if (!submitted || revoked || submitTime == null || now == null) {
            return false;
        }
        if (now.isAfter(submitTime.plusMinutes(REVOKE_WINDOW_MINUTES))) {
            return false;
        }
        this.revoked = true;
        return true;
    }
}
