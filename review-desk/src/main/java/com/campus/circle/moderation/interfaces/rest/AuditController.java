package com.campus.circle.moderation.interfaces.rest;

import com.campus.circle.moderation.application.exception.BadRequestException;
import com.campus.circle.moderation.application.port.out.AuditRepository.AuditLogEntry;
import com.campus.circle.moderation.application.service.ActorService;
import com.campus.circle.moderation.application.service.AuditService;
import com.campus.circle.moderation.application.service.AuditService.AuditPage;
import com.campus.circle.moderation.application.service.AuditService.ChainVerifyResult;
import com.campus.circle.moderation.interfaces.rest.dto.AuditDtos.AuditLogResponse;
import com.campus.circle.moderation.interfaces.rest.dto.AuditDtos.AuditPageResponse;
import com.campus.circle.moderation.interfaces.rest.dto.AuditDtos.AuditVerifyResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** 审计查询接口（平台管理员）：/api/v1/audit。 */
@RestController
@RequestMapping("/api/v1/audit")
public class AuditController {

    private final AuditService auditService;
    private final ActorService actorService;

    public AuditController(AuditService auditService, ActorService actorService) {
        this.auditService = auditService;
        this.actorService = actorService;
    }

    /** 审计日志分页：可按 taskId 过滤，按 log_id 升序（即链上顺序）。 */
    @GetMapping("/logs")
    public AuditPageResponse logs(@RequestHeader("X-User-Id") Long userId,
                                  @RequestParam(required = false) Long taskId,
                                  @RequestParam(defaultValue = "1") int page,
                                  @RequestParam(defaultValue = "50") int size) {
        actorService.requireAdmin(userId);
        if (page < 1) {
            throw new BadRequestException("page 必须 ≥ 1");
        }
        if (size < 1 || size > 200) {
            throw new BadRequestException("size 必须在 1～200 之间");
        }
        AuditPage result = auditService.page(taskId, page, size);
        List<AuditLogResponse> items = result.items().stream().map(AuditController::toResponse).toList();
        return new AuditPageResponse(result.total(), result.page(), result.size(), items);
    }

    /** 全链校验：逐条验证前序哈希连续与摘要匹配，定位被篡改日志。 */
    @GetMapping("/verify")
    public AuditVerifyResponse verify(@RequestHeader("X-User-Id") Long userId) {
        actorService.requireAdmin(userId);
        ChainVerifyResult result = auditService.verifyChain();
        return new AuditVerifyResponse(result.valid(), result.checkedCount(), result.brokenLogId(), result.reason());
    }

    private static AuditLogResponse toResponse(AuditLogEntry entry) {
        return new AuditLogResponse(entry.logId(), entry.taskId(), entry.operation(), entry.content(),
                entry.prevHash(), entry.hash(), entry.createdAt());
    }
}
