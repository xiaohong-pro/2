package com.campuswall.qa.api.controller;

import com.campuswall.qa.api.dto.FeedbackReq;
import com.campuswall.qa.application.feedback.FeedbackService;

/**
 * 评价 / 纠错入口（对应用例 UC-03 评价回答）。
 * <p>TODO 接入 Web 框架后补充：POST /api/feedback。</p>
 */
public class FeedbackController {

    private final FeedbackService feedbackService;

    public FeedbackController(FeedbackService feedbackService) {
        this.feedbackService = feedbackService;
    }

    /** 点赞 / 点踩 / 提交纠错（F16）。 */
    public void submit(FeedbackReq req) {
        feedbackService.submit(req);
    }
}
