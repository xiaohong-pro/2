package com.campus.circle.moderation.infrastructure.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.AuditLogPO;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

/** audit_log 表 Mapper（只追加只读）。 */
public interface AuditLogMapper extends BaseMapper<AuditLogPO> {

    @Select("SELECT log_hash FROM audit_log ORDER BY log_id DESC LIMIT 1")
    String selectLastHash();

    @Select("<script>SELECT * FROM audit_log"
            + "<if test=\"taskId != null\"> WHERE task_id = #{taskId}</if>"
            + " ORDER BY log_id ASC LIMIT #{limit} OFFSET #{offset}</script>")
    List<AuditLogPO> page(@Param("taskId") Long taskId, @Param("offset") int offset, @Param("limit") int limit);

    @Select("<script>SELECT COUNT(*) FROM audit_log"
            + "<if test=\"taskId != null\"> WHERE task_id = #{taskId}</if></script>")
    long count(@Param("taskId") Long taskId);

    @Select("SELECT * FROM audit_log ORDER BY log_id ASC")
    List<AuditLogPO> selectAllOrdered();

    @Select("SELECT COUNT(*) FROM audit_log")
    long countAll();
}
