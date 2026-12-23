package com.campuswall.qa.application;

import com.campuswall.qa.api.dto.QuestionReq;
import com.campuswall.qa.domain.model.Session;
import com.campuswall.qa.domain.model.SessionState;
import com.campuswall.qa.domain.repository.SessionRepository;

/**
 * 请求接收与校验（SC 模块 1 / HIPO IPO-1）。
 * 职责：鉴权、限流、参数校验，输出「合法请求对象」。
 */
public class RequestValidator {

    private final SessionRepository sessionRepository;

    public RequestValidator(SessionRepository sessionRepository) {
        this.sessionRepository = sessionRepository;
    }

    /** 参数校验 + 限流（触发限流走 R1，提示「请求过于频繁」）。 */
    public void validate(QuestionReq req) {
        if (req == null || req.questionText() == null || req.questionText().isBlank()) {
            throw new IllegalArgumentException("question_text 不能为空");
        }
        if (req.questionText().length() > 500) {
            throw new IllegalArgumentException("question_text 超出 500 字上限");
        }
        // TODO 限流：按 user_id 令牌桶，超限抛出 RateLimitedException（用例 3a）
    }

    /** 判定表条件桩 C1：会话可用（令牌有效且未过期）。 */
    public boolean isSessionUsable(String sessionId) {
        return sessionRepository.findById(sessionId)
                .map(session -> session.getState() == SessionState.ACTIVE)
                // 首次提问时尚未建会话，交由 QaService 创建，视为可用
                .orElse(true);
    }

    /** 会话不存在时创建（P1 加载或创建会话）。 */
    public Session loadOrCreate(String sessionId, String userId) {
        return sessionRepository.findById(sessionId)
                .orElseGet(() -> sessionRepository.save(new Session(sessionId, userId, SessionState.ACTIVE)));
    }
}
