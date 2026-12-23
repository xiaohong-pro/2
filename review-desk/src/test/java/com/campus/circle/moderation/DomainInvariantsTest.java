package com.campus.circle.moderation;

import com.campus.circle.moderation.domain.enums.Action;
import com.campus.circle.moderation.domain.enums.AppealStatus;
import com.campus.circle.moderation.domain.enums.ModelStatus;
import com.campus.circle.moderation.domain.enums.RiskLevel;
import com.campus.circle.moderation.domain.enums.Role;
import com.campus.circle.moderation.domain.enums.TaskEvent;
import com.campus.circle.moderation.domain.enums.TaskStatus;
import com.campus.circle.moderation.domain.model.AiReviewResult;
import com.campus.circle.moderation.domain.model.AppealOrder;
import com.campus.circle.moderation.domain.model.AuditLog;
import com.campus.circle.moderation.domain.model.EvidenceSnapshot;
import com.campus.circle.moderation.domain.model.ModelVersion;
import com.campus.circle.moderation.domain.model.Post;
import com.campus.circle.moderation.domain.model.ReviewRecord;
import com.campus.circle.moderation.domain.model.ReviewTask;
import com.campus.circle.moderation.domain.model.Reviewer;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import com.campus.circle.moderation.domain.value.Hashes;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 领域模型单元测试：不依赖 Spring，验证状态机守卫、不变式 INV-1～INV-4、处置校验与哈希链。
 */
class DomainInvariantsTest {

    private static final LocalDateTime T0 = LocalDateTime.of(2026, 12, 1, 9, 0);

    private final ModelVersion model = new ModelVersion("m-mm-1.4.0", "CampusVision", T0.minusDays(1),
            Map.of("accuracy", 0.96), ModelStatus.ONLINE);
    private final ViolationLabel gambling = new ViolationLabel(103L, "网络赌博", com.campus.circle.moderation.domain.enums.Category.GAMBLING, "P1", "《刑法》第303条");
    private final ViolationLabel ad = new ViolationLabel(107L, "广告引流", com.campus.circle.moderation.domain.enums.Category.ADVERTISING, "P2", "");

    private ReviewTask newTask(long taskId) {
        ReviewTask task = new ReviewTask(taskId, 8000L + taskId, 1, T0);
        task.attachSnapshot(new EvidenceSnapshot(taskId * 10, taskId, Hashes.sha256Hex("content"), "oss://evidence/" + taskId, T0));
        assertTrue(task.transit(TaskEvent.DELIVERED, T0));
        return task;
    }

    private ReviewTask withAi(long taskId, float confidence, List<ViolationLabel> labels) {
        ReviewTask task = newTask(taskId);
        AiReviewResult result = new AiReviewResult(taskId + 3000, taskId, confidence, model, labels, List.of(), List.of());
        task.attachAiResult(result);
        return task;
    }

    @Test
    void p1LabelIsBlockedByAiAutomatically() {
        ReviewTask task = withAi(1L, 0.97f, List.of(gambling));
        assertEquals(RiskLevel.P1, task.grade());
        assertTrue(task.transit(TaskEvent.AI_BLOCKED, T0.plusSeconds(1)));
        assertEquals(TaskStatus.RESOLVED, task.getStatus());
        assertEquals(com.campus.circle.moderation.domain.enums.Verdict.BLOCK, task.getAiVerdict());
    }

    @Test
    void p0p1MustNotEnterManualQueue() {
        ReviewTask task = withAi(2L, 0.97f, List.of(gambling));
        task.grade();
        assertFalse(task.transit(TaskEvent.AI_MANUAL, T0.plusSeconds(1)), "INV-2：P1 不得转人工");
        assertEquals(TaskStatus.AI_REVIEWING, task.getStatus());
    }

    @Test
    void p2LabelGoesManualAndCannotBeAutoPassed() {
        ReviewTask task = withAi(3L, 0.92f, List.of(ad));
        assertEquals(RiskLevel.P2, task.grade());
        assertFalse(task.transit(TaskEvent.AI_PASSED, T0.plusSeconds(1)));
        assertTrue(task.transit(TaskEvent.AI_MANUAL, T0.plusSeconds(1)));
        assertEquals(TaskStatus.PENDING_MANUAL, task.getStatus());
        assertTrue(task.isClaimable());
    }

    @Test
    void p3HighConfidenceIsAutoPassedButLowConfidenceGoesManual() {
        ReviewTask passed = withAi(4L, 0.96f, List.of());
        assertEquals(RiskLevel.P3, passed.grade());
        assertTrue(passed.transit(TaskEvent.AI_PASSED, T0.plusSeconds(1)));

        ReviewTask low = withAi(5L, 0.72f, List.of());
        assertEquals(RiskLevel.P2, low.grade(), "置信度不足时保守按 P2 定级");
        assertFalse(low.transit(TaskEvent.AI_PASSED, T0.plusSeconds(1)));
        assertTrue(low.transit(TaskEvent.AI_MANUAL, T0.plusSeconds(1)));
    }

    @Test
    void modelTimeoutFallsBackToManualWithoutAiResult() {
        ReviewTask task = newTask(6L);
        task.setFallbackReason("MODEL_TIMEOUT");
        assertEquals(RiskLevel.P2, task.grade());
        assertTrue(task.transit(TaskEvent.AI_MANUAL, T0.plusNanos(800_000_000)));
        assertEquals(TaskStatus.PENDING_MANUAL, task.getStatus());
    }

    @Test
    void manualReviewRequiresClaimDispositionReasonAndActionMatrix() {
        ReviewTask task = withAi(7L, 0.92f, List.of(ad));
        task.grade();
        task.transit(TaskEvent.AI_MANUAL, T0.plusSeconds(1));
        Reviewer zhang = new Reviewer(2001L, "张敏", Role.REVIEWER, true);
        zhang.pick(task);
        assertEquals(TaskStatus.IN_REVIEW, task.getStatus());
        assertEquals(1, zhang.getWorkload());

        ReviewRecord tooShort = new ReviewRecord(70001L, 7L, 2001L, Action.REJECT, "广告");
        assertThrows(IllegalArgumentException.class, () -> tooShort.submit(RiskLevel.P2, T0.plusMinutes(1)));

        ReviewRecord ban = new ReviewRecord(70002L, 7L, 2001L, Action.BAN, "建议禁言处理并记录完整理由");
        assertThrows(IllegalArgumentException.class, () -> ban.submit(RiskLevel.P2, T0.plusMinutes(1)));

        ReviewRecord ok = new ReviewRecord(70003L, 7L, 2001L, Action.REJECT, "该内容涉及广告引流，违反社区规范第三条");
        ok.submit(RiskLevel.P2, T0.plusMinutes(1));
        task.addRecord(ok);
        assertTrue(task.transit(TaskEvent.SUBMIT_ACTION, T0.plusMinutes(1)));
        assertEquals(TaskStatus.RESOLVED, task.getStatus());
        assertTrue(ok.revoke(T0.plusMinutes(5)));
        assertFalse(ok.revoke(T0.plusMinutes(6)));
    }

    @Test
    void appealWindowAndAvoidanceAndFinalize() {
        ReviewTask task = withAi(8L, 0.92f, List.of(ad));
        task.grade();
        task.transit(TaskEvent.AI_MANUAL, T0);
        Reviewer zhang = new Reviewer(2001L, "张敏", Role.REVIEWER, true);
        zhang.pick(task);
        ReviewRecord record = new ReviewRecord(80001L, 8L, 2001L, Action.REJECT, "该内容涉及广告引流，违反社区规范第三条");
        record.submit(task.getRiskLevel(), T0.plusMinutes(1));
        task.addRecord(record);
        task.transit(TaskEvent.SUBMIT_ACTION, T0.plusMinutes(1));

        // 超过 7 日不得受理（INV-3）
        assertThrows(IllegalStateException.class,
                () -> AppealOrder.create(8001L, task, record, "不服", T0.plusDays(8)));

        AppealOrder order = AppealOrder.create(8001L, task, record, "内容并未违规，申请复核", T0.plusDays(2));
        assertEquals(AppealStatus.SUBMITTED, order.getStatus());
        assertTrue(task.transit(TaskEvent.APPEAL, T0.plusDays(2)));
        assertEquals(TaskStatus.APPEALING, task.getStatus());

        assertThrows(IllegalArgumentException.class, () -> order.startReview(2001L)); // 原审核员回避
        order.startReview(2003L);
        assertThrows(IllegalArgumentException.class, () -> order.escalate(AppealStatus.REVOKED, " ")); // 改判须依据
        order.escalate(AppealStatus.REVOKED, "《校园圈社区公约》第二条");
        assertEquals(AppealStatus.REVOKED, order.getStatus());
        assertTrue(task.transit(TaskEvent.FINALIZE, T0.plusDays(3)));
        assertEquals(TaskStatus.FINAL, task.getStatus());
        assertFalse(task.transit(TaskEvent.ARCHIVE, T0.plusDays(4)));
        assertTrue(task.transit(TaskEvent.ARCHIVE, T0.plusDays(33)));
        assertEquals(TaskStatus.ARCHIVED, task.getStatus());
    }

    @Test
    void escalationAndAutoArchiveRespectTimers() {
        ReviewTask task = withAi(9L, 0.92f, List.of(ad));
        task.grade();
        task.transit(TaskEvent.AI_MANUAL, T0);
        assertFalse(task.transit(TaskEvent.ESCALATE, T0.plusHours(3)));
        assertTrue(task.transit(TaskEvent.ESCALATE, T0.plusHours(5)));
        assertTrue(task.isEscalated());
        assertFalse(task.transit(TaskEvent.EXPIRE_ARCHIVE, T0.plusHours(23)));
    }

    @Test
    void auditLogHashChainDetectsTampering() {
        AuditLog first = new AuditLog(1L, 1L, "TASK_DELIVERED", "postId=1", AuditLog.GENESIS_HASH, T0);
        AuditLog second = new AuditLog(2L, 1L, "AI_REVIEWED", "verdict=PASS", first.getHash(), T0.plusSeconds(1));
        assertTrue(first.verify());
        assertTrue(second.verify());
        assertEquals(64, second.getHash().length());
        AuditLog forged = new AuditLog(2L, 1L, "AI_REVIEWED", "verdict=BLOCK", first.getHash(), T0.plusSeconds(1));
        assertFalse(Hashes.constantTimeEquals(forged.getHash(), second.getHash()));
    }

    @Test
    void postVisibilityFollowsDisposition() {
        Post post = new Post(1L, 2L, "TEXT", "hello", T0);
        assertTrue(post.isVisible());
        post.applyDisposition(Action.REJECT);
        assertFalse(post.isVisible());
        post.restoreVisibility();
        assertTrue(post.isVisible());
        post.applyDisposition(Action.PASS);
        assertTrue(post.isVisible());
        assertNotNull(post.getContent());
    }
}
