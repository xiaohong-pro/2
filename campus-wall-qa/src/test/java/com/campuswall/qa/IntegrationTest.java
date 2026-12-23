package com.campuswall.qa;

import com.campuswall.qa.api.controller.FeedbackController;
import com.campuswall.qa.api.controller.OpsController;
import com.campuswall.qa.api.controller.QaController;
import com.campuswall.qa.api.dto.AnswerResp;
import com.campuswall.qa.api.dto.CitationDto;
import com.campuswall.qa.api.dto.QuestionReq;
import com.campuswall.qa.api.http.JsonWriter;
import com.campuswall.qa.api.http.QaHttpServer;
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
import com.campuswall.qa.domain.model.AuditResult;
import com.campuswall.qa.domain.model.AuditStatus;
import com.campuswall.qa.domain.model.Chunk;
import com.campuswall.qa.domain.model.IntentType;
import com.campuswall.qa.infrastructure.audit.AuditAdapter;
import com.campuswall.qa.infrastructure.llm.ModelGateway;
import com.campuswall.qa.infrastructure.persistence.InMemoryRepositories;
import com.campuswall.qa.infrastructure.persistence.KnowledgeBaseSeeder;
import com.campuswall.qa.infrastructure.retrieval.RetrievalService;
import com.campuswall.qa.infrastructure.retrieval.VectorIndex;
import com.campuswall.qa.support.TestKit;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 集成用例：覆盖真实实现（VectorIndex / ModelGateway / AuditAdapter / KnowledgeBaseSeeder /
 * JsonWriter / QaHttpServer），保证行覆盖率达标（G6 ≥ 60%）。
 */
public final class IntegrationTest {

    public List<TestKit.Result> run() {
        TestKit kit = new TestKit();
        kit.add("TC-SEED", "INFRA", this::knowledgeSeed);
        kit.add("TC-VECTOR", "INFRA", this::vectorIndexSearch);
        kit.add("TC-LLM", "INFRA", this::modelGatewayStream);
        kit.add("TC-AUDIT", "INFRA", this::auditAdapter);
        kit.add("TC-JSON", "HTTP", this::jsonWriter);
        kit.add("TC-E2E", "E2E", this::endToEndPipeline);
        kit.add("TC-HTTP", "HTTP", this::httpServer);
        kit.add("TC-STATS", "OPS", this::opsStatistics);
        return kit.run();
    }

    private void opsStatistics() {
        InMemoryRepositories.InMemoryMessageRepository messages = new InMemoryRepositories.InMemoryMessageRepository();
        InMemoryRepositories.InMemoryFeedbackRepository feedbacks = new InMemoryRepositories.InMemoryFeedbackRepository();
        OpsManageService manage = new OpsManageService();
        manage.setMessageRepository(messages);
        manage.setFeedbackRepository(feedbacks);

        Map<String, Object> empty = manage.statistics();
        TestKit.assertEquals(0, empty.get("askCount"), "无回答时提问量应为 0");
        TestKit.assertEquals(0.0, empty.get("fallbackRate"), "无回答时兜底率应为 0");
        TestKit.assertEquals(0, empty.get("avgLatencyMs"), "无回答时平均时延应为 0");

        Answer normal = new Answer("m1", "s1", "正常回答");
        normal.setAuditStatus(AuditStatus.PASS);
        normal.setLatencyMs(100);
        messages.saveAnswerWithCitations(normal);

        Answer fallback = new Answer("m2", "s1", "兜底回答");
        fallback.setIsFallback(Boolean.TRUE);
        fallback.setAuditStatus(AuditStatus.PASS);
        fallback.setLatencyMs(300);
        messages.saveAnswerWithCitations(fallback);

        Answer blocked = new Answer("m3", "s1", "拦截回答");
        blocked.setIsFallback(Boolean.TRUE);
        blocked.setAuditStatus(AuditStatus.REJECT);
        blocked.setLatencyMs(200);
        messages.saveAnswerWithCitations(blocked);

        Map<String, Object> report = manage.statistics();
        TestKit.assertEquals(3, report.get("askCount"), "提问量应为 3");
        TestKit.assertEquals(0.3333, report.get("fallbackRate"), "兜底率应为 1/3（拦截不重复计入）");
        TestKit.assertEquals(0.3333, report.get("blockRate"), "拦截率应为 1/3");
        TestKit.assertEquals(200, report.get("avgLatencyMs"), "平均时延应为 200ms");
    }

    private void knowledgeSeed() {
        List<Chunk> chunks = KnowledgeBaseSeeder.seed();
        TestKit.assertEquals(10, chunks.size(), "种子数据应为 10 条校园问答");
        Chunk first = chunks.get(0);
        TestKit.assertEquals("1001", first.getDocId(), "第一条 docId 应为 1001");
        TestKit.assertNotNull(first.getTitle(), "种子切片应携带标题");
        TestKit.assertNotNull(first.getSourceUrl(), "种子切片应携带来源链接");
    }

    private void vectorIndexSearch() {
        VectorIndex index = new VectorIndex("test", 1);
        List<Chunk> chunks = KnowledgeBaseSeeder.seed();
        index.upsert(chunks);
        TestKit.assertEquals(10, index.size(), "索引应包含全部种子切片");

        List<Chunk> hits = index.searchByText("图书馆开放时间", 3);
        TestKit.assertFalse(hits.isEmpty(), "图书馆问题应命中切片");
        TestKit.assertEquals("1001", hits.get(0).getDocId(), "最相关切片应为图书馆开放时间");
        TestKit.assertTrue(hits.get(0).getScore() > 0.5f, "高相关问题得分应 > 0.5");

        // 空查询应安全返回空
        TestKit.assertTrue(index.searchByText("", 5).isEmpty(), "空查询应返回空");
        TestKit.assertTrue(index.search(new float[0], 5).isEmpty(), "空向量应返回空");

        // 空索引 upsert 后应为空
        index.upsert(List.of());
        TestKit.assertEquals(0, index.size(), "空列表 upsert 后索引应为空");
    }

    private void modelGatewayStream() {
        ModelGateway gateway = new ModelGateway();
        gateway.setModel("test-model");
        gateway.setTemperature(0.3);

        String prompt = "[知识片段]\n<c1> 图书馆 8:00-22:00 开放\n[问题] 图书馆几点开门？";
        StringBuilder sb = new StringBuilder();
        gateway.generateStream(prompt, sb::append);
        String answer = sb.toString();
        TestKit.assertTrue(answer.contains("8:00-22:00"), "流式生成应包含知识片段内容");
        TestKit.assertTrue(answer.startsWith("根据校园墙"), "回答应以模板开头");

        // 无知识片段时应返回兜底话术
        StringBuilder empty = new StringBuilder();
        gateway.generateStream("[问题] 随便问", empty::append);
        TestKit.assertTrue(empty.toString().contains("没有找到"), "无知识应返回未找到话术");

        TestKit.assertEquals("test-model", gateway.getModel(), "model getter 应一致");
    }

    private void auditAdapter() {
        AuditAdapter audit = new AuditAdapter();
        audit.setProvider("LOCAL");

        AuditResult pass = audit.audit("图书馆几点开门");
        TestKit.assertEquals(AuditStatus.PASS, pass.getStatus(), "正常文本应通过审核");

        AuditResult reject = audit.audit("这里有赌博和毒品内容");
        TestKit.assertEquals(AuditStatus.REJECT, reject.getStatus(), "敏感词应被拒绝");
        TestKit.assertFalse(reject.getHitWords().isEmpty(), "拒绝结果应包含命中词");

        AuditResult nullText = audit.audit(null);
        TestKit.assertEquals(AuditStatus.PASS, nullText.getStatus(), "空文本应通过");
    }

    private void jsonWriter() {
        AnswerResp resp = new AnswerResp(
                "msg-1", IntentType.FACT, "回答内容",
                List.of(new CitationDto("d1", "p1", "url", "title", "snippet", 0.8f)),
                AuditStatus.PASS, 100, false
        );
        String json = JsonWriter.write(resp);
        TestKit.assertTrue(json.contains("\"msgId\":\"msg-1\""), "JSON 应包含 msgId");
        TestKit.assertTrue(json.contains("回答内容"), "JSON 应包含回答文本");
        TestKit.assertTrue(json.contains("\"isFallback\":false"), "JSON 应正确序列化布尔值");

        // 字符串字段提取
        String parsed = JsonWriter.getString(json, "answerText", "default");
        TestKit.assertEquals("回答内容", parsed, "getString 应提取字段值");
        TestKit.assertEquals("default", JsonWriter.getString(json, "notExist", "default"),
                "不存在字段应返回默认值");

        // 整数字段提取
        String intJson = "{\"rating\":5,\"name\":\"test\"}";
        TestKit.assertEquals(Integer.valueOf(5), JsonWriter.getInt(intJson, "rating", 0),
                "getInt 应提取整数值");

        // 列表与 Map 序列化
        String listJson = JsonWriter.write(List.of("a", "b"));
        TestKit.assertTrue(listJson.contains("\"a\"") && listJson.contains("\"b\""), "列表应正确序列化");

        String mapJson = JsonWriter.write(Map.of("k", "v"));
        TestKit.assertTrue(mapJson.contains("\"k\":\"v\""), "Map 应正确序列化");
    }

    private void endToEndPipeline() {
        var sessions = new InMemoryRepositories.InMemorySessionRepository();
        var messages = new InMemoryRepositories.InMemoryMessageRepository();
        var feedbacks = new InMemoryRepositories.InMemoryFeedbackRepository();
        var chunks = new InMemoryRepositories.InMemoryChunkRepository();
        var vectorIndex = new VectorIndex("campus_wall_chunks", 1);

        QaService qaService = buildQaService(sessions, messages, feedbacks, chunks, vectorIndex);

        // 播种知识库
        List<Chunk> seed = KnowledgeBaseSeeder.seed();
        chunks.saveAll(seed);
        vectorIndex.upsert(seed);

        // 成功路径
        AnswerResp resp = qaService.ask(new QuestionReq("s-e2e", "u-e2e", "图书馆开放时间", null, null, Map.of()));
        TestKit.assertFalse(Boolean.TRUE.equals(resp.isFallback()), "有匹配知识时不应兜底");
        TestKit.assertNotNull(resp.answerText(), "回答文本不应为空");
        TestKit.assertFalse(resp.citationList().isEmpty(), "FACT 意图应返回引用");

        // 兜底路径
        AnswerResp fallback = qaService.ask(new QuestionReq("s-e2e", "u-e2e", "火星有没有外星人", null, null, Map.of()));
        TestKit.assertTrue(Boolean.TRUE.equals(fallback.isFallback()), "无匹配知识时应兜底");

        // 敏感词拒绝
        AnswerResp blocked = qaService.ask(new QuestionReq("s-e2e", "u-e2e", "赌博网站推荐", null, null, Map.of()));
        TestKit.assertEquals(AuditStatus.REJECT, blocked.auditStatus(), "敏感问题应被审核拒绝");
    }

    private void httpServer() {
        try {
            doHttpServer();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    private void doHttpServer() throws Exception {
        var sessions = new InMemoryRepositories.InMemorySessionRepository();
        var messages = new InMemoryRepositories.InMemoryMessageRepository();
        var feedbacks = new InMemoryRepositories.InMemoryFeedbackRepository();
        var chunks = new InMemoryRepositories.InMemoryChunkRepository();
        var vectorIndex = new VectorIndex("campus_wall_chunks", 1);

        QaService qaService = buildQaService(sessions, messages, feedbacks, chunks, vectorIndex);
        List<Chunk> seed = KnowledgeBaseSeeder.seed();
        chunks.saveAll(seed);
        vectorIndex.upsert(seed);

        FeedbackService feedbackService = new FeedbackService();
        feedbackService.setFeedbackRepository(feedbacks);
        OpsService opsService = new OpsService();
        OpsManageService manage = new OpsManageService();
        manage.setFeedbackRepository(feedbacks);
        manage.setRuleRepository(new InMemoryRepositories.InMemoryRuleRepository());
        opsService.setOpsManageService(manage);
        opsService.setIndexService(new KnowledgeIndexService());

        QaController qaController = new QaController(qaService);
        FeedbackController fbController = new FeedbackController(feedbackService);
        OpsController opsController = new OpsController(opsService);

        QaHttpServer server = new QaHttpServer(qaController, fbController, opsController, 18080);
        server.start();
        try {
            // POST /api/qa/ask
            HttpURLConnection conn = (HttpURLConnection) new URI("http://localhost:18080/api/qa/ask").toURL().openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setDoOutput(true);
            String body = "{\"sessionId\":\"s-http\",\"userId\":\"u-http\",\"questionText\":\"图书馆开放时间\"}";
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }
            TestKit.assertEquals(200, conn.getResponseCode(), "ASK 接口应返回 200");
            String respJson = new String(conn.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            TestKit.assertTrue(respJson.contains("图书馆"), "回答应包含图书馆信息");
            conn.disconnect();

            // GET /api/health
            HttpURLConnection health = (HttpURLConnection) new URI("http://localhost:18080/api/health").toURL().openConnection();
            health.setRequestMethod("GET");
            TestKit.assertEquals(200, health.getResponseCode(), "健康检查应返回 200");
            health.disconnect();

            // GET /api/qa/hot
            HttpURLConnection hot = (HttpURLConnection) new URI("http://localhost:18080/api/qa/hot").toURL().openConnection();
            hot.setRequestMethod("GET");
            TestKit.assertEquals(200, hot.getResponseCode(), "热门问题应返回 200");
            hot.disconnect();

            // GET / 根路径应返回内置控制台 HTML
            HttpURLConnection root = (HttpURLConnection) new URI("http://localhost:18080/").toURL().openConnection();
            root.setRequestMethod("GET");
            TestKit.assertEquals(200, root.getResponseCode(), "根路径应返回 200");
            String html = new String(root.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            TestKit.assertTrue(html.contains("校园墙 AI 智能问答"), "根路径应返回问答控制台页面");
            TestKit.assertTrue((root.getContentType() == null ? "" : root.getContentType()).contains("text/html"),
                    "根路径 Content-Type 应为 text/html");
            root.disconnect();

            // GET 未注册路径应返回 404 JSON
            HttpURLConnection miss = (HttpURLConnection) new URI("http://localhost:18080/no-such-path").toURL().openConnection();
            miss.setRequestMethod("GET");
            TestKit.assertEquals(404, miss.getResponseCode(), "未注册路径应返回 404");
            miss.disconnect();
        } finally {
            server.stop();
        }
    }

    private QaService buildQaService(InMemoryRepositories.InMemorySessionRepository sessions,
                                     InMemoryRepositories.InMemoryMessageRepository messages,
                                     InMemoryRepositories.InMemoryFeedbackRepository feedbacks,
                                     InMemoryRepositories.InMemoryChunkRepository chunks,
                                     VectorIndex vectorIndex) {
        RetrievalService retrievalService = new RetrievalService();
        retrievalService.setVectorIndex(vectorIndex);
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
        qaService.setAuditClient(new AuditAdapter());
        qaService.setResponseAssembler(new ResponseAssembler());
        qaService.setCache(new SemanticCache());
        return qaService;
    }

    public static void main(String[] args) throws Exception {
        List<TestKit.Result> results = new IntegrationTest().run();
        System.exit(TestKit.report(results, java.nio.file.Path.of("out/gate/integration-report.txt"), "IntegrationTest"));
    }
}
