package com.campuswall.qa.application.pipeline;

import com.campuswall.qa.domain.model.Chunk;
import com.campuswall.qa.domain.model.Message;
import com.campuswall.qa.domain.model.Question;

import java.util.List;

/**
 * Prompt 组装（SC 2.1.3 / HIPO IPO-2.1.3 / DFD 加工 P3.4、数据流 F9）。
 * 职责：截断候选切片、拼接历史上下文、注入引用模板与安全约束。
 */
public class PromptAssembler {

    /** 引用模板标识（类图 PromptBuilder.templateId）。 */
    private final String templateId;

    public PromptAssembler(String templateId) {
        this.templateId = templateId;
    }

    /**
     * 组装最终 Prompt。
     *
     * @param question 改写后的问题
     * @param chunks   候选切片（F12）
     * @param history  历史上下文（F4）
     */
    public String build(Question question, List<Chunk> chunks, List<Message> history) {
        StringBuilder prompt = new StringBuilder(1024);
        // TODO P3.4：按 token 预算截断 chunks 与 history
        prompt.append("[安全约束] 仅依据下列校园墙公开内容作答；不足则说明无依据，不得编造。\n");
        prompt.append("[引用模板] ").append(templateId).append("：每条结论后标注 [post_id]\n");

        prompt.append("[对话历史]\n");
        for (Message message : history) {
            prompt.append(message.render()).append('\n');
        }

        prompt.append("[知识片段]\n");
        for (Chunk chunk : chunks) {
            prompt.append('<').append(chunk.getChunkId()).append("> ")
                    .append(chunk.getText()).append('\n');
        }

        prompt.append("[问题] ").append(question.getRewritten());
        return prompt.toString();
    }

    public String getTemplateId() {
        return templateId;
    }
}
