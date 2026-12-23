package com.campuswall.qa.application.feedback;

import com.campuswall.qa.api.dto.FeedbackReq;
import com.campuswall.qa.domain.model.Feedback;
import com.campuswall.qa.domain.repository.FeedbackRepository;

import java.util.UUID;

/**
 * 反馈处理（SC 模块 2.3 / HIPO IPO-2.3 / DFD 加工 P2.3 段）。
 * 职责：校验、归档、未解决问答转办（D5）。
 * 对应用例 UC-03 评价回答、顺序图消息 15「评价 / 纠错」、16「提交反馈」。
 */
public class FeedbackService {

    private FeedbackRepository feedbackRepository;

    /** 学生提交点赞 / 点踩 / 纠错。 */
    public void submit(FeedbackReq req) {
        Feedback feedback = new Feedback(
                UUID.randomUUID().toString(),
                req.msgId(),
                req.type(),
                req.rating(),
                req.comment());
        feedbackRepository.save(feedback);
    }

    public void setFeedbackRepository(FeedbackRepository feedbackRepository) {
        this.feedbackRepository = feedbackRepository;
    }
}
