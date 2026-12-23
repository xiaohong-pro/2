package com.campuswall.qa;

import com.campuswall.qa.api.controller.FeedbackController;
import com.campuswall.qa.api.controller.OpsController;
import com.campuswall.qa.api.controller.QaController;
import com.campuswall.qa.api.dto.AnswerResp;
import com.campuswall.qa.api.dto.QuestionReq;
import com.campuswall.qa.api.http.QaHttpServer;
import com.campuswall.qa.application.AnswerTask;
import com.campuswall.qa.application.OpsService;
import com.campuswall.qa.application.QaService;
import com.campuswall.qa.application.RequestDispatcher;
import com.campuswall.qa.application.RequestValidator;
import com.campuswall.qa.application.feedback.FeedbackService;
import com.campuswall.qa.application.index.KnowledgeIndexService;
import com.campuswall.qa.application.ops.OpsManageService;
import com.campuswall.qa.application.pipeline.AuditCitationService;
import com.campuswall.qa.application.pipeline.HybridRetrieverService;
import com.campuswall.qa.application.pipeline.LlmStreamService;
import com.campuswall.qa.application.pipeline.ProblemPreprocessor;
import com.campuswall.qa.application.pipeline.PromptAssembler;
import com.campuswall.qa.application.pipeline.ResponseAssembler;
import com.campuswall.qa.application.cache.SemanticCache;
import com.campuswall.qa.domain.model.Chunk;
import com.campuswall.qa.infrastructure.audit.AuditAdapter;
import com.campuswall.qa.infrastructure.llm.ModelGateway;
import com.campuswall.qa.infrastructure.persistence.InMemoryRepositories;
import com.campuswall.qa.infrastructure.persistence.KnowledgeBaseSeeder;
import com.campuswall.qa.infrastructure.retrieval.RetrievalService;
import com.campuswall.qa.infrastructure.retrieval.VectorIndex;

import java.util.List;
import java.util.Map;

/**
 * 应用入口 / 组合根。
 * <p>骨架阶段手工装配替代 Spring 容器，便于在 CodeArts 软件建模导入后直接阅读包依赖；
 * 接入框架时本类替换为 @SpringBootApplication + @Configuration 装配。</p>
 */
public final class QaApplication {

    private QaApplication() {
    }

    public static void main(String[] args) {
        // ---- 数据存储替身（D1~D5），生产替换为 PostgreSQL / pgvector 实现 ----
        InMemoryRepositories.InMemorySessionRepository sessionRepo = new InMemoryRepositories.InMemorySessionRepository();
        InMemoryRepositories.InMemoryMessageRepository messageRepo = new InMemoryRepositories.InMemoryMessageRepository();
        InMemoryRepositories.InMemoryChunkRepository chunkRepo = new InMemoryRepositories.InMemoryChunkRepository();
        InMemoryRepositories.InMemoryFeedbackRepository feedbackRepo = new InMemoryRepositories.InMemoryFeedbackRepository();
        InMemoryRepositories.InMemoryRuleRepository ruleRepo = new InMemoryRepositories.InMemoryRuleRepository();

        // ---- 支撑服务层：检索 / 模型 / 审核 ----
        VectorIndex vectorIndex = new VectorIndex("campus_wall_chunks", 1);
        RetrievalService retrievalService = new RetrievalService();
        retrievalService.setVectorIndex(vectorIndex);
        retrievalService.setChunkRepository(chunkRepo);

        // ---- 播种知识库：将校园常见问答写入仓储与向量索引 ----
        List<Chunk> seedChunks = KnowledgeBaseSeeder.seed();
        chunkRepo.saveAll(seedChunks);
        vectorIndex.upsert(seedChunks);

        // ---- 应用层：问答编排 ----
        QaService qaService = new QaService();
        qaService.setValidator(new RequestValidator(sessionRepo));
        qaService.setSessionRepository(sessionRepo);
        qaService.setMessageRepository(messageRepo);
        qaService.setFeedbackRepository(feedbackRepo);
        qaService.setPreprocessor(new ProblemPreprocessor());
        qaService.setRetriever(new HybridRetrieverService(retrievalService));
        qaService.setPromptBuilder(new PromptAssembler("qa-citation-v1"));
        qaService.setLlmStream(new LlmStreamService(new ModelGateway()));
        qaService.setCitationService(new AuditCitationService());
        qaService.setAuditClient(new AuditAdapter());
        qaService.setResponseAssembler(new ResponseAssembler());
        qaService.setCache(new SemanticCache());

        // ---- 应用层：索引 / 反馈 / 运营 / 调度 ----
        KnowledgeIndexService indexService = new KnowledgeIndexService();
        indexService.setChunkRepository(chunkRepo);

        FeedbackService feedbackService = new FeedbackService();
        feedbackService.setFeedbackRepository(feedbackRepo);

        OpsManageService opsManageService = new OpsManageService();
        opsManageService.setRuleRepository(ruleRepo);
        opsManageService.setFeedbackRepository(feedbackRepo);
        opsManageService.setMessageRepository(messageRepo);

        OpsService opsService = new OpsService();
        opsService.setOpsManageService(opsManageService);
        opsService.setIndexService(indexService);

        RequestDispatcher dispatcher = new RequestDispatcher();
        dispatcher.setQaService(qaService);
        dispatcher.setFeedbackService(feedbackService);
        dispatcher.setOpsService(opsService);
        dispatcher.setIndexService(indexService);

        // ---- 冒烟：覆盖成功路径与兜底路径 ----
        // 成功路径：知识库中有匹配 → R3 生成回答
        QuestionReq req = new QuestionReq(
                "s-0001",
                "2021001",
                "图书馆今天几点关门？",
                List.of(),
                System.currentTimeMillis(),
                Map.of());
        AnswerResp resp = (AnswerResp) dispatcher.dispatch(com.campuswall.qa.application.RequestType.ASK, req);

        System.out.println("== 冒烟调用完成 ==");
        System.out.println("msgId      : " + resp.msgId());
        System.out.println("intent     : " + resp.intentType());
        System.out.println("isFallback : " + resp.isFallback());
        System.out.println("answer     : " + resp.answerText());

        // 兜底路径：知识库中无匹配 → R4 FALLBACK
        QuestionReq fallbackReq = new QuestionReq(
                "s-0001",
                "2021001",
                "火星上有没有外星人？",
                List.of(),
                System.currentTimeMillis(),
                Map.of());
        AnswerResp fallbackResp = (AnswerResp) dispatcher.dispatch(com.campuswall.qa.application.RequestType.ASK, fallbackReq);
        System.out.println("fallback   : " + fallbackResp.isFallback());
        System.out.println("SMOKE_FALLBACK_CHECK=" + (fallbackResp.isFallback() ? "FALLBACK" : "OK"));

        // 任务对象可单独驱动（供 SSE 场景使用）
        AnswerTask task = qaService.create(
                new com.campuswall.qa.domain.model.Session("s-0002", "2021002",
                        com.campuswall.qa.domain.model.SessionState.ACTIVE),
                "校园卡丢了去哪里补办？");
        task.run();
        System.out.println("taskState  : " + task.getState());

        // ---- 启动 HTTP 服务器（REST + SSE）----
        // 无 --server 参数时仅做冒烟验证后退出（供 build.ps1 / gate.ps1 冒烟检查）；
        // 带 --server 参数时启动 HTTP 服务常驻。
        boolean startServer = args != null && args.length > 0 && "--server".equals(args[0]);
        if (!startServer) {
            System.out.println("== 冒烟验证完成，未指定 --server，退出 ==");
            return;
        }

        QaController qaController = new QaController(qaService);
        FeedbackController feedbackController = new FeedbackController(feedbackService);
        OpsController opsController = new OpsController(opsService);

        int port = 8080;
        if (args != null && args.length > 1) {
            try {
                port = Integer.parseInt(args[1]);
            } catch (NumberFormatException ignored) {
                // 使用默认端口
            }
        }
        QaHttpServer httpServer = new QaHttpServer(qaController, feedbackController, opsController, port);
        try {
            httpServer.start();
            System.out.println("Web UI   : http://localhost:" + port + "/");
            System.out.println("HTTP API : http://localhost:" + port + "/api/qa/ask");
        } catch (Exception e) {
            System.err.println("HTTP server failed to start: " + e.getMessage());
        }
    }
}
