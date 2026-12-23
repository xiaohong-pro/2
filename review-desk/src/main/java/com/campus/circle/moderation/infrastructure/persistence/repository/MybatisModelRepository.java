package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.port.out.ModelRepository;
import com.campus.circle.moderation.domain.enums.ModelStatus;
import com.campus.circle.moderation.domain.model.ModelVersion;
import com.campus.circle.moderation.infrastructure.persistence.mapper.ModelVersionMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.ModelVersionPO;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Repository;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** 模型版本仓储实现：metrics 列以 JSON 文本存取为 Map。 */
@Repository
public class MybatisModelRepository implements ModelRepository {

    private final ModelVersionMapper mapper;
    private final ObjectMapper objectMapper;

    public MybatisModelRepository(ModelVersionMapper mapper, ObjectMapper objectMapper) {
        this.mapper = mapper;
        this.objectMapper = objectMapper;
    }

    @Override
    public List<ModelVersion> findAll() {
        return mapper.selectList(null).stream().map(this::toDomain).sorted(
                java.util.Comparator.comparing(ModelVersion::getVersionId)).toList();
    }

    @Override
    public Optional<ModelVersion> findById(String versionId) {
        return Optional.ofNullable(mapper.selectById(versionId)).map(this::toDomain);
    }

    @Override
    public void updateStatus(ModelVersion modelVersion) {
        ModelVersionPO po = toPO(modelVersion);
        mapper.updateById(po);
    }

    private ModelVersion toDomain(ModelVersionPO po) {
        Map<String, Double> metrics = new LinkedHashMap<>();
        if (po.metrics != null && !po.metrics.isBlank()) {
            try {
                Map<String, Double> parsed = objectMapper.readValue(po.metrics, new TypeReference<>() {
                });
                if (parsed != null) {
                    metrics.putAll(parsed);
                }
            } catch (Exception e) {
                throw new IllegalStateException("模型指标 JSON 解析失败：" + po.versionId, e);
            }
        }
        return new ModelVersion(po.versionId, po.provider, po.releasedAt, metrics, ModelStatus.valueOf(po.status));
    }

    private ModelVersionPO toPO(ModelVersion model) {
        ModelVersionPO po = new ModelVersionPO();
        po.versionId = model.getVersionId();
        po.provider = model.getProvider();
        po.releasedAt = model.getReleasedAt();
        po.status = model.getStatus().name();
        try {
            po.metrics = objectMapper.writeValueAsString(model.getMetrics());
        } catch (Exception e) {
            throw new IllegalStateException("模型指标序列化失败：" + model.getVersionId(), e);
        }
        return po;
    }
}
