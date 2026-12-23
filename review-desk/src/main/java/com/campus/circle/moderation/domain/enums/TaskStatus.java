package com.campus.circle.moderation.domain.enums;

/**
 * 审核任务状态（TaskStatus，8 个取值，不变式 INV-1）。
 * <p>状态图（图 6）中的 PASSED / BLOCKED 是 AI 初审的两类结果态，不进入本枚举：
 * 二者在实现中均落为 {@link #RESOLVED}，并以 ReviewTask 上的 AI 判定结果字段区分
 * "自动放行"与"自动拦截"。这样既保持 INV-1 的 8 值约束，也保留申诉入口
 * （只有 RESOLVED / BLOCKED 可进入 APPEALING，合并后即 RESOLVED 可申诉）。</p>
 */
public enum TaskStatus {

    /** 已创建：任务接入、验签通过且幂等未命中（FR-01）。 */
    CREATED,
    /** AI 初审中：任务已投递至 AI 推理网关并记录模型版本（FR-03）。 */
    AI_REVIEWING,
    /** 待人工复审：P2、置信度不足、推理超时或异常时进入，进入待审队列（FR-04）。 */
    PENDING_MANUAL,
    /** 人工复审中：已被审核员领取并绑定唯一领取人。 */
    IN_REVIEW,
    /** 已处置：人工提交处置或 AI 自动放行 / 自动拦截后的结果态（FR-05）。 */
    RESOLVED,
    /** 申诉复核中：学生在 7 日内申诉或对拦截结果申诉，任务恢复并派单（FR-07）。 */
    APPEALING,
    /** 终审结论：复核人提交结论后不可再申诉。 */
    FINAL,
    /** 已归档：证据转冷存储，任务终态（保留 30 日后由 FINAL 进入）。 */
    ARCHIVED;

    /** 是否为终态（不可再迁移）。 */
    public boolean terminal() {
        return this == ARCHIVED;
    }

    /** 是否允许接受申诉。 */
    public boolean appealable() {
        return this == RESOLVED;
    }
}
