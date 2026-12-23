package com.campus.circle.moderation.application.exception;

/**
 * 审核台业务异常基类：带机器可读错误码，由接入层统一转换为 HTTP 响应。
 */
public abstract class ModerationException extends RuntimeException {

    private final String code;

    protected ModerationException(String code, String message) {
        super(message);
        this.code = code;
    }

    public String getCode() {
        return code;
    }
}
