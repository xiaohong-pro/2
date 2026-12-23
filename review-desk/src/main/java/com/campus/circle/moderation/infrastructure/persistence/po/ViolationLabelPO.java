package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

/** violation_label 表 PO。 */
@TableName("violation_label")
public class ViolationLabelPO {
    @TableId(value = "label_id", type = IdType.INPUT)
    public Long labelId;
    public String name;
    public String category;
    public String severity;
    public String lawBasis;
}
