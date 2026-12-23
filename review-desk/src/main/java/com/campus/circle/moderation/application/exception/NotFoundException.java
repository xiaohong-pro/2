package com.campus.circle.moderation.application.exception;

/** 404：任务、申诉单、规则或模型版本不存在。 */
public class NotFoundException extends ModerationException {
    public NotFoundException(String message) {
        super("NOT_FOUND", message);
    }
}
