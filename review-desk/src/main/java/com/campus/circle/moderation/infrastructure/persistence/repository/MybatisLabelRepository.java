package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.port.out.LabelRepository;
import com.campus.circle.moderation.domain.enums.Category;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import com.campus.circle.moderation.infrastructure.persistence.mapper.ViolationLabelMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.ViolationLabelPO;
import org.springframework.stereotype.Repository;

import java.util.List;

/** 违规标签词表仓储实现（只读配置数据）。 */
@Repository
public class MybatisLabelRepository implements LabelRepository {

    private final ViolationLabelMapper mapper;

    public MybatisLabelRepository(ViolationLabelMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public List<ViolationLabel> findAll() {
        return mapper.selectList(null).stream().map(this::toDomain).toList();
    }

    private ViolationLabel toDomain(ViolationLabelPO po) {
        return new ViolationLabel(po.labelId, po.name, Category.valueOf(po.category), po.severity, po.lawBasis);
    }
}
