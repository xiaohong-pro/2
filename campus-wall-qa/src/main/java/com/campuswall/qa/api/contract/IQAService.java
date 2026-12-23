package com.campuswall.qa.api.contract;

import com.campuswall.qa.api.dto.AnswerResp;
import com.campuswall.qa.api.dto.QuestionReq;

import java.util.function.Consumer;

/**
 * 问答服务对外接口。
 * 对应组件图 图 13：QAService 暴露 IQAService；部署图 图 14：QAService 容器。
 * 由应用层 QaService 实现，API 网关（Gateway）面向本接口编程。
 */
public interface IQAService {

    /** 同步问答（对应用例 UC-01 主成功场景）。 */
    AnswerResp ask(QuestionReq req);

    /**
     * 流式问答（顺序图 图 10 消息 12「流式响应 + 引用」）。
     *
     * @param req      提问请求
     * @param tokenSink 增量 token 回调（SSE 下发）
     * @param onDone   完成回调，携带回答、引用与审核状态
     */
    void askStream(QuestionReq req, Consumer<String> tokenSink, Consumer<AnswerResp> onDone);
}
