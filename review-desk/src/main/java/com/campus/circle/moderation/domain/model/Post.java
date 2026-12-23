package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.enums.Action;

import java.time.LocalDateTime;

/**
 * 帖子（Post）——主系统投递审核任务的来源对象，审核台侧只读其快照字段。
 * <p>多重度：Post 1 — 0..* ReviewTask（一个帖子可因复审/申诉产生多个任务）。</p>
 */
public class Post {

    private final Long postId;
    private final Long authorId;
    private final String contentType;
    private final String content;
    private final LocalDateTime publishTime;
    /** 主系统回写后的当前可见性；创建后默认可见。 */
    private boolean visible = true;

    public Post(Long postId, Long authorId, String contentType, String content, LocalDateTime publishTime) {
        if (postId == null || authorId == null) {
            throw new IllegalArgumentException("postId / authorId 不能为空");
        }
        this.postId = postId;
        this.authorId = authorId;
        this.contentType = contentType == null ? "" : contentType;
        this.content = content == null ? "" : content;
        this.publishTime = publishTime;
    }

    public Long getPostId() {
        return postId;
    }

    public Long getAuthorId() {
        return authorId;
    }

    /** 内容类型：TEXT / IMAGE / VIDEO（图文、视频的初审超时阈值不同，PR-01）。 */
    public String getContentType() {
        return contentType;
    }

    public String getContent() {
        return content;
    }

    public LocalDateTime getPublishTime() {
        return publishTime;
    }

    public boolean isVisible() {
        return visible;
    }

    /**
     * 按处置结论回写可见性：放行则可见；驳回、删除、禁言建议均使帖子不可见，
     * 由主系统按回写结果同步（FR-05）。
     */
    public void applyDisposition(Action action) {
        if (action == null) {
            throw new IllegalArgumentException("处置动作不能为空");
        }
        this.visible = action == Action.PASS;
    }

    /** 申诉改判撤销后恢复可见。 */
    public void restoreVisibility() {
        this.visible = true;
    }
}
