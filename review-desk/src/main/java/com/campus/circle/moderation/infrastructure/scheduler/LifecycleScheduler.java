package com.campus.circle.moderation.infrastructure.scheduler;

import com.campus.circle.moderation.application.service.TaskLifecycleService;
import com.campus.circle.moderation.application.service.TaskLifecycleService.LifecycleReport;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 生命周期巡检定时任务：默认每 5 分钟执行一次（moderation.scheduler.lifecycle-interval-ms 可调）。
 */
@Component
@ConditionalOnProperty(name = "moderation.scheduler.enabled", havingValue = "true", matchIfMissing = true)
public class LifecycleScheduler {

    private static final Logger log = LoggerFactory.getLogger(LifecycleScheduler.class);
    private final TaskLifecycleService lifecycleService;

    public LifecycleScheduler(TaskLifecycleService lifecycleService) {
        this.lifecycleService = lifecycleService;
    }

    @Scheduled(fixedDelayString = "${moderation.scheduler.lifecycle-interval-ms:300000}",
            initialDelayString = "${moderation.scheduler.lifecycle-interval-ms:300000}")
    public void run() {
        LifecycleReport report = lifecycleService.runOnce();
        if (report.escalated() + report.archivedResolved() + report.archivedFinal() + report.overdueAppeals() > 0) {
            log.info("[lifecycle] escalated={} archivedResolved={} archivedFinal={} overdueAppeals={}",
                    report.escalated(), report.archivedResolved(), report.archivedFinal(), report.overdueAppeals());
        }
    }
}
