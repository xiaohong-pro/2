package com.campus.circle.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 规则配置 / 模型版本 / 审计哈希链 / 统计看板集成测试。postId 号段：4101+。
 */
class RuleAuditStatsIntegrationTest extends IntegrationTestSupport {

    @Test
    void rulesCrudAndEffectOnIntake() throws Exception {
        call(HttpMethod.GET, "/api/v1/rules", REVIEWER_ZHANG, null, 403);

        JsonNode rules = json(call(HttpMethod.GET, "/api/v1/rules", ADMIN, null, 200));
        assertTrue(rules.size() >= 5, "应至少有 5 条预置规则");

        Map<String, Object> createBody = new LinkedHashMap<>();
        createBody.put("ruleType", "KEYWORD");
        createBody.put("expression", "测试违禁词XYZ");
        createBody.put("threshold", 0);
        JsonNode created = json(call(HttpMethod.POST, "/api/v1/rules", ADMIN, createBody, 201));
        long ruleId = created.path("ruleId").asLong();
        assertTrue(ruleId >= 1101);
        assertTrue(created.path("version").asInt() >= 2);
        assertTrue(created.path("enabled").asBoolean());
        assertTrue(created.path("active").asBoolean());

        // 新规则立即生效：任务命中该关键词并留存证据
        JsonNode hit = intake(4101L, 8401L, "TEXT", "这是一条包含测试违禁词XYZ的普通动态，用来验证规则命中和证据留存。", 1, 201);
        assertEquals("RESOLVED", hit.path("status").asText());
        assertEquals("PASS", hit.path("aiVerdict").asText());
        assertTrue(hit.path("aiResult").path("hitRules").toString().contains(ruleId + ":测试违禁词XYZ"),
                hit.path("aiResult").toString());
        assertTrue(hit.path("aiResult").path("matchedRuleIds").toString().contains(String.valueOf(ruleId)));

        // 停用后不再命中
        JsonNode toggled = json(call(HttpMethod.PATCH, "/api/v1/rules/" + ruleId, ADMIN,
                Map.of("enabled", false), 200));
        assertFalse(toggled.path("enabled").asBoolean());
        assertFalse(toggled.path("active").asBoolean());
        JsonNode noHit = intake(4102L, 8402L, "TEXT", "这是另一条包含测试违禁词XYZ的普通动态，用来验证规则停用后不再命中。", 1, 201);
        assertEquals(0, noHit.path("aiResult").path("hitRules").size());

        // 校验与权限
        call(HttpMethod.POST, "/api/v1/rules", ADMIN, Map.of("ruleType", "KEYWORD", "expression", " "), 400);
        call(HttpMethod.POST, "/api/v1/rules", REVIEWER_ZHANG, createBody, 403);
        call(HttpMethod.PATCH, "/api/v1/rules/999999", ADMIN, Map.of("enabled", true), 404);
        call(HttpMethod.POST, "/api/v1/rules", ADMIN, Map.of("ruleType", "UNKNOWN", "expression", "x"), 400);
    }

    @Test
    void modelVersionsListAndStatusSwitch() throws Exception {
        call(HttpMethod.GET, "/api/v1/models", REVIEWER_ZHANG, null, 403);

        JsonNode models = json(call(HttpMethod.GET, "/api/v1/models", ADMIN, null, 200));
        assertTrue(models.size() >= 2);
        JsonNode rc = null;
        for (JsonNode model : models) {
            if ("m-mm-1.5.0-rc".equals(model.path("versionId").asText())) {
                rc = model;
            }
        }
        assertTrue(rc != null && rc.path("available").asBoolean());
        assertEquals("GRAYSCALE", rc.path("status").asText());
        assertTrue(rc.path("metrics").path("accuracy").asDouble() > 0.9);

        JsonNode offline = json(call(HttpMethod.PATCH, "/api/v1/models/m-mm-1.5.0-rc", ADMIN,
                Map.of("status", "OFFLINE"), 200));
        assertEquals("OFFLINE", offline.path("status").asText());
        assertFalse(offline.path("available").asBoolean());

        // 恢复灰度，避免影响其它用例
        JsonNode restored = json(call(HttpMethod.PATCH, "/api/v1/models/m-mm-1.5.0-rc", ADMIN,
                Map.of("status", "GRAYSCALE"), 200));
        assertEquals("GRAYSCALE", restored.path("status").asText());

        call(HttpMethod.PATCH, "/api/v1/models/not-exist", ADMIN, Map.of("status", "ONLINE"), 404);
        call(HttpMethod.PATCH, "/api/v1/models/m-mm-1.4.0", ADMIN, Map.of("status", "DEPRECATED"), 400);
        call(HttpMethod.PATCH, "/api/v1/models/m-mm-1.4.0", REVIEWER_ZHANG, Map.of("status", "OFFLINE"), 403);
    }

    @Test
    void auditLogsHashChainAndTamperDetection() throws Exception {
        JsonNode created = intake(4103L, 8403L, "TEXT", "出售冰毒，有意者私聊，价格好商量", 1, 201);
        long taskId = created.path("taskId").asLong();

        call(HttpMethod.GET, "/api/v1/audit/logs", REVIEWER_ZHANG, null, 403);
        JsonNode logs = json(call(HttpMethod.GET, "/api/v1/audit/logs?taskId=" + taskId, ADMIN, null, 200));
        int total = logs.path("total").asInt();
        assertTrue(total >= 3, "接入 + 初审 + 迁移 至少 3 条日志，实际 " + total);
        boolean delivered = false;
        boolean reviewed = false;
        boolean transit = false;
        String prevHash = null;
        for (JsonNode item : logs.path("items")) {
            String op = item.path("operation").asText();
            delivered |= "TASK_DELIVERED".equals(op);
            reviewed |= "AI_REVIEWED".equals(op);
            transit |= "TASK_TRANSIT".equals(op);
            assertEquals(64, item.path("hash").asText().length());
            if (prevHash != null) {
                assertEquals(prevHash, item.path("prevHash").asText(), "相邻日志应首尾相接");
            }
            prevHash = item.path("hash").asText();
        }
        assertTrue(delivered && reviewed && transit);

        JsonNode verify = json(call(HttpMethod.GET, "/api/v1/audit/verify", ADMIN, null, 200));
        assertTrue(verify.path("valid").asBoolean());
        assertTrue(verify.path("checkedCount").asLong() >= total);

        // 篡改任一历史日志内容 → 全链校验失败并定位到该日志
        JsonNode first = logs.path("items").get(0);
        long logId = first.path("logId").asLong();
        String originalContent = first.path("content").asText();
        try {
            jdbcTemplate.update("UPDATE audit_log SET content = ? WHERE log_id = ?", originalContent + ",tampered", logId);
            JsonNode broken = json(call(HttpMethod.GET, "/api/v1/audit/verify", ADMIN, null, 200));
            assertFalse(broken.path("valid").asBoolean());
            assertEquals(logId, broken.path("brokenLogId").asLong());
            assertTrue(broken.path("reason").asText().contains("哈希"));
        } finally {
            jdbcTemplate.update("UPDATE audit_log SET content = ? WHERE log_id = ?", originalContent, logId);
        }
        JsonNode fixed = json(call(HttpMethod.GET, "/api/v1/audit/verify", ADMIN, null, 200));
        assertTrue(fixed.path("valid").asBoolean());
    }

    @Test
    void statsOverviewOnlyForAdmin() throws Exception {
        createPendingTask(4104L);
        call(HttpMethod.GET, "/api/v1/stats/overview", REVIEWER_ZHANG, null, 403);

        JsonNode overview = json(call(HttpMethod.GET, "/api/v1/stats/overview", ADMIN, null, 200));
        assertTrue(overview.path("totalTasks").asLong() > 0);
        assertTrue(overview.path("tasksByStatus").has("PENDING_MANUAL"));
        assertTrue(overview.path("tasksByRiskLevel").has("P2"));
        assertTrue(overview.path("backlog").has("PENDING_MANUAL"));
        assertTrue(overview.path("fallbackTasks").asLong() >= 1);
        assertTrue(overview.path("totalAuditLogs").asLong() > 0);
        assertEquals(8, overview.path("totalLabels").asLong());
        assertTrue(overview.path("totalModels").asLong() >= 2);
        assertTrue(overview.path("totalRules").asLong() >= 5);
    }
}
