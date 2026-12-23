package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.enums.RiskLevel;
import com.campus.circle.moderation.domain.enums.Role;
import com.campus.circle.moderation.domain.enums.TaskEvent;

/**
 * 审核员（Reviewer）——审核主体，承载角色权限、在线状态与当前负载。
 * <p>多重度：Reviewer 1 — 0..* ReviewRecord（提交关系）。1 名审核员同一时刻只处理
 * 队列范围内、负载未满的任务；领取即绑定为任务唯一领取人（Redis 分布式锁 + 版本号）。</p>
 */
public class Reviewer {

    /** 单人同时在办任务上限，超过后不再领取新任务，避免队列被少数人锁死。 */
    public static final int MAX_CONCURRENT_WORKLOAD = 50;

    private final Long reviewerId;
    private final String name;
    private final Role role;
    /** 当前在办（IN_REVIEW）任务数。 */
    private int workload;
    private boolean online;

    public Reviewer(Long reviewerId, String name, Role role, boolean online) {
        if (reviewerId == null || name == null || role == null) {
            throw new IllegalArgumentException("reviewerId / name / role 不能为空");
        }
        this.reviewerId = reviewerId;
        this.name = name;
        this.role = role;
        this.online = online;
    }

    /**
     * 仓储重建审核员（含当前在办负载）。
     */
    public static Reviewer restore(Long reviewerId, String name, Role role, boolean online, int workload) {
        Reviewer reviewer = new Reviewer(reviewerId, name, role, online);
        reviewer.workload = Math.max(0, workload);
        return reviewer;
    }

    public Long getReviewerId() {
        return reviewerId;
    }

    public String getName() {
        return name;
    }

    public Role getRole() {
        return role;
    }

    public int getWorkload() {
        return workload;
    }

    public boolean isOnline() {
        return online;
    }

    public void setOnline(boolean online) {
        this.online = online;
    }

    /**
     * 是否有资格领取该任务（图 6 守卫"有权限且未被领取"）：
     * 在线、负载未满、任务处于待领取态，且角色队列范围覆盖任务风险等级。
     */
    public boolean canHandle(ReviewTask task) {
        if (task == null || !online || workload >= MAX_CONCURRENT_WORKLOAD || !task.isClaimable()) {
            return false;
        }
        RiskLevel level = task.getRiskLevel() != null ? task.getRiskLevel() : task.grade();
        return role.canHandle(level);
    }

    /**
     * 领取任务：绑定领取人并推进任务状态 PENDING_MANUAL → IN_REVIEW，成功后负载加一。
     *
     * @return 已领取的任务
     * @throws IllegalStateException 当前不具备领取资格时
     */
    public ReviewTask pick(ReviewTask task) {
        if (!canHandle(task)) {
            throw new IllegalStateException("审核员 " + reviewerId + " 当前不能领取任务 "
                    + (task == null ? "null" : task.getTaskId()));
        }
        task.assignReviewer(this);
        if (!task.transit(TaskEvent.CLAIM)) {
            throw new IllegalStateException("任务 " + task.getTaskId() + " 领取失败");
        }
        workload++;
        return task;
    }

    /** 退回补充、处置完成或撤回后释放负载（由服务层在对应事务内调用）。 */
    public void release(ReviewTask task) {
        if (workload > 0) {
            workload--;
        }
    }
}
