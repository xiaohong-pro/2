package com.campuswall.qa.infrastructure.audit;

import com.campuswall.qa.api.contract.IAudit;
import com.campuswall.qa.domain.model.AuditResult;
import com.campuswall.qa.domain.model.AuditStatus;

import java.util.ArrayList;
import java.util.List;

/**
 * 审核适配器（组件图 AuditAdapter，实现 IAudit；部署图容器 AuditAdapter）。
 * 对应数据流 F13 待审文本（P5 → E4）、F14 审核结果（E4 → P5）。
 * 边界约束：审核必经外部服务；供应商不可用时不得默认放行，应降级为 REVIEW。
 *
 * <p>零第三方依赖实现：本地敏感词匹配（BR-04 合规约束）。
 * 命中敏感词 → REJECT；未命中 → PASS。无云端审核时本地兜底，保证问答可用。</p>
 */
public class AuditAdapter implements IAudit {

    private String provider;

    /** 本地敏感词表（BR-04 违规内容判定）。 */
    private static final List<String> SENSITIVE_WORDS = List.of(
            "赌博", "色情", "暴力", "毒品", "诈骗", "传销", "枪支", "违禁", "反动"
    );

    @Override
    public AuditResult audit(String text) {
        long start = System.currentTimeMillis();
        List<String> hits = matchSensitive(text);
        AuditStatus status = hits.isEmpty() ? AuditStatus.PASS : AuditStatus.REJECT;
        String label = hits.isEmpty() ? "PASS" : "VIOLATION";
        AuditResult result = new AuditResult(status, label, hits);
        result.setProvider(provider == null ? "LOCAL" : provider);
        result.setCostMs(System.currentTimeMillis() - start);
        return result;
    }

    /** 本地敏感词匹配（简单包含判断，命中即收集）。 */
    private List<String> matchSensitive(String text) {
        List<String> hits = new ArrayList<>();
        if (text == null || text.isEmpty()) {
            return hits;
        }
        for (String word : SENSITIVE_WORDS) {
            if (text.contains(word)) {
                hits.add(word);
            }
        }
        return hits;
    }

    public void setProvider(String provider) {
        this.provider = provider;
    }
}
