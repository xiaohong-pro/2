package com.campus.circle.moderation.application.service;

import com.campus.circle.moderation.application.port.out.ReviewerRepository;
import com.campus.circle.moderation.application.port.out.StatsRepository;
import com.campus.circle.moderation.domain.enums.AppealStatus;
import com.campus.circle.moderation.domain.model.Reviewer;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 统计看板（P6 审计与统计）：只读聚合，供管理员查看队列积压、降级比例、申诉处理情况与近 7 日运行趋势。
 */
@Service
public class StatsService {

    private static final int TREND_DAYS = 7;

    private final StatsRepository statsRepository;
    private final ReviewerRepository reviewerRepository;
    private final ActorService actorService;

    public StatsService(StatsRepository statsRepository, ReviewerRepository reviewerRepository,
                        ActorService actorService) {
        this.statsRepository = statsRepository;
        this.reviewerRepository = reviewerRepository;
        this.actorService = actorService;
    }

    @Transactional(readOnly = true)
    public Overview overview(Long adminId) {
        actorService.requireAdmin(adminId);
        long totalTasks = statsRepository.countTasks();
        Map<String, Long> byStatus = statsRepository.countTasksByStatus();
        Map<String, Long> byRisk = statsRepository.countTasksByRiskLevel();
        long fallbackTasks = statsRepository.countFallbackTasks();
        double fallbackRate = totalTasks == 0 ? 0.0 : Math.round(fallbackTasks * 10000.0 / totalTasks) / 10000.0;

        Map<String, Long> appealsByStatus = statsRepository.countAppealsByStatus();
        long openAppeals = 0;
        for (AppealStatus status : AppealStatus.values()) {
            if (!status.finalized()) {
                openAppeals += appealsByStatus.getOrDefault(status.name(), 0L);
            }
        }
        Map<String, Long> queue = new LinkedHashMap<>();
        queue.put("PENDING_MANUAL", byStatus.getOrDefault("PENDING_MANUAL", 0L));
        queue.put("IN_REVIEW", byStatus.getOrDefault("IN_REVIEW", 0L));
        queue.put("APPEALING", byStatus.getOrDefault("APPEALING", 0L));
        return new Overview(totalTasks, byStatus, byRisk, queue, fallbackTasks, fallbackRate,
                statsRepository.countAppeals(), openAppeals, appealsByStatus,
                statsRepository.countAuditLogs(), statsRepository.countRules(),
                statsRepository.countLabels(), statsRepository.countModels());
    }

    /**
     * 近 7 日运行看板：每日新建/处置量、AI 判定分布、推理引擎分布、处置动作分布、审核员工作量。
     * 只读聚合，与概览接口互补，供工作台「数据看板」分区展示。
     */
    @Transactional(readOnly = true)
    public Dashboard dashboard(Long adminId) {
        actorService.requireAdmin(adminId);
        LocalDate today = LocalDate.now();
        LocalDate fromDate = today.minusDays(TREND_DAYS - 1L);
        Map<String, Long> created = statsRepository.countTasksCreatedByDay(fromDate.atStartOfDay());
        Map<String, Long> decided = statsRepository.countTasksDecidedByDay(fromDate.atStartOfDay());

        List<DayPoint> days = new ArrayList<>();
        for (LocalDate date = fromDate; !date.isAfter(today); date = date.plusDays(1)) {
            String key = date.toString();
            String label = date.getMonthValue() + "/" + date.getDayOfMonth();
            days.add(new DayPoint(key, label, created.getOrDefault(key, 0L), decided.getOrDefault(key, 0L)));
        }

        Map<Long, String> nameById = new LinkedHashMap<>();
        for (Reviewer reviewer : reviewerRepository.findAll()) {
            nameById.put(reviewer.getReviewerId(), reviewer.getName());
        }
        List<ReviewerLoad> loads = new ArrayList<>();
        for (Map.Entry<String, Long> entry : statsRepository.countRecordsByReviewer().entrySet()) {
            Long reviewerId = parseLongOrNull(entry.getKey());
            String name = reviewerId == null ? entry.getKey()
                    : nameById.getOrDefault(reviewerId, "审核员 #" + reviewerId);
            loads.add(new ReviewerLoad(reviewerId, name, entry.getValue()));
        }
        loads.sort(Comparator.comparingLong(ReviewerLoad::handled).reversed());

        return new Dashboard(days, statsRepository.countTasksByVerdict(), statsRepository.countResultsByEngine(),
                statsRepository.countRecordsByAction(), loads);
    }

    private static Long parseLongOrNull(String text) {
        if (text == null) {
            return null;
        }
        try {
            return Long.parseLong(text.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    public record Overview(long totalTasks, Map<String, Long> tasksByStatus, Map<String, Long> tasksByRiskLevel,
                           Map<String, Long> backlog, long fallbackTasks, double fallbackRate,
                           long totalAppeals, long openAppeals, Map<String, Long> appealsByStatus,
                           long totalAuditLogs, long totalRules, long totalLabels, long totalModels) {
    }

    public record Dashboard(List<DayPoint> days, Map<String, Long> verdicts, Map<String, Long> engines,
                            Map<String, Long> actions, List<ReviewerLoad> reviewerLoad) {
    }

    public record DayPoint(String date, String label, long created, long decided) {
    }

    public record ReviewerLoad(Long reviewerId, String name, long handled) {
    }
}
