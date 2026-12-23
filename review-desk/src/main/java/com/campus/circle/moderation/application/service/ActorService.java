package com.campus.circle.moderation.application.service;

import com.campus.circle.moderation.application.exception.ForbiddenException;
import com.campus.circle.moderation.application.exception.UnauthorizedException;
import com.campus.circle.moderation.application.port.out.ReviewerRepository;
import com.campus.circle.moderation.domain.enums.Role;
import com.campus.circle.moderation.domain.model.Reviewer;
import org.springframework.stereotype.Service;

/**
 * 操作者身份与角色校验（SR-05 角色分离）。
 * <p>当前身份来自统一身份认证网关透传的 X-User-Id 请求头：调用方已在网关完成登录校验，
 * 本服务只负责把用户映射为审核台内的审核员档案并校验角色。</p>
 */
@Service
public class ActorService {

    private final ReviewerRepository reviewerRepository;

    public ActorService(ReviewerRepository reviewerRepository) {
        this.reviewerRepository = reviewerRepository;
    }

    /** 必须是审核台已登记的用户（任意审核角色）。 */
    public Reviewer requireReviewer(Long userId) {
        if (userId == null) {
            throw new UnauthorizedException("缺少身份请求头 X-User-Id");
        }
        return reviewerRepository.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("未识别的审核台用户：" + userId));
    }

    /** 必须是复核审核员（申诉复核岗）。 */
    public Reviewer requireSeniorReviewer(Long userId) {
        Reviewer reviewer = requireReviewer(userId);
        if (reviewer.getRole() != Role.SENIOR_REVIEWER) {
            throw new ForbiddenException("仅复核审核员可执行该操作，当前角色：" + reviewer.getRole().label());
        }
        return reviewer;
    }

    /** 必须是平台管理员（规则配置、模型版本、审计与统计查询）。 */
    public Reviewer requireAdmin(Long userId) {
        Reviewer reviewer = requireReviewer(userId);
        if (reviewer.getRole() != Role.ADMIN) {
            throw new ForbiddenException("仅平台管理员可执行该操作，当前角色：" + reviewer.getRole().label());
        }
        return reviewer;
    }
}
