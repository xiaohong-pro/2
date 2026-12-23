package com.campuswall.qa.domain.model;

import java.util.ArrayList;
import java.util.List;

/**
 * 回答消息。
 * 对应类图 图 12：Answer 继承 Message，属性 confidence / isFallback / latencyMs，方法 citations()；
 * 组合关系 Answer 1 —— * Citation；关联 Answer * —— 1 Feedback。
 * 对应数据流 F7 回答草稿 + 引用、F15 回答与消息落库（D2）。
 */
public class Answer extends Message {

    /** 回答置信度（confidence 0.0~1.0）。 */
    private Float confidence;
    /** 是否兜底回答（R4 知识不足）。 */
    private Boolean isFallback;
    /** 端到端时延（latency_ms，BR-03 P95 ≤ 4s）。 */
    private Integer latencyMs;
    /** 内容审核结论（P5 审核 / P3.1 问题级初筛），默认 PASS。 */
    private AuditStatus auditStatus = AuditStatus.PASS;

    /** 组合关系：回答拥有引用条目。 */
    private final List<Citation> citations = new ArrayList<>();

    public Answer() {
    }

    public Answer(String msgId, String sessionId, String content) {
        super(msgId, sessionId, MsgRole.ASSISTANT, content);
        this.isFallback = Boolean.FALSE;
    }

    /** 回答的引用出处列表（图 12 方法 citations(): List）。 */
    public List<Citation> citations() {
        return citations;
    }

    /** Prompt 渲染形态，供多轮追问时作为历史上下文。 */
    @Override
    public String render() {
        return "assistant: " + getContent();
    }

    public Float getConfidence() {
        return confidence;
    }

    public void setConfidence(Float confidence) {
        this.confidence = confidence;
    }

    public Boolean getIsFallback() {
        return isFallback;
    }

    public void setIsFallback(Boolean isFallback) {
        this.isFallback = isFallback;
    }

    public Integer getLatencyMs() {
        return latencyMs;
    }

    public void setLatencyMs(Integer latencyMs) {
        this.latencyMs = latencyMs;
    }

    public AuditStatus getAuditStatus() {
        return auditStatus;
    }

    public void setAuditStatus(AuditStatus auditStatus) {
        this.auditStatus = auditStatus;
    }

    public void addCitation(Citation citation) {
        this.citations.add(citation);
    }
}
