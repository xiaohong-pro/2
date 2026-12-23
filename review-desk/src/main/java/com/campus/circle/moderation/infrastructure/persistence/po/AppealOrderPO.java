package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.time.LocalDateTime;

/** appeal_order 表 PO。 */
@TableName("appeal_order")
public class AppealOrderPO {
    @TableId(value = "appeal_id", type = IdType.INPUT)
    public Long appealId;
    public Long postId;
    public Long taskId;
    public Long originalRecordId;
    public Long originalReviewerId;
    public String reason;
    public String status;
    public LocalDateTime submitTime;
    public Long handlerId;
    public String supplementNote;
    public String lawBasis;
    public Boolean overdueFlagged;
}
