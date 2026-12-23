package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.enums.AppealStatus;
import com.campus.circle.moderation.domain.enums.TaskStatus;

import java.time.LocalDateTime;

/**
 * 申诉单（AppealOrder）——学生对处置结果的申诉，一次终审、不可再申诉（FR-07）。
 * <p>不变式 INV-3：仅在对应任务存在 RESOLVED 处置记录且距处置 ≤ 7 日时方可创建；
 * 同一帖子同一结论只允许一张申诉单（由数据库唯一索引兜底，重复申诉返回既有受理编号）。</p>
 */
public class AppealOrder {

    /** 受理时限：24 小时未处理自动升级至复核组长。 */
    public static final int ACCEPT_SLA_HOURS = 24;
    /** 申诉时限：距处置 ≤ 7 日。 */
    public static final int APPEAL_WINDOW_DAYS = 7;
    /** 材料补充时限：48 小时内补交，超时自动维持原判。 */
    public static final int SUPPLEMENT_HOURS = 48;

    // 类图字段
    private final Long appealId;
    private final Long postId;
    private final String reason;
    private AppealStatus status;
    private final LocalDateTime submitTime;

    // 实现字段
    private final Long taskId;
    /** 引用原判：原处置记录 ID 与提交人（用于回避规则与改判比对）。 */
    private final Long originalRecordId;
    private final Long originalReviewerId;
    /** 当前复核人（handler）；原审核员须回避。 */
    private Long handlerId;
    private String supplementNote;
    private String lawBasis;

    private AppealOrder(Long appealId, Long postId, Long taskId, Long originalRecordId, Long originalReviewerId,
                        String reason, LocalDateTime submitTime) {
        this.appealId = appealId;
        this.postId = postId;
        this.taskId = taskId;
        this.originalRecordId = originalRecordId;
        this.originalReviewerId = originalReviewerId;
        this.reason = reason;
        this.submitTime = submitTime;
        this.status = AppealStatus.SUBMITTED;
    }

    /**
     * 创建并受理申诉单（守卫 INV-3）。
     *
     * @param appealId        申诉单号
     * @param task            被申诉的任务（必须为 RESOLVED）
     * @param originalRecord  原处置记录（必须已提交且未撤回）
     * @param reason          申诉理由
     * @param now             提交时刻
     * @throws IllegalStateException    任务状态不符、原记录无效或已超过 7 日申诉期
     * @throws IllegalArgumentException 参数缺失或申诉理由为空
     */
    public static AppealOrder create(long appealId, ReviewTask task, ReviewRecord originalRecord,
                                     String reason, LocalDateTime now) {
        if (task == null || originalRecord == null || now == null) {
            throw new IllegalArgumentException("task / originalRecord / now 不能为空");
        }
        if (task.getStatus() != TaskStatus.RESOLVED || !task.getStatus().appealable()) {
            throw new IllegalStateException("仅已处置（RESOLVED）的任务可受理申诉，当前状态：" + task.getStatus());
        }
        if (!originalRecord.isSubmitted() || originalRecord.isRevoked()) {
            throw new IllegalStateException("原处置记录未提交或已撤回，不能作为申诉对象");
        }
        if (!originalRecord.getTaskId().equals(task.getTaskId())) {
            throw new IllegalArgumentException("原处置记录与任务 " + task.getTaskId() + " 不匹配");
        }
        LocalDateTime decidedAt = task.getDecidedAt() != null ? task.getDecidedAt() : originalRecord.getSubmitTime();
        if (decidedAt == null || now.isAfter(decidedAt.plusDays(APPEAL_WINDOW_DAYS))) {
            throw new IllegalStateException("已超过 " + APPEAL_WINDOW_DAYS + " 日申诉期，不予受理（INV-3）");
        }
        String normalized = reason == null ? "" : reason.strip();
        if (normalized.isEmpty()) {
            throw new IllegalArgumentException("申诉理由不能为空");
        }
        return new AppealOrder(appealId, task.getPostId(), task.getTaskId(), originalRecord.getRecordId(),
                originalRecord.getReviewerId(), normalized, now);
    }

    /**
     * 开始复核（派单）：状态置为 REVIEWING，并执行"原审核员回避"校验。
     *
     * @param reviewerId 复核人 ID
     * @throws IllegalArgumentException 复核人即原处置审核员时
     */
    public void startReview(long reviewerId) {
        if (status != AppealStatus.SUBMITTED && status != AppealStatus.SUPPLEMENT_REQUIRED) {
            throw new IllegalStateException("当前申诉单状态不允许开始复核：" + status);
        }
        if (originalReviewerId != null && originalReviewerId == reviewerId) {
            throw new IllegalArgumentException("原审核员回避：复核人不能是原处置审核员 " + reviewerId);
        }
        this.handlerId = reviewerId;
        this.status = AppealStatus.REVIEWING;
    }

    /** 复核人判定材料不足，置为"需补充"（学生 48 小时内补交，超时自动维持原判）。 */
    public void requireSupplement(String note) {
        if (status != AppealStatus.SUBMITTED && status != AppealStatus.REVIEWING) {
            throw new IllegalStateException("当前申诉单状态不能置为需补充：" + status);
        }
        this.supplementNote = note == null ? "" : note.strip();
        this.status = AppealStatus.SUPPLEMENT_REQUIRED;
    }

    /**
     * 写入终审结论（图 5 中 AppealOrder.escalate()：维持原判 / 降级 / 撤销原判 / 改判删除）。
     * <p>改判必须填写违规依据条款；其中"改判删除"还须由前端完成二次确认后提交（异常流程 A5）。</p>
     *
     * @param conclusion 终审结论，必须是终态
     * @param lawBasis   违规依据条款，维持原判时可为空
     */
    public void escalate(AppealStatus conclusion, String lawBasis) {
        if (conclusion == null || !conclusion.finalized()) {
            throw new IllegalArgumentException("终审结论必须是终态：维持原判 / 降级 / 撤销原判 / 改判删除");
        }
        if (status != AppealStatus.REVIEWING) {
            throw new IllegalStateException("仅复核中（REVIEWING）的申诉单可写入终审结论，当前状态：" + status);
        }
        if (conclusion.changed()) {
            String basis = lawBasis == null ? "" : lawBasis.strip();
            if (basis.isEmpty()) {
                throw new IllegalArgumentException("改判必须填写违规依据条款");
            }
            this.lawBasis = basis;
        }
        this.status = conclusion;
    }

    /** 是否超过 24 小时受理时限仍未终结（需自动升级）。 */
    public boolean isOverdue() {
        return isOverdue(LocalDateTime.now());
    }

    public boolean isOverdue(LocalDateTime now) {
        if (status.finalized() || now == null || submitTime == null) {
            return false;
        }
        return !now.isBefore(submitTime.plusHours(ACCEPT_SLA_HOURS));
    }

    /**
     * 仓储重建申诉单（不重放受理、回避与终审守卫）。
     */
    public static AppealOrder restore(Long appealId, Long postId, Long taskId, Long originalRecordId,
                                      Long originalReviewerId, String reason, AppealStatus status,
                                      LocalDateTime submitTime, Long handlerId, String supplementNote,
                                      String lawBasis) {
        if (status == null) {
            throw new IllegalArgumentException("申诉单状态不能为空");
        }
        AppealOrder order = new AppealOrder(appealId, postId, taskId, originalRecordId, originalReviewerId,
                reason, submitTime);
        order.status = status;
        order.handlerId = handlerId;
        order.supplementNote = supplementNote;
        order.lawBasis = lawBasis;
        return order;
    }

    public Long getAppealId() {
        return appealId;
    }

    public Long getPostId() {
        return postId;
    }

    public String getReason() {
        return reason;
    }

    public AppealStatus getStatus() {
        return status;
    }

    public LocalDateTime getSubmitTime() {
        return submitTime;
    }

    public Long getTaskId() {
        return taskId;
    }

    public Long getOriginalRecordId() {
        return originalRecordId;
    }

    public Long getOriginalReviewerId() {
        return originalReviewerId;
    }

    public Long getHandlerId() {
        return handlerId;
    }

    public String getSupplementNote() {
        return supplementNote;
    }

    public String getLawBasis() {
        return lawBasis;
    }
}
