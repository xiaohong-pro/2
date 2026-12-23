package com.campuswall.qa.domain.model;

/**
 * 用户角色。
 * 对应图册：1.1 外部实体 E1 学生 / E2 管理员。
 */
public enum Role {
    /** E1 学生：提问、追问、评价。 */
    STUDENT,
    /** E2 管理员：维护知识库与审核规则、处理未解决问答。 */
    ADMIN
}
