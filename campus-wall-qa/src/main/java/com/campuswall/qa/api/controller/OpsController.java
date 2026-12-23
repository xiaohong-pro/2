package com.campuswall.qa.api.controller;

import com.campuswall.qa.application.OpsService;
import com.campuswall.qa.domain.model.Feedback;
import com.campuswall.qa.domain.repository.RuleRepository;

import java.util.List;
import java.util.Map;

/**
 * 管理后台入口（展现层 Admin_UI → OpsService）。
 * 对应用例 UC-04 维护知识库、UC-05 处理未解决问答、UC-06 配置审核规则。
 * <p>TODO 接入 Web 框架后补充：POST /api/admin/knowledge/reindex、/api/admin/rules、
 * /api/admin/unsolved 系列接口，并加运营权限校验。</p>
 */
public class OpsController {

    private final OpsService opsService;

    public OpsController(OpsService opsService) {
        this.opsService = opsService;
    }

    /** UC-04：重建知识库索引。 */
    public String reindex() {
        return opsService.reindex();
    }

    /** UC-06：热更新敏感词规则。 */
    public int updateRules(List<RuleRepository.SensitiveRule> rules) {
        return opsService.updateRules(rules);
    }

    /** UC-05：未解决问答列表。 */
    public List<Feedback> listUnsolved(int page, int size) {
        return opsService.listUnsolved(page, size);
    }

    /** UC-05：处理未解决问答。 */
    public boolean handleUnsolved(String feedbackId, String status) {
        return opsService.handleUnsolved(feedbackId, status);
    }

    /** 运营统计报表。 */
    public Map<String, Object> statistics() {
        return opsService.statistics();
    }
}
