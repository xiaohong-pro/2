package com.campuswall.qa.infrastructure.retrieval;

import com.campuswall.qa.api.contract.IRetriever;
import com.campuswall.qa.common.QaConstants;
import com.campuswall.qa.domain.model.Chunk;
import com.campuswall.qa.domain.repository.ChunkRepository;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 检索服务（组件图 RetrievalService，实现 IRetriever；部署图容器 RetrievalService）。
 * 混合检索：向量 Top-2K + 关键词 Top-K → 按 doc_id 去重 → 0.7/0.3 加权重排。
 */
public class RetrievalService implements IRetriever {

    private VectorIndex vectorIndex;
    private ChunkRepository chunkRepository;

    @Override
    public List<Chunk> hybridSearch(String rewrittenText, int topK) {
        List<Chunk> vectorHits = vectorIndex.searchByText(rewrittenText, topK);
        List<Chunk> keywordHits = chunkRepository.searchByKeyword(rewrittenText, topK);

        Map<String, Chunk> merged = new LinkedHashMap<>();
        for (Chunk chunk : vectorHits) {
            chunk.setScore(chunk.getScore() == null ? 0f : chunk.getScore() * QaConstants.VECTOR_WEIGHT);
            merged.put(chunk.getDocId(), chunk);
        }
        for (Chunk chunk : keywordHits) {
            float weighted = chunk.getScore() == null ? 0f : chunk.getScore() * QaConstants.KEYWORD_WEIGHT;
            Chunk exists = merged.get(chunk.getDocId());
            if (exists == null) {
                chunk.setScore(weighted);
                merged.put(chunk.getDocId(), chunk);
            } else {
                exists.setScore(exists.getScore() + weighted);
            }
        }
        return new ArrayList<>(merged.values());
    }

    @Override
    public List<Chunk> rerank(List<Chunk> candidates, String rewrittenText) {
        List<Chunk> ranked = new ArrayList<>(candidates);
        ranked.sort((a, b) -> Float.compare(value(b), value(a)));
        return ranked;
    }

    private float value(Chunk chunk) {
        return chunk.getScore() == null ? 0f : chunk.getScore();
    }

    /** 问题向量化（零第三方依赖：复用 VectorIndex 的 TF-IDF 向量）。 */
    private float[] embed(String text) {
        return vectorIndex.vectorize(text);
    }

    public void setVectorIndex(VectorIndex vectorIndex) {
        this.vectorIndex = vectorIndex;
    }

    public void setChunkRepository(ChunkRepository chunkRepository) {
        this.chunkRepository = chunkRepository;
    }
}
