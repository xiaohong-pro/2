package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.time.LocalDateTime;

/** event_outbox 表 PO（本地消息表）。 */
@TableName("event_outbox")
public class EventOutboxPO {
    @TableId(value = "event_id", type = IdType.INPUT)
    public Long eventId;
    public String topic;
    public String payload;
    public String status;
    public LocalDateTime createdAt;
    public LocalDateTime sentAt;
}
