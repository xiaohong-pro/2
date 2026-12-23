package com.campus.circle.moderation.interfaces.rest;

import com.campus.circle.moderation.application.service.AdminService;
import com.campus.circle.moderation.domain.enums.ModelStatus;
import com.campus.circle.moderation.domain.model.ModelVersion;
import com.campus.circle.moderation.interfaces.rest.dto.AdminDtos.ModelResponse;
import com.campus.circle.moderation.interfaces.rest.dto.AdminDtos.UpdateModelStatusRequest;
import com.campus.circle.moderation.interfaces.rest.support.EnumParams;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** 模型版本管理接口（平台管理员）：/api/v1/models。 */
@RestController
@RequestMapping("/api/v1/models")
public class ModelController {

    private final AdminService adminService;

    public ModelController(AdminService adminService) {
        this.adminService = adminService;
    }

    @GetMapping
    public List<ModelResponse> list(@RequestHeader("X-User-Id") Long userId) {
        return adminService.listModels(userId).stream().map(ModelController::toResponse).toList();
    }

    /** 当前生效的 AI 初审引擎（词典 / 大模型 / 自动回退）配置。 */
    @GetMapping("/engine")
    public AdminService.AiEngineInfo engine(@RequestHeader("X-User-Id") Long userId) {
        return adminService.aiEngine(userId);
    }

    @PatchMapping("/{versionId}")
    public ModelResponse updateStatus(@RequestHeader("X-User-Id") Long userId, @PathVariable String versionId,
                                      @Valid @RequestBody UpdateModelStatusRequest request) {
        ModelStatus status = EnumParams.parse(ModelStatus.class, request.status(), "status");
        return toResponse(adminService.updateModelStatus(userId, versionId, status));
    }

    private static ModelResponse toResponse(ModelVersion model) {
        return new ModelResponse(model.getVersionId(), model.getProvider(), model.getReleasedAt(), model.getMetrics(),
                model.getStatus().name(), model.isAvailable());
    }
}
