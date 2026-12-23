package com.campuswall.qa.api.dto;

import com.campuswall.qa.domain.model.AuditStatus;
import com.campuswall.qa.domain.model.IntentType;

import java.util.List;

/**
 * 回答响应（数据流 F2 回答 + 引用出处，P5 → E1）。
 * 对应数据结构 AnswerResp：msg_id + intent_type + answer_text + citation_list + audit_status + latency_ms + is_fallback。
 */
public record AnswerResp(
        String msgId,
        IntentType intentType,
        /** answer_text，≤2000 字（BR-02）。 */
        String answerText,
        List<CitationDto> citationList,
        AuditStatus auditStatus,
        /** 端到端时延（毫秒，BR-03 P95 ≤ 4s）。 */
        Integer latencyMs,
        /** 是否兜底话术（R4）。 */
        Boolean isFallback) {
}
