package com.campuswall.qa.api.contract;

import com.campuswall.qa.domain.model.AuditResult;

/**
 * 内容审核接口。
 * 对应组件图 图 13：AuditAdapter 实现 IAudit；类图 图 12：AuditClient «interface» audit(text)。
 * 对应加工 P3.6 审核与引用标注、数据流 F13 待审文本 / F14 审核结果。
 * 边界约束：审核必经外部服务，不得在子系统内自行放行。
 */
public interface IAudit {

    /** 送审回答全文，返回审核结论与风险标签。 */
    AuditResult audit(String text);
}
