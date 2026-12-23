package com.campus.circle.moderation;

import com.campus.circle.moderation.application.service.TaskLifecycleService;
import com.campus.circle.moderation.application.service.TaskLifecycleService.LifecycleReport;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpMethod;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 生命周期巡检集成测试：4 小时升级、24 小时自动归档、30 日归档、申诉 24 小时超时标记。
 * 通过对数据库时间列回拨来模拟时间流逝（等价于虚拟时钟）。postId 号段：5101+。
 */
class LifecycleIntegrationTest extends IntegrationTestSupport {

    @Autowired
    private TaskLifecycleService lifecycleService;

    @Test
    void escalationArchiveAndOverdueAppeal() throws Exception {
        // 1) PENDING_MANUAL 超过 4 小时未领取 → 升级
        long pendingTask = createPendingTask(5101L).path("taskId").asLong();
        jdbcTemplate.update("UPDATE review_task SET pending_since = ? WHERE task_id = ?",
                Timestamp.valueOf(LocalDateTime.now().minusHours(5)), pendingTask);
        LifecycleReport report = lifecycleService.runOnce();
        assertTrue(report.escalated() >= 1);
        JsonNode pendingDetail = detail(pendingTask, REVIEWER_ZHANG);
        assertTrue(pendingDetail.path("task").path("escalated").asBoolean(), "超时未领取应标记升级");
        assertEquals("PENDING_MANUAL", pendingDetail.path("task").path("status").asText());

        // 2) RESOLVED 超过 24 小时无申诉 → 自动归档
        long passedTask = intake(5102L, 8502L, "TEXT", "今天在图书馆自习了一整天，复习了数据结构，感觉很充实。", 1, 201)
                .path("taskId").asLong();
        jdbcTemplate.update("UPDATE review_task SET decided_at = ? WHERE task_id = ?",
                Timestamp.valueOf(LocalDateTime.now().minusHours(25)), passedTask);
        lifecycleService.runOnce();
        assertEquals("ARCHIVED", detail(passedTask, REVIEWER_ZHANG).path("task").path("status").asText());

        // 3) FINAL 超过 30 日 → 归档；同时构造一条 24 小时未终结的申诉单验证超时标记
        long rejectedTask = createPendingTask(5103L).path("taskId").asLong();
        claim(rejectedTask, REVIEWER_ZHANG, 0);
        submit(rejectedTask, REVIEWER_ZHANG, "REJECT", "该内容涉及广告引流，违反社区规范第三条", 1);
        JsonNode appeal = json(call(HttpMethod.POST, "/api/v1/appeals", 3501L,
                Map.of("postId", 5103L, "reason", "申请复核处置结果"), 201));
        long appealId = appeal.path("appealId").asLong();
        // 未终结的申诉单超过 24 小时 → 标记超时并发出事件
        jdbcTemplate.update("UPDATE appeal_order SET submit_time = ? WHERE appeal_id = ?",
                Timestamp.valueOf(LocalDateTime.now().minusHours(25)), appealId);
        LifecycleReport second = lifecycleService.runOnce();
        assertTrue(second.overdueAppeals() >= 1);
        JsonNode overdueAppeal = json(call(HttpMethod.GET, "/api/v1/appeals/" + appealId, SENIOR_LI, null, 200));
        assertTrue(overdueAppeal.path("overdue").asBoolean());
        // 再次巡检不重复标记
        LifecycleReport third = lifecycleService.runOnce();
        assertEquals(0, third.overdueAppeals());

        // 完成终审 → FINAL，再把 finalized_at 回拨 31 天 → 归档
        json(call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/claim", SENIOR_LI, null, 200));
        json(call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/finalize", SENIOR_LI,
                Map.of("conclusion", "UPHELD"), 200));
        jdbcTemplate.update("UPDATE review_task SET finalized_at = ? WHERE task_id = ?",
                Timestamp.valueOf(LocalDateTime.now().minusDays(31)), rejectedTask);
        lifecycleService.runOnce();
        assertEquals("ARCHIVED", detail(rejectedTask, REVIEWER_ZHANG).path("task").path("status").asText());
    }
}
