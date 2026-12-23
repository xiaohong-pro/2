package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.math.BigDecimal;

/** ai_review_result 表 PO（label_ids / label_names / rule_ids 为逗号分隔冗余列，便于检索与过滤）。 */
@TableName("ai_review_result")
public class AiReviewResultPO {
    @TableId(value = "result_id", type = IdType.INPUT)
    public Long resultId;
    public Long taskId;
    public String modelVersion;
    /** 实际完成推理的引擎：LEXICON / LLM / LEXICON_FALLBACK。 */
    public String engine;
    public BigDecimal confidence;
    public String hitRules;
    public String labelIds;
    public String labelNames;
    public String ruleIds;
}
