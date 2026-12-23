package com.campuswall.qa.application.pipeline;

import com.campuswall.qa.api.dto.AnswerResp;
import com.campuswall.qa.api.dto.CitationDto;
import com.campuswall.qa.domain.model.Answer;
import com.campuswall.qa.domain.model.AuditStatus;
import com.campuswall.qa.domain.model.Citation;
import com.campuswall.qa.domain.model.IntentType;
import com.campuswall.qa.domain.model.Question;

import java.util.ArrayList;
import java.util.List;

/**
 * 响应封装返回（SC 模块 3 / HIPO IPO-3）。
 * 职责：统一响应结构、引用卡片映射、脱敏与压缩。
 */
public class ResponseAssembler {

    /**
     * 将领域对象组装为对外响应（F2 回答 + 引用出处）。
     *
     * @param question 提问（提供 intent_type）
     * @param answer   回答（可能为兜底 / 拦截话术）
     */
    public AnswerResp assemble(Question question, Answer answer) {
        if (answer == null) {
            return new AnswerResp(null, IntentType.OTHER, "", List.of(), AuditStatus.REVIEW, 0, true);
        }

        List<CitationDto> citations = new ArrayList<>();
        for (Citation citation : answer.citations()) {
            citations.add(toDto(citation));
        }

        return new AnswerResp(
                answer.getMsgId(),
                question == null ? IntentType.OTHER : question.getIntent(),
                truncate(answer.getContent()),
                citations,
                answer.getAuditStatus() == null ? AuditStatus.PASS : answer.getAuditStatus(),
                answer.getLatencyMs(),
                answer.getIsFallback());
    }

    private CitationDto toDto(Citation citation) {
        String postId = citation.getPostId();
        String title = postId == null ? "校园墙公开内容" : "知识条目 #" + postId;
        return new CitationDto(
                postId,
                postId,
                citation.getPostUrl(),
                title,
                "引用自校园墙公开内容",
                citation.getScore()
        );
    }

    /** BR-02：回答字数 ≤ 2000。 */
    private String truncate(String text) {
        if (text == null) {
            return "";
        }
        return text.length() <= 2000 ? text : text.substring(0, 2000);
    }
}
