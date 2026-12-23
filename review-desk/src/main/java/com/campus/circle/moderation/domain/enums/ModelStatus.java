package com.campus.circle.moderation.domain.enums;

/**
 * 模型版本状态（ModelVersion.status）。
 * <p>只有在线或灰度中的模型版本可以承接推理流量；下线版本仅用于历史结果追溯。</p>
 */
public enum ModelStatus {

    ONLINE("在线"),
    GRAYSCALE("灰度"),
    OFFLINE("已下线");

    private final String label;

    ModelStatus(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }

    /** 是否可用于新的推理请求。 */
    public boolean available() {
        return this == ONLINE || this == GRAYSCALE;
    }
}
