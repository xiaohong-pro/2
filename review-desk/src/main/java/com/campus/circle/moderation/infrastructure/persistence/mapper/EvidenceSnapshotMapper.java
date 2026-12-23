package com.campus.circle.moderation.infrastructure.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.EvidenceSnapshotPO;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** evidence_snapshot 表 Mapper。 */
public interface EvidenceSnapshotMapper extends BaseMapper<EvidenceSnapshotPO> {

    @Select("SELECT * FROM evidence_snapshot WHERE task_id = #{taskId}")
    EvidenceSnapshotPO selectByTaskId(@Param("taskId") Long taskId);
}
