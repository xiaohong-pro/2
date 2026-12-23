package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.port.out.AuditRepository;
import com.campus.circle.moderation.domain.model.AuditLog;
import com.campus.circle.moderation.infrastructure.persistence.mapper.AuditLogMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.AuditLogPO;
import org.springframework.stereotype.Repository;

import java.util.List;

/** 审计日志仓储实现：只 insert，不提供 update/delete。 */
@Repository
public class MybatisAuditRepository implements AuditRepository {

    private final AuditLogMapper mapper;

    public MybatisAuditRepository(AuditLogMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public String lastHash() {
        return mapper.selectLastHash();
    }

    @Override
    public void insert(AuditLog log) {
        AuditLogPO po = new AuditLogPO();
        po.logId = log.getLogId();
        po.taskId = log.getTaskId();
        po.operation = log.getOperation();
        po.content = log.getContent();
        po.prevHash = log.getPrevHash();
        po.logHash = log.getHash();
        po.createdAt = log.getCreatedAt();
        mapper.insert(po);
    }

    @Override
    public List<AuditLogEntry> page(Long taskId, int offset, int limit) {
        return mapper.page(taskId, offset, limit).stream().map(this::toEntry).toList();
    }

    @Override
    public long count(Long taskId) {
        return mapper.count(taskId);
    }

    @Override
    public List<AuditLogEntry> findAllOrdered() {
        return mapper.selectAllOrdered().stream().map(this::toEntry).toList();
    }

    @Override
    public long countAll() {
        return mapper.countAll();
    }

    private AuditLogEntry toEntry(AuditLogPO po) {
        return new AuditLogEntry(po.logId, po.taskId, po.operation, po.content, po.prevHash, po.logHash,
                po.createdAt);
    }
}
