package com.campus.circle.moderation.domain.value;

import com.campus.circle.moderation.domain.enums.RuleType;

/**
 * 规则命中项（ReviewRule.match(text) 的返回值元素）。
 *
 * @param ruleId      命中的规则 ID
 * @param ruleVersion 命中的规则版本（便于回溯"当时依据的是哪一版规则"）
 * @param ruleType    规则类型
 * @param matchedText 命中的原文片段
 * @param start       命中片段在原文中的起始下标（含）
 * @param end         命中片段在原文中的结束下标（不含）
 */
public record Hit(Long ruleId, int ruleVersion, RuleType ruleType, String matchedText, int start, int end) {

    public Hit {
        if (ruleId == null || ruleType == null || matchedText == null) {
            throw new IllegalArgumentException("命中项 ruleId / ruleType / matchedText 不能为空");
        }
        if (start < 0 || end < start) {
            throw new IllegalArgumentException("命中下标非法：start=" + start + ", end=" + end);
        }
    }

    /** 命中片段长度。 */
    public int length() {
        return end - start;
    }
}
