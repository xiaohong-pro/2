package com.campuswall.qa.domain.model;

/**
 * 消息（抽象基类）。
 * 对应类图 图 12：Message «abstract»，属性 msgId / sessionId / role / content，方法 render()。
 * 子类：Question（提问）、Answer（回答）。
 */
public abstract class Message {

    /** 数据项 msg_id String(32)，UUID v4。 */
    private String msgId;
    private String sessionId;
    private MsgRole role;
    /** 数据项 content，提问 ≤500 字，回答 ≤2000 字。 */
    private String content;

    protected Message() {
    }

    protected Message(String msgId, String sessionId, MsgRole role, String content) {
        this.msgId = msgId;
        this.sessionId = sessionId;
        this.role = role;
        this.content = content;
    }

    /** 渲染为 Prompt / SSE 片段所需的文本形态，由子类实现。 */
    public abstract String render();

    public String getMsgId() {
        return msgId;
    }

    public void setMsgId(String msgId) {
        this.msgId = msgId;
    }

    public String getSessionId() {
        return sessionId;
    }

    public void setSessionId(String sessionId) {
        this.sessionId = sessionId;
    }

    public MsgRole getRole() {
        return role;
    }

    public void setRole(MsgRole role) {
        this.role = role;
    }

    public String getContent() {
        return content;
    }

    public void setContent(String content) {
        this.content = content;
    }
}
