package com.campuswall.qa.domain.model;

/**
 * 提问消息。
 * 对应类图 图 12：Question 继承 Message，属性 text / intent / rewritten，方法 normalize()。
 * 对应加工 P3.1 意图识别与问题改写、数据流 F6 规范化问题 + 意图。
 */
public class Question extends Message {

    /** 用户原始问题（question_text）。 */
    private String text;
    /** 意图分类结果（intent_type）。 */
    private IntentType intent;
    /** 多轮指代消解后的问题（rewritten_text）。 */
    private String rewritten;

    public Question() {
    }

    public Question(String msgId, String sessionId, String text) {
        super(msgId, sessionId, MsgRole.USER, text);
        this.text = text;
        this.rewritten = text;
    }

    /**
     * 规范化：结合最近 5 轮对话做指代消解 + 意图分类 + 敏感词初筛。
     * 对应 P3.1 / 结构树「问题预处理」分支。
     */
    public void normalize() {
        // TODO P3.1：调用改写模型完成指代消解，输出 rewritten_text 与 intent_type
        if (this.rewritten == null || this.rewritten.isBlank()) {
            this.rewritten = this.text;
        }
        if (this.intent == null) {
            this.intent = IntentType.OTHER;
        }
    }

    /** 历史消息 / Prompt 中的渲染形态：role + 文本。 */
    @Override
    public String render() {
        return "user: " + (rewritten == null ? text : rewritten);
    }

    public String getText() {
        return text;
    }

    public void setText(String text) {
        this.text = text;
    }

    public IntentType getIntent() {
        return intent;
    }

    public void setIntent(IntentType intent) {
        this.intent = intent;
    }

    public String getRewritten() {
        return rewritten;
    }

    public void setRewritten(String rewritten) {
        this.rewritten = rewritten;
    }
}
