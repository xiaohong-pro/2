package com.campus.circle.moderation.interfaces.rest.dto;

import java.time.LocalDateTime;

/** 统一错误响应体。 */
public record ApiError(String code, String message, String path, LocalDateTime timestamp) {
}
