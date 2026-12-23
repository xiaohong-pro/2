package com.campuswall.qa.application;

import com.campuswall.qa.domain.model.Session;

/**
 * 问答任务工厂。
 * <p>类图 图 12 中 Session → AnswerTask 存在关联；为避免领域层直接 new 应用层对象，
 * 由应用层实现本工厂并通过 {@link Session#setTaskFactory(AnswerTaskFactory)} 注入。</p>
 */
public interface AnswerTaskFactory {

    /**
     * 为一个会话创建已完成依赖装配的问答任务（尚未执行）。
     *
     * @param session 所属会话
     * @param text    用户原始问题
     */
    AnswerTask create(Session session, String text);
}
