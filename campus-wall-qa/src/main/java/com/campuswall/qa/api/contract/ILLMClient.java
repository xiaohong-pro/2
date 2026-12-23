package com.campuswall.qa.api.contract;

import java.util.function.Consumer;

/**
 * 大模型客户端接口。
 * 对应组件图 图 13：ModelGateway 实现 ILLMClient；类图 图 12：LLMClient «interface» generateStream()。
 * 对应加工 P3.5 LLM 流式生成、数据流 F9 Prompt + 上下文 / F10 token 流。
 */
public interface ILLMClient {

    /**
     * 流式生成回答。
     *
     * @param prompt  组装后的 Prompt（含候选切片、历史上下文、安全约束）
     * @param onToken 增量 token 回调（模型 SSE 接口逐 token 下发）
     */
    void generateStream(String prompt, Consumer<String> onToken);
}
