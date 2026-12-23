package com.campus.circle.moderation.interfaces.rest.dto;

import java.time.LocalDateTime;
import java.util.List;

/** 审计查询接口的响应体。 */
public final class AuditDtos {

    private AuditDtos() {
    }

    public record AuditLogResponse(Long logId, Long taskId, String operation, String content, String prevHash,
                                   String hash, LocalDateTime createdAt) {
    }

    public record AuditPageResponse(long total, int page, int size, List<AuditLogResponse> items) {
    }

    public record AuditVerifyResponse(boolean valid, long checkedCount, Long brokenLogId, String reason) {
    }
}
