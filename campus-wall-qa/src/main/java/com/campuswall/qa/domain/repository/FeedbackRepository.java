package com.campuswall.qa.domain.repository;

import com.campuswall.qa.domain.model.Feedback;

import java.util.List;

/**
 * D5 反馈与未解决问答 的仓储接口。
 * 对应数据流 F16 反馈 / 未解决记录、加工 P2.3 反馈处理、用例 UC-05 处理未解决问答。
 */
public interface FeedbackRepository {

    void save(Feedback feedback);

    /** R4 知识不足时沉淀未解决问题，进入运营处理队列。 */
    void saveUnsolved(String msgId, String question, String reason);

    List<Feedback> listUnsolved(int page, int size);

    /** 管理员补充知识或标记忽略后更新处理状态。 */
    boolean updateUnsolvedStatus(String feedbackId, String status);
}
