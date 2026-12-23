package com.campuswall.qa;

import com.campuswall.qa.application.AnswerTask;
import com.campuswall.qa.application.RequestValidator;
import com.campuswall.qa.application.cache.SemanticCache;
import com.campuswall.qa.application.pipeline.AuditCitationService;
import com.campuswall.qa.application.pipeline.HybridRetrieverService;
import com.campuswall.qa.application.pipeline.LlmStreamService;
import com.campuswall.qa.application.pipeline.ProblemPreprocessor;
import com.campuswall.qa.application.pipeline.PromptAssembler;
import com.campuswall.qa.application.pipeline.ResponseAssembler;
import com.campuswall.qa.domain.model.Answer;
import com.campuswall.qa.domain.model.AuditStatus;
import com.campuswall.qa.domain.model.Chunk;
import com.campuswall.qa.domain.model.IntentType;
import com.campuswall.qa.domain.model.Message;
import com.campuswall.qa.domain.model.Question;
import com.campuswall.qa.domain.model.Session;
import com.campuswall.qa.domain.model.SessionState;
import com.campuswall.qa.domain.model.TaskState;
import com.campuswall.qa.infrastructure.persistence.InMemoryRepositories;
import com.campuswall.qa.support.Fakes;
import com.campuswall.qa.support.TestKit;

import java.util.ArrayList;
import java.util.List;

/**
 * 问答编排用例：覆盖图册判定表 R1~R5、状态图异常链路与 P3.x 加工协作，
 * 对应 gate-matrix.json 中的 R1~R7 必需条目。
 */
public final class QaPipelineTest {

    /** 一次用例的装配上下文（每个用例独立，避免状态串扰）。 */
    private static final class Wiring {

        private final InMemoryRepositories.InMemorySessionRepository sessions = new InMemoryRepositories.InMemorySessionRepository();
        private final InMemoryRepositories.InMemoryFeedbackRepository feedbacks = new InMemoryRepositories.InMemoryFeedbackRepository();
        private final InMemoryRepositories.InMemoryMessageRepository messages = new InMemoryRepositories.InMemoryMessageRepository();
        private final SemanticCache cache = new SemanticCache();
        private final Fakes.ScriptedAudit audit = new Fakes.ScriptedAudit();
        private final Fakes.ScriptedLlm llm = new Fakes.ScriptedLlm();

        private List<Chunk> chunks = enoughChunks();
        private IntentType intent = IntentType.FACT;

        private AnswerTask task(String sessionId, String text) {
            AnswerTask task = new AnswerTask(sessionId, text);
            task.setValidator(new RequestValidator(sessions));
            task.setPreprocessor(new ProblemPreprocessor() {
                @Override
                public Question preprocess(Question question, List<Message> history) {
                    question.normalize();
                    question.setIntent(intent);
                    return question;
                }
            });
            task.setRetriever(new HybridRetrieverService(new Fakes.FixedRetriever(chunks)));
            task.setPromptBuilder(new PromptAssembler("qa-citation-v1"));
            task.setLlmStream(new LlmStreamService(llm));
            task.setCitationService(new AuditCitationService());
            task.setAuditClient(audit);
            task.setCache(cache);
            task.setMessageRepository(messages);
            task.setFeedbackRepository(feedbacks);
            task.setResponseAssembler(new ResponseAssembler());
            return task;
        }
    }

    /** 6 条候选切片，得分 0.90~0.40，保证满足判定表条件桩 C3（≥ K 且最高分 ≥ 0.35）。 */
    private static List<Chunk> enoughChunks() {
        List<Chunk> chunks = new ArrayList<>();
        for (int i = 1; i <= 6; i++) {
            chunks.add(Fakes.chunk("c" + i, "d" + i, "图书馆开放时间说明 " + i, 1.0f - i * 0.1f));
        }
        return chunks;
    }

    /** 组装全部用例。 */
    public List<TestKit.Result> run() {
        TestKit kit = new TestKit();

        kit.add("TC-R1", "R1", () -> {
            Wiring w = new Wiring();
            w.sessions.save(new Session("s-r1", "u1", SessionState.EXPIRED));
            AnswerTask task = w.task("s-r1", "图书馆几点关门");
            task.run();
            TestKit.assertEquals(TaskState.REJECTED, task.getState(), "R1 令牌失效应置为已拒绝");
            TestKit.assertTrue(Boolean.TRUE.equals(task.getAnswer().getIsFallback()), "R1 拒绝话术应标记为兜底");
            TestKit.assertTrue(w.messages.findByMsgId(task.getAnswer().getMsgId()).isEmpty(), "R1 拒绝时不应落库回答");
        });

        kit.add("TC-R2", "R2", () -> {
            Wiring w = new Wiring();
            Answer cached = new Answer("m-cached", "s-r2", "缓存命中的回答");
            w.cache.put(w.cache.key("图书馆几点关门", "s-r2", null), cached);
            AnswerTask task = w.task("s-r2", "图书馆几点关门");
            task.run();
            TestKit.assertEquals(TaskState.COMPLETED, task.getState(), "R2 缓存命中应直接完成");
            TestKit.assertTrue(task.getAnswer() == cached, "R2 应复用缓存回答实例并保持原引用");
        });

        kit.add("TC-R3", "R3", () -> {
            Wiring w = new Wiring();
            AnswerTask task = w.task("s-r3", "图书馆几点关门");
            task.setTopK(5);
            task.run();
            TestKit.assertEquals(TaskState.COMPLETED, task.getState(), "R3 标准路径应完成");
            TestKit.assertFalse(Boolean.TRUE.equals(task.getAnswer().getIsFallback()), "R3 回答不应为兜底");
            TestKit.assertEquals(5, task.getAnswer().citations().size(), "R3 FACT 回答应为 Top-5 候选各标注一条引用");
            TestKit.assertNotNull(task.getAnswer().getLatencyMs(), "R3 应记录端到端时延");
            TestKit.assertTrue(w.messages.findByMsgId(task.getAnswer().getMsgId()).isPresent(), "R3 回答应落库 D2");
            TestKit.assertNotNull(w.cache.get(w.cache.key("图书馆几点关门", "s-r3", IntentType.FACT)), "R3 完成后应写入语义缓存");
        });

        kit.add("TC-R4", "R4", () -> {
            Wiring w = new Wiring();
            w.chunks = List.of(Fakes.chunk("c1", "d1", "只有一条候选", 0.50f));
            AnswerTask task = w.task("s-r4", "食堂几点开门");
            task.run();
            TestKit.assertEquals(TaskState.FALLBACK, task.getState(), "R4 候选不足应兜底");
            TestKit.assertTrue(Boolean.TRUE.equals(task.getAnswer().getIsFallback()), "R4 回答应标记为兜底");
            TestKit.assertTrue(w.feedbacks.updateUnsolvedStatus(task.getAnswer().getMsgId(), "IGNORED"),
                    "R4 兜底应沉淀未解决问答到 D5");
        });

        kit.add("TC-R5", "R5", () -> {
            Wiring w = new Wiring();
            w.intent = IntentType.CHITCHAT;
            AnswerTask task = w.task("s-r5", "你好呀");
            task.run();
            TestKit.assertEquals(TaskState.COMPLETED, task.getState(), "R5 非事实类也应完成");
            TestKit.assertEquals(0, task.getAnswer().citations().size(), "R5 非事实类意图不应标注帖子出处");
        });

        kit.add("TC-R6", "R6", () -> {
            Wiring w = new Wiring();
            w.audit.setStatus(AuditStatus.REVIEW);
            AnswerTask task = w.task("s-r6", "图书馆几点关门");
            task.run();
            TestKit.assertEquals(TaskState.BLOCKED, task.getState(), "审核未放行应置为已拦截");
            TestKit.assertTrue(Boolean.TRUE.equals(task.getAnswer().getIsFallback()), "拦截话术应标记为兜底");
        });

        kit.add("TC-R7", "R7", () -> {
            Wiring w = new Wiring();
            w.llm.setFail(true);
            AnswerTask task = w.task("s-r7", "图书馆几点关门");
            TestKit.assertThrows(IllegalStateException.class, task::run, "模型异常应向上抛出");
            TestKit.assertEquals(TaskState.FAILED, task.getState(), "模型异常应置为已失败");
        });

        kit.add("TC-RETRY", "R7", () -> {
            Wiring w = new Wiring();
            w.llm.setFail(true);
            AnswerTask task = w.task("s-retry", "图书馆几点关门");
            try {
                task.run();
            } catch (IllegalStateException expected) {
                TestKit.assertEquals(TaskState.FAILED, task.getState(), "首次执行应失败");
            }
            w.llm.setFail(false);
            task.retry();
            TestKit.assertEquals(TaskState.COMPLETED, task.getState(), "重试后应完成");
        });

        kit.add("TC-CANCEL", "R7", () -> {
            Wiring w = new Wiring();
            AnswerTask cancelled = w.task("s-cancel", "图书馆几点关门");
            cancelled.cancel();
            TestKit.assertEquals(TaskState.FAILED, cancelled.getState(), "非终态任务取消应置为已失败");

            AnswerTask completed = w.task("s-cancel-2", "图书馆几点关门");
            completed.run();
            completed.cancel();
            TestKit.assertEquals(TaskState.COMPLETED, completed.getState(), "终态任务取消不应改变状态");
        });

        kit.add("TC-STREAM", "R3", () -> {
            Wiring w = new Wiring();
            AnswerTask task = w.task("s-stream", "图书馆几点关门");
            StringBuilder sink = new StringBuilder();
            task.setTokenSink(sink::append);
            task.run();
            TestKit.assertEquals(TaskState.COMPLETED, task.getState(), "SSE 场景任务应完成");
            TestKit.assertTrue(sink.length() > 0, "增量 token 应通过 tokenSink 下发（F10）");
        });

        return kit.run();
    }
}
