package com.campuswall.qa.application.pipeline;

import com.campuswall.qa.api.contract.ILLMClient;

import java.util.function.Consumer;

/**
 * 大模型流式生成（SC 2.1.4 / HIPO IPO-2.1.4 / DFD 加工 P3.5）。
 * 职责：调用 SSE 接口，增量接收 token（顺序图消息 8「流式生成请求」、9「token 流 SSE」）。
 */
public class LlmStreamService {

    private final ILLMClient llmClient;

    public LlmStreamService(ILLMClient llmClient) {
        this.llmClient = llmClient;
    }

    /**
     * 边生成边下发 token。
     *
     * @param prompt  组装后的 Prompt（F9）
     * @param onToken 增量 token 回调（F10 → 前端 SSE）
     */
    public void generate(String prompt, Consumer<String> onToken) {
        // TODO P3.5：超时、首 token 时延监控，异常向上抛由 AnswerTask 置为已失败
        llmClient.generateStream(prompt, onToken);
    }
}
