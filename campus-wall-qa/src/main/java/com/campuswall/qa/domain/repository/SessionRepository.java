package com.campuswall.qa.domain.repository;

import com.campuswall.qa.domain.model.Message;
import com.campuswall.qa.domain.model.Session;

import java.util.List;
import java.util.Optional;

/**
 * D1 用户与会话表 的仓储接口（持久化边界）。
 * 对应数据流 F5 会话读写（P1 ↔ D1）、F4 历史消息（P1 → P2）。
 */
public interface SessionRepository {

    Optional<Session> findById(String sessionId);

    Session save(Session session);

    /** 读取最近 limit 条历史消息（P3.2 对话上下文构建，默认最近 5 轮）。 */
    List<Message> loadHistory(String sessionId, int limit);

    /** 刷新最近活跃时间（D1 字段）。 */
    void touch(String sessionId);
}
