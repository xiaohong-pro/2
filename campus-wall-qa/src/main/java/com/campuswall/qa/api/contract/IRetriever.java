package com.campuswall.qa.api.contract;

import com.campuswall.qa.domain.model.Chunk;

import java.util.List;

/**
 * 检索接口。
 * 对应组件图 图 13：RetrievalService 实现 IRetriever；问答编排服务依赖该接口，
 * 从而替换向量库 / 关键词引擎而不影响编排逻辑（依赖倒置）。
 * 对应加工 P3.3 混合检索、P3.4 结果重排。
 */
public interface IRetriever {

    /** 向量召回 Top-2K + 关键词召回 Top-K，按 doc_id 去重后加权合并。 */
    List<Chunk> hybridSearch(String rewrittenText, int topK);

    /** 加权重排：0.7×向量分 + 0.3×关键词分，截取前 K 条。 */
    List<Chunk> rerank(List<Chunk> candidates, String rewrittenText);
}
