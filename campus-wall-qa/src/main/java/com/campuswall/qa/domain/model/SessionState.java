package com.campuswall.qa.domain.model;

/**
 * 会话状态。
 * 对应图册：D1 用户与会话表（会话状态字段）。
 */
public enum SessionState {
    /** 进行中，可继续多轮追问（UC-02）。 */
    ACTIVE,
    /** 已关闭。 */
    CLOSED,
    /** 已过期（令牌失效，判定表 R1）。 */
    EXPIRED
}
