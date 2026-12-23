package com.campuswall.qa.application;

/**
 * 请求类型（SC 模块 2「请求分类调度」的事务分支依据）。
 * 对应 1 层 DFD 的 4 条事务支路：问答处理 / 知识索引 / 反馈处理 / 运营管理。
 */
public enum RequestType {
    /** 提问 / 追问（含 UC-01、UC-02）。 */
    ASK,
    /** 评价回答（UC-03）。 */
    FEEDBACK,
    /** 管理指令（UC-04、UC-05、UC-06）。 */
    ADMIN,
    /** 帖子 / 公告变更事件（F17）。 */
    INDEX_EVENT
}
