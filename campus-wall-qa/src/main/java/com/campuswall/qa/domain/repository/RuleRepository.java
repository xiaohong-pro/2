package com.campuswall.qa.domain.repository;

import java.util.List;

/**
 * D4 审核与敏感词规则 的仓储接口。
 * 对应数据流 F8 敏感词 / 规则查询（P2 → D4）、用例 UC-06 配置审核规则。
 */
public interface RuleRepository {

    /** 敏感词初筛：命中即需拦截或送审。 */
    List<String> matchSensitiveWords(String text);

    /** 规则热更新，写审计日志（F19）。 */
    int hotUpdate(List<SensitiveRule> rules);

    /** 敏感词规则（D4 一行）。 */
    record SensitiveRule(String ruleId, String word, String category, String action, boolean enabled) {
    }
}
