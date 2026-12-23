package com.campuswall.qa.application;

import com.campuswall.qa.api.contract.IAudit;
import com.campuswall.qa.api.contract.IQAService;
import com.campuswall.qa.api.dto.AnswerResp;
import com.campuswall.qa.api.dto.QuestionReq;
import com.campuswall.qa.application.cache.SemanticCache;
import com.campuswall.qa.application.pipeline.AuditCitationService;
import com.campuswall.qa.application.pipeline.HybridRetrieverService;
import com.campuswall.qa.application.pipeline.LlmStreamService;
import com.campuswall.qa.application.pipeline.ProblemPreprocessor;
import com.campuswall.qa.application.pipeline.PromptAssembler;
import com.campuswall.qa.application.pipeline.ResponseAssembler;
import com.campuswall.qa.common.QaConstants;
import com.campuswall.qa.domain.model.Session;
import com.campuswall.qa.domain.repository.FeedbackRepository;
import com.campuswall.qa.domain.repository.MessageRepository;
import com.campuswall.qa.domain.repository.SessionRepository;

import java.util.function.Consumer;

/**
 * 问答编排服务（组件图 QAService / SC 模块 2.1）。
 * <p>实现 {@link IQAService} 对外开放；同时作为 {@link AnswerTaskFactory} 负责装配任务协作者。</p>
 */
public class QaService implements IQAService, AnswerTaskFactory {

    private RequestValidator validator;
    private SessionRepository sessionRepository;
    private MessageRepository messageRepository;
    private FeedbackRepository feedbackRepository;

    private ProblemPreprocessor preprocessor;
    private HybridRetrieverService retriever;
    private PromptAssembler promptBuilder;
    private LlmStreamService llmStream;
    private AuditCitationService citationService;
    private IAudit auditClient;
    private ResponseAssembler responseAssembler;
    private SemanticCache cache;

    @Override
    public AnswerResp ask(QuestionReq req) {
        AnswerTask task = newTask(req);
        task.run();
        return task.response();
    }

    @Override
    public void askStream(QuestionReq req, Consumer<String> tokenSink, Consumer<AnswerResp> onDone) {
        AnswerTask task = newTask(req);
        task.setTokenSink(tokenSink);
        task.run();
        onDone.accept(task.response());
    }

    @Override
    public AnswerTask create(Session session, String text) {
        AnswerTask task = new AnswerTask(session.getSessionId(), text);
        task.setValidator(validator);
        task.setPreprocessor(preprocessor);
        task.setRetriever(retriever);
        task.setPromptBuilder(promptBuilder);
        task.setLlmStream(llmStream);
        task.setCitationService(citationService);
        task.setAuditClient(auditClient);
        task.setCache(cache);
        task.setMessageRepository(messageRepository);
        task.setFeedbackRepository(feedbackRepository);
        task.setResponseAssembler(responseAssembler);
        return task;
    }

    /** 1 请求接收与校验 → 2 请求分类调度（ASK 支路）→ 2.1 问答处理。 */
    private AnswerTask newTask(QuestionReq req) {
        validator.validate(req);
        Session session = validator.loadOrCreate(req.sessionId(), req.userId());
        session.setTaskFactory(this);
        AnswerTask task = session.ask(req.questionText());
        task.setTopK(req.topK());
        task.setHistory(sessionRepository.loadHistory(req.sessionId(), QaConstants.HISTORY_LIMIT));
        return task;
    }

    public void setValidator(RequestValidator validator) {
        this.validator = validator;
    }

    public void setSessionRepository(SessionRepository sessionRepository) {
        this.sessionRepository = sessionRepository;
    }

    public void setMessageRepository(MessageRepository messageRepository) {
        this.messageRepository = messageRepository;
    }

    public void setFeedbackRepository(FeedbackRepository feedbackRepository) {
        this.feedbackRepository = feedbackRepository;
    }

    public void setPreprocessor(ProblemPreprocessor preprocessor) {
        this.preprocessor = preprocessor;
    }

    public void setRetriever(HybridRetrieverService retriever) {
        this.retriever = retriever;
    }

    public HybridRetrieverService getRetriever() {
        return retriever;
    }

    public void setPromptBuilder(PromptAssembler promptBuilder) {
        this.promptBuilder = promptBuilder;
    }

    public void setLlmStream(LlmStreamService llmStream) {
        this.llmStream = llmStream;
    }

    public void setCitationService(AuditCitationService citationService) {
        this.citationService = citationService;
    }

    public void setAuditClient(IAudit auditClient) {
        this.auditClient = auditClient;
    }

    public void setResponseAssembler(ResponseAssembler responseAssembler) {
        this.responseAssembler = responseAssembler;
    }

    public void setCache(SemanticCache cache) {
        this.cache = cache;
    }
}
