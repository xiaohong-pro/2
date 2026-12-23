package com.campus.circle.moderation.application.exception;

/** 400：入参不合法或业务前置校验不通过（如理由不足 10 字、批量未二次确认）。 */
public class BadRequestException extends ModerationException {
    public BadRequestException(String message) {
        super("BAD_REQUEST", message);
    }
}
