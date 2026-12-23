package com.campus.circle.moderation.infrastructure.event;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.campus.circle.moderation.infrastructure.persistence.mapper.EventOutboxMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.EventOutboxPO;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;

/**
 * outbox 中继：定时扫描 PENDING 事件并投递。
 * <p>两种投递方式：</p>
 * <ul>
 *   <li>配置了 {@code moderation.outbox.webhook-url}：把事件以 JSON 信封 POST 给主系统
 *       （{@code {"eventId","topic","payload","occurredAt"}}，2xx 视为成功并置 SENT；
 *       非 2xx / 超时 / 网络异常保持 PENDING，下一轮重试，因此为「至少一次」投递，消费方需按 eventId 幂等）；</li>
 *   <li>未配置：以结构化日志模拟投递并置 SENT（课程离线演示用）。</li>
 * </ul>
 * <p>拿到真实消息队列后，也可把本类改为 MQ 生产者发送，topic 契约不变：
 * {@code moderation.decided} / {@code moderation.appeal.created} / {@code moderation.appeal.finalized} / {@code moderation.appeal.overdue}。</p>
 */
@Component
public class OutboxRelay {

    private static final Logger log = LoggerFactory.getLogger(OutboxRelay.class);
    private static final int BATCH_SIZE = 100;
    private static final Duration HTTP_TIMEOUT = Duration.ofSeconds(3);

    private final EventOutboxMapper outboxMapper;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final String webhookUrl;
    private final String webhookToken;
    private final HttpClient httpClient;

    public OutboxRelay(EventOutboxMapper outboxMapper, ObjectMapper objectMapper, Clock clock,
                       @Value("${moderation.outbox.webhook-url:}") String webhookUrl,
                       @Value("${moderation.outbox.webhook-token:}") String webhookToken) {
        this.outboxMapper = outboxMapper;
        this.objectMapper = objectMapper;
        this.clock = clock;
        this.webhookUrl = webhookUrl == null ? "" : webhookUrl.trim();
        this.webhookToken = webhookToken == null ? "" : webhookToken.trim();
        this.httpClient = HttpClient.newBuilder().connectTimeout(HTTP_TIMEOUT).build();
    }

    /**
     * 扫描并投递待发事件。不在单个大事务里做 HTTP 调用：逐条投递、逐条置 SENT，
     * 失败的事件保持 PENDING 等待下一轮重试。
     *
     * @return 本轮成功投递（或模拟投递）的事件数
     */
    @Scheduled(fixedDelayString = "${moderation.outbox.relay-interval-ms:15000}")
    public int relayPending() {
        List<EventOutboxPO> pending = outboxMapper.selectList(new QueryWrapper<EventOutboxPO>()
                .eq("status", "PENDING").orderByAsc("event_id").last("LIMIT " + BATCH_SIZE));
        int delivered = 0;
        for (EventOutboxPO po : pending) {
            if (!deliver(po)) {
                continue;
            }
            po.status = "SENT";
            po.sentAt = LocalDateTime.now(clock);
            outboxMapper.updateById(po);
            delivered++;
        }
        return delivered;
    }

    private boolean deliver(EventOutboxPO po) {
        if (webhookUrl.isEmpty()) {
            log.info("[outbox] relay eventId={} topic={} payload={}", po.eventId, po.topic, po.payload);
            return true;
        }
        try {
            ObjectNode envelope = objectMapper.createObjectNode();
            envelope.put("eventId", po.eventId);
            envelope.put("topic", po.topic);
            envelope.set("payload", objectMapper.readTree(po.payload == null || po.payload.isBlank() ? "{}" : po.payload));
            envelope.put("occurredAt", po.createdAt == null ? null : po.createdAt.toString());

            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(webhookUrl))
                    .timeout(HTTP_TIMEOUT)
                    .header("Content-Type", "application/json; charset=UTF-8")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(envelope), StandardCharsets.UTF_8));
            if (!webhookToken.isEmpty()) {
                builder.header("X-Webhook-Token", webhookToken);
            }
            HttpResponse<String> response = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                log.info("[outbox] webhook delivered eventId={} topic={} status={}", po.eventId, po.topic, response.statusCode());
                return true;
            }
            log.warn("[outbox] webhook rejected eventId={} topic={} status={} — 保留 PENDING 下轮重试",
                    po.eventId, po.topic, response.statusCode());
            return false;
        } catch (Exception e) {
            log.warn("[outbox] webhook failed eventId={} topic={} error={} — 保留 PENDING 下轮重试",
                    po.eventId, po.topic, e.toString());
            return false;
        }
    }
}
