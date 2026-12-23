package com.campus.circle.moderation.infrastructure.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.ReviewTaskPO;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

/** review_task 表 Mapper。 */
public interface ReviewTaskMapper extends BaseMapper<ReviewTaskPO> {

    String SEARCH_WHERE = " FROM review_task t WHERE 1=1"
            + "<if test=\"status != null\"> AND t.status = #{status}</if>"
            + "<if test=\"riskLevel != null\"> AND t.risk_level = #{riskLevel}</if>"
            + "<if test=\"label != null and label != ''\"> AND EXISTS (SELECT 1 FROM ai_review_result r"
            + " WHERE r.task_id = t.task_id AND r.label_names LIKE CONCAT('%', #{label}, '%'))</if>";

    @Select("<script>SELECT t.*" + SEARCH_WHERE
            + " ORDER BY t.priority_score DESC, t.task_id ASC LIMIT #{limit} OFFSET #{offset}</script>")
    List<ReviewTaskPO> search(@Param("riskLevel") String riskLevel,
                              @Param("label") String label,
                              @Param("status") String status,
                              @Param("offset") int offset,
                              @Param("limit") int limit);

    @Select("<script>SELECT COUNT(*)" + SEARCH_WHERE + "</script>")
    long countSearch(@Param("riskLevel") String riskLevel,
                     @Param("label") String label,
                     @Param("status") String status);

    @Select("SELECT * FROM review_task WHERE task_id = #{taskId}")
    ReviewTaskPO selectByTaskId(@Param("taskId") Long taskId);

    @Select("SELECT * FROM review_task WHERE post_id = #{postId} AND content_version = #{contentVersion}")
    ReviewTaskPO selectByPostAndVersion(@Param("postId") Long postId, @Param("contentVersion") int contentVersion);

    @Select("SELECT * FROM review_task WHERE post_id = #{postId}"
            + " ORDER BY content_version DESC, task_id DESC LIMIT 1")
    ReviewTaskPO selectLatestByPost(@Param("postId") Long postId);

    @Select("SELECT lock_version FROM review_task WHERE task_id = #{taskId}")
    Integer selectLockVersion(@Param("taskId") Long taskId);

    @Select("SELECT * FROM review_task WHERE status = 'PENDING_MANUAL' AND escalated = FALSE"
            + " AND pending_since IS NOT NULL AND pending_since <= #{cutoff} ORDER BY priority_score DESC")
    List<ReviewTaskPO> selectPendingManualBefore(@Param("cutoff") java.time.LocalDateTime cutoff);

    @Select("SELECT * FROM review_task WHERE status = 'RESOLVED' AND decided_at IS NOT NULL"
            + " AND decided_at <= #{cutoff} ORDER BY task_id ASC")
    List<ReviewTaskPO> selectResolvedDecidedBefore(@Param("cutoff") java.time.LocalDateTime cutoff);

    @Select("SELECT * FROM review_task WHERE status = 'FINAL' AND finalized_at IS NOT NULL"
            + " AND finalized_at <= #{cutoff} ORDER BY task_id ASC")
    List<ReviewTaskPO> selectFinalizedBefore(@Param("cutoff") java.time.LocalDateTime cutoff);

    /** 乐观锁更新：仅当版本号一致时成功（返回 1）。 */
    @Update("UPDATE review_task SET risk_level = #{p.riskLevel}, status = #{p.status},"
            + " priority_score = #{p.priorityScore}, assignee_id = #{p.assigneeId},"
            + " fallback_reason = #{p.fallbackReason}, ai_verdict = #{p.aiVerdict}, deadline = #{p.deadline},"
            + " updated_at = #{p.updatedAt}, pending_since = #{p.pendingSince}, decided_at = #{p.decidedAt},"
            + " finalized_at = #{p.finalizedAt}, escalated = #{p.escalated}, lock_version = lock_version + 1"
            + " WHERE task_id = #{p.taskId} AND lock_version = #{expectedVersion}")
    int updateWithVersion(@Param("p") ReviewTaskPO po, @Param("expectedVersion") int expectedVersion);
}
