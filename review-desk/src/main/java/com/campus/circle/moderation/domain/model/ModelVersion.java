package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.enums.ModelStatus;

import java.time.LocalDateTime;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 模型版本（ModelVersion）——AI 推理模型的可追溯标识（SR-10：每条初审结果必须能回答
 * "由哪个模型版本在哪一时刻给出"）。1 个版本对应 1..* 条初审结果。
 */
public class ModelVersion {

    private final String versionId;
    private final String provider;
    private final LocalDateTime releasedAt;
    /** 版本指标：准确率、召回率、误判率等离线评测值（存入数据库 JSON 列）。 */
    private final Map<String, Double> metrics;
    private final ModelStatus status;

    public ModelVersion(String versionId, String provider, LocalDateTime releasedAt,
                        Map<String, Double> metrics, ModelStatus status) {
        if (versionId == null || versionId.isBlank()) {
            throw new IllegalArgumentException("versionId 不能为空");
        }
        if (status == null) {
            throw new IllegalArgumentException("status 不能为空");
        }
        this.versionId = versionId;
        this.provider = provider == null ? "" : provider;
        this.releasedAt = releasedAt;
        this.metrics = metrics == null
                ? Collections.emptyMap()
                : Collections.unmodifiableMap(new LinkedHashMap<>(metrics));
        this.status = status;
    }

    public String getVersionId() {
        return versionId;
    }

    public String getProvider() {
        return provider;
    }

    public LocalDateTime getReleasedAt() {
        return releasedAt;
    }

    public Map<String, Double> getMetrics() {
        return metrics;
    }

    public ModelStatus getStatus() {
        return status;
    }

    /** 取某项指标，缺失返回 null。 */
    public Double metric(String name) {
        return metrics.get(name);
    }

    /** 当前版本是否可承接推理流量（在线或灰度中）。 */
    /** 返回切换状态后的新版本对象（版本元数据不可变，状态切换生成新实例）。 */
    public ModelVersion withStatus(ModelStatus newStatus) {
        return new ModelVersion(versionId, provider, releasedAt, metrics, newStatus);
    }

    public boolean isAvailable() {
        return status.available();
    }
}
