package com.campuswall.qa.application.pipeline;

import com.campuswall.qa.api.contract.IRetriever;
import com.campuswall.qa.common.QaConstants;
import com.campuswall.qa.domain.model.Chunk;

import java.util.ArrayList;
import java.util.List;

/**
 * 混合检索与重排（SC 2.1.2 / HIPO IPO-2.1.2 / DFD 加工 P3.3、P3.4）。
 * 职责：向量召回 Top-2K + 关键词召回 Top-K → 去重 → 0.7/0.3 加权重排 → 截取 Top-K。
 */
public class HybridRetrieverService {

    private final IRetriever retriever;

    public HybridRetrieverService(IRetriever retriever) {
        this.retriever = retriever;
    }

    /**
     * 检索候选切片。
     *
     * @param rewritten 改写后的问题（F6）
     * @param topK      top_k
     * @return 按加权得分降序的候选切片列表（F12）
     */
    public List<Chunk> retrieve(String rewritten, int topK) {
        // 两路召回：向量 Top-2K、关键词 Top-K
        List<Chunk> candidates = retriever.hybridSearch(rewritten, topK * QaConstants.VECTOR_RECALL_FACTOR);
        List<Chunk> ranked = retriever.rerank(candidates, rewritten);
        if (ranked == null || ranked.isEmpty()) {
            return new ArrayList<>();
        }
        return ranked.size() > topK ? new ArrayList<>(ranked.subList(0, topK)) : ranked;
    }
}
