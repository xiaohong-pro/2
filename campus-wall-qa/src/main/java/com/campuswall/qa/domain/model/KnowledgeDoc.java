package com.campuswall.qa.domain.model;

import java.time.LocalDateTime;

/**
 * 知识文档。
 * 对应数据结构 KnowledgeDoc：doc_id + source_type + post_id + title + content + author_hash + publish_ts + index_version。
 * 对应数据流 F17 帖子 / 公告变更事件（E5 → P4）、加工 P4 知识检索与索引。
 */
public class KnowledgeDoc {

    private String docId;
    /** POST / ANNOUNCEMENT（仅校园墙公开内容，边界约束）。 */
    private String sourceType;
    private String postId;
    private String title;
    private String content;
    /** 作者匿名化哈希，不落明文用户信息。 */
    private String authorHash;
    private LocalDateTime publishTs;
    /** 数据项 index_version String(12)，v + 时间戳。 */
    private String indexVersion;

    public KnowledgeDoc() {
    }

    public KnowledgeDoc(String docId, String sourceType, String postId, String title, String content) {
        this.docId = docId;
        this.sourceType = sourceType;
        this.postId = postId;
        this.title = title;
        this.content = content;
    }

    public String getDocId() {
        return docId;
    }

    public void setDocId(String docId) {
        this.docId = docId;
    }

    public String getSourceType() {
        return sourceType;
    }

    public void setSourceType(String sourceType) {
        this.sourceType = sourceType;
    }

    public String getPostId() {
        return postId;
    }

    public void setPostId(String postId) {
        this.postId = postId;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getContent() {
        return content;
    }

    public void setContent(String content) {
        this.content = content;
    }

    public String getAuthorHash() {
        return authorHash;
    }

    public void setAuthorHash(String authorHash) {
        this.authorHash = authorHash;
    }

    public LocalDateTime getPublishTs() {
        return publishTs;
    }

    public void setPublishTs(LocalDateTime publishTs) {
        this.publishTs = publishTs;
    }

    public String getIndexVersion() {
        return indexVersion;
    }

    public void setIndexVersion(String indexVersion) {
        this.indexVersion = indexVersion;
    }
}
