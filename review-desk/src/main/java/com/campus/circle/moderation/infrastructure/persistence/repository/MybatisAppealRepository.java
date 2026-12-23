package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.port.out.AppealRepository;
import com.campus.circle.moderation.domain.enums.AppealStatus;
import com.campus.circle.moderation.domain.model.AppealOrder;
import com.campus.circle.moderation.infrastructure.persistence.mapper.AppealOrderMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.AppealOrderPO;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

/** 申诉单仓储实现。 */
@Repository
public class MybatisAppealRepository implements AppealRepository {

    private final AppealOrderMapper mapper;

    public MybatisAppealRepository(AppealOrderMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public Optional<AppealOrder> findById(Long appealId) {
        return Optional.ofNullable(mapper.selectById(appealId)).map(this::toDomain);
    }

    @Override
    public Optional<AppealOrder> findByPostAndRecord(Long postId, Long originalRecordId) {
        return Optional.ofNullable(mapper.selectByPostAndRecord(postId, originalRecordId)).map(this::toDomain);
    }

    @Override
    public void insert(AppealOrder order) {
        AppealOrderPO po = toPO(order);
        po.overdueFlagged = false;
        mapper.insert(po);
    }

    @Override
    public void update(AppealOrder order) {
        mapper.updateState(toPO(order));
    }

    @Override
    public AppealSearchResult search(AppealStatus status, boolean overdueOnly, LocalDateTime overdueCutoff,
                                     int offset, int limit) {
        String statusName = status == null ? null : status.name();
        long total = mapper.countSearch(statusName, overdueOnly, overdueCutoff);
        if (total == 0) {
            return new AppealSearchResult(0, List.of());
        }
        List<AppealOrder> items = mapper.search(statusName, overdueOnly, overdueCutoff, offset, limit).stream()
                .map(this::toDomain).toList();
        return new AppealSearchResult(total, items);
    }

    @Override
    public List<AppealOrder> findOverdueUnflagged(LocalDateTime overdueCutoff) {
        return mapper.selectOverdueUnflagged(overdueCutoff).stream().map(this::toDomain).toList();
    }

    @Override
    public void markOverdueFlagged(Long appealId) {
        mapper.markOverdueFlagged(appealId);
    }

    private AppealOrder toDomain(AppealOrderPO po) {
        return AppealOrder.restore(po.appealId, po.postId, po.taskId, po.originalRecordId, po.originalReviewerId,
                po.reason, AppealStatus.valueOf(po.status), po.submitTime, po.handlerId, po.supplementNote,
                po.lawBasis);
    }

    private AppealOrderPO toPO(AppealOrder order) {
        AppealOrderPO po = new AppealOrderPO();
        po.appealId = order.getAppealId();
        po.postId = order.getPostId();
        po.taskId = order.getTaskId();
        po.originalRecordId = order.getOriginalRecordId();
        po.originalReviewerId = order.getOriginalReviewerId();
        po.reason = order.getReason();
        po.status = order.getStatus().name();
        po.submitTime = order.getSubmitTime();
        po.handlerId = order.getHandlerId();
        po.supplementNote = order.getSupplementNote();
        po.lawBasis = order.getLawBasis();
        po.overdueFlagged = false;
        return po;
    }
}
