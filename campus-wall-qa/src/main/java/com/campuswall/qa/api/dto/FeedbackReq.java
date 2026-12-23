package com.campuswall.qa.api.dto;

import com.campuswall.qa.domain.model.FeedbackType;

/**
 * 反馈请求（数据流 F16 反馈 / 未解决记录，P5 → D5）。
 * 对应用例 UC-03 评价回答：点赞 / 点踩 / 提交纠错。
 */
public record FeedbackReq(
        String msgId,
        FeedbackType type,
        /** LIKE = 1，DISLIKE = -1，纠错可空。 */
        Integer rating,
        String comment) {
}
