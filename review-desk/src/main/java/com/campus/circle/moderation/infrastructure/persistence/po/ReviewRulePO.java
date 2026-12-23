package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.math.BigDecimal;

/** review_rule 表 PO。 */
@TableName("review_rule")
public class ReviewRulePO {
    @TableId(value = "rule_id", type = IdType.INPUT)
    public Long ruleId;
    public String ruleType;
    public String expression;
    public BigDecimal threshold;
    public Integer version;
    public Boolean enabled;
}
