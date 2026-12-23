package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.enums.RuleType;
import com.campus.circle.moderation.domain.value.Hit;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 审核规则（ReviewRule）——关键词、正则与模型分阈值三类规则的统一载体，支持版本化回滚。
 * <p>被 AiReviewResult 以 1..* 多重度引用（"命中"关系），同时是规则库配置（FR-06）的聚合单元。</p>
 */
public class ReviewRule {

    private final Long ruleId;
    private final RuleType ruleType;
    /** 规则表达式：关键词表（逗号分隔）或正则正文；阈值类规则可为空。 */
    private final String expression;
    /** 阈值：阈值类规则为模型分下限，其余类型为可选的分值参考（≥ 0）。 */
    private final float threshold;
    private final int version;
    /** 正则预编译结果，仅 REGEX 类型非空。 */
    private final Pattern pattern;
    /** 是否启用；版本化回滚通过启用旧版本、停用新版本实现。 */
    private boolean enabled = true;

    public ReviewRule(Long ruleId, RuleType ruleType, String expression, float threshold, int version) {
        if (ruleId == null || ruleType == null) {
            throw new IllegalArgumentException("ruleId / ruleType 不能为空");
        }
        if (version < 1) {
            throw new IllegalArgumentException("规则版本号必须 ≥ 1：" + version);
        }
        if (threshold < 0f) {
            throw new IllegalArgumentException("threshold 不能为负数：" + threshold);
        }
        String trimmed = expression == null ? "" : expression.trim();
        if (ruleType.textMatchable() && trimmed.isEmpty()) {
            throw new IllegalArgumentException(ruleType.label() + "规则的 expression 不能为空");
        }
        this.ruleId = ruleId;
        this.ruleType = ruleType;
        this.expression = trimmed;
        this.threshold = threshold;
        this.version = version;
        this.pattern = ruleType == RuleType.REGEX
                ? Pattern.compile(trimmed, Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE)
                : null;
    }

    public Long getRuleId() {
        return ruleId;
    }

    public RuleType getRuleType() {
        return ruleType;
    }

    public String getExpression() {
        return expression;
    }

    public float getThreshold() {
        return threshold;
    }

    public int getVersion() {
        return version;
    }

    /** 规则是否生效：已启用且表达式（或阈值）配置完整。 */
    public boolean active() {
        if (!enabled) {
            return false;
        }
        return switch (ruleType) {
            case KEYWORD, REGEX -> !expression.isEmpty();
            case MODEL_THRESHOLD -> threshold > 0f;
        };
    }

    /** 是否处于启用状态（持久化层回读启用标记用；是否生效仍以 {@link #active()} 为准）。 */
    public boolean isEnabled() {
        return enabled;
    }

    public void enable() {
        this.enabled = true;
    }

    public void disable() {
        this.enabled = false;
    }

    /**
     * 对文本执行一次规则匹配（FR-06 / 图 4 中规则引擎 validate(action) 的规则部分）。
     * <ul>
     *   <li>KEYWORD：按逗号分隔的关键词逐个查找，忽略英文大小写，命中不重叠；</li>
     *   <li>REGEX：预编译正则全局查找，零宽匹配直接忽略以避免死循环；</li>
     *   <li>MODEL_THRESHOLD：不做文本匹配，返回空数组。</li>
     * </ul>
     *
     * @param text 待检文本（帖子正文、标题或理由）
     * @return 命中项数组，按起始下标升序；无命中或规则未生效时返回长度 0 的数组
     */
    public Hit[] match(String text) {
        if (!active() || text == null || text.isEmpty() || !ruleType.textMatchable()) {
            return new Hit[0];
        }
        List<Hit> hits = new ArrayList<>();
        if (ruleType == RuleType.KEYWORD) {
            for (String raw : expression.split("[,，]")) {
                String keyword = raw.trim();
                if (keyword.isEmpty()) {
                    continue;
                }
                Pattern keywordPattern = Pattern.compile(Pattern.quote(keyword),
                        Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
                Matcher matcher = keywordPattern.matcher(text);
                while (matcher.find()) {
                    hits.add(new Hit(ruleId, version, ruleType, matcher.group(), matcher.start(), matcher.end()));
                }
            }
        } else if (ruleType == RuleType.REGEX) {
            Matcher matcher = pattern.matcher(text);
            while (matcher.find()) {
                if (matcher.end() == matcher.start()) {
                    break; // 零宽匹配
                }
                hits.add(new Hit(ruleId, version, ruleType, matcher.group(), matcher.start(), matcher.end()));
            }
        }
        hits.sort(Comparator.comparingInt(Hit::start));
        return hits.toArray(new Hit[0]);
    }
}
