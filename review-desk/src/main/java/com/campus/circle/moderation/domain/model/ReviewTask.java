package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.enums.RiskLevel;
import com.campus.circle.moderation.domain.enums.TaskEvent;
import com.campus.circle.moderation.domain.enums.TaskStatus;
import com.campus.circle.moderation.domain.enums.Verdict;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * 审核任务（ReviewTask）——聚合根，承载状态机与风险等级（图 2 的核心类、图 6 的状态机主体）。
 *
 * <p>组合关系（实心菱形）：1 个任务组合 1 份初审结果、0..* 条处置记录、0..1 份证据快照，
 * 整体销毁时部分一并销毁。任务由 Post 派生（Post 1 — 0..* ReviewTask）。</p>
 *
 * <p>状态机不变式：</p>
 * <ul>
 *   <li>INV-1：status 任一时刻只取 {@link TaskStatus} 的 8 个值之一；</li>
 *   <li>INV-2：riskLevel 为 P0/P1 的任务不得进入 PENDING_MANUAL，必须在 AI 阶段直接拦截；</li>
 *   <li>状态图中的 PASSED / BLOCKED 并入 RESOLVED，由 {@link #getAiVerdict()} 区分自动放行与自动拦截。</li>
 * </ul>
 */
public class ReviewTask {

    /** 超时未领取升级阈值：在 PENDING_MANUAL 停留 ≥ 4 小时升级至复核组长（PR-04）。 */
    public static final int ESCALATE_AFTER_HOURS = 4;
    /** 申诉窗口：距处置 ≤ 7 日（FR-07 / INV-3）。 */
    public static final int APPEAL_WINDOW_DAYS = 7;
    /** 无申诉自动归档时限：24 小时（状态图 RESOLVED → ARCHIVED）。 */
    public static final int AUTO_ARCHIVE_HOURS = 24;
    /** 终审后归档时限：30 日（状态图 FINAL → ARCHIVED）。 */
    public static final int FINAL_ARCHIVE_DAYS = 30;

    // ------------------------------ 类图字段 ------------------------------
    private final Long taskId;
    private final Long postId;
    /** 幂等键 (post_id, content_version) 中的内容版本号（FR-01）。 */
    private final int contentVersion;
    private RiskLevel riskLevel;
    private TaskStatus status;
    /** SLA 截止时刻，由接入时按风险等级计算。 */
    private LocalDateTime deadline;

    // --------------------------- 实现字段（表列/工作变量） ---------------------------
    private Long assigneeId;
    /** 转人工原因：P2 / 置信度不足 / 推理超时 / 异常。 */
    private String fallbackReason;
    private final LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    /** 进入 PENDING_MANUAL 的时刻，用于 4 小时升级计时。 */
    private LocalDateTime pendingSince;
    /** 进入 RESOLVED 的时刻，用于 7 日申诉窗与 24 小时归档计时。 */
    private LocalDateTime decidedAt;
    /** 进入 FINAL 的时刻，用于 30 日归档计时。 */
    private LocalDateTime finalizedAt;
    /** 是否已因超时未领取升级至复核组长。 */
    private boolean escalated;
    /** AI 阶段自动判定结果：PASS=自动放行、BLOCK=自动拦截、null=未经 AI 自动判定。 */
    private Verdict aiVerdict;

    // ------------------------------ 组合关系 ------------------------------
    /** 1 — 1：初审结果。 */
    private AiReviewResult aiResult;
    /** 1 — 0..*：处置记录（含被撤回的记录，保留留痕）。 */
    private final List<ReviewRecord> records = new ArrayList<>();
    /** 1 — 0..1：证据快照，一经写入不允许覆盖。 */
    private EvidenceSnapshot snapshot;

    /**
     * 新建任务，初始状态 CREATED（图 6：任务接入 → CREATED）。
     *
     * @param taskId         任务 ID（接入时生成）
     * @param postId         来源帖子 ID
     * @param contentVersion 内容版本号（幂等键组成部分）
     * @param createdAt      接入时刻
     */
    public ReviewTask(Long taskId, Long postId, int contentVersion, LocalDateTime createdAt) {
        if (taskId == null || postId == null) {
            throw new IllegalArgumentException("taskId / postId 不能为空");
        }
        if (createdAt == null) {
            throw new IllegalArgumentException("createdAt 不能为空");
        }
        this.taskId = taskId;
        this.postId = postId;
        this.contentVersion = contentVersion;
        this.createdAt = createdAt;
        this.updatedAt = createdAt;
        this.status = TaskStatus.CREATED;
    }

    // ------------------------------ 业务方法 ------------------------------

    /**
     * 风险定级（FR-03）：首次调用时按初审结果推导风险等级并固化，之后重复调用返回同一结果。
     * <ul>
     *   <li>无初审结果（接入时以举报数等先验定级）→ 保守按 P2 转人工；</li>
     *   <li>命中 P0/P1 标签 → 取最高标签等级；</li>
     *   <li>可自动放行（P3 且高置信）→ P3；其余 → P2。</li>
     * </ul>
     */
    public RiskLevel grade() {
        if (riskLevel == null) {
            riskLevel = deriveRiskLevel();
        }
        return riskLevel;
    }

    private RiskLevel deriveRiskLevel() {
        if (aiResult == null) {
            return RiskLevel.P2;
        }
        RiskLevel peak = aiResult.peakLabelLevel();
        if (peak.mustBlockByAi()) {
            return peak;
        }
        return aiResult.autoVerdict() == Verdict.PASS ? RiskLevel.P3 : RiskLevel.P2;
    }

    /** 为任务设定 SLA 截止时刻（接入时按风险等级计算）。 */
    public void scheduleDeadline(LocalDateTime deadline) {
        if (deadline == null || deadline.isBefore(createdAt)) {
            throw new IllegalArgumentException("deadline 不能为空且不得早于 createdAt");
        }
        this.deadline = deadline;
        this.updatedAt = LocalDateTime.now();
    }

    /**
     * 绑定领取人（图 6 中"领取"迁移的"置领取人"动作）。不改变任务状态，
     * 状态推进由随后的 {@code transit(TaskEvent.CLAIM)} 完成。
     *
     * @throws IllegalStateException 任务不在待领取态、已被领取或审核员无权限时
     */
    public void assignReviewer(Reviewer reviewer) {
        if (reviewer == null) {
            throw new IllegalArgumentException("审核员不能为空");
        }
        if (status != TaskStatus.PENDING_MANUAL) {
            throw new IllegalStateException("仅待人工复审（PENDING_MANUAL）的任务可领取，当前状态：" + status);
        }
        if (assigneeId != null) {
            throw new IllegalStateException("任务 " + taskId + " 已被审核员 " + assigneeId + " 领取");
        }
        if (!reviewer.canHandle(this)) {
            throw new IllegalStateException("审核员 " + reviewer.getReviewerId() + " 无权限领取任务 " + taskId);
        }
        this.assigneeId = reviewer.getReviewerId();
        this.updatedAt = LocalDateTime.now();
    }

    /**
     * 状态迁移（以当前时刻作为迁移时刻），语义同 {@link #transit(TaskEvent, LocalDateTime)}。
     *
     * @return 迁移成功返回 true；事件在当前状态下不合法或守卫不成立返回 false（任务状态不变）
     */
    public boolean transit(TaskEvent event) {
        return transit(event, LocalDateTime.now());
    }

    /**
     * 状态迁移，逐条实现图 6 的 15 条迁移及其守卫条件与动作。
     *
     * @param event 迁移事件
     * @param now   迁移时刻（由调用方传入，便于测试与回放）
     * @return 迁移成功返回 true；否则返回 false 且不修改任何字段
     */
    public boolean transit(TaskEvent event, LocalDateTime now) {
        if (event == null || now == null) {
            return false;
        }
        return switch (status) {
            case CREATED -> event == TaskEvent.DELIVERED && moveTo(TaskStatus.AI_REVIEWING, now);
            case AI_REVIEWING -> transitFromAiReviewing(event, now);
            case PENDING_MANUAL -> transitFromPendingManual(event, now);
            case IN_REVIEW -> transitFromInReview(event, now);
            case RESOLVED -> transitFromResolved(event, now);
            case APPEALING -> event == TaskEvent.FINALIZE && moveToFinal(now);
            case FINAL -> event == TaskEvent.ARCHIVE && finalizedAt != null
                    && !now.isBefore(finalizedAt.plusDays(FINAL_ARCHIVE_DAYS))
                    && moveTo(TaskStatus.ARCHIVED, now);
            case ARCHIVED -> false;
        };
    }

    /** AI_REVIEWING 的三条出边：守卫条件由初审结果判定（P0/P1 拦截、P3 高置信放行、其余转人工）。 */
    private boolean transitFromAiReviewing(TaskEvent event, LocalDateTime now) {
        Verdict verdict = aiResult == null ? null : aiResult.autoVerdict();
        switch (event) {
            case AI_PASSED -> {
                if (verdict != Verdict.PASS) {
                    return false;
                }
                this.aiVerdict = Verdict.PASS;
                return moveTo(TaskStatus.RESOLVED, now);
            }
            case AI_BLOCKED -> {
                if (verdict != Verdict.BLOCK) {
                    return false;
                }
                this.aiVerdict = Verdict.BLOCK;
                return moveTo(TaskStatus.RESOLVED, now);
            }
            case AI_MANUAL -> {
                // INV-2：P0/P1 不得进入待审队列
                if (grade().mustBlockByAi()) {
                    return false;
                }
                boolean timedOutOrError = aiResult == null && fallbackReason != null && !fallbackReason.isBlank();
                if (!timedOutOrError && verdict != Verdict.MANUAL) {
                    return false;
                }
                return moveTo(TaskStatus.PENDING_MANUAL, now);
            }
            default -> {
                return false;
            }
        }
    }

    /** PENDING_MANUAL 的自环（4 小时未领取升级）与领取（CLAIM 须已绑定领取人）。 */
    private boolean transitFromPendingManual(TaskEvent event, LocalDateTime now) {
        if (event == TaskEvent.ESCALATE) {
            if (escalated || pendingSince == null || now.isBefore(pendingSince.plusHours(ESCALATE_AFTER_HOURS))) {
                return false;
            }
            this.escalated = true;
            this.updatedAt = now;
            return true;
        }
        if (event == TaskEvent.CLAIM) {
            if (assigneeId == null) {
                return false;
            }
            return moveTo(TaskStatus.IN_REVIEW, now);
        }
        return false;
    }

    /** IN_REVIEW：提交处置（须有本人已提交且未撤回的处置记录）或退回补充（解绑领取人）。 */
    private boolean transitFromInReview(TaskEvent event, LocalDateTime now) {
        if (event == TaskEvent.SUBMIT_ACTION) {
            if (records.isEmpty()) {
                return false;
            }
            ReviewRecord last = records.get(records.size() - 1);
            if (!last.isSubmitted() || last.isRevoked()) {
                return false;
            }
            if (assigneeId != null && !assigneeId.equals(last.getReviewerId())) {
                return false;
            }
            if (!last.getAction().allowedFor(grade())) {
                return false;
            }
            return moveTo(TaskStatus.RESOLVED, now);
        }
        if (event == TaskEvent.RETURN) {
            this.assigneeId = null;
            return moveTo(TaskStatus.PENDING_MANUAL, now);
        }
        return false;
    }

    /** RESOLVED：7 日内申诉进入 APPEALING；24 小时无申诉归档。 */
    private boolean transitFromResolved(TaskEvent event, LocalDateTime now) {
        if (decidedAt == null) {
            return false;
        }
        if (event == TaskEvent.APPEAL) {
            if (now.isAfter(decidedAt.plusDays(APPEAL_WINDOW_DAYS))) {
                return false;
            }
            return moveTo(TaskStatus.APPEALING, now);
        }
        if (event == TaskEvent.EXPIRE_ARCHIVE) {
            if (now.isBefore(decidedAt.plusHours(AUTO_ARCHIVE_HOURS))) {
                return false;
            }
            return moveTo(TaskStatus.ARCHIVED, now);
        }
        return false;
    }

    private boolean moveTo(TaskStatus target, LocalDateTime now) {
        this.status = target;
        this.updatedAt = now;
        if (target == TaskStatus.PENDING_MANUAL) {
            this.pendingSince = now;
        } else if (target == TaskStatus.RESOLVED) {
            this.decidedAt = now;
        }
        return true;
    }

    private boolean moveToFinal(LocalDateTime now) {
        this.status = TaskStatus.FINAL;
        this.finalizedAt = now;
        this.updatedAt = now;
        return true;
    }

    // ------------------------------ 仓储重建与业务回退 ------------------------------

    /**
     * 任务聚合的持久化快照字段（持久化层还原 review_task 行时使用）。
     */
    public record State(Long taskId, Long postId, int contentVersion, RiskLevel riskLevel, TaskStatus status,
                        LocalDateTime deadline, Long assigneeId, String fallbackReason, LocalDateTime createdAt,
                        LocalDateTime updatedAt, LocalDateTime pendingSince, LocalDateTime decidedAt,
                        LocalDateTime finalizedAt, boolean escalated, Verdict aiVerdict) {
    }

    /**
     * 从持久化数据重建任务聚合（仓储专用，不经过 transit 守卫）。
     * <p>业务代码不得调用本方法；所有业务变更仍须经 {@link #transit(TaskEvent, LocalDateTime)} 等业务方法完成。
     * 直接放宽字段只发生在"把数据库里已有的合法状态读回内存"这一刻。</p>
     */
    public static ReviewTask restore(State state, AiReviewResult aiResult, List<ReviewRecord> records,
                                     EvidenceSnapshot snapshot) {
        if (state == null || state.taskId() == null || state.postId() == null || state.status() == null
                || state.createdAt() == null) {
            throw new IllegalArgumentException("重建审核任务缺少必要字段");
        }
        ReviewTask task = new ReviewTask(state.taskId(), state.postId(), state.contentVersion(), state.createdAt());
        task.riskLevel = state.riskLevel();
        task.status = state.status();
        task.deadline = state.deadline();
        task.assigneeId = state.assigneeId();
        task.fallbackReason = state.fallbackReason();
        task.updatedAt = state.updatedAt() == null ? state.createdAt() : state.updatedAt();
        task.pendingSince = state.pendingSince();
        task.decidedAt = state.decidedAt();
        task.finalizedAt = state.finalizedAt();
        task.escalated = state.escalated();
        task.aiVerdict = state.aiVerdict();
        task.aiResult = aiResult;
        if (records != null) {
            task.records.addAll(records);
        }
        task.snapshot = snapshot;
        return task;
    }

    /**
     * 批次撤销后的回退（UR-04：批量处置可按批次撤销，误提交 5 分钟内可撤回）。
     * <p>仅当任务处于 RESOLVED 且最后一条处置记录已撤回时，回到 PENDING_MANUAL 等待重新处置；
     * 已撤回记录与审计留痕全部保留。这是图 6 状态机之外、由 UR-04 补充的一条回边，
     * 建模差异已在 README「与设计文档/模型的已知差异」中登记。</p>
     *
     * @param now 回退时刻
     * @return 回退成功返回 true；状态不符或最后一条记录未撤回返回 false
     */
    public boolean reopenAfterRevoke(LocalDateTime now) {
        if (now == null || status != TaskStatus.RESOLVED || records.isEmpty()) {
            return false;
        }
        ReviewRecord last = records.get(records.size() - 1);
        if (!last.isRevoked()) {
            return false;
        }
        this.status = TaskStatus.PENDING_MANUAL;
        this.assigneeId = null;
        this.pendingSince = now;
        this.decidedAt = null;
        this.finalizedAt = null;
        this.escalated = false;
        this.updatedAt = now;
        return true;
    }

    // ------------------------------ 组合对象管理 ------------------------------

    /** 绑定初审结果（1 — 1）：仅在 CREATED / AI_REVIEWING 阶段允许绑定一次。 */
    public void attachAiResult(AiReviewResult result) {
        if (result == null || !result.getTaskId().equals(taskId)) {
            throw new IllegalArgumentException("初审结果为空或不属于任务 " + taskId);
        }
        if (status != TaskStatus.CREATED && status != TaskStatus.AI_REVIEWING) {
            throw new IllegalStateException("当前状态 " + status + " 不允许绑定初审结果");
        }
        if (aiResult != null) {
            throw new IllegalStateException("任务 " + taskId + " 已绑定初审结果");
        }
        this.aiResult = result;
        this.updatedAt = LocalDateTime.now();
    }

    /** 追加处置记录：仅 IN_REVIEW 阶段、且只能由当前领取人提交。 */
    public void addRecord(ReviewRecord record) {
        if (record == null || !record.getTaskId().equals(taskId)) {
            throw new IllegalArgumentException("处置记录为空或不属于任务 " + taskId);
        }
        if (status != TaskStatus.IN_REVIEW) {
            throw new IllegalStateException("仅人工复审中（IN_REVIEW）的任务可追加处置记录，当前状态：" + status);
        }
        if (assigneeId == null || !assigneeId.equals(record.getReviewerId())) {
            throw new IllegalStateException("只有当前领取人才能提交处置记录");
        }
        records.add(record);
        this.updatedAt = LocalDateTime.now();
    }

    /** 绑定证据快照（1 — 0..1）：只允许绑定一次，不允许覆盖已有快照。 */
    public void attachSnapshot(EvidenceSnapshot snapshot) {
        if (snapshot == null || !snapshot.getTaskId().equals(taskId)) {
            throw new IllegalArgumentException("证据快照为空或不属于任务 " + taskId);
        }
        if (this.snapshot != null) {
            throw new IllegalStateException("任务 " + taskId + " 已有证据快照，不允许覆盖");
        }
        this.snapshot = snapshot;
        this.updatedAt = LocalDateTime.now();
    }

    /** 是否处于可被领取的状态（PENDING_MANUAL 且尚未绑定领取人）。 */
    public boolean isClaimable() {
        return status == TaskStatus.PENDING_MANUAL && assigneeId == null;
    }

    /** 是否已因超时未领取而升级。 */
    public boolean isEscalated() {
        return escalated;
    }

    // ------------------------------ 查询方法 ------------------------------

    public Long getTaskId() {
        return taskId;
    }

    public Long getPostId() {
        return postId;
    }

    public int getContentVersion() {
        return contentVersion;
    }

    public RiskLevel getRiskLevel() {
        return riskLevel;
    }

    public TaskStatus getStatus() {
        return status;
    }

    public LocalDateTime getDeadline() {
        return deadline;
    }

    public Long getAssigneeId() {
        return assigneeId;
    }

    public String getFallbackReason() {
        return fallbackReason;
    }

    public void setFallbackReason(String fallbackReason) {
        this.fallbackReason = fallbackReason;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public LocalDateTime getPendingSince() {
        return pendingSince;
    }

    public LocalDateTime getDecidedAt() {
        return decidedAt;
    }

    public LocalDateTime getFinalizedAt() {
        return finalizedAt;
    }

    /** AI 阶段自动判定结果；未经 AI 自动判定（转人工或人工处置）时为 null。 */
    public Verdict getAiVerdict() {
        return aiVerdict;
    }

    public AiReviewResult getAiResult() {
        return aiResult;
    }

    /** 处置记录只读视图。 */
    public List<ReviewRecord> getRecords() {
        return Collections.unmodifiableList(records);
    }

    public EvidenceSnapshot getSnapshot() {
        return snapshot;
    }
}
