package com.campus.circle.moderation.application.exception;

/** 401：未携带身份请求头或内部调用令牌不匹配。 */
public class UnauthorizedException extends ModerationException {
    public UnauthorizedException(String message) {
        super("UNAUTHORIZED", message);
    }
}
