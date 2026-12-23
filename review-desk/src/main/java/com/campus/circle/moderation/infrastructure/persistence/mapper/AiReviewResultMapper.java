package com.campus.circle.moderation.infrastructure.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.AiReviewResultPO;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** ai_review_result 表 Mapper。 */
public interface AiReviewResultMapper extends BaseMapper<AiReviewResultPO> {

    @Select("SELECT * FROM ai_review_result WHERE task_id = #{taskId}")
    AiReviewResultPO selectByTaskId(@Param("taskId") Long taskId);
}
