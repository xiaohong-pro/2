package com.campus.circle.moderation.infrastructure.persistence.repository;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

/** 逗号分隔冗余列与列表的互转工具（空值统一为空串）。 */
final class CsvSupport {

    private CsvSupport() {
    }

    static String joinIds(Collection<?> values) {
        if (values == null || values.isEmpty()) {
            return "";
        }
        return values.stream().filter(Objects::nonNull).map(String::valueOf).collect(Collectors.joining(","));
    }

    static List<String> split(String text) {
        if (text == null || text.isBlank()) {
            return List.of();
        }
        return Arrays.stream(text.split(",")).map(String::trim).filter(s -> !s.isEmpty()).collect(Collectors.toList());
    }

    static List<Long> splitLongs(String text) {
        List<Long> list = new ArrayList<>();
        for (String s : split(text)) {
            list.add(Long.parseLong(s));
        }
        return list;
    }
}
