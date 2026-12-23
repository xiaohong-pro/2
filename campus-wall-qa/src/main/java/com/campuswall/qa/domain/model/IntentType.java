package com.campuswall.qa.domain.model;

/**
 * 意图类型。
 * 对应数据项 intent_type Enum：FACT / CHITCHAT / NAV / OTHER。
 * 判定表条件桩 C4：意图为校园事实类（FACT）→ 标注引用出处；非事实类走 R5。
 */
public enum IntentType {
    /** 校园事实类，必须标注校园墙公开帖子出处（BR-01）。 */
    FACT,
    /** 闲聊。 */
    CHITCHAT,
    /** 导航类。 */
    NAV,
    /** 其他。 */
    OTHER
}
