package com.campus.circle.moderation.application.service;

import com.campus.circle.moderation.application.port.out.TaskRepository;
import com.campus.circle.moderation.domain.enums.TaskEvent;
import com.campus.circle.moderation.domain.model.ReviewTask;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;

/**
 * 任务生命周期巡检（PR-04 / 状态图计时迁移）：
 * <ul>
 *   <li>PENDING_MANUAL 超过 4 小时未领取 → ESCALATE 升级；</li>
 *   <li>RESOLVED 超过 24 小时无申诉 → EXPIRE_ARCHIVE 归档；</li>
 *   <li>FINAL 超过 30 日 → ARCHIVE 归档；</li>
 *   <li>申诉单超过 24 小时未终结 → 标记超时并发出升级事件。</li>
 * </ul>
 */
@Service
public class TaskLifecycleService {

    private final TaskRepository taskRepository;
    private final AuditService auditService;
    private final AppealService appealService;
    private final Clock clock;

    public TaskLifecycleService(TaskRepository taskRepository, AuditService auditService,
                                AppealService appealService, Clock clock) {
        this.taskRepository = taskRepository;
        this.auditService = auditService;
        this.appealService = appealService;
        this.clock = clock;
    }

    @Transactional
    public LifecycleReport runOnce() {
        LocalDateTime now = LocalDateTime.now(clock);

        int escalated = 0;
        for (ReviewTask task : taskRepository.findPendingManualBefore(now.minusHours(ReviewTask.ESCALATE_AFTER_HOURS))) {
            int version = taskRepository.versionOf(task.getTaskId());
            if (task.transit(TaskEvent.ESCALATE, now) && taskRepository.update(task, version)) {
                auditService.append(task.getTaskId(), "TASK_ESCALATED", "PENDING_MANUAL 超时未领取（≥"
                        + ReviewTask.ESCALATE_AFTER_HOURS + "h），升级复核组长，优先级分值已加权");
                escalated++;
            }
        }

        int archivedResolved = 0;
        for (ReviewTask task : taskRepository.findResolvedDecidedBefore(now.minusHours(ReviewTask.AUTO_ARCHIVE_HOURS))) {
            int version = taskRepository.versionOf(task.getTaskId());
            if (task.transit(TaskEvent.EXPIRE_ARCHIVE, now) && taskRepository.update(task, version)) {
                auditService.append(task.getTaskId(), "TASK_ARCHIVED", "RESOLVED->ARCHIVED（"
                        + ReviewTask.AUTO_ARCHIVE_HOURS + " 小时无申诉自动归档）");
                archivedResolved++;
            }
        }

        int archivedFinal = 0;
        for (ReviewTask task : taskRepository.findFinalizedBefore(now.minusDays(ReviewTask.FINAL_ARCHIVE_DAYS))) {
            int version = taskRepository.versionOf(task.getTaskId());
            if (task.transit(TaskEvent.ARCHIVE, now) && taskRepository.update(task, version)) {
                auditService.append(task.getTaskId(), "TASK_ARCHIVED", "FINAL->ARCHIVED（"
                        + ReviewTask.FINAL_ARCHIVE_DAYS + " 日归档）");
                archivedFinal++;
            }
        }

        int overdueAppeals = appealService.flagOverdueAppeals();
        return new LifecycleReport(escalated, archivedResolved, archivedFinal, overdueAppeals);
    }

    public record LifecycleReport(int escalated, int archivedResolved, int archivedFinal, int overdueAppeals) {
    }
}
