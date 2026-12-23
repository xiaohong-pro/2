package com.campuswall.qa.domain.model;

/**
 * 问答任务状态。
 * 对应图 9 问答请求（AnswerTask）状态图：正常链路 5 态 + 4 条异常链路。
 */
public enum TaskState {
    /** 已创建。 */
    CREATED,
    /** 校验中（令牌 / 限流 / 参数）。 */
    VALIDATING,
    /** 已拒绝：令牌无效或限流（R1）。 */
    REJECTED,
    /** 检索中：混合检索 + 重排。 */
    RETRIEVING,
    /** 兜底中：候选不足或最高分 < 0.35（R4）。 */
    FALLBACK,
    /** 生成中：调用大模型 SSE。 */
    GENERATING,
    /** 已失败：模型异常，可重试。 */
    FAILED,
    /** 审核中：调用内容审核服务。 */
    AUDITING,
    /** 已拦截：审核不通过，替换为安全话术。 */
    BLOCKED,
    /** 输出中：流式推送回答与引用。 */
    STREAMING,
    /** 已完成。 */
    COMPLETED
}
