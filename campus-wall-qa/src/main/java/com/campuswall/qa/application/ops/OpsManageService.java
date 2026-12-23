package com.campuswall.qa.application.ops;

import com.campuswall.qa.domain.model.Answer;
import com.campuswall.qa.domain.model.AuditStatus;
import com.campuswall.qa.domain.model.Feedback;
import com.campuswall.qa.domain.repository.FeedbackRepository;
import com.campuswall.qa.domain.repository.MessageRepository;
import com.campuswall.qa.domain.repository.RuleRepository;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 运营管理模块（SC 模块 2.4 / HIPO IPO-2.4）。
 * 职责：规则维护、未解决问答处理、运营统计，并写审计日志（F19 → D6）。
 */
public class OpsManageService {

    private RuleRepository ruleRepository;
    private FeedbackRepository feedbackRepository;
    private MessageRepository messageRepository;

    /** UC-06：敏感词与拦截动作热更新，返回生效条数。 */
    public int hotUpdateRules(List<RuleRepository.SensitiveRule> rules) {
        int affected = ruleRepository.hotUpdate(rules);
        // TODO F19：写入 D6 审计日志（操作人 + 操作 + 时间）
        return affected;
    }

    /** UC-05：未解决问答分页查询。 */
    public List<Feedback> listUnsolved(int page, int size) {
        return feedbackRepository.listUnsolved(page, size);
    }

    /** UC-05：补充知识或标记忽略后更新状态。 */
    public boolean handleUnsolved(String feedbackId, String status) {
        return feedbackRepository.updateUnsolvedStatus(feedbackId, status);
    }

    /**
     * 运营统计：提问量、兜底率、审核拦截率、平均时延。
     * <p>数据源 D2 对话消息表：以已落库回答为统计口径；
     * 拦截回答计入拦截率，不重复计入知识不足兜底率（BR-03 / BR-04）。</p>
     */
    public Map<String, Object> statistics() {
        List<Answer> answers = messageRepository == null ? List.of() : messageRepository.listAnswers();
        int total = answers.size();
        int fallback = 0;
        int blocked = 0;
        long latencySum = 0L;
        int latencySamples = 0;
        for (Answer answer : answers) {
            boolean isBlocked = answer.getAuditStatus() == AuditStatus.REJECT;
            if (isBlocked) {
                blocked++;
            } else if (Boolean.TRUE.equals(answer.getIsFallback())) {
                fallback++;
            }
            Integer latency = answer.getLatencyMs();
            if (latency != null) {
                latencySum += latency;
                latencySamples++;
            }
        }
        Map<String, Object> report = new LinkedHashMap<>();
        report.put("askCount", total);
        report.put("fallbackRate", rate(fallback, total));
        report.put("blockRate", rate(blocked, total));
        report.put("avgLatencyMs", latencySamples == 0 ? 0 : (int) (latencySum / latencySamples));
        return report;
    }

    /** 占比计算，保留四位小数；分母为 0 时返回 0.0。 */
    private double rate(int part, int total) {
        if (total == 0) {
            return 0.0;
        }
        return Math.round(part * 10000.0 / total) / 10000.0;
    }

    public void setMessageRepository(MessageRepository messageRepository) {
        this.messageRepository = messageRepository;
    }

    public void setRuleRepository(RuleRepository ruleRepository) {
        this.ruleRepository = ruleRepository;
    }

    public void setFeedbackRepository(FeedbackRepository feedbackRepository) {
        this.feedbackRepository = feedbackRepository;
    }
}
