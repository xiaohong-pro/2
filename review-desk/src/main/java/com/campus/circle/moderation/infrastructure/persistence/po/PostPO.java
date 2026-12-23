package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.TableName;

import java.time.LocalDateTime;

/** post 表 PO（联合主键 post_id + content_version，读写均走自定义 SQL）。 */
@TableName("post")
public class PostPO {
    public Long postId;
    public Integer contentVersion;
    public Long authorId;
    public String contentType;
    public String content;
    public LocalDateTime publishTime;
    public Boolean visible;
}
