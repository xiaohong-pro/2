package com.campus.circle.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 人工复审工作台集成测试（FR-04 / FR-05 单条处置、乐观锁、角色与动作校验）。postId 号段：2101+。
 */
class ManualReviewFlowIntegrationTest extends IntegrationTestSupport {

    @Test
    void fullManualReviewFlow() throws Exception {
        JsonNode created = createPendingTask(2101L);
        long taskId = created.path("taskId").asLong();

        JsonNode before = detail(taskId, REVIEWER_ZHANG);
        assertEquals(0, before.path("version").asInt());
        assertTrue(before.path("post").path("content").asText().contains("加微信"));
        assertTrue(before.path("aiResult").path("labels").toString().contains("广告引流"));
        assertEquals("PENDING_MANUAL", before.path("task").path("status").asText());

        JsonNode claimed = claim(taskId, REVIEWER_ZHANG, 0);
        assertEquals("IN_REVIEW", claimed.path("status").asText());
        assertEquals(REVIEWER_ZHANG, claimed.path("assigneeId").asLong());
        assertEquals(1, claimed.path("lockVersion").asInt());

        // 已领取任务不能被他人再次领取
        call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/claim", REVIEWER_WANG,
                Map.of("expectedVersion", 1), 409);

        // 理由不足 10 字被拒绝
        Map<String, Object> shortReason = new LinkedHashMap<>();
        shortReason.put("action", "REJECT");
        shortReason.put("reason", "广告");
        shortReason.put("expectedVersion", 1);
        JsonNode rejected = json(call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/actions",
                REVIEWER_ZHANG, shortReason, 400));
        assertEquals("BAD_REQUEST", rejected.path("code").asText());
        assertTrue(rejected.path("message").asText().contains("10"), rejected.path("message").asText());

        // 合法处置：DELETE + 合规理由
        JsonNode submitted = submit(taskId, REVIEWER_ZHANG, "DELETE", "该内容涉及广告引流，违反社区规范第三条", 1);
        assertTrue(submitted.path("recordId").asLong() > 0);
        assertEquals("RESOLVED", submitted.path("status").asText());
        assertEquals("DELETE", submitted.path("action").asText());
        assertEquals(2, submitted.path("lockVersion").asInt());
        assertFalse(submitted.path("decidedAt").asText().isBlank());

        // 用旧版本号重复提交 → 409 乐观锁冲突
        Map<String, Object> stale = new LinkedHashMap<>();
        stale.put("action", "DELETE");
        stale.put("reason", "该内容涉及广告引流，违反社区规范第三条");
        stale.put("expectedVersion", 1);
        call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/actions", REVIEWER_ZHANG, stale, 409);

        JsonNode after = detail(taskId, REVIEWER_ZHANG);
        assertEquals(2, after.path("version").asInt());
        assertEquals("RESOLVED", after.path("task").path("status").asText());
        assertFalse(after.path("post").path("visible").asBoolean());
        assertEquals(1, after.path("records").size());
        assertEquals("DELETE", after.path("records").get(0).path("action").asText());
        assertTrue(after.path("records").get(0).path("submitted").asBoolean());
        assertFalse(after.path("records").get(0).path("revoked").asBoolean());

        JsonNode resolvedList = json(call(HttpMethod.GET, "/api/v1/review/tasks?status=RESOLVED&size=100",
                REVIEWER_ZHANG, null, 200));
        assertTrue(containsTask(resolvedList, taskId));
    }

    @Test
    void onlyAssigneeCanSubmitAndActionMustMatchRiskLevel() throws Exception {
        JsonNode created = createPendingTask(2102L);
        long taskId = created.path("taskId").asLong();
        claim(taskId, REVIEWER_ZHANG, 0);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("action", "REJECT");
        body.put("reason", "该内容涉及广告引流，违反社区规范第三条");
        body.put("expectedVersion", 1);
        JsonNode forbidden = json(call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/actions",
                REVIEWER_WANG, body, 403));
        assertEquals("FORBIDDEN", forbidden.path("code").asText());

        // 动作矩阵：P2 不允许 BAN（禁言建议仅 P0/P1）
        Map<String, Object> ban = new LinkedHashMap<>();
        ban.put("action", "BAN");
        ban.put("reason", "建议对作者禁言处理并记录完整的违规事实");
        ban.put("expectedVersion", 1);
        JsonNode badAction = json(call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/actions",
                REVIEWER_ZHANG, ban, 400));
        assertTrue(badAction.path("message").asText().contains("不匹配"), badAction.path("message").asText());
    }

    @Test
    void actionOnUnclaimedTaskConflictsAndUnknownActionIsRejected() throws Exception {
        JsonNode created = createPendingTask(2103L);
        long taskId = created.path("taskId").asLong();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("action", "REJECT");
        body.put("reason", "该内容涉及广告引流，违反社区规范第三条");
        body.put("expectedVersion", 0);
        JsonNode conflict = json(call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/actions",
                REVIEWER_ZHANG, body, 409));
        assertTrue(conflict.path("message").asText().contains("请先领取任务"), conflict.path("message").asText());

        claim(taskId, REVIEWER_ZHANG, 0);
        Map<String, Object> unknown = new LinkedHashMap<>();
        unknown.put("action", "APPROVE");
        unknown.put("reason", "该内容涉及广告引流，违反社区规范第三条");
        unknown.put("expectedVersion", 1);
        JsonNode bad = json(call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/actions",
                REVIEWER_ZHANG, unknown, 400));
        assertEquals("BAD_REQUEST", bad.path("code").asText());
    }

    @Test
    void identityRoleAndPagingBoundaries() throws Exception {
        // 未携带/未识别的身份 → 401
        MockHttpServletResponse noHeader = mockMvc.perform(MockMvcRequestBuilders.get("/api/v1/review/tasks"))
                .andReturn().getResponse();
        assertEquals(401, noHeader.getStatus());
        JsonNode unknownUser = json(call(HttpMethod.GET, "/api/v1/review/tasks", 9999L, null, 401));
        assertEquals("UNAUTHORIZED", unknownUser.path("code").asText());

        // 管理员角色不参与初审队列领取
        JsonNode created = createPendingTask(2104L);
        long taskId = created.path("taskId").asLong();
        JsonNode adminClaim = json(call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/claim", ADMIN,
                Map.of("expectedVersion", 0), 409));
        assertEquals("CONFLICT", adminClaim.path("code").asText());

        // 分页参数校验
        call(HttpMethod.GET, "/api/v1/review/tasks?size=0", REVIEWER_ZHANG, null, 400);
        call(HttpMethod.GET, "/api/v1/review/tasks?page=0", REVIEWER_ZHANG, null, 400);
        call(HttpMethod.GET, "/api/v1/review/tasks?riskLevel=P9", REVIEWER_ZHANG, null, 400);
        call(HttpMethod.GET, "/api/v1/review/tasks/999999", REVIEWER_ZHANG, null, 404);
    }

    @Test
    void staleVersionClaimConflictsAndRiskFilterWorks() throws Exception {
        JsonNode created = createPendingTask(2105L);
        long taskId = created.path("taskId").asLong();
        call(HttpMethod.POST, "/api/v1/review/tasks/" + taskId + "/claim", REVIEWER_ZHANG,
                Map.of("expectedVersion", 99), 409);

        JsonNode p2 = json(call(HttpMethod.GET, "/api/v1/review/tasks?riskLevel=P2&size=100",
                REVIEWER_ZHANG, null, 200));
        assertTrue(containsTask(p2, taskId));
        JsonNode p3 = json(call(HttpMethod.GET, "/api/v1/review/tasks?riskLevel=P3&size=100",
                REVIEWER_ZHANG, null, 200));
        assertFalse(containsTask(p3, taskId));
    }
}
