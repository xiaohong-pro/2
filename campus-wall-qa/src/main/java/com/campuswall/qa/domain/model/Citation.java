package com.campuswall.qa.domain.model;

/**
 * 引用条目（值对象）。
 * 对应类图 图 12：Citation 属性 citeId / postId / postUrl / score；
 * 由 Answer 组合持有，最终指向知识切片 Chunk（chunk → post 映射，P3.6）。
 * 业务规则 BR-01：回答必须标注校园墙公开帖子出处。
 */
public class Citation {

    private String citeId;
    /** 数据项 post_id String(16)，帖子编号。 */
    private String postId;
    /** 数据项 post_url String(200)，https 开头。 */
    private String postUrl;
    /** 数据项 score Float，0.0~1.0，检索相似度得分。 */
    private Float score;

    public Citation() {
    }

    public Citation(String citeId, String postId, String postUrl, Float score) {
        this.citeId = citeId;
        this.postId = postId;
        this.postUrl = postUrl;
        this.score = score;
    }

    public String getCiteId() {
        return citeId;
    }

    public void setCiteId(String citeId) {
        this.citeId = citeId;
    }

    public String getPostId() {
        return postId;
    }

    public void setPostId(String postId) {
        this.postId = postId;
    }

    public String getPostUrl() {
        return postUrl;
    }

    public void setPostUrl(String postUrl) {
        this.postUrl = postUrl;
    }

    public Float getScore() {
        return score;
    }

    public void setScore(Float score) {
        this.score = score;
    }
}
