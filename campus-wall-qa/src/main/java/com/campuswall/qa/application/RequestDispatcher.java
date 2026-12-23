package com.campuswall.qa.application;

import com.campuswall.qa.api.dto.FeedbackReq;
import com.campuswall.qa.api.dto.QuestionReq;
import com.campuswall.qa.application.feedback.FeedbackService;
import com.campuswall.qa.application.index.KnowledgeIndexService;
import com.campuswall.qa.domain.model.KnowledgeDoc;

/**
 * 请求分类调度（SC 模块 2，事务中心）。
 * 按请求类型分派到 4 条事务支路：问答处理 / 知识索引 / 反馈处理 / 运营管理。
 */
public class RequestDispatcher {

    private QaService qaService;
    private FeedbackService feedbackService;
    private OpsService opsService;
    private KnowledgeIndexService indexService;

    /**
     * @param type    请求类型
     * @param payload 对应类型的请求对象
     * @return 支路处理结果
     */
    public Object dispatch(RequestType type, Object payload) {
        return switch (type) {
            case ASK -> qaService.ask((QuestionReq) payload);
            case FEEDBACK -> {
                feedbackService.submit((FeedbackReq) payload);
                yield null;
            }
            case ADMIN -> opsService.handle((String) payload);
            case INDEX_EVENT -> indexService.rebuild((KnowledgeDoc) payload);
        };
    }

    public void setQaService(QaService qaService) {
        this.qaService = qaService;
    }

    public void setFeedbackService(FeedbackService feedbackService) {
        this.feedbackService = feedbackService;
    }

    public void setOpsService(OpsService opsService) {
        this.opsService = opsService;
    }

    public void setIndexService(KnowledgeIndexService indexService) {
        this.indexService = indexService;
    }
}
