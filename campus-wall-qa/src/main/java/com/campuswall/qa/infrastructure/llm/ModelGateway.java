package com.campuswall.qa.infrastructure.llm;

import com.campuswall.qa.api.contract.ILLMClient;

import java.util.function.Consumer;

/**
 * 模型网关（组件图 ModelGateway，实现 ILLMClient；部署图容器 ModelGateway）。
 * 对应数据流 F9 Prompt + 上下文（P3 → E3）、F10 token 流（E3 → P3）。
 * 屏蔽不同模型供应商的 SSE 协议差异，便于替换模型。
 *
 * <p>零第三方依赖实现：解析 Prompt 中的 [知识片段] 与 [问题]，
 * 基于最相关切片生成模板式回答并逐字流式输出，模拟 SSE token 流。</p>
 */
public class ModelGateway implements ILLMClient {

    /** 模型标识，如 qwen-plus / glm-4。 */
    private String model;
    /** 采样温度。 */
    private double temperature = 0.3;

    @Override
    public void generateStream(String prompt, Consumer<String> onToken) {
        String knowledge = extractSection(prompt, "[知识片段]");
        String question = extractSection(prompt, "[问题]");
        String answer = composeAnswer(knowledge, question);
        // 逐字流式输出，模拟 SSE token 回调
        for (int i = 0; i < answer.length(); i++) {
            onToken.accept(String.valueOf(answer.charAt(i)));
        }
    }

    /** 提取指定区段内容（从标记到下一个 [ 开头的区段或文末）。 */
    private String extractSection(String prompt, String marker) {
        int start = prompt.indexOf(marker);
        if (start < 0) {
            return "";
        }
        start += marker.length();
        int end = prompt.indexOf("\n[", start);
        if (end < 0) {
            end = prompt.length();
        }
        return prompt.substring(start, end).trim();
    }

    /**
     * 基于知识片段与问题生成回答。
     * 取第一个切片（检索排序后最相关）作为答案主体。
     */
    private String composeAnswer(String knowledge, String question) {
        String firstChunk = firstChunkText(knowledge);
        if (firstChunk == null || firstChunk.isEmpty()) {
            return "抱歉，暂时没有找到与该问题相关的校园信息。";
        }
        // 回答以自然语言包装知识片段
        return "根据校园墙的公开信息，" + firstChunk;
    }

    /** 解析 [知识片段] 区段的第一个 <chunkId> text。 */
    private String firstChunkText(String knowledge) {
        if (knowledge == null || knowledge.isEmpty()) {
            return null;
        }
        int gt = knowledge.indexOf('>');
        if (gt < 0) {
            // 没有 chunkId 前缀，直接返回正文
            return knowledge;
        }
        String rest = knowledge.substring(gt + 1).trim();
        int nl = rest.indexOf('\n');
        if (nl < 0) {
            return rest;
        }
        return rest.substring(0, nl).trim();
    }

    public String getModel() {
        return model;
    }

    public void setModel(String model) {
        this.model = model;
    }

    public double getTemperature() {
        return temperature;
    }

    public void setTemperature(double temperature) {
        this.temperature = temperature;
    }
}
