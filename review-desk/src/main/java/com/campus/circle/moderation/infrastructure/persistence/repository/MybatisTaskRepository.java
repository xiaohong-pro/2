package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.exception.NotFoundException;
import com.campus.circle.moderation.application.port.out.LabelRepository;
import com.campus.circle.moderation.application.port.out.ModelRepository;
import com.campus.circle.moderation.application.port.out.RuleRepository;
import com.campus.circle.moderation.application.port.out.TaskRepository;
import com.campus.circle.moderation.domain.enums.RiskLevel;
import com.campus.circle.moderation.domain.enums.TaskStatus;
import com.campus.circle.moderation.domain.enums.Verdict;
import com.campus.circle.moderation.domain.model.AiReviewResult;
import com.campus.circle.moderation.domain.model.EvidenceSnapshot;
import com.campus.circle.moderation.domain.model.ModelVersion;
import com.campus.circle.moderation.domain.model.ReviewRecord;
import com.campus.circle.moderation.domain.model.ReviewRule;
import com.campus.circle.moderation.domain.model.ReviewTask;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import com.campus.circle.moderation.infrastructure.persistence.mapper.AiReviewResultMapper;
import com.campus.circle.moderation.infrastructure.persistence.mapper.EvidenceSnapshotMapper;
import com.campus.circle.moderation.infrastructure.persistence.mapper.ReviewRecordMapper;
import com.campus.circle.moderation.infrastructure.persistence.mapper.ReviewTaskMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.AiReviewResultPO;
import com.campus.circle.moderation.infrastructure.persistence.po.EvidenceSnapshotPO;
import com.campus.circle.moderation.infrastructure.persistence.po.ReviewRecordPO;
import com.campus.circle.moderation.infrastructure.persistence.po.ReviewTaskPO;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * 审核任务聚合的 MyBatis-Plus 仓储实现：读时按 1+3 张表组装聚合，写时把聚合拆回各表。
 */
@Repository
public class MybatisTaskRepository implements TaskRepository {

    private final ReviewTaskMapper taskMapper;
    private final AiReviewResultMapper aiResultMapper;
    private final EvidenceSnapshotMapper snapshotMapper;
    private final ReviewRecordMapper recordMapper;
    private final LabelRepository labelRepository;
    private final RuleRepository ruleRepository;
    private final ModelRepository modelRepository;

    public MybatisTaskRepository(ReviewTaskMapper taskMapper, AiReviewResultMapper aiResultMapper,
                                 EvidenceSnapshotMapper snapshotMapper, ReviewRecordMapper recordMapper,
                                 LabelRepository labelRepository, RuleRepository ruleRepository,
                                 ModelRepository modelRepository) {
        this.taskMapper = taskMapper;
        this.aiResultMapper = aiResultMapper;
        this.snapshotMapper = snapshotMapper;
        this.recordMapper = recordMapper;
        this.labelRepository = labelRepository;
        this.ruleRepository = ruleRepository;
        this.modelRepository = modelRepository;
    }

    @Override
    public Optional<ReviewTask> findById(Long taskId) {
        return Optional.ofNullable(taskMapper.selectByTaskId(taskId)).map(this::assemble);
    }

    @Override
    public Optional<ReviewTask> findByPostAndVersion(Long postId, int contentVersion) {
        return Optional.ofNullable(taskMapper.selectByPostAndVersion(postId, contentVersion)).map(this::assemble);
    }

    @Override
    public Optional<ReviewTask> findLatestByPost(Long postId) {
        return Optional.ofNullable(taskMapper.selectLatestByPost(postId)).map(this::assemble);
    }

    @Override
    public void insert(ReviewTask task) {
        ReviewTaskPO po = toTaskPO(task, 0);
        taskMapper.insert(po);
        syncChildren(task);
    }

    @Override
    public boolean update(ReviewTask task, int expectedVersion) {
        ReviewTaskPO po = toTaskPO(task, expectedVersion);
        int rows = taskMapper.updateWithVersion(po, expectedVersion);
        if (rows == 0) {
            return false;
        }
        syncChildren(task);
        return true;
    }

    @Override
    public int versionOf(Long taskId) {
        Integer version = taskMapper.selectLockVersion(taskId);
        if (version == null) {
            throw new NotFoundException("审核任务不存在：" + taskId);
        }
        return version;
    }

    @Override
    public TaskSearchResult search(RiskLevel riskLevel, String label, TaskStatus status, int offset, int limit) {
        String risk = riskLevel == null ? null : riskLevel.name();
        String statusName = status == null ? null : status.name();
        String labelKeyword = (label == null || label.isBlank()) ? null : label.trim();
        long total = taskMapper.countSearch(risk, labelKeyword, statusName);
        if (total == 0) {
            return new TaskSearchResult(0, List.of());
        }
        List<ReviewTask> items = taskMapper.search(risk, labelKeyword, statusName, offset, limit).stream()
                .map(this::assemble).toList();
        return new TaskSearchResult(total, items);
    }

    @Override
    public List<ReviewTask> findPendingManualBefore(LocalDateTime cutoff) {
        return taskMapper.selectPendingManualBefore(cutoff).stream().map(this::assemble).toList();
    }

    @Override
    public List<ReviewTask> findResolvedDecidedBefore(LocalDateTime cutoff) {
        return taskMapper.selectResolvedDecidedBefore(cutoff).stream().map(this::assemble).toList();
    }

    @Override
    public List<ReviewTask> findFinalizedBefore(LocalDateTime cutoff) {
        return taskMapper.selectFinalizedBefore(cutoff).stream().map(this::assemble).toList();
    }

    // ------------------------------ 行 → 聚合 ------------------------------

    private ReviewTask assemble(ReviewTaskPO po) {
        AiReviewResultPO aiPO = aiResultMapper.selectByTaskId(po.taskId);
        AiReviewResult aiResult = aiPO == null ? null : toAiResult(aiPO);
        List<ReviewRecord> records = recordMapper.selectByTaskId(po.taskId).stream().map(this::toRecord).toList();
        EvidenceSnapshotPO evPO = snapshotMapper.selectByTaskId(po.taskId);
        EvidenceSnapshot snapshot = evPO == null ? null
                : new EvidenceSnapshot(evPO.evidenceId, evPO.taskId, evPO.contentHash, evPO.storageKey, evPO.captureAt);
        ReviewTask.State state = new ReviewTask.State(
                po.taskId, po.postId, po.contentVersion == null ? 0 : po.contentVersion,
                po.riskLevel == null ? null : RiskLevel.valueOf(po.riskLevel),
                TaskStatus.valueOf(po.status),
                po.deadline, po.assigneeId, po.fallbackReason, po.createdAt, po.updatedAt,
                po.pendingSince, po.decidedAt, po.finalizedAt,
                Boolean.TRUE.equals(po.escalated),
                po.aiVerdict == null ? null : Verdict.valueOf(po.aiVerdict));
        return ReviewTask.restore(state, aiResult, records, snapshot);
    }

    private ReviewRecord toRecord(ReviewRecordPO po) {
        return ReviewRecord.restore(po.recordId, po.taskId, po.reviewerId,
                com.campus.circle.moderation.domain.enums.Action.valueOf(po.action),
                po.reason, po.submitTime, Boolean.TRUE.equals(po.submitted), Boolean.TRUE.equals(po.revoked));
    }

    private AiReviewResult toAiResult(AiReviewResultPO po) {
        ModelVersion model = modelRepository.findById(po.modelVersion)
                .orElseThrow(() -> new IllegalStateException("初审结果引用的模型版本不存在：" + po.modelVersion));
        Map<Long, ViolationLabel> labelById = new LinkedHashMap<>();
        for (ViolationLabel label : labelRepository.findAll()) {
            labelById.put(label.getLabelId(), label);
        }
        List<ViolationLabel> labels = new ArrayList<>();
        for (Long id : CsvSupport.splitLongs(po.labelIds)) {
            ViolationLabel label = labelById.get(id);
            if (label != null) {
                labels.add(label);
            }
        }
        Map<Long, ReviewRule> ruleById = new LinkedHashMap<>();
        for (ReviewRule rule : ruleRepository.findAll()) {
            ruleById.put(rule.getRuleId(), rule);
        }
        List<ReviewRule> rules = new ArrayList<>();
        for (Long id : CsvSupport.splitLongs(po.ruleIds)) {
            ReviewRule rule = ruleById.get(id);
            if (rule != null) {
                rules.add(rule);
            }
        }
        float confidence = po.confidence == null ? 0f : po.confidence.floatValue();
        return AiReviewResult.restore(po.resultId, po.taskId, confidence, model, labels,
                CsvSupport.split(po.hitRules), rules, po.engine);
    }

    // ------------------------------ 聚合 → 行 ------------------------------

    private ReviewTaskPO toTaskPO(ReviewTask task, int lockVersion) {
        ReviewTaskPO po = new ReviewTaskPO();
        po.taskId = task.getTaskId();
        po.postId = task.getPostId();
        po.contentVersion = task.getContentVersion();
        po.riskLevel = task.getRiskLevel() == null ? null : task.getRiskLevel().name();
        po.status = task.getStatus().name();
        po.priorityScore = priorityScore(task);
        po.assigneeId = task.getAssigneeId();
        po.fallbackReason = task.getFallbackReason();
        po.aiVerdict = task.getAiVerdict() == null ? null : task.getAiVerdict().name();
        po.deadline = task.getDeadline();
        po.createdAt = task.getCreatedAt();
        po.updatedAt = task.getUpdatedAt();
        po.pendingSince = task.getPendingSince();
        po.decidedAt = task.getDecidedAt();
        po.finalizedAt = task.getFinalizedAt();
        po.escalated = task.isEscalated();
        po.lockVersion = lockVersion;
        return po;
    }

    /** 待审队列优先级分值：风险越高分越大，超时升级再加权（等价 Redis ZSet 的 score）。 */
    static int priorityScore(ReviewTask task) {
        RiskLevel level = task.getRiskLevel();
        int base = level == null ? 100 : switch (level) {
            case P0 -> 300;
            case P1 -> 200;
            case P2 -> 100;
            case P3 -> 40;
        };
        return base + (task.isEscalated() ? 30 : 0);
    }

    private void syncChildren(ReviewTask task) {
        if (task.getSnapshot() != null && snapshotMapper.selectByTaskId(task.getTaskId()) == null) {
            EvidenceSnapshotPO po = new EvidenceSnapshotPO();
            po.evidenceId = task.getSnapshot().getEvidenceId();
            po.taskId = task.getSnapshot().getTaskId();
            po.contentHash = task.getSnapshot().getContentHash();
            po.storageKey = task.getSnapshot().getStorageKey();
            po.captureAt = task.getSnapshot().getCaptureAt();
            snapshotMapper.insert(po);
        }
        if (task.getAiResult() != null && aiResultMapper.selectByTaskId(task.getTaskId()) == null) {
            AiReviewResult result = task.getAiResult();
            AiReviewResultPO po = new AiReviewResultPO();
            po.resultId = result.getResultId();
            po.taskId = result.getTaskId();
            po.modelVersion = result.getModelVersion();
            po.engine = result.getEngine();
            po.confidence = BigDecimal.valueOf(result.getConfidence()).setScale(3, RoundingMode.HALF_UP);
            po.hitRules = String.join(" | ", result.getHitRules());
            po.labelIds = CsvSupport.joinIds(result.getLabels().stream().map(ViolationLabel::getLabelId).toList());
            po.labelNames = CsvSupport.joinIds(result.getLabels().stream().map(ViolationLabel::getName).toList());
            po.ruleIds = CsvSupport.joinIds(result.getMatchedRules().stream().map(ReviewRule::getRuleId).toList());
            aiResultMapper.insert(po);
        }
        for (ReviewRecord record : task.getRecords()) {
            ReviewRecordPO po = new ReviewRecordPO();
            po.recordId = record.getRecordId();
            po.taskId = record.getTaskId();
            po.reviewerId = record.getReviewerId();
            po.action = record.getAction().name();
            po.reason = record.getReason();
            po.submitTime = record.getSubmitTime();
            po.submitted = record.isSubmitted();
            po.revoked = record.isRevoked();
            ReviewRecordPO existing = recordMapper.selectByRecordId(record.getRecordId());
            if (existing == null) {
                recordMapper.insert(po);
            } else if (!Objects.equals(existing.revoked, po.revoked) || !Objects.equals(existing.submitted, po.submitted)) {
                recordMapper.updateById(po);
            }
        }
    }
}
