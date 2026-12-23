package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.port.out.StatsRepository;
import com.campus.circle.moderation.infrastructure.persistence.mapper.StatsMapper;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 统计看板仓储实现。 */
@Repository
public class MybatisStatsRepository implements StatsRepository {

    private final StatsMapper mapper;

    public MybatisStatsRepository(StatsMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public long countTasks() {
        return mapper.countTasks();
    }

    @Override
    public Map<String, Long> countTasksByStatus() {
        return toCountMap(mapper.countTasksByStatus());
    }

    @Override
    public Map<String, Long> countTasksByRiskLevel() {
        return toCountMap(mapper.countTasksByRiskLevel());
    }

    @Override
    public long countFallbackTasks() {
        return mapper.countFallbackTasks();
    }

    @Override
    public long countAppeals() {
        return mapper.countAppeals();
    }

    @Override
    public Map<String, Long> countAppealsByStatus() {
        return toCountMap(mapper.countAppealsByStatus());
    }

    @Override
    public long countAuditLogs() {
        return mapper.countAuditLogs();
    }

    @Override
    public long countRules() {
        return mapper.countRules();
    }

    @Override
    public long countLabels() {
        return mapper.countLabels();
    }

    @Override
    public long countModels() {
        return mapper.countModels();
    }

    @Override
    public Map<String, Long> countTasksCreatedByDay(LocalDateTime from) {
        return toDayCountMap(mapper.countTasksCreatedByDay(from));
    }

    @Override
    public Map<String, Long> countTasksDecidedByDay(LocalDateTime from) {
        return toDayCountMap(mapper.countTasksDecidedByDay(from));
    }

    @Override
    public Map<String, Long> countTasksByVerdict() {
        return toCountMap(mapper.countTasksByVerdict());
    }

    @Override
    public Map<String, Long> countResultsByEngine() {
        return toCountMap(mapper.countResultsByEngine());
    }

    @Override
    public Map<String, Long> countRecordsByAction() {
        return toCountMap(mapper.countRecordsByAction());
    }

    @Override
    public Map<String, Long> countRecordsByReviewer() {
        return toCountMap(mapper.countRecordsByReviewer());
    }

    private Map<String, Long> toCountMap(List<Map<String, Object>> rows) {
        Map<String, Long> result = new LinkedHashMap<>();
        for (Map<String, Object> row : rows) {
            Object key = pick(row, "k");
            Object value = pick(row, "v");
            if (key != null && value instanceof Number number) {
                result.put(String.valueOf(key), number.longValue());
            }
        }
        return result;
    }

    /** 日期列在 H2 返回 java.sql.Date、MySQL 返回 java.sql.Date/LocalDate，统一转 yyyy-MM-dd。 */
    private Map<String, Long> toDayCountMap(List<Map<String, Object>> rows) {
        Map<String, Long> result = new LinkedHashMap<>();
        for (Map<String, Object> row : rows) {
            String key = dateKey(pick(row, "k"));
            Object value = pick(row, "v");
            if (key != null && value instanceof Number number) {
                result.merge(key, number.longValue(), Long::sum);
            }
        }
        return result;
    }

    private String dateKey(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof java.sql.Date d) {
            return d.toLocalDate().toString();
        }
        if (value instanceof java.sql.Timestamp t) {
            return t.toLocalDateTime().toLocalDate().toString();
        }
        if (value instanceof LocalDate d) {
            return d.toString();
        }
        if (value instanceof LocalDateTime t) {
            return t.toLocalDate().toString();
        }
        String text = String.valueOf(value);
        return text.length() >= 10 ? text.substring(0, 10) : text;
    }

    private Object pick(Map<String, Object> row, String column) {
        for (Map.Entry<String, Object> entry : row.entrySet()) {
            if (entry.getKey() != null && entry.getKey().equalsIgnoreCase(column)) {
                return entry.getValue();
            }
        }
        return null;
    }
}
