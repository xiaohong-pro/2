package com.campuswall.qa.application;

import com.campuswall.qa.application.index.KnowledgeIndexService;
import com.campuswall.qa.application.ops.OpsManageService;
import com.campuswall.qa.domain.model.Feedback;
import com.campuswall.qa.domain.repository.RuleRepository;

import java.util.List;
import java.util.Map;

/**
 * 运营管理服务（组件图 OpsService / DFD 加工 P6 / SC 模块 2.4）。
 * 对应数据流 F18 管理指令（E2 → P6）、F19 审计日志（P6 → D6）。
 */
public class OpsService {

    private OpsManageService opsManageService;
    private KnowledgeIndexService indexService;

    /** 管理指令入口，按指令类型分派（规则维护 / 未解决处理 / 重新索引 / 统计）。 */
    public String handle(String command) {
        // TODO F18：解析指令类型与参数，记录审计日志（D6）
        return command;
    }

    /** UC-04 维护知识库：重建索引并灰度生效。 */
    public String reindex() {
        return indexService.rebuildAll();
    }

    /** UC-06 配置审核规则：敏感词与拦截动作热更新。 */
    public int updateRules(List<RuleRepository.SensitiveRule> rules) {
        return opsManageService.hotUpdateRules(rules);
    }

    /** UC-05 处理未解决问答：查看队列。 */
    public List<Feedback> listUnsolved(int page, int size) {
        return opsManageService.listUnsolved(page, size);
    }

    /** UC-05 处理未解决问答：补充知识或标记忽略。 */
    public boolean handleUnsolved(String feedbackId, String status) {
        return opsManageService.handleUnsolved(feedbackId, status);
    }

    /** 运营统计报表。 */
    public Map<String, Object> statistics() {
        return opsManageService.statistics();
    }

    public void setOpsManageService(OpsManageService opsManageService) {
        this.opsManageService = opsManageService;
    }

    public void setIndexService(KnowledgeIndexService indexService) {
        this.indexService = indexService;
    }
}
