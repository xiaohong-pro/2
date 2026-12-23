package com.campuswall.qa.application.pipeline;

import com.campuswall.qa.domain.model.Answer;
import com.campuswall.qa.domain.model.AuditResult;
import com.campuswall.qa.domain.model.Chunk;
import com.campuswall.qa.domain.model.Citation;
import com.campuswall.qa.domain.model.IntentType;
import com.campuswall.qa.domain.model.Question;

import java.util.List;
import java.util.UUID;

/**
 * 审核与引用标注（SC 2.1.5 / HIPO IPO-2.1.5 / DFD 加工 P3.6）。
 * 职责：按 chunk → post 映射回填引用出处；非事实类意图（R5）不标注帖子出处。
 * 业务规则 BR-01：回答必须标注校园墙公开帖子出处。
 */
public class AuditCitationService {

    /**
     * 组装带引用的回答实体（审核结论由 AnswerTask 调用 IAudit 得到后传入）。
     *
     * @param question 改写后的问题（含 intent）
     * @param draft    审核通过的回答原文
     * @param chunks   候选切片，用于建立 chunk → post 映射
     * @param audit    审核结果（F14）
     */
    public Answer annotate(Question question, String draft, List<Chunk> chunks, AuditResult audit) {
        Answer answer = new Answer(UUID.randomUUID().toString(), question.getSessionId(), draft);
        answer.setIsFallback(false);
        answer.setConfidence(confidenceOf(chunks));

        // R5：非事实类意图（闲聊 / 导航）不标注帖子出处
        if (question.getIntent() == IntentType.FACT) {
            for (Chunk chunk : chunks) {
                // P3.6：按 chunk → post 映射回填引用出处（BR-01）
                String postUrl = chunk.getSourceUrl();
                if (postUrl == null || postUrl.isBlank()) {
                    postUrl = "https://campus-wall.example.com/p/" + chunk.getDocId();
                }
                Citation cite = new Citation(
                        UUID.randomUUID().toString(),
                        chunk.getDocId(),
                        postUrl,
                        chunk.getScore()
                );
                answer.addCitation(cite);
            }
        }
        return answer;
    }

    /** 置信度取候选最高分（可替换为模型自评）。 */
    private float confidenceOf(List<Chunk> chunks) {
        float max = 0f;
        for (Chunk chunk : chunks) {
            if (chunk.getScore() != null) {
                max = Math.max(max, chunk.getScore());
            }
        }
        return max;
    }
}
