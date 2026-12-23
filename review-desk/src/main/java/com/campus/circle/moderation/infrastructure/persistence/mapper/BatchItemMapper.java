package com.campus.circle.moderation.infrastructure.persistence.mapper;

import com.campus.circle.moderation.infrastructure.persistence.po.BatchItemPO;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

/** batch_item 表 Mapper（联合主键，自定义 SQL）。 */
public interface BatchItemMapper {

    @Insert("INSERT INTO batch_item (batch_no, task_id, record_id, reviewer_id, revoked)"
            + " VALUES (#{batchNo}, #{taskId}, #{recordId}, #{reviewerId}, FALSE)")
    int insert(@Param("batchNo") String batchNo, @Param("taskId") Long taskId,
               @Param("recordId") Long recordId, @Param("reviewerId") Long reviewerId);

    @Select("SELECT * FROM batch_item WHERE batch_no = #{batchNo} ORDER BY task_id ASC")
    List<BatchItemPO> selectByBatchNo(@Param("batchNo") String batchNo);

    @Update("UPDATE batch_item SET revoked = TRUE WHERE batch_no = #{batchNo} AND task_id = #{taskId}")
    int markRevoked(@Param("batchNo") String batchNo, @Param("taskId") Long taskId);
}
