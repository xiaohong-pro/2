package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.time.LocalDateTime;

/** review_task 表 PO。 */
@TableName("review_task")
public class ReviewTaskPO {
    @TableId(value = "task_id", type = IdType.INPUT)
    public Long taskId;
    public Long postId;
    public Integer contentVersion;
    public String riskLevel;
    public String status;
    public Integer priorityScore;
    public Long assigneeId;
    public String fallbackReason;
    public String aiVerdict;
    public LocalDateTime deadline;
    public LocalDateTime createdAt;
    public LocalDateTime updatedAt;
    public LocalDateTime pendingSince;
    public LocalDateTime decidedAt;
    public LocalDateTime finalizedAt;
    public Boolean escalated;
    public Integer lockVersion;
}
