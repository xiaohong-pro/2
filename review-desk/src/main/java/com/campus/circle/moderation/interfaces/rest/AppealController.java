package com.campus.circle.moderation.interfaces.rest;

import com.campus.circle.moderation.application.exception.BadRequestException;
import com.campus.circle.moderation.application.service.AppealService;
import com.campus.circle.moderation.application.service.AppealService.AppealPage;
import com.campus.circle.moderation.application.service.AppealService.AppealResult;
import com.campus.circle.moderation.domain.enums.AppealStatus;
import com.campus.circle.moderation.domain.model.AppealOrder;
import com.campus.circle.moderation.interfaces.rest.dto.AppealDtos.AppealCreateResponse;
import com.campus.circle.moderation.interfaces.rest.dto.AppealDtos.AppealPageResponse;
import com.campus.circle.moderation.interfaces.rest.dto.AppealDtos.AppealResponse;
import com.campus.circle.moderation.interfaces.rest.dto.AppealDtos.CreateAppealRequest;
import com.campus.circle.moderation.interfaces.rest.dto.AppealDtos.FinalizeRequest;
import com.campus.circle.moderation.interfaces.rest.dto.AppealDtos.SupplementRequest;
import com.campus.circle.moderation.interfaces.rest.support.EnumParams;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** 申诉复核接口（FR-06 / FR-07）。 */
@RestController
@RequestMapping("/api/v1/appeals")
public class AppealController {

    private final AppealService appealService;

    public AppealController(AppealService appealService) {
        this.appealService = appealService;
    }

    /** 学生提交申诉：同一帖子同一原处置重复提交返回既有申诉单（duplicate=true，HTTP 200）。 */
    @PostMapping
    public ResponseEntity<AppealCreateResponse> create(@RequestHeader("X-User-Id") Long userId,
                                                       @Valid @RequestBody CreateAppealRequest request) {
        AppealResult result = appealService.create(userId, request.postId(), request.reason());
        AppealOrder order = result.order();
        AppealCreateResponse body = new AppealCreateResponse(order.getAppealId(), order.getPostId(),
                order.getTaskId(), order.getStatus().name(), order.getStatus().label(), order.getSubmitTime(),
                order.getSubmitTime().plusHours(AppealOrder.ACCEPT_SLA_HOURS), result.duplicate());
        return ResponseEntity.status(result.duplicate() ? HttpStatus.OK : HttpStatus.CREATED).body(body);
    }

    @GetMapping
    public AppealPageResponse list(@RequestHeader("X-User-Id") Long userId,
                                   @RequestParam(required = false) String status,
                                   @RequestParam(defaultValue = "false") boolean overdue,
                                   @RequestParam(defaultValue = "1") int page,
                                   @RequestParam(defaultValue = "20") int size) {
        AppealStatus appealStatus = EnumParams.parse(AppealStatus.class, status, "status");
        AppealPage result = appealService.list(userId, appealStatus, overdue, page, size);
        List<AppealResponse> items = result.items().stream().map(AppealController::toResponse).toList();
        return new AppealPageResponse(result.total(), result.page(), result.size(), items);
    }

    @GetMapping("/{appealId}")
    public AppealResponse get(@RequestHeader("X-User-Id") Long userId, @PathVariable Long appealId) {
        return toResponse(appealService.get(userId, appealId));
    }

    /** 复核受理（仅复核审核员，且原审核员回避）。 */
    @PostMapping("/{appealId}/claim")
    public AppealResponse claim(@RequestHeader("X-User-Id") Long userId, @PathVariable Long appealId) {
        return toResponse(appealService.claim(appealId, userId));
    }

    /** 要求补充材料。 */
    @PostMapping("/{appealId}/supplement")
    public AppealResponse requireSupplement(@RequestHeader("X-User-Id") Long userId, @PathVariable Long appealId,
                                            @RequestBody(required = false) SupplementRequest request) {
        String note = request == null ? null : request.note();
        return toResponse(appealService.requireSupplement(appealId, userId, note));
    }

    /** 终审：UPHELD / DOWNGRADED / REVOKED / UPGRADED_DELETE；改判须附 lawBasis。 */
    @PostMapping("/{appealId}/finalize")
    public AppealResponse finalizeAppeal(@RequestHeader("X-User-Id") Long userId, @PathVariable Long appealId,
                                         @Valid @RequestBody FinalizeRequest request) {
        AppealStatus conclusion = EnumParams.parse(AppealStatus.class, request.conclusion(), "conclusion");
        if (conclusion == null) {
            throw new BadRequestException("conclusion 不能为空");
        }
        return toResponse(appealService.finalizeAppeal(appealId, userId, conclusion, request.lawBasis()));
    }

    private static AppealResponse toResponse(AppealOrder order) {
        return new AppealResponse(order.getAppealId(), order.getPostId(), order.getTaskId(),
                order.getOriginalRecordId(), order.getOriginalReviewerId(), order.getReason(),
                order.getStatus().name(), order.getStatus().label(), order.getSubmitTime(),
                order.getSubmitTime().plusHours(AppealOrder.ACCEPT_SLA_HOURS), order.isOverdue(),
                order.getHandlerId(), order.getSupplementNote(), order.getLawBasis());
    }
}
