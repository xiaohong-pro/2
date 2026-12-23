package com.campus.circle.moderation.interfaces.rest.support;

import com.campus.circle.moderation.application.exception.BadRequestException;

import java.util.Locale;

/** 查询参数中的枚举值解析：非法取值返回 400 而不是 500。 */
public final class EnumParams {

    private EnumParams() {
    }

    public static <E extends Enum<E>> E parse(Class<E> type, String raw, String paramName) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return Enum.valueOf(type, raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("参数 " + paramName + " 取值非法：" + raw);
        }
    }
}
