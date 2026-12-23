package com.campuswall.qa.domain.model;

/**
 * 消息角色。
 * 对应数据存储 D2 对话消息表（角色字段）、F4 历史消息（[msg_id + role + content]）。
 */
public enum MsgRole {
    USER,
    ASSISTANT,
    SYSTEM
}
