package com.campus.circle.moderation.infrastructure.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.ReviewRulePO;
import org.apache.ibatis.annotations.Select;

/** review_rule 表 Mapper。 */
public interface ReviewRuleMapper extends BaseMapper<ReviewRulePO> {

    @Select("SELECT COALESCE(MAX(version), 0) FROM review_rule")
    int selectMaxVersion();
}
