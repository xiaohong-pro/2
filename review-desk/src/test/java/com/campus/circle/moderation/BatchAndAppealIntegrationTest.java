package com.campus.circle.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 批量处置 / 批次撤销（FR-05）与申诉复核（FR-06 / FR-07）集成测试。postId 号段：3101+。
 */
class BatchAndAppealIntegrationTest extends IntegrationTestSupport {

    // ------------------------------ 批量处置 ------------------------------

    @Test
    void batchActionsRequireConfirmationAndCanBeRevokedWithinFiveMinutes() throws Exception {
        long taskA = createPendingTask(3101L).path("taskId").asLong();
        long taskB = createPendingTask(3102L).path("taskId").asLong();
        claim(taskA, REVIEWER_ZHANG, 0);
        claim(taskB, REVIEWER_ZHANG, 0);

        Map<String, Object> noConfirm = new LinkedHashMap<>();
        noConfirm.put("taskIds", List.of(taskA, taskB));
        noConfirm.put("action", "REJECT");
        noConfirm.put("reason", "该内容涉及广告引流，违反社区规范第三条");
        noConfirm.put("confirmed", false);
        JsonNode rejected = json(call(HttpMethod.POST, "/api/v1/review/batch-actions", REVIEWER_ZHANG, noConfirm, 400));
        assertTrue(rejected.path("message").asText().contains("二次确认"));

        noConfirm.put("confirmed", true);
        JsonNode batch = json(call(HttpMethod.POST, "/api/v1/review/batch-actions", REVIEWER_ZHANG, noConfirm, 200));
        String batchNo = batch.path("batchNo").asText();
        assertEquals(2, batch.path("total").asInt());
        assertEquals(2, batch.path("successCount").asInt());
        assertEquals(0, batch.path("failureCount").asInt());
        assertTrue(batch.path("items").get(0).path("success").asBoolean());
        assertEquals("RESOLVED", detail(taskA, REVIEWER_ZHANG).path("task").path("status").asText());
        assertFalse(detail(taskA, REVIEWER_ZHANG).path("post").path("visible").asBoolean());

        // 非提交人不能撤销
        JsonNode notOwner = json(call(HttpMethod.POST, "/api/v1/review/batches/" + batchNo + "/revoke",
                REVIEWER_WANG, null, 200));
        assertEquals(0, notOwner.path("revokedCount").asInt());
        assertEquals(2, notOwner.path("failureCount").asInt());

        // 提交人本人在 5 分钟内按批次撤销
        JsonNode revoked = json(call(HttpMethod.POST, "/api/v1/review/batches/" + batchNo + "/revoke",
                REVIEWER_ZHANG, null, 200));
        assertEquals(2, revoked.path("revokedCount").asInt());
        assertEquals(0, revoked.path("failureCount").asInt());

        JsonNode afterA = detail(taskA, REVIEWER_ZHANG);
        assertEquals("PENDING_MANUAL", afterA.path("task").path("status").asText());
        assertTrue(afterA.path("task").path("claimable").asBoolean());
        assertTrue(afterA.path("post").path("visible").asBoolean(), "撤销后帖子恢复可见");
        assertEquals(1, afterA.path("records").size(), "已撤回记录保留留痕");
        assertTrue(afterA.path("records").get(0).path("revoked").asBoolean());

        // 重复撤销不再生效
        JsonNode again = json(call(HttpMethod.POST, "/api/v1/review/batches/" + batchNo + "/revoke",
                REVIEWER_ZHANG, null, 200));
        assertEquals(0, again.path("revokedCount").asInt());

        // 未知批次 → 404
        call(HttpMethod.POST, "/api/v1/review/batches/B-NOT-EXIST/revoke", REVIEWER_ZHANG, null, 404);
    }

    @Test
    void batchValidatesSizeAndCollectsPerItemFailures() throws Exception {
        Map<String, Object> empty = new LinkedHashMap<>();
        empty.put("taskIds", List.of());
        empty.put("action", "REJECT");
        empty.put("reason", "该内容涉及广告引流，违反社区规范第三条");
        empty.put("confirmed", true);
        call(HttpMethod.POST, "/api/v1/review/batch-actions", REVIEWER_ZHANG, empty, 400);

        List<Long> tooMany = new ArrayList<>();
        for (long i = 0; i < 101; i++) {
            tooMany.add(40000L + i);
        }
        Map<String, Object> over = new LinkedHashMap<>();
        over.put("taskIds", tooMany);
        over.put("action", "REJECT");
        over.put("reason", "该内容涉及广告引流，违反社区规范第三条");
        over.put("confirmed", true);
        JsonNode overResult = json(call(HttpMethod.POST, "/api/v1/review/batch-actions", REVIEWER_ZHANG, over, 400));
        assertTrue(overResult.path("message").asText().contains("100"));

        // 未领取的任务在批次中记失败，但不影响整体返回
        long unclaimed = createPendingTask(3103L).path("taskId").asLong();
        Map<String, Object> mixed = new LinkedHashMap<>();
        mixed.put("taskIds", List.of(unclaimed));
        mixed.put("action", "REJECT");
        mixed.put("reason", "该内容涉及广告引流，违反社区规范第三条");
        mixed.put("confirmed", true);
        JsonNode result = json(call(HttpMethod.POST, "/api/v1/review/batch-actions", REVIEWER_ZHANG, mixed, 200));
        assertEquals(1, result.path("total").asInt());
        assertEquals(0, result.path("successCount").asInt());
        assertEquals(1, result.path("failureCount").asInt());
        assertFalse(result.path("items").get(0).path("success").asBoolean());
    }

    // ------------------------------ 申诉复核 ------------------------------

    @Test
    void appealUpheldFlow() throws Exception {
        long postId = 3201L;
        long taskId = createPendingTask(postId).path("taskId").asLong();
        claim(taskId, REVIEWER_ZHANG, 0);
        submit(taskId, REVIEWER_ZHANG, "REJECT", "该内容涉及广告引流，违反社区规范第三条", 1);

        Map<String, Object> appealBody = Map.of("postId", postId, "reason", "内容并未违规，申请复核");
        JsonNode created = json(call(HttpMethod.POST, "/api/v1/appeals", 3001L, appealBody, 201));
        long appealId = created.path("appealId").asLong();
        assertEquals("SUBMITTED", created.path("status").asText());
        assertFalse(created.path("duplicate").asBoolean());
        assertFalse(created.path("acceptDeadline").asText().isBlank());

        JsonNode duplicate = json(call(HttpMethod.POST, "/api/v1/appeals", 3001L, appealBody, 200));
        assertEquals(appealId, duplicate.path("appealId").asLong());
        assertTrue(duplicate.path("duplicate").asBoolean());

        JsonNode page = json(call(HttpMethod.GET, "/api/v1/appeals?status=SUBMITTED&size=100", SENIOR_LI, null, 200));
        boolean found = false;
        for (JsonNode item : page.path("items")) {
            if (item.path("appealId").asLong() == appealId) {
                found = true;
                assertEquals(appealId, item.path("appealId").asLong());
            }
        }
        assertTrue(found);
        assertEquals("APPEALING", detail(taskId, REVIEWER_ZHANG).path("task").path("status").asText());

        // 初审审核员不能复核申诉
        call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/claim", REVIEWER_WANG, null, 403);
        JsonNode claimed = json(call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/claim", SENIOR_LI, null, 200));
        assertEquals("REVIEWING", claimed.path("status").asText());
        assertEquals(SENIOR_LI, claimed.path("handlerId").asLong());

        Map<String, Object> finalizeBody = Map.of("conclusion", "UPHELD");
        JsonNode finalized = json(call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/finalize",
                SENIOR_LI, finalizeBody, 200));
        assertEquals("UPHELD", finalized.path("status").asText());
        assertEquals("维持原判", finalized.path("statusLabel").asText());

        call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/finalize", SENIOR_LI, finalizeBody, 409);

        JsonNode task = detail(taskId, REVIEWER_ZHANG);
        assertEquals("FINAL", task.path("task").path("status").asText());
        assertFalse(task.path("post").path("visible").asBoolean());
    }

    @Test
    void changedVerdictRequiresLawBasisAndRestoresVisibility() throws Exception {
        long postId = 3202L;
        long taskId = createPendingTask(postId).path("taskId").asLong();
        claim(taskId, REVIEWER_WANG, 0);
        submit(taskId, REVIEWER_WANG, "DELETE", "该内容涉及广告引流，违反社区规范第三条", 1);
        assertFalse(detail(taskId, REVIEWER_WANG).path("post").path("visible").asBoolean());

        JsonNode created = json(call(HttpMethod.POST, "/api/v1/appeals", 3002L,
                Map.of("postId", postId, "reason", "这是学习资料分享，并非广告"), 201));
        long appealId = created.path("appealId").asLong();
        json(call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/claim", SENIOR_LI, null, 200));

        // 改判必须填写依据条款
        JsonNode noBasis = json(call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/finalize", SENIOR_LI,
                Map.of("conclusion", "REVOKED"), 400));
        assertTrue(noBasis.path("message").asText().contains("依据"));

        // 非终态结论被拒绝
        call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/finalize", SENIOR_LI,
                Map.of("conclusion", "REVIEWING"), 400);

        JsonNode finalized = json(call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/finalize", SENIOR_LI,
                Map.of("conclusion", "REVOKED", "lawBasis", "《校园圈社区公约》第二条"), 200));
        assertEquals("REVOKED", finalized.path("status").asText());
        assertEquals("《校园圈社区公约》第二条", finalized.path("lawBasis").asText());

        JsonNode task = detail(taskId, REVIEWER_WANG);
        assertEquals("FINAL", task.path("task").path("status").asText());
        assertTrue(task.path("post").path("visible").asBoolean(), "撤销原判后帖子恢复可见");
    }

    @Test
    void originalReviewerMustAvoidAndAppealNeedsResolvedTask() throws Exception {
        long postId = 3203L;
        long taskId = createPendingTask(postId).path("taskId").asLong();
        // 复核审核员也可以领取 P2 初审任务（角色队列范围更大）
        claim(taskId, SENIOR_LI, 0);
        submit(taskId, SENIOR_LI, "REJECT", "该内容涉及广告引流，违反社区规范第三条", 1);

        JsonNode created = json(call(HttpMethod.POST, "/api/v1/appeals", 3003L,
                Map.of("postId", postId, "reason", "请复核我的处置是否恰当"), 201));
        long appealId = created.path("appealId").asLong();

        JsonNode avoided = json(call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/claim", SENIOR_LI, null, 403));
        assertTrue(avoided.path("message").asText().contains("回避"), avoided.path("message").asText());
        JsonNode ok = json(call(HttpMethod.POST, "/api/v1/appeals/" + appealId + "/claim", SENIOR_ZHOU, null, 200));
        assertEquals(SENIOR_ZHOU, ok.path("handlerId").asLong());

        // 未处置（PENDING_MANUAL）的帖子没有可申诉的处置结果
        long pendingTask = createPendingTask(3204L).path("taskId").asLong();
        assertTrue(pendingTask > 0);
        JsonNode notFound = json(call(HttpMethod.POST, "/api/v1/appeals", 3004L,
                Map.of("postId", 3204L, "reason", "我要申诉"), 404));
        assertEquals("NOT_FOUND", notFound.path("code").asText());

        // 重复申诉理由为空 → 400
        call(HttpMethod.POST, "/api/v1/appeals", 3003L, Map.of("postId", postId, "reason", " "), 400);
        // 缺少身份 → 401
        call(HttpMethod.POST, "/api/v1/appeals", null, Map.of("postId", postId, "reason", "缺少身份"), 401);
    }
}
