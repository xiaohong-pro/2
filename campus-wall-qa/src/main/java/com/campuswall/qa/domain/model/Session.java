package com.campuswall.qa.domain.model;

import com.campuswall.qa.application.AnswerTask;
import com.campuswall.qa.application.AnswerTaskFactory;

import java.util.ArrayList;
import java.util.List;

/**
 * 会话（聚合根）。
 * 对应类图 图 12：Session 1 —— * Message（组合）；User 1 —— * Session。
 * 对应加工 P1 身份与会话管理、数据存储 D1 用户与会话表。
 */
public class Session {

    /** 数据项 session_id String(32)，UUID v4。 */
    private String sessionId;
    private String userId;
    private SessionState state;

    /** 组合关系：Session 拥有 Message（图 12 的实心菱形）。 */
    private final List<Message> messages = new ArrayList<>();

    /** 类图中 Session → AnswerTask 的关联，用工厂注入解耦，避免领域层直接 new 应用层对象。 */
    private transient AnswerTaskFactory taskFactory;

    public Session() {
    }

    public Session(String sessionId, String userId, SessionState state) {
        this.sessionId = sessionId;
        this.userId = userId;
        this.state = state;
    }

    /**
     * 发起一次提问，产出问答任务。
     * 对应用例 UC-01 发起提问、加工 P3 智能问答处理。
     *
     * @param text 用户原始问题（question_text，1~500 字）
     * @return 未执行的 AnswerTask，由应用层驱动 run()
     */
    public AnswerTask ask(String text) {
        // TODO 若 taskFactory 为空应抛出配置异常；骨架阶段直接返回任务对象
        return taskFactory == null ? new AnswerTask(sessionId, text) : taskFactory.create(this, text);
    }

    /** 关闭会话（P1 会话状态流转 ACTIVE → CLOSED）。 */
    public void close() {
        this.state = SessionState.CLOSED;
    }

    public void addMessage(Message message) {
        messages.add(message);
    }

    public String getSessionId() {
        return sessionId;
    }

    public void setSessionId(String sessionId) {
        this.sessionId = sessionId;
    }

    public String getUserId() {
        return userId;
    }

    public void setUserId(String userId) {
        this.userId = userId;
    }

    public SessionState getState() {
        return state;
    }

    public void setState(SessionState state) {
        this.state = state;
    }

    public List<Message> getMessages() {
        return messages;
    }

    public void setTaskFactory(AnswerTaskFactory taskFactory) {
        this.taskFactory = taskFactory;
    }
}
