package com.campuswall.qa.api.controller;

import com.campuswall.qa.api.contract.IQAService;
import com.campuswall.qa.api.dto.AnswerResp;
import com.campuswall.qa.api.dto.QuestionReq;

import java.util.function.Consumer;

/**
 * 问答入口控制器（展现层 QA_UI → API 网关 → 本控制器）。
 * 对应顺序图消息 2「POST /api/ask」、12「流式响应 + 引用」。
 * <p>TODO 接入 Web 框架后补充：POST /api/ask、GET /api/ask/stream（SSE）。</p>
 */
public class QaController {

    private final IQAService qaService;

    public QaController(IQAService qaService) {
        this.qaService = qaService;
    }

    /** 同步问答。 */
    public AnswerResp ask(QuestionReq req) {
        return qaService.ask(req);
    }

    /** 流式问答（SSE）。 */
    public void askStream(QuestionReq req, Consumer<String> tokenSink, Consumer<AnswerResp> onDone) {
        qaService.askStream(req, tokenSink, onDone);
    }
}
