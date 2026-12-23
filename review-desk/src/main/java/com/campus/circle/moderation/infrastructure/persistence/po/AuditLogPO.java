package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.time.LocalDateTime;

/** audit_log 表 PO。 */
@TableName("audit_log")
public class AuditLogPO {
    @TableId(value = "log_id", type = IdType.INPUT)
    public Long logId;
    public Long taskId;
    public String operation;
    public String content;
    public String prevHash;
    public String logHash;
    public LocalDateTime createdAt;
}
