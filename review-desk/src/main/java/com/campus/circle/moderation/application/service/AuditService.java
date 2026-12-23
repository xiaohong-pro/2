package com.campus.circle.moderation.application.service;

import com.campus.circle.moderation.application.port.out.AuditRepository;
import com.campus.circle.moderation.application.port.out.AuditRepository.AuditLogEntry;
import com.campus.circle.moderation.application.port.out.IdGenerator;
import com.campus.circle.moderation.domain.model.AuditLog;
import com.campus.circle.moderation.domain.value.Hashes;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 审计服务（FR-07 / ADR-05）：只追加写日志，哈希链串联；提供分页查询与全链校验。
 */
@Service
public class AuditService {

    /** 平台级操作（规则/模型配置）在审计日志中的占位 taskId。 */
    public static final long PLATFORM_TASK_ID = 0L;
    private static final int MAX_CONTENT_LENGTH = 1000;

    private final AuditRepository auditRepository;
    private final IdGenerator idGenerator;
    private final Clock clock;

    public AuditService(AuditRepository auditRepository, IdGenerator idGenerator, Clock clock) {
        this.auditRepository = auditRepository;
        this.idGenerator = idGenerator;
        this.clock = clock;
    }

    /**
     * 追加一条审计日志：hash = SHA-256(prevHash || content)，与业务写入处于同一事务。
     * <p>单实例内用 synchronized 串行取链尾；多实例部署时需改为数据库行锁（见 docs/架构说明.md）。</p>
     */
    @Transactional
    public synchronized AuditLog append(long taskId, String operation, String content) {
        String prev = auditRepository.lastHash();
        if (prev == null || prev.isBlank()) {
            prev = AuditLog.GENESIS_HASH;
        }
        String safeContent = content == null ? "" : content;
        if (safeContent.length() > MAX_CONTENT_LENGTH) {
            safeContent = safeContent.substring(0, MAX_CONTENT_LENGTH);
        }
        long logId = idGenerator.next("audit_log");
        AuditLog log = new AuditLog(logId, taskId, operation, safeContent, prev, LocalDateTime.now(clock));
        auditRepository.insert(log);
        return log;
    }

    @Transactional(readOnly = true)
    public AuditPage page(Long taskId, int page, int size) {
        long total = auditRepository.count(taskId);
        List<AuditLogEntry> items = auditRepository.page(taskId, (page - 1) * size, size);
        return new AuditPage(total, page, size, items);
    }

    /**
     * 全链校验：逐条检查前序哈希连续性与本条摘要是否匹配，发现断链立即定位到具体日志。
     */
    @Transactional(readOnly = true)
    public ChainVerifyResult verifyChain() {
        List<AuditLogEntry> logs = auditRepository.findAllOrdered();
        String expectedPrev = AuditLog.GENESIS_HASH;
        long checked = 0;
        for (AuditLogEntry entry : logs) {
            if (!expectedPrev.equals(entry.prevHash())) {
                return new ChainVerifyResult(false, checked, entry.logId(), "前序哈希不连续：期望 " + expectedPrev + "，实际 " + entry.prevHash());
            }
            String expectedHash = Hashes.sha256Hex(entry.prevHash() + entry.content());
            if (!Hashes.constantTimeEquals(expectedHash, entry.hash())) {
                return new ChainVerifyResult(false, checked, entry.logId(), "日志内容与哈希不匹配，疑似被篡改");
            }
            expectedPrev = entry.hash();
            checked++;
        }
        return new ChainVerifyResult(true, checked, null, "哈希链完整");
    }

    public record AuditPage(long total, int page, int size, List<AuditLogEntry> items) {
    }

    public record ChainVerifyResult(boolean valid, long checkedCount, Long brokenLogId, String reason) {
    }
}
