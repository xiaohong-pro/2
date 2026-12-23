package com.campuswall.qa.support;

import com.campuswall.qa.api.contract.IAudit;
import com.campuswall.qa.api.contract.ILLMClient;
import com.campuswall.qa.api.contract.IRetriever;
import com.campuswall.qa.domain.model.AuditResult;
import com.campuswall.qa.domain.model.AuditStatus;
import com.campuswall.qa.domain.model.Chunk;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/**
 * 用例替身：以脚本化方式实现三个出向接口（Retriever / LLM / Audit），
 * 使问答编排可以在无外部依赖的前提下被完整驱动（对应图册 E3、E4 与 D3 的可控替身）。
 */
public final class Fakes {

    private Fakes() {
    }

    /** 固定返回给定切片的检索替身。 */
    public static final class FixedRetriever implements IRetriever {

        private final List<Chunk> chunks;

        public FixedRetriever(List<Chunk> chunks) {
            this.chunks = List.copyOf(chunks);
        }

        @Override
        public List<Chunk> hybridSearch(String rewrittenText, int topK) {
            return new ArrayList<>(chunks);
        }

        @Override
        public List<Chunk> rerank(List<Chunk> candidates, String rewrittenText) {
            List<Chunk> ranked = new ArrayList<>(candidates);
            ranked.sort((a, b) -> Float.compare(scoreOf(b), scoreOf(a)));
            return ranked;
        }

        private float scoreOf(Chunk chunk) {
            return chunk.getScore() == null ? 0f : chunk.getScore();
        }
    }

    /** 按设定结论返回的审核替身（默认放行）。 */
    public static final class ScriptedAudit implements IAudit {

        private AuditStatus status = AuditStatus.PASS;

        public void setStatus(AuditStatus status) {
            this.status = status;
        }

        @Override
        public AuditResult audit(String text) {
            return new AuditResult(status, "NONE", List.of());
        }
    }

    /** 可切换成功 / 失败的模型替身，成功时按空格切分逐 token 回调（模拟 SSE）。 */
    public static final class ScriptedLlm implements ILLMClient {

        private String answer = "图书馆 22:00 闭馆，可凭校园卡入馆";
        private boolean fail;

        public void setAnswer(String answer) {
            this.answer = answer;
        }

        public void setFail(boolean fail) {
            this.fail = fail;
        }

        @Override
        public void generateStream(String prompt, Consumer<String> onToken) {
            if (fail) {
                throw new IllegalStateException("模型服务不可用");
            }
            for (String token : answer.split(" ")) {
                onToken.accept(token + " ");
            }
        }
    }

    /** 构造一条知识切片（score 允许为 null，表示未经加权的原始命中）。 */
    public static Chunk chunk(String chunkId, String docId, String text, Float score) {
        return new Chunk(chunkId, docId, text, score);
    }
}
