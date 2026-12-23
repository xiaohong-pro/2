package com.campus.circle.moderation.infrastructure.event;

import com.campus.circle.moderation.application.port.out.EventPublisher;
import com.campus.circle.moderation.application.port.out.IdGenerator;
import com.campus.circle.moderation.infrastructure.persistence.mapper.EventOutboxMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.EventOutboxPO;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;

/**
 * 事务消息 outbox 实现（ADR-02）：事件与业务写在同一本地事务落表，提交后由 {@link OutboxRelay}
 * 投递消息队列 / 回写主系统，保证"本地成功则远端最终成功"。
 */
@Component
public class OutboxEventPublisher implements EventPublisher {

    private final EventOutboxMapper outboxMapper;
    private final IdGenerator idGenerator;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    public OutboxEventPublisher(EventOutboxMapper outboxMapper, IdGenerator idGenerator,
                                ObjectMapper objectMapper, Clock clock) {
        this.outboxMapper = outboxMapper;
        this.idGenerator = idGenerator;
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    @Override
    @Transactional
    public void publish(String topic, Object payload) {
        try {
            EventOutboxPO po = new EventOutboxPO();
            po.eventId = idGenerator.next("event_outbox");
            po.topic = topic;
            po.payload = objectMapper.writeValueAsString(payload);
            po.status = "PENDING";
            po.createdAt = LocalDateTime.now(clock);
            outboxMapper.insert(po);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("事件负载序列化失败：topic=" + topic, e);
        }
    }
}
