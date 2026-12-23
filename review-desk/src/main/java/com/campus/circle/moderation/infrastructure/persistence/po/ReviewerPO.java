package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

/** reviewer 表 PO。 */
@TableName("reviewer")
public class ReviewerPO {
    @TableId(value = "reviewer_id", type = IdType.INPUT)
    public Long reviewerId;
    public String name;
    public String role;
    public Integer workload;
    public Boolean online;
}
