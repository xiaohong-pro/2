package com.campus.circle.moderation.domain.value;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 初审证据（AiReviewResult.exportEvidence() 的返回值）。
 * <p>只携带可对外展示、可归档的最小必要信息，不包含模型内部特征。</p>
 *
 * @param taskId       任务 ID
 * @param modelVersion 推理所用的模型版本号
 * @param confidence   置信度，取值 [0, 1]
 * @param hitRules     命中的规则（表达式或规则 ID）
 * @param exportedAt   证据导出时刻
 */
public record Evidence(Long taskId, String modelVersion, float confidence, List<String> hitRules,
                       LocalDateTime exportedAt) {

    public Evidence {
        if (taskId == null) {
            throw new IllegalArgumentException("taskId 不能为空");
        }
        if (confidence < 0f || confidence > 1f) {
            throw new IllegalArgumentException("confidence 必须在 [0, 1] 内：" + confidence);
        }
        hitRules = hitRules == null ? List.of() : List.copyOf(hitRules);
    }
}
