package com.campuswall.qa.domain.model;

/**
 * 知识切片（检索最小单元）。
 * 对应类图 图 12：Chunk 属性 chunkId / docId / text；组合关系 Chunk * —— 1 VectorIndex。
 * 对应数据流 F12 候选文档集（[chunk_id + text + score]）、数据存储 D3 知识库与向量索引。
 */
public class Chunk {

    /** 数据项 chunk_id String(32)，全局唯一。 */
    private String chunkId;
    /** 数据项 doc_id String(32)，所属知识文档。 */
    private String docId;
    /** 切片原文，注入 Prompt 的知识片段。 */
    private String text;
    /** 加权相似度得分（0.7×向量分 + 0.3×关键词分），来自 F12。 */
    private Float score;
    /** 知识条目标题，用于引用展示（BR-01 出处标注）。 */
    private String title;
    /** 数据项 source_type Enum：POST / ANNOUNCEMENT / KNOWLEDGE。 */
    private String sourceType;
    /** 数据项 source_url String(500)，校园墙帖子或知识库链接。 */
    private String sourceUrl;

    public Chunk() {
    }

    public Chunk(String chunkId, String docId, String text, Float score) {
        this.chunkId = chunkId;
        this.docId = docId;
        this.text = text;
        this.score = score;
    }

    public String getChunkId() {
        return chunkId;
    }

    public void setChunkId(String chunkId) {
        this.chunkId = chunkId;
    }

    public String getDocId() {
        return docId;
    }

    public void setDocId(String docId) {
        this.docId = docId;
    }

    public String getText() {
        return text;
    }

    public void setText(String text) {
        this.text = text;
    }

    public Float getScore() {
        return score;
    }

    public void setScore(Float score) {
        this.score = score;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getSourceType() {
        return sourceType;
    }

    public void setSourceType(String sourceType) {
        this.sourceType = sourceType;
    }

    public String getSourceUrl() {
        return sourceUrl;
    }

    public void setSourceUrl(String sourceUrl) {
        this.sourceUrl = sourceUrl;
    }
}
