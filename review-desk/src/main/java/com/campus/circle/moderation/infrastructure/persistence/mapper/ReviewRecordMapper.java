package com.campus.circle.moderation.infrastructure.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.ReviewRecordPO;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

/** review_record 表 Mapper。 */
public interface ReviewRecordMapper extends BaseMapper<ReviewRecordPO> {

    @Select("SELECT * FROM review_record WHERE task_id = #{taskId} ORDER BY record_id ASC")
    List<ReviewRecordPO> selectByTaskId(@Param("taskId") Long taskId);

    @Select("SELECT * FROM review_record WHERE record_id = #{recordId}")
    ReviewRecordPO selectByRecordId(@Param("recordId") Long recordId);
}
