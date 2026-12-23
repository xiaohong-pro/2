package com.campuswall.qa.api.dto;

import java.util.List;
import java.util.Map;

/**
 * 提问请求（数据流 F1 提问请求 / 追问，E1 → P2）。
 * 对应数据结构 QuestionReq：session_id + user_id + question_text + [context_msg_ids] + client_ts + options。
 */
public record QuestionReq(
        String sessionId,
        String userId,
        /** question_text，1~500 字。 */
        String questionText,
        /** 需要带入的历史消息 id 列表，可空。 */
        List<String> contextMsgIds,
        /** 客户端时间戳（毫秒）。 */
        Long clientTs,
        /** 扩展参数，如 topK、模型档位。 */
        Map<String, String> options) {

    public QuestionReq {
        if (questionText != null && questionText.length() > 500) {
            throw new IllegalArgumentException("question_text 超出 500 字上限");
        }
    }

    /** 检索条数（top_k，1~20，默认 5）。 */
    public int topK() {
        if (options == null || options.get("topK") == null) {
            return 5;
        }
        return Math.max(1, Math.min(20, Integer.parseInt(options.get("topK"))));
    }
}
