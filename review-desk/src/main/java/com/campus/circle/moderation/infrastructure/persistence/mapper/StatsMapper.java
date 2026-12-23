package com.campus.circle.moderation.infrastructure.persistence.mapper;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/** 统计看板只读聚合查询。 */
public interface StatsMapper {

    @Select("SELECT status AS k, COUNT(*) AS v FROM review_task GROUP BY status")
    List<Map<String, Object>> countTasksByStatus();

    @Select("SELECT risk_level AS k, COUNT(*) AS v FROM review_task WHERE risk_level IS NOT NULL GROUP BY risk_level")
    List<Map<String, Object>> countTasksByRiskLevel();

    @Select("SELECT status AS k, COUNT(*) AS v FROM appeal_order GROUP BY status")
    List<Map<String, Object>> countAppealsByStatus();

    @Select("SELECT COUNT(*) FROM review_task")
    long countTasks();

    @Select("SELECT COUNT(*) FROM review_task WHERE fallback_reason IS NOT NULL")
    long countFallbackTasks();

    @Select("SELECT COUNT(*) FROM appeal_order")
    long countAppeals();

    @Select("SELECT COUNT(*) FROM audit_log")
    long countAuditLogs();

    @Select("SELECT COUNT(*) FROM review_rule")
    long countRules();

    @Select("SELECT COUNT(*) FROM violation_label")
    long countLabels();

    @Select("SELECT COUNT(*) FROM model_version")
    long countModels();

    @Select("SELECT COUNT(*) FROM event_outbox WHERE status = #{status}")
    long countOutboxByStatus(@Param("status") String status);

    @Select("SELECT CAST(created_at AS DATE) AS k, COUNT(*) AS v FROM review_task "
            + "WHERE created_at >= #{from} GROUP BY CAST(created_at AS DATE)")
    List<Map<String, Object>> countTasksCreatedByDay(@Param("from") LocalDateTime from);

    @Select("SELECT CAST(decided_at AS DATE) AS k, COUNT(*) AS v FROM review_task "
            + "WHERE decided_at IS NOT NULL AND decided_at >= #{from} GROUP BY CAST(decided_at AS DATE)")
    List<Map<String, Object>> countTasksDecidedByDay(@Param("from") LocalDateTime from);

    // 转人工的初审结论不写 ai_verdict（仅落 fallback_reason），故用 COALESCE 归并为 MANUAL
    @Select("SELECT COALESCE(ai_verdict, 'MANUAL') AS k, COUNT(*) AS v FROM review_task "
            + "GROUP BY COALESCE(ai_verdict, 'MANUAL')")
    List<Map<String, Object>> countTasksByVerdict();

    @Select("SELECT COALESCE(engine, 'LEXICON') AS k, COUNT(*) AS v FROM ai_review_result "
            + "GROUP BY COALESCE(engine, 'LEXICON')")
    List<Map<String, Object>> countResultsByEngine();

    @Select("SELECT action AS k, COUNT(*) AS v FROM review_record WHERE revoked = FALSE GROUP BY action")
    List<Map<String, Object>> countRecordsByAction();

    @Select("SELECT reviewer_id AS k, COUNT(*) AS v FROM review_record WHERE revoked = FALSE GROUP BY reviewer_id")
    List<Map<String, Object>> countRecordsByReviewer();
}
