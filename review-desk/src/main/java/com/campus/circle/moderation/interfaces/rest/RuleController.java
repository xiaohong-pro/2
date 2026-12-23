package com.campus.circle.moderation.interfaces.rest;

import com.campus.circle.moderation.application.service.AdminService;
import com.campus.circle.moderation.domain.enums.RuleType;
import com.campus.circle.moderation.domain.model.ReviewRule;
import com.campus.circle.moderation.interfaces.rest.dto.AdminDtos.CreateRuleRequest;
import com.campus.circle.moderation.interfaces.rest.dto.AdminDtos.RuleResponse;
import com.campus.circle.moderation.interfaces.rest.dto.AdminDtos.ToggleRuleRequest;
import com.campus.circle.moderation.interfaces.rest.support.EnumParams;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** 审核规则配置接口（平台管理员）：/api/v1/rules。 */
@RestController
@RequestMapping("/api/v1/rules")
public class RuleController {

    private final AdminService adminService;

    public RuleController(AdminService adminService) {
        this.adminService = adminService;
    }

    @GetMapping
    public List<RuleResponse> list(@RequestHeader("X-User-Id") Long userId) {
        return adminService.listRules(userId).stream().map(RuleController::toResponse).toList();
    }

    @PostMapping
    public ResponseEntity<RuleResponse> create(@RequestHeader("X-User-Id") Long userId,
                                               @Valid @RequestBody CreateRuleRequest request) {
        RuleType type = EnumParams.parse(RuleType.class, request.ruleType(), "ruleType");
        float threshold = request.threshold() == null ? 0f : request.threshold();
        ReviewRule rule = adminService.createRule(userId, type, request.expression(), threshold);
        return ResponseEntity.status(HttpStatus.CREATED).body(toResponse(rule));
    }

    @PatchMapping("/{ruleId}")
    public RuleResponse toggle(@RequestHeader("X-User-Id") Long userId, @PathVariable Long ruleId,
                               @Valid @RequestBody ToggleRuleRequest request) {
        return toResponse(adminService.toggleRule(userId, ruleId, request.enabled()));
    }

    private static RuleResponse toResponse(ReviewRule rule) {
        return new RuleResponse(rule.getRuleId(), rule.getRuleType().name(), rule.getExpression(), rule.getThreshold(),
                rule.getVersion(), rule.isEnabled(), rule.active());
    }
}
