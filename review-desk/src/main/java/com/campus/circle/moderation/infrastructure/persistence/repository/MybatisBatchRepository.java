package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.port.out.BatchRepository;
import com.campus.circle.moderation.infrastructure.persistence.mapper.BatchItemMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.BatchItemPO;
import org.springframework.stereotype.Repository;

import java.util.List;

/** 批量处置批次仓储实现。 */
@Repository
public class MybatisBatchRepository implements BatchRepository {

    private final BatchItemMapper mapper;

    public MybatisBatchRepository(BatchItemMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public void insertItem(String batchNo, Long taskId, Long recordId, Long reviewerId) {
        mapper.insert(batchNo, taskId, recordId, reviewerId);
    }

    @Override
    public List<BatchItem> findByBatchNo(String batchNo) {
        return mapper.selectByBatchNo(batchNo).stream().map(this::toItem).toList();
    }

    @Override
    public void markRevoked(String batchNo, Long taskId) {
        mapper.markRevoked(batchNo, taskId);
    }

    private BatchItem toItem(BatchItemPO po) {
        return new BatchItem(po.batchNo, po.taskId, po.recordId, po.reviewerId, Boolean.TRUE.equals(po.revoked));
    }
}
