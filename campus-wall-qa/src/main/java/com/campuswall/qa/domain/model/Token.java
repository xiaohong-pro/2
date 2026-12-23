package com.campuswall.qa.domain.model;

import java.time.LocalDateTime;

/**
 * 会话令牌（值对象）。
 * 对应图册：P1 身份与会话管理 → F3 会话上下文 / F5 会话读写（D1）。
 *
 * @param value    令牌串
 * @param userId   所属用户（数据项 user_id）
 * @param expireAt 过期时间，过期即返回「请重新登录」（判定表 C1 = N）
 */
public record Token(String value, String userId, LocalDateTime expireAt) {

    /** 令牌是否仍然有效（判定表条件桩 C1）。 */
    public boolean isValid() {
        return value != null && !value.isBlank() && expireAt != null && expireAt.isAfter(LocalDateTime.now());
    }
}
