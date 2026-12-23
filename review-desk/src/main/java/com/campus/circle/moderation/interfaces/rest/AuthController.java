package com.campus.circle.moderation.interfaces.rest;

import com.campus.circle.moderation.application.port.out.ReviewerRepository;
import com.campus.circle.moderation.application.service.ActorService;
import com.campus.circle.moderation.config.ModerationProperties;
import com.campus.circle.moderation.domain.model.Reviewer;
import com.campus.circle.moderation.interfaces.rest.dto.AuthDtos.AccountResponse;
import com.campus.circle.moderation.interfaces.rest.dto.AuthDtos.AccountsResponse;
import com.campus.circle.moderation.interfaces.rest.dto.AuthDtos.MeResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Comparator;
import java.util.List;

/**
 * 内嵌审核工作台（static/index.html）的身份辅助接口。
 * <p>角色鉴权仍由各业务接口按 X-User-Id 独立校验，这里只负责：
 * <ul>
 *   <li>{@code GET /api/v1/auth/accounts}：返回可切换的审核台账号列表（仅 moderation.demo-login-enabled=true 时开放，
 *       接入统一身份认证后关闭）；</li>
 *   <li>{@code GET /api/v1/auth/me}：返回 X-User-Id 对应的审核员档案与角色。</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final ReviewerRepository reviewerRepository;
    private final ActorService actorService;
    private final ModerationProperties properties;

    public AuthController(ReviewerRepository reviewerRepository, ActorService actorService,
                          ModerationProperties properties) {
        this.reviewerRepository = reviewerRepository;
        this.actorService = actorService;
        this.properties = properties;
    }

    @GetMapping("/accounts")
    public AccountsResponse accounts() {
        if (!properties.isDemoLoginEnabled()) {
            return new AccountsResponse(false, List.of());
        }
        List<AccountResponse> accounts = reviewerRepository.findAll().stream()
                .sorted(Comparator.comparing(Reviewer::getReviewerId))
                .map(r -> new AccountResponse(r.getReviewerId(), r.getName(), r.getRole().name(),
                        r.getRole().label(), r.isOnline(), r.getWorkload()))
                .toList();
        return new AccountsResponse(true, accounts);
    }

    @GetMapping("/me")
    public MeResponse me(@RequestHeader("X-User-Id") Long userId) {
        Reviewer reviewer = actorService.requireReviewer(userId);
        return new MeResponse(reviewer.getReviewerId(), reviewer.getName(), reviewer.getRole().name(),
                reviewer.getRole().label(), reviewer.isOnline(), reviewer.getWorkload());
    }
}
