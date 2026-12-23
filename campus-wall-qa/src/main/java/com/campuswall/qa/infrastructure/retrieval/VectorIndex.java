package com.campuswall.qa.infrastructure.retrieval;

import com.campuswall.qa.domain.model.Chunk;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 向量索引（D3 的检索视图）。
 * 对应类图 图 12：VectorIndex 属性 name / version，方法 upsert() / search()；
 * 组合关系 Chunk * —— 1 VectorIndex。
 *
 * <p>零第三方依赖实现：基于字符 n-gram 的 TF-IDF 向量 + 余弦相似度，
 * 并提供基于 n-gram 召回率的文本检索，在不接入 pgvector 的前提下提供可工作的语义检索能力。</p>
 */
public class VectorIndex {

    /** 索引名（如 campus_wall_chunks）。 */
    private String name;
    /** 索引版本（index_version，灰度切换用）。 */
    private Integer version;

    /** 已索引切片及其 TF-IDF 向量与 n-gram 集合。 */
    private final List<IndexedChunk> store = new ArrayList<>();
    /** n-gram → 全局文档频次，用于计算 IDF。 */
    private final Map<String, Integer> docFreq = new HashMap<>();
    /** n-gram → 维度下标。 */
    private final Map<String, Integer> vocab = new HashMap<>();

    public VectorIndex(String name, Integer version) {
        this.name = name;
        this.version = version;
    }

    /**
     * 写入 / 更新切片向量（P4 建索引）。
     * 每次 upsert 重建词汇表与 IDF，保证检索一致性。
     */
    public void upsert(List<Chunk> chunks) {
        if (chunks == null || chunks.isEmpty()) {
            store.clear();
            docFreq.clear();
            vocab.clear();
            return;
        }
        // 第一遍：收集所有 n-gram 并统计文档频次
        docFreq.clear();
        vocab.clear();
        for (Chunk chunk : chunks) {
            Map<String, Integer> grams = ngrams(chunk.getText());
            for (String g : grams.keySet()) {
                docFreq.merge(g, 1, Integer::sum);
            }
        }
        // 建立词汇表
        int idx = 0;
        for (String g : docFreq.keySet()) {
            vocab.put(g, idx++);
        }
        int dim = vocab.size();
        int n = chunks.size();
        // 第二遍：计算每个切片的 TF-IDF 向量并 L2 归一化
        store.clear();
        for (Chunk chunk : chunks) {
            Chunk copy = copyChunk(chunk);
            Map<String, Integer> grams = ngrams(chunk.getText());
            Set<String> gramSet = new HashSet<>(grams.keySet());
            float[] vec = new float[dim];
            for (Map.Entry<String, Integer> e : grams.entrySet()) {
                Integer vi = vocab.get(e.getKey());
                if (vi == null) {
                    continue;
                }
                double tf = 1.0 + Math.log(e.getValue());
                double idf = Math.log((double) (n + 1) / (docFreq.get(e.getKey()) + 1)) + 1.0;
                vec[vi] = (float) (tf * idf);
            }
            normalize(vec);
            store.add(new IndexedChunk(copy, vec, gramSet));
        }
    }

    /**
     * 向量相似检索（P3.3 向量召回支路）。
     * 用查询文本的 TF-IDF 向量与所有切片向量做点积（已归一化 = 余弦相似度）。
     */
    public List<Chunk> search(float[] queryVector, int topK) {
        if (queryVector == null || queryVector.length == 0 || store.isEmpty()) {
            return List.of();
        }
        List<Scored> scored = new ArrayList<>();
        for (IndexedChunk ic : store) {
            float score = dot(queryVector, ic.vector);
            ic.chunk.setScore(score);
            scored.add(new Scored(ic.chunk, score));
        }
        return topK(scored, topK);
    }

    /**
     * 基于文本 n-gram 召回率的检索（零第三方依赖的主检索路径）。
     * 得分 = 0.5 × 召回率 + 0.5 × 余弦相似度，兼顾匹配广度与语义相关度。
     */
    public List<Chunk> searchByText(String text, int topK) {
        if (text == null || text.isBlank() || store.isEmpty()) {
            return List.of();
        }
        Set<String> queryGrams = ngrams(text).keySet();
        float[] queryVec = vectorize(text);
        List<Scored> scored = new ArrayList<>();
        for (IndexedChunk ic : store) {
            float recall = recall(queryGrams, ic.grams);
            float cosine = dot(queryVec, ic.vector);
            // 召回率权重更高，确保命中关键术语的切片得分靠前
            float score = 0.6f * recall + 0.4f * cosine;
            ic.chunk.setScore(score);
            scored.add(new Scored(ic.chunk, score));
        }
        return topK(scored, topK);
    }

    private List<Chunk> topK(List<Scored> scored, int topK) {
        scored.sort((a, b) -> Float.compare(b.score, a.score));
        int limit = Math.min(topK, scored.size());
        List<Chunk> result = new ArrayList<>(limit);
        for (int i = 0; i < limit; i++) {
            result.add(scored.get(i).chunk);
        }
        return result;
    }

    /** 召回率：查询 n-gram 中出现在切片里的比例。 */
    private float recall(Set<String> queryGrams, Set<String> chunkGrams) {
        if (queryGrams.isEmpty()) {
            return 0f;
        }
        int hit = 0;
        for (String g : queryGrams) {
            if (chunkGrams.contains(g)) {
                hit++;
            }
        }
        return (float) hit / queryGrams.size();
    }

    /** 计算查询文本的 TF-IDF 向量（与 upsert 一致的 n-gram 方案）。 */
    public float[] vectorize(String text) {
        if (text == null || text.isEmpty() || vocab.isEmpty()) {
            return new float[0];
        }
        Map<String, Integer> grams = ngrams(text);
        float[] vec = new float[vocab.size()];
        int n = store.isEmpty() ? 1 : store.size();
        for (Map.Entry<String, Integer> e : grams.entrySet()) {
            Integer vi = vocab.get(e.getKey());
            if (vi == null) {
                continue;
            }
            double tf = 1.0 + Math.log(e.getValue());
            int df = docFreq.getOrDefault(e.getKey(), 0);
            double idf = Math.log((double) (n + 1) / (df + 1)) + 1.0;
            vec[vi] = (float) (tf * idf);
        }
        normalize(vec);
        return vec;
    }

    /** 字符 unigram + bigram 特征（中文按字符切分即可，无需分词器）。 */
    private Map<String, Integer> ngrams(String text) {
        Map<String, Integer> freq = new HashMap<>();
        if (text == null) {
            return freq;
        }
        String t = text.toLowerCase();
        for (int i = 0; i < t.length(); i++) {
            char ch = t.charAt(i);
            if (Character.isWhitespace(ch)) {
                continue;
            }
            String uni = String.valueOf(ch);
            freq.merge(uni, 1, Integer::sum);
            if (i + 1 < t.length()) {
                char ch2 = t.charAt(i + 1);
                if (!Character.isWhitespace(ch2)) {
                    String bi = uni + ch2;
                    freq.merge(bi, 1, Integer::sum);
                }
            }
        }
        return freq;
    }

    private void normalize(float[] vec) {
        double sum = 0.0;
        for (float v : vec) {
            sum += (double) v * v;
        }
        if (sum == 0.0) {
            return;
        }
        double norm = Math.sqrt(sum);
        for (int i = 0; i < vec.length; i++) {
            vec[i] = (float) (vec[i] / norm);
        }
    }

    private float dot(float[] a, float[] b) {
        int len = Math.min(a.length, b.length);
        float s = 0.0f;
        for (int i = 0; i < len; i++) {
            s += a[i] * b[i];
        }
        return s;
    }

    /** 深拷贝 Chunk 的业务字段（不含 score，由检索结果赋值）。 */
    private Chunk copyChunk(Chunk src) {
        Chunk c = new Chunk(src.getChunkId(), src.getDocId(), src.getText(), src.getScore());
        c.setTitle(src.getTitle());
        c.setSourceType(src.getSourceType());
        c.setSourceUrl(src.getSourceUrl());
        return c;
    }

    public String getName() {
        return name;
    }

    public Integer getVersion() {
        return version;
    }

    public void setVersion(Integer version) {
        this.version = version;
    }

    public int size() {
        return store.size();
    }

    /** 内部结构：切片 + 向量 + n-gram 集合。 */
    private static final class IndexedChunk {
        final Chunk chunk;
        final float[] vector;
        final Set<String> grams;

        IndexedChunk(Chunk chunk, float[] vector, Set<String> grams) {
            this.chunk = chunk;
            this.vector = vector;
            this.grams = grams;
        }
    }

    /** 检索中间结果。 */
    private static final class Scored {
        final Chunk chunk;
        final float score;

        Scored(Chunk chunk, float score) {
            this.chunk = chunk;
            this.score = score;
        }
    }
}
