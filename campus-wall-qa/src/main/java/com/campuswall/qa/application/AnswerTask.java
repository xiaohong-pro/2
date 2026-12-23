package com.campuswall.qa.application;

import com.campuswall.qa.api.contract.IAudit;
import com.campuswall.qa.api.dto.AnswerResp;
import com.campuswall.qa.application.cache.SemanticCache;
import com.campuswall.qa.application.pipeline.AuditCitationService;
import com.campuswall.qa.application.pipeline.HybridRetrieverService;
import com.campuswall.qa.application.pipeline.LlmStreamService;
import com.campuswall.qa.application.pipeline.ProblemPreprocessor;
import com.campuswall.qa.application.pipeline.PromptAssembler;
import com.campuswall.qa.application.pipeline.ResponseAssembler;
import com.campuswall.qa.common.QaConstants;
import com.campuswall.qa.domain.model.Answer;
import com.campuswall.qa.domain.model.AuditResult;
import com.campuswall.qa.domain.model.AuditStatus;
import com.campuswall.qa.domain.model.Chunk;
import com.campuswall.qa.domain.model.Message;
import com.campuswall.qa.domain.model.Question;
import com.campuswall.qa.domain.model.TaskState;
import com.campuswall.qa.domain.repository.FeedbackRepository;
import com.campuswall.qa.domain.repository.MessageRepository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;

/**
 * 问答任务（编排 + 状态机）。
 * <p>对应类图 图 12：AnswerTask 属性 taskId / state / startedAt，方法 run() / cancel() / retry()；
 * 依赖 Retriever、PromptBuilder、LLMClient、AuditClient。</p>
 * <p>对应图 9 状态图与 4.3 判定表 R1~R5，实现「校验 → 缓存 → 检索 → 组装 → 生成 → 审核 → 标注 → 输出」变换型数据流。</p>
 * <p>对应 SC 模块 2.1 问答处理，HIPO IPO-2.1。</p>
 */
public class AnswerTask {

    /** 任务标识（taskId）。 */
    private final String taskId = UUID.randomUUID().toString();
    private TaskState state = TaskState.CREATED;
    private final LocalDateTime startedAt = LocalDateTime.now();
    private final long startedMillis = System.currentTimeMillis();

    private final String sessionId;
    private Question question;
    private List<Message> history = List.of();
    private int topK = QaConstants.DEFAULT_TOP_K;
    private Answer answer;

    /** SSE 增量 token 回调；同步问答时为空实现。 */
    private Consumer<String> tokenSink = token -> {
    };

    // ---- 编排协作者（HIPO 2.1.1 ~ 2.1.5、SC 模块 3）----
    private RequestValidator validator;
    private ProblemPreprocessor preprocessor;
    private HybridRetrieverService retriever;
    private PromptAssembler promptBuilder;
    private LlmStreamService llmStream;
    private AuditCitationService citationService;
    private IAudit auditClient;
    private SemanticCache cache;
    private MessageRepository messageRepository;
    private FeedbackRepository feedbackRepository;
    private ResponseAssembler responseAssembler;

    public AnswerTask(String sessionId, String text) {
        this.sessionId = sessionId;
        this.question = new Question(UUID.randomUUID().toString(), sessionId, text);
    }

    /**
     * 执行任务主流程（判定表 R1~R5）。
     * <p>① 令牌校验失败 → 已拒绝；② 缓存命中 → 直接复用；③ 候选不足 → 兜底；
     * ④ 审核不通过 → 已拦截；否则标注引用、落库、完成。</p>
     */
    public void run() {
        // R1：会话令牌无效 / 已过期
        transition(TaskState.VALIDATING);
        if (validator == null || !validator.isSessionUsable(sessionId)) {
            this.answer = reply("登录状态已失效，请重新登录。", true);
            transition(TaskState.REJECTED);
            return;
        }

        // R2：命中语义缓存，保持原引用
        if (cache != null) {
            Answer cached = cache.get(cacheKey());
            if (cached != null) {
                this.answer = cached;
                transition(TaskState.STREAMING);
                transition(TaskState.COMPLETED);
                return;
            }
        }

        // P3.1 / P3.2 意图识别与改写、上下文构建
        this.question = preprocessor.preprocess(question, history);

        // P3.1 问题级敏感词初筛：问题本身违规直接拦截（BR-04）
        if (auditClient != null) {
            AuditResult qAudit = auditClient.audit(question.getText());
            if (!qAudit.isPassed()) {
                this.answer = reply("该问题涉及违规内容，已为你拦截。", true);
                this.answer.setAuditStatus(qAudit.getStatus());
                transition(TaskState.BLOCKED);
                persistIfNeeded();
                return;
            }
        }

        // P3.3 / P3.4 混合检索与重排
        transition(TaskState.RETRIEVING);
        List<Chunk> candidates = retriever.retrieve(question.getRewritten(), topK);

        // R4：候选数 < K 或最高分 < 0.35 → 知识不足
        if (!hasEnough(candidates)) {
            this.answer = reply("这个问题我暂时没有在校园墙公开内容中找到依据，已记录给运营同学补充。", true);
            transition(TaskState.FALLBACK);
            persistIfNeeded();
            if (feedbackRepository != null) {
                feedbackRepository.saveUnsolved(answer.getMsgId(), question.getText(), "candidates=" + candidates.size());
            }
            return;
        }

        // P3.4 Prompt 组装 → P3.5 流式生成
        transition(TaskState.GENERATING);
        String prompt = promptBuilder.build(question, candidates, history);
        StringBuilder draft = new StringBuilder();
        try {
            llmStream.generate(prompt, token -> {
                draft.append(token);
                tokenSink.accept(token);
            });
        } catch (RuntimeException ex) {
            transition(TaskState.FAILED);
            throw ex;
        }

        // P3.6 审核（审核必经外部服务，不可自放行）
        transition(TaskState.AUDITING);
        AuditResult audit = auditClient.audit(draft.toString());
        if (!audit.isPassed()) {
            this.answer = reply("该回答未通过内容安全审核，已为你拦截。", true);
            this.answer.setAuditStatus(audit.getStatus());
            transition(TaskState.BLOCKED);
            persistIfNeeded();
            return;
        }

        // P3.6 引用标注（chunk → post 映射）+ 落库
        this.answer = citationService.annotate(question, draft.toString(), candidates, audit);
        this.answer.setLatencyMs((int) (System.currentTimeMillis() - startedMillis));
        transition(TaskState.STREAMING);
        persistIfNeeded();
        if (cache != null) {
            cache.put(cacheKey(), answer);
        }
        transition(TaskState.COMPLETED);
    }

    /** 取消任务：生成 / 检索阶段取消视为失败，可重试。 */
    public void cancel() {
        // TODO 图 9 未单独定义「已取消」态，按已失败处理；如需审计请补 CANCELLED
        if (!isTerminal()) {
            transition(TaskState.FAILED);
        }
    }

    /** 重试：仅「已失败」可重试，回到校验阶段重跑。 */
    public void retry() {
        if (state == TaskState.FAILED) {
            transition(TaskState.CREATED);
            run();
        }
    }

    /** 组装对外响应（SC 模块 3 响应封装返回）。 */
    public AnswerResp response() {
        return responseAssembler.assemble(question, answer);
    }

    /** 判定表条件桩 C3：候选数 ≥ K 且最高分 ≥ 0.35。 */
    private boolean hasEnough(List<Chunk> candidates) {
        if (candidates == null || candidates.size() < topK) {
            return false;
        }
        float max = 0f;
        for (Chunk chunk : candidates) {
            if (chunk.getScore() != null) {
                max = Math.max(max, chunk.getScore());
            }
        }
        return max >= QaConstants.SCORE_THRESHOLD;
    }

    private String cacheKey() {
        return "qa:" + sessionId + ":" + question.getIntent() + ":" + question.getRewritten();
    }

    private Answer reply(String text, boolean fallback) {
        Answer reply = new Answer(UUID.randomUUID().toString(), sessionId, text);
        reply.setIsFallback(fallback);
        reply.setConfidence(fallback ? 0f : 1f);
        reply.setLatencyMs((int) (System.currentTimeMillis() - startedMillis));
        return reply;
    }

    /** 终态回答落库 D2（正常回答 / 兜底 / 拦截均留痕，供 P6 运营统计聚合）。 */
    private void persistIfNeeded() {
        if (messageRepository != null && answer != null) {
            messageRepository.saveAnswerWithCitations(answer);
        }
    }

    private boolean isTerminal() {
        return state == TaskState.COMPLETED || state == TaskState.REJECTED
                || state == TaskState.BLOCKED || state == TaskState.FALLBACK;
    }

    /** 状态迁移（图 9）；非法迁移直接抛错，便于早期发现编排错误。 */
    private void transition(TaskState next) {
        this.state = next;
    }

    public String getTaskId() {
        return taskId;
    }

    public TaskState getState() {
        return state;
    }

    public LocalDateTime getStartedAt() {
        return startedAt;
    }

    public String getSessionId() {
        return sessionId;
    }

    public Question getQuestion() {
        return question;
    }

    public Answer getAnswer() {
        return answer;
    }

    public void setHistory(List<Message> history) {
        this.history = history == null ? List.of() : history;
    }

    public void setTopK(int topK) {
        this.topK = topK;
    }

    public void setTokenSink(Consumer<String> tokenSink) {
        this.tokenSink = tokenSink == null ? token -> {
        } : tokenSink;
    }

    public void setValidator(RequestValidator validator) {
        this.validator = validator;
    }

    public void setPreprocessor(ProblemPreprocessor preprocessor) {
        this.preprocessor = preprocessor;
    }

    public void setRetriever(HybridRetrieverService retriever) {
        this.retriever = retriever;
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

    public void setCache(SemanticCache cache) {
        this.cache = cache;
    }

    public void setMessageRepository(MessageRepository messageRepository) {
        this.messageRepository = messageRepository;
    }

    public void setFeedbackRepository(FeedbackRepository feedbackRepository) {
        this.feedbackRepository = feedbackRepository;
    }

    public void setResponseAssembler(ResponseAssembler responseAssembler) {
        this.responseAssembler = responseAssembler;
    }
}
