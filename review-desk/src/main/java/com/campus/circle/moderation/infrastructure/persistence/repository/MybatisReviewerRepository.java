package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.port.out.ReviewerRepository;
import com.campus.circle.moderation.domain.enums.Role;
import com.campus.circle.moderation.domain.model.Reviewer;
import com.campus.circle.moderation.infrastructure.persistence.mapper.ReviewerMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.ReviewerPO;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/** 审核员仓储实现。 */
@Repository
public class MybatisReviewerRepository implements ReviewerRepository {

    private final ReviewerMapper mapper;

    public MybatisReviewerRepository(ReviewerMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public Optional<Reviewer> findById(Long reviewerId) {
        return Optional.ofNullable(mapper.selectById(reviewerId)).map(this::toDomain);
    }

    @Override
    public List<Reviewer> findAll() {
        return mapper.selectList(null).stream().map(this::toDomain).toList();
    }

    @Override
    public void save(Reviewer reviewer) {
        ReviewerPO po = new ReviewerPO();
        po.reviewerId = reviewer.getReviewerId();
        po.name = reviewer.getName();
        po.role = reviewer.getRole().name();
        po.workload = reviewer.getWorkload();
        po.online = reviewer.isOnline();
        mapper.updateById(po);
    }

    private Reviewer toDomain(ReviewerPO po) {
        return Reviewer.restore(po.reviewerId, po.name, Role.valueOf(po.role),
                Boolean.TRUE.equals(po.online), po.workload == null ? 0 : po.workload);
    }
}
