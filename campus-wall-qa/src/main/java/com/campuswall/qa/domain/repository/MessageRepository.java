package com.campuswall.qa.domain.repository;

import com.campuswall.qa.domain.model.Answer;
import com.campuswall.qa.domain.model.Message;

import java.util.List;
import java.util.Optional;

/**
 * D2 对话消息表 的仓储接口。
 * 对应数据流 F15 回答与消息落库（P5 → D2）。
 */
public interface MessageRepository {

    Message save(Message message);

    /** 回答及引用一并落库（Answer 组合 Citation）。 */
    void saveAnswerWithCitations(Answer answer);

    Optional<Answer> findByMsgId(String msgId);

    /** 全部已落库回答（P6 运营统计聚合用，不含用户提问消息）。 */
    List<Answer> listAnswers();
}
