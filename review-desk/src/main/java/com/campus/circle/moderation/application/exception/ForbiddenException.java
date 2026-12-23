package com.campus.circle.moderation.application.exception;

/** 403：角色权限不足、非任务领取人、原审核员未回避等。 */
public class ForbiddenException extends ModerationException {
    public ForbiddenException(String message) {
        super("FORBIDDEN", message);
    }
}
