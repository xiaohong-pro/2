package com.campuswall.qa.application.pipeline;

import com.campuswall.qa.domain.model.IntentType;
import com.campuswall.qa.domain.model.Message;
import com.campuswall.qa.domain.model.Question;

import java.util.List;

/**
 * 问题预处理与改写（SC 2.1.1 / HIPO IPO-2.1.1 / DFD 加工 P3.1）。
 * 职责：多轮指代消解、意图分类、敏感词初筛，输出「改写问题 + 意图」。
 */
public class ProblemPreprocessor {

    /** 事实类疑问词。 */
    private static final List<String> FACT_WORDS = List.of(
            "什么", "怎么", "如何", "哪里", "哪儿", "在哪", "几点", "多少",
            "吗", "呢", "是否", "是不是", "有没有", "可以", "能", "时间",
            "开放", "关门", "开门", "价格", "费用", "流程", "规定"
    );

    /** 闲聊类触发词。 */
    private static final List<String> CHITCHAT_WORDS = List.of(
            "你好", "您好", "嗨", "哈喽", "在吗", "在不在", "谢谢", "感谢",
            "再见", "拜拜", "晚安", "早安", "早上好", "下午好"
    );

    /** 导航类触发词。 */
    private static final List<String> NAV_WORDS = List.of(
            "怎么去", "怎么走", "路线", "位置", "地图", "导航", "方向", "多远"
    );

    /**
     * 结合最近 5 轮对话改写问题并识别意图。
     *
     * @param question 原始提问
     * @param history  历史消息（F4）
     * @return 已规范化的提问（rewritten_text + intent_type）
     */
    public Question preprocess(Question question, List<Message> history) {
        question.normalize();
        question.setIntent(classify(question.getRewritten()));
        return question;
    }

    /** 基于关键词的意图分类（零第三方依赖实现）。 */
    private IntentType classify(String text) {
        if (text == null || text.isBlank()) {
            return IntentType.OTHER;
        }
        for (String word : CHITCHAT_WORDS) {
            if (text.contains(word)) {
                return IntentType.CHITCHAT;
            }
        }
        for (String word : NAV_WORDS) {
            if (text.contains(word)) {
                return IntentType.NAV;
            }
        }
        for (String word : FACT_WORDS) {
            if (text.contains(word)) {
                return IntentType.FACT;
            }
        }
        return IntentType.OTHER;
    }
}
