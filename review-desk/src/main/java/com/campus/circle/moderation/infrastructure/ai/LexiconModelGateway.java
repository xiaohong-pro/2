package com.campus.circle.moderation.infrastructure.ai;

import com.campus.circle.moderation.application.port.out.ModelGateway;
import com.campus.circle.moderation.config.ModerationProperties;
import com.campus.circle.moderation.domain.model.ReviewRule;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import com.campus.circle.moderation.domain.value.Hit;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 模型网关的本地替身实现（课程环境无 GPU 推理服务时使用）：
 * <ul>
 *   <li>按内置词库（按标签 ID 关联）在正文中匹配违规标签；</li>
 *   <li>调用审核规则引擎执行关键词 / 正则规则，产出命中证据；</li>
 *   <li>给出确定性的置信度：命中违法类标签 0.97、命中非违法类 0.92、未命中且正文不足 8 字 0.72、其余 0.96。</li>
 * </ul>
 * <p>生产环境替换为调用真实推理服务的适配器（WebClient + 800ms 超时 + 熔断），
 * 只要返回 {@link InferenceResult}，编排器无需改动（TR-03）。</p>
 */
@Component
public class LexiconModelGateway implements ModelGateway {

    /** 标签 ID → 触发关键词（与 data.sql 的 violation_label 词表对应）。 */
    private static final Map<Long, List<String>> LEXICON = Map.of(
            101L, List.of("冰毒", "海洛因", "买枪", "仿真枪", "枪支", "麻古"),
            102L, List.of("代考", "替考", "出售答案", "包过"),
            103L, List.of("博彩", "赌场", "下注", "时时彩", "外围盘"),
            104L, List.of("约炮", "裸聊", "成人视频", "上门服务"),
            105L, List.of("刷单", "返利", "兼职日结", "垫付"),
            106L, List.of("砍人", "血腥", "虐杀"),
            107L, List.of("加微信", "加v", "扫码领", "免费领取", "优惠券", "点击链接"),
            108L, List.of("傻逼", "滚蛋", "去死", "废物")
    );

    private final ModerationProperties properties;

    public LexiconModelGateway(ModerationProperties properties) {
        this.properties = properties;
    }

    @Override
    public InferenceResult infer(InferenceCommand command) {
        if (properties.getAi().isSimulateTimeout()) {
            throw new ModelTimeoutException("模拟模型网关超时（moderation.ai.simulate-timeout=true）");
        }
        String content = command.content() == null ? "" : command.content();
        String lower = content.toLowerCase();

        List<ViolationLabel> detected = new ArrayList<>();
        if (command.labels() != null) {
            for (ViolationLabel label : command.labels()) {
                List<String> keywords = LEXICON.get(label.getLabelId());
                if (keywords != null && keywords.stream().anyMatch(k -> lower.contains(k.toLowerCase()))) {
                    detected.add(label);
                }
            }
        }

        List<String> hitRules = new ArrayList<>();
        List<ReviewRule> matchedRules = new ArrayList<>();
        if (command.activeRules() != null) {
            for (ReviewRule rule : command.activeRules()) {
                if (!rule.getRuleType().textMatchable()) {
                    continue;
                }
                Hit[] hits = rule.match(content);
                if (hits.length > 0) {
                    matchedRules.add(rule);
                    for (int i = 0; i < Math.min(3, hits.length); i++) {
                        hitRules.add(rule.getRuleId() + ":" + hits[i].matchedText());
                    }
                }
            }
        }

        boolean illegal = detected.stream().anyMatch(ViolationLabel::isIllegal);
        int length = content.codePointCount(0, content.length());
        float confidence;
        if (illegal) {
            confidence = 0.97f;
        } else if (!detected.isEmpty()) {
            confidence = 0.92f;
        } else if (length < 8) {
            confidence = 0.72f;
        } else {
            confidence = 0.96f;
        }
        return new InferenceResult(confidence, detected, hitRules, matchedRules, ENGINE_LEXICON);
    }
}
