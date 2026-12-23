package com.campus.circle.moderation.interfaces.rest;

import com.campus.circle.moderation.application.exception.UnauthorizedException;
import com.campus.circle.moderation.application.service.TaskIntakeService;
import com.campus.circle.moderation.application.service.TaskIntakeService.IntakeCommand;
import com.campus.circle.moderation.application.service.TaskIntakeService.IntakeResult;
import com.campus.circle.moderation.config.ModerationProperties;
import com.campus.circle.moderation.domain.model.AiReviewResult;
import com.campus.circle.moderation.domain.model.ReviewRule;
import com.campus.circle.moderation.domain.model.ReviewTask;
import com.campus.circle.moderation.domain.model.ViolationLabel;
import com.campus.circle.moderation.interfaces.rest.dto.IntakeDtos.AiSummary;
import com.campus.circle.moderation.interfaces.rest.dto.IntakeDtos.TaskIntakeRequest;
import com.campus.circle.moderation.interfaces.rest.dto.IntakeDtos.TaskIntakeResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 任务接入接口（主系统调用）：POST /api/v1/internal/tasks。 */
@RestController
@RequestMapping("/api/v1/internal/tasks")
public class TaskIntakeController {

    private final TaskIntakeService intakeService;
    private final ModerationProperties properties;

    public TaskIntakeController(TaskIntakeService intakeService, ModerationProperties properties) {
        this.intakeService = intakeService;
        this.properties = properties;
    }

    @PostMapping
    public ResponseEntity<TaskIntakeResponse> intake(
            @RequestHeader(value = "X-Internal-Token", required = false) String token,
            @Valid @RequestBody TaskIntakeRequest request) {
        String expected = properties.getInternalToken();
        if (expected != null && !expected.isBlank() && !expected.equals(token)) {
            throw new UnauthorizedException("内部调用令牌缺失或不匹配（X-Internal-Token）");
        }
        IntakeResult result = intakeService.intake(new IntakeCommand(request.postId(), request.authorId(),
                request.contentType(), request.content(), request.contentVersion()));
        HttpStatus status = result.idempotentHit() ? HttpStatus.OK : HttpStatus.CREATED;
        return ResponseEntity.status(status).body(toResponse(result));
    }

    private TaskIntakeResponse toResponse(IntakeResult result) {
        ReviewTask task = result.task();
        AiReviewResult ai = task.getAiResult();
        AiSummary summary = null;
        if (ai != null) {
            summary = new AiSummary(ai.getResultId(), ai.getModelVersion(), ai.getEngine(),
                    Math.round(ai.getConfidence() * 1000.0) / 1000.0,
                    ai.getLabels().stream().map(ViolationLabel::getName).toList(),
                    ai.getHitRules(),
                    ai.getMatchedRules().stream().map(ReviewRule::getRuleId).toList());
        }
        return new TaskIntakeResponse(task.getTaskId(), task.getPostId(), task.getContentVersion(),
                task.getStatus().name(), task.getRiskLevel() == null ? null : task.getRiskLevel().name(),
                task.getAiVerdict() == null ? null : task.getAiVerdict().name(), task.getFallbackReason(),
                result.idempotentHit(), result.lockVersion(), task.getDeadline(), summary);
    }
}
