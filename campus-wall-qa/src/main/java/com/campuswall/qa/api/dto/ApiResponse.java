package com.campuswall.qa.api.dto;

/**
 * 统一响应封装（对应 SC 模块 3「响应封装返回」：统一响应结构、脱敏、压缩）。
 *
 * @param <T> 业务数据类型
 */
public record ApiResponse<T>(int code, String message, T data) {

    public static <T> ApiResponse<T> ok(T data) {
        return new ApiResponse<>(0, "OK", data);
    }

    public static <T> ApiResponse<T> error(int code, String message) {
        return new ApiResponse<>(code, message, null);
    }
}
