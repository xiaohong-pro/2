package com.campuswall.qa;

import com.campuswall.qa.api.contract.IAudit;
import com.campuswall.qa.api.dto.AnswerResp;
import com.campuswall.qa.api.dto.FeedbackReq;
import com.campuswall.qa.api.dto.QuestionReq;
import com.campuswall.qa.application.OpsService;
import com.campuswall.qa.application.QaService;
import com.campuswall.qa.application.RequestDispatcher;
import com.campuswall.qa.application.RequestType;
import com.campuswall.qa.application.RequestValidator;
import com.campuswall.qa.application.cache.SemanticCache;
import com.campuswall.qa.application.feedback.FeedbackService;
import com.campuswall.qa.application.index.KnowledgeIndexService;
import com.campuswall.qa.application.ops.OpsManageService;
import com.campuswall.qa.application.pipeline.AuditCitationService;
import com.campuswall.qa.application.pipeline.HybridRetrieverService;
import com.campuswall.qa.application.pipeline.LlmStreamService;
import com.campuswall.qa.application.pipeline.ProblemPreprocessor;
import com.campuswall.qa.application.pipeline.PromptAssembler;
import com.campuswall.qa.application.pipeline.ResponseAssembler;
import com.campuswall.qa.domain.model.Answer;
import com.campuswall.qa.domain.model.AuditStatus;
import com.campuswall.qa.domain.model.Chunk;
import com.campuswall.qa.domain.model.Citation;
import com.campuswall.qa.domain.model.FeedbackType;
import com.campuswall.qa.domain.model.IntentType;
import com.campuswall.qa.domain.model.KnowledgeDoc;
import com.campuswall.qa.domain.model.Message;
import com.campuswall.qa.domain.model.Question;
import com.campuswall.qa.domain.model.Session;
import com.campuswall.qa.domain.model.SessionState;
import com.campuswall.qa.domain.repository.RuleRepository;
import com.campuswall.qa.infrastructure.audit.AuditAdapter;
import com.campuswall.qa.infrastructure.llm.ModelGateway;
import com.campuswall.qa.infrastructure.persistence.InMemoryRepositories;
import com.campuswall.qa.infrastructure.retrieval.RetrievalService;
import com.campuswall.qa.infrastructure.retrieval.VectorIndex;
import com.campuswall.qa.support.Fakes;
import com.campuswall.qa.support.TestKit;

import java.util.List;
import java.util.Map;

/**
 * 支撑用例：覆盖 P1 / P2 / P3.x / P4 / P5 / P6、SC 模块 2 调度、条件桩 C2 与组合根冒烟，
 * 对应 gate-matrix.json 中的 P1~P6、SC2、C2、COMP 必需条目。
 */
public final class SupportServiceTest {

    /** 组装全部用例。 */
    public List<TestKit.Result> run() {
        TestKit kit = new TestKit();
        kit.add("TC-P1", "P1", this::sessionLoadOrCreate);
        kit.add("TC-P2", "P2", this::requestValidate);
        kit.add("TC-TOPK", "P2", this::topKClamp);
        kit.add("TC-P3", "P3.1", this::questionNormalize);
        kit.add("TC-PROMPT", "P3.4", this::promptAssemble);
        kit.add("TC-RESP", "P3.6", this::responseAssemble);
        kit.add("TC-RETR", "P3.3", this::hybridRetrieve);
        kit.add("TC-CACHE", "C2", this::semanticCache);
        kit.add("TC-P4", "P4", this::indexRebuild);
        kit.add("TC-P5", "P5", this::feedbackArchive);
        kit.add("TC-P6", "P6", this::opsManage);
        kit.add("TC-SC2", "SC2", this::dispatcherRoutes);
        kit.add("TC-SESSION", "P1", this::sessionLifecycle);
        kit.add("TC-COMP", "COMP", this::compositionRootSmoke);
        return kit.run();
    }

    private void sessionLoadOrCreate() {
        InMemoryRepositories.InMemorySessionRepository sessions = new InMemoryRepositories.InMemorySessionRepository();
        RequestValidator validator = new RequestValidator(sessions);
        Session created = validator.loadOrCreate("s-p1", "u-p1");
        TestKit.assertEquals(SessionState.ACTIVE, created.getState(), "新建会话应为进行中");
        TestKit.assertTrue(sessions.findById("s-p1").isPresent(), "新建会话应落库 D1");
        Session loaded = validator.loadOrCreate("s-p1", "u-p1");
        TestKit.assertEquals(created, loaded, "已存在会话应复用而非重复创建");
        TestKit.assertTrue(validator.isSessionUsable("s-p1"), "进行中会话应可用");
        TestKit.assertTrue(validator.isSessionUsable("s-unknown"), "首次提问尚无会话时应视为可用");
    }

    private void requestValidate() {
        InMemoryRepositories.InMemorySessionRepository sessions = new InMemoryRepositories.InMemorySessionRepository();
        RequestValidator validator = new RequestValidator(sessions);
        TestKit.assertThrows(IllegalArgumentException.class, () -> validator.validate(null), "空请求应被拒绝");
        TestKit.assertThrows(IllegalArgumentException.class,
                () -> validator.validate(new QuestionReq("s-p2", "u-p2", "   ", null, null, null)), "空白问题应被拒绝");
        TestKit.assertThrows(IllegalArgumentException.class,
                () -> new QuestionReq("s-p2", "u-p2", "问".repeat(501), null, null, null), "超过 500 字应在构造期拒绝");
        validator.validate(new QuestionReq("s-p2", "u-p2", "问".repeat(500), null, null, null));
    }

    private void topKClamp() {
        TestKit.assertEquals(5, new QuestionReq("s", "u", "问题", null, null, null).topK(), "top_k 默认应为 5");
        TestKit.assertEquals(20,
                new QuestionReq("s", "u", "问题", null, null, Map.of("topK", "50")).topK(), "top_k 上限应夹取为 20");
        TestKit.assertEquals(1,
                new QuestionReq("s", "u", "问题", null, null, Map.of("topK", "0")).topK(), "top_k 下限应夹取为 1");
    }

    private void questionNormalize() {
        Question question = new Question("m-p3", "s-p3", "图书馆几点关门");
        question.normalize();
        TestKit.assertEquals("图书馆几点关门", question.getRewritten(), "规范化后 rewritten 不应为空");
        TestKit.assertEquals(IntentType.OTHER, question.getIntent(), "未识别意图应落为 OTHER");
        TestKit.assertTrue(question.render().startsWith("user: "), "历史渲染应带角色前缀");
        question.setRewritten("   ");
        question.normalize();
        TestKit.assertEquals("图书馆几点关门", question.getRewritten(), "rewritten 为空白时应回退原文");
    }

    private void promptAssemble() {
        PromptAssembler assembler = new PromptAssembler("qa-citation-v1");
        Question question = new Question("m-prompt", "s-prompt", "图书馆几点关门");
        question.normalize();
        List<Chunk> chunks = List.of(Fakes.chunk("c1", "d1", "图书馆 22:00 闭馆", 0.8f));
        List<Message> history = List.of(new Answer("m-hist", "s-prompt", "上次回答"));
        String prompt = assembler.build(question, chunks, history);
        TestKit.assertTrue(prompt.contains("qa-citation-v1"), "Prompt 应注入引用模板标识（F9）");
        TestKit.assertTrue(prompt.contains("<c1> 图书馆 22:00 闭馆"), "Prompt 应注入知识片段");
        TestKit.assertTrue(prompt.contains("assistant: 上次回答"), "Prompt 应拼接历史上下文");
        TestKit.assertTrue(prompt.contains("[问题] 图书馆几点关门"), "Prompt 应以问题结尾");
        TestKit.assertEquals("qa-citation-v1", assembler.getTemplateId(), "templateId 应与构造参数一致");
    }

    private void responseAssemble() {
        ResponseAssembler assembler = new ResponseAssembler();
        Question question = new Question("m-resp", "s-resp", "图书馆几点关门");
        question.setIntent(IntentType.FACT);
        Answer answer = new Answer("m-resp", "s-resp", "答".repeat(2500));
        answer.addCitation(new Citation("cite-1", "post-1", "https://campuswall/post/1", 0.8f));
        AnswerResp resp = assembler.assemble(question, answer);
        TestKit.assertEquals(2000, resp.answerText().length(), "BR-02 回答应截断为 2000 字");
        TestKit.assertEquals(1, resp.citationList().size(), "引用卡片应随回答返回");
        TestKit.assertEquals("post-1", resp.citationList().get(0).postId(), "引用应携带帖子编号");

        AnswerResp empty = assembler.assemble(null, null);
        TestKit.assertEquals(AuditStatus.REVIEW, empty.auditStatus(), "无回答时不应给出 PASS，应转人工复核");
        TestKit.assertTrue(Boolean.TRUE.equals(empty.isFallback()), "无回答应标记为兜底");
        TestKit.assertEquals("", empty.answerText(), "无回答时文本应为空串");
    }

    private void hybridRetrieve() {
        InMemoryRepositories.InMemoryChunkRepository chunks = new InMemoryRepositories.InMemoryChunkRepository();
        chunks.saveAll(List.of(
                Fakes.chunk("c1", "d1", "图书馆开放时间", null),
                Fakes.chunk("c2", "d1", "图书馆开放时间补充", null),
                Fakes.chunk("c3", "d2", "图书馆闭馆通知", null)));
        RetrievalService service = new RetrievalService();
        service.setVectorIndex(new VectorIndex("campus_wall_chunks", 1));
        service.setChunkRepository(chunks);

        List<Chunk> merged = service.hybridSearch("图书馆", 10);
        TestKit.assertEquals(2, merged.size(), "同一 doc_id 的命中应去重合并");

        List<Chunk> ranked = service.rerank(List.of(
                Fakes.chunk("c4", "d3", "低分", 0.2f),
                Fakes.chunk("c5", "d4", "高分", 0.9f)), "图书馆");
        TestKit.assertEquals("c5", ranked.get(0).getChunkId(), "重排应按得分降序");

        HybridRetrieverService topKService = new HybridRetrieverService(service);
        TestKit.assertEquals(1, topKService.retrieve("图书馆", 1).size(), "候选应按 top_k 截断");

        VectorIndex index = new VectorIndex("campus_wall_chunks", 2);
        TestKit.assertTrue(index.search(new float[0], 5).isEmpty(), "骨架期向量检索应返回空集（触发 R4）");
        index.setVersion(3);
        TestKit.assertEquals(3, index.getVersion(), "索引版本应可切换（灰度）");
    }

    private void semanticCache() {
        SemanticCache cache = new SemanticCache();
        String key = cache.key("图书馆几点关门", "s-cache", IntentType.FACT);
        TestKit.assertEquals("qa:s-cache:FACT:图书馆几点关门", key, "缓存键应包含会话与意图维度");
        Answer answer = new Answer("m-cache", "s-cache", "缓存回答");
        cache.put(key, answer);
        TestKit.assertTrue(cache.get(key) == answer, "缓存应原样返回回答实例（保持原引用）");
        cache.evict(key);
        TestKit.assertEquals(null, cache.get(key), "失效后应查不到");
        TestKit.assertEquals(null, cache.get(null), "空键应安全返回 null");
    }

    private void indexRebuild() {
        KnowledgeIndexService indexService = new KnowledgeIndexService();
        indexService.setChunkRepository(new InMemoryRepositories.InMemoryChunkRepository());
        KnowledgeDoc doc = new KnowledgeDoc("doc-1", "POST", "post-1", "图书馆公告", "22:00 闭馆");
        String version = indexService.rebuild(doc);
        TestKit.assertTrue(version.startsWith("v"), "索引版本应为 v + 时间戳");
        TestKit.assertEquals(version, doc.getIndexVersion(), "版本号应回写文档");
        TestKit.assertTrue(indexService.rebuildAll().startsWith("v"), "全量重建也应产出新版本号");
    }

    private void feedbackArchive() {
        InMemoryRepositories.InMemoryFeedbackRepository repo = new InMemoryRepositories.InMemoryFeedbackRepository();
        FeedbackService service = new FeedbackService();
        service.setFeedbackRepository(repo);
        service.submit(new FeedbackReq("m-fb", FeedbackType.LIKE, 1, "回答准确"));
        TestKit.assertEquals(1, repo.listUnsolved(1, 10).size(), "反馈应归档到 D5");
    }

    private void opsManage() {
        InMemoryRepositories.InMemoryRuleRepository rules = new InMemoryRepositories.InMemoryRuleRepository();
        InMemoryRepositories.InMemoryFeedbackRepository feedbacks = new InMemoryRepositories.InMemoryFeedbackRepository();
        OpsManageService manage = new OpsManageService();
        manage.setRuleRepository(rules);
        manage.setFeedbackRepository(feedbacks);

        int affected = manage.hotUpdateRules(List.of(
                new RuleRepository.SensitiveRule("r1", "敏感词A", "ABUSE", "BLOCK", true),
                new RuleRepository.SensitiveRule("r2", "敏感词B", "AD", "REVIEW", true)));
        TestKit.assertEquals(2, affected, "规则热更新应返回生效条数");
        TestKit.assertEquals(List.of("敏感词A"), rules.matchSensitiveWords("这里包含敏感词A"), "敏感词初筛应命中");

        Map<String, Object> report = manage.statistics();
        TestKit.assertTrue(report.containsKey("askCount") && report.containsKey("fallbackRate"),
                "运营统计应包含提问量与兜底率");
        TestKit.assertFalse(manage.handleUnsolved("not-exist", "IGNORED"), "不存在的未解决记录应处理失败");
    }

    private void dispatcherRoutes() {
        InMemoryRepositories.InMemorySessionRepository sessions = new InMemoryRepositories.InMemorySessionRepository();
        InMemoryRepositories.InMemoryMessageRepository messages = new InMemoryRepositories.InMemoryMessageRepository();
        InMemoryRepositories.InMemoryFeedbackRepository feedbacks = new InMemoryRepositories.InMemoryFeedbackRepository();
        InMemoryRepositories.InMemoryRuleRepository rules = new InMemoryRepositories.InMemoryRuleRepository();
        InMemoryRepositories.InMemoryChunkRepository chunks = new InMemoryRepositories.InMemoryChunkRepository();

        QaService qaService = newQaService(sessions, messages, feedbacks, chunks);
        FeedbackService feedbackService = new FeedbackService();
        feedbackService.setFeedbackRepository(feedbacks);
        KnowledgeIndexService indexService = new KnowledgeIndexService();
        indexService.setChunkRepository(chunks);
        OpsManageService manage = new OpsManageService();
        manage.setRuleRepository(rules);
        manage.setFeedbackRepository(feedbacks);
        OpsService opsService = new OpsService();
        opsService.setOpsManageService(manage);
        opsService.setIndexService(indexService);

        RequestDispatcher dispatcher = new RequestDispatcher();
        dispatcher.setQaService(qaService);
        dispatcher.setFeedbackService(feedbackService);
        dispatcher.setOpsService(opsService);
        dispatcher.setIndexService(indexService);

        Object ask = dispatcher.dispatch(RequestType.ASK,
                new QuestionReq("s-sc2", "u-sc2", "图书馆几点关门", null, null, null));
        TestKit.assertTrue(ask instanceof AnswerResp, "ASK 支路应返回回答响应");

        TestKit.assertEquals(null, dispatcher.dispatch(RequestType.FEEDBACK,
                new FeedbackReq("m-sc2", FeedbackType.DISLIKE, -1, "答案过时")), "FEEDBACK 支路应无返回体");
        TestKit.assertEquals(1, feedbacks.listUnsolved(1, 10).size(), "FEEDBACK 支路应归档反馈");

        TestKit.assertEquals("rebuild", dispatcher.dispatch(RequestType.ADMIN, "rebuild"), "ADMIN 支路应回显指令");

        Object version = dispatcher.dispatch(RequestType.INDEX_EVENT,
                new KnowledgeDoc("doc-sc2", "POST", "post-sc2", "公告", "内容"));
        TestKit.assertTrue(version instanceof String text && text.startsWith("v"), "INDEX_EVENT 支路应返回索引版本");
    }

    private void sessionLifecycle() {
        Session session = new Session("s-life", "u-life", SessionState.ACTIVE);
        TestKit.assertNotNull(session.ask("图书馆几点关门"), "会话应能发起问答任务");
        TestKit.assertEquals("s-life", session.ask("再问一次").getSessionId(), "任务应绑定会话标识");
        session.close();
        TestKit.assertEquals(SessionState.CLOSED, session.getState(), "关闭后会话状态应为已关闭");
    }

    private void compositionRootSmoke() {
        InMemoryRepositories.InMemorySessionRepository sessions = new InMemoryRepositories.InMemorySessionRepository();
        InMemoryRepositories.InMemoryMessageRepository messages = new InMemoryRepositories.InMemoryMessageRepository();
        InMemoryRepositories.InMemoryFeedbackRepository feedbacks = new InMemoryRepositories.InMemoryFeedbackRepository();
        InMemoryRepositories.InMemoryChunkRepository chunks = new InMemoryRepositories.InMemoryChunkRepository();
        QaService qaService = newQaService(sessions, messages, feedbacks, chunks);

        AnswerResp resp = qaService.ask(new QuestionReq("s-comp", "u-comp", "图书馆今天几点关门？", null, null, Map.of()));
        TestKit.assertTrue(Boolean.TRUE.equals(resp.isFallback()), "骨架期检索为空应走 R4 兜底链路");
        TestKit.assertNotNull(resp.msgId(), "兜底回答也应携带消息编号");
        TestKit.assertEquals("这个问题我暂时没有在校园墙公开内容中找到依据，已记录给运营同学补充。",
                resp.answerText(), "兜底话术应与文案基线一致");
    }

    /** 真实装配 QaService（替代 Spring 容器），供调度与冒烟用例复用。 */
    private QaService newQaService(InMemoryRepositories.InMemorySessionRepository sessions,
                                   InMemoryRepositories.InMemoryMessageRepository messages,
                                   InMemoryRepositories.InMemoryFeedbackRepository feedbacks,
                                   InMemoryRepositories.InMemoryChunkRepository chunks) {
        RetrievalService retrievalService = new RetrievalService();
        retrievalService.setVectorIndex(new VectorIndex("campus_wall_chunks", 1));
        retrievalService.setChunkRepository(chunks);

        QaService qaService = new QaService();
        qaService.setValidator(new RequestValidator(sessions));
        qaService.setSessionRepository(sessions);
        qaService.setMessageRepository(messages);
        qaService.setFeedbackRepository(feedbacks);
        qaService.setPreprocessor(new ProblemPreprocessor());
        qaService.setRetriever(new HybridRetrieverService(retrievalService));
        qaService.setPromptBuilder(new PromptAssembler("qa-citation-v1"));
        qaService.setLlmStream(new LlmStreamService(new ModelGateway()));
        qaService.setCitationService(new AuditCitationService());
        IAudit audit = new AuditAdapter();
        qaService.setAuditClient(audit);
        qaService.setResponseAssembler(new ResponseAssembler());
        qaService.setCache(new SemanticCache());
        return qaService;
    }

    /** 便于 IDE 单测入口：直接运行本类可看到用例明细。 */
    public static void main(String[] args) throws java.io.IOException {
        List<TestKit.Result> results = new SupportServiceTest().run();
        System.exit(TestKit.report(results, java.nio.file.Path.of("out/gate/support-report.txt"), "SupportServiceTest"));
    }
}
