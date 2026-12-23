package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.time.LocalDateTime;

/** review_record 表 PO。 */
@TableName("review_record")
public class ReviewRecordPO {
    @TableId(value = "record_id", type = IdType.INPUT)
    public Long recordId;
    public Long taskId;
    public Long reviewerId;
    public String action;
    public String reason;
    public LocalDateTime submitTime;
    public Boolean submitted;
    public Boolean revoked;
}
