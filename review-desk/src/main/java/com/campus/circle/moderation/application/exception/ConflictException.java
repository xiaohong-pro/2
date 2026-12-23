package com.campus.circle.moderation.application.exception;

/** 409：状态冲突、乐观锁版本不一致、任务已被领取、超过申诉时限等。 */
public class ConflictException extends ModerationException {
    public ConflictException(String message) {
        super("CONFLICT", message);
    }
}
