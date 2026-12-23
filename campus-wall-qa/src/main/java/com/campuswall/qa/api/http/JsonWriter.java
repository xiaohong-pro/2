package com.campuswall.qa.api.http;

import com.campuswall.qa.api.dto.AnswerResp;
import com.campuswall.qa.api.dto.ApiResponse;
import com.campuswall.qa.api.dto.CitationDto;

import java.util.List;
import java.util.Map;

/**
 * 极简 JSON 工具（零第三方依赖）。
 * 仅支持本项目所需的序列化与简单字段提取，不做通用 JSON 解析。
 */
public final class JsonWriter {

    private JsonWriter() {
    }

    /** 将对象序列化为 JSON 字符串。 */
    public static String write(Object obj) {
        StringBuilder sb = new StringBuilder();
        writeValue(sb, obj);
        return sb.toString();
    }

    private static void writeValue(StringBuilder sb, Object obj) {
        if (obj == null) {
            sb.append("null");
        } else if (obj instanceof String) {
            writeString(sb, (String) obj);
        } else if (obj instanceof Number || obj instanceof Boolean) {
            sb.append(obj.toString());
        } else if (obj instanceof ApiResponse) {
            writeApiResponse(sb, (ApiResponse<?>) obj);
        } else if (obj instanceof AnswerResp) {
            writeAnswerResp(sb, (AnswerResp) obj);
        } else if (obj instanceof CitationDto) {
            writeCitation(sb, (CitationDto) obj);
        } else if (obj instanceof List) {
            writeList(sb, (List<?>) obj);
        } else if (obj instanceof Map) {
            writeMap(sb, (Map<?, ?>) obj);
        } else if (obj instanceof Enum) {
            writeString(sb, obj.toString());
        } else {
            writeString(sb, obj.toString());
        }
    }

    private static void writeApiResponse(StringBuilder sb, ApiResponse<?> resp) {
        sb.append("{\"code\":").append(resp.code());
        sb.append(",\"message\":");
        writeString(sb, resp.message());
        sb.append(",\"data\":");
        writeValue(sb, resp.data());
        sb.append('}');
    }

    private static void writeAnswerResp(StringBuilder sb, AnswerResp resp) {
        sb.append("{\"msgId\":");
        writeString(sb, resp.msgId());
        sb.append(",\"intentType\":");
        writeString(sb, resp.intentType() == null ? null : resp.intentType().name());
        sb.append(",\"answerText\":");
        writeString(sb, resp.answerText());
        sb.append(",\"citationList\":");
        writeList(sb, resp.citationList());
        sb.append(",\"auditStatus\":");
        writeString(sb, resp.auditStatus() == null ? null : resp.auditStatus().name());
        sb.append(",\"latencyMs\":").append(resp.latencyMs());
        sb.append(",\"isFallback\":").append(resp.isFallback());
        sb.append('}');
    }

    private static void writeCitation(StringBuilder sb, CitationDto c) {
        sb.append("{\"docId\":");
        writeString(sb, c.docId());
        sb.append(",\"postId\":");
        writeString(sb, c.postId());
        sb.append(",\"postUrl\":");
        writeString(sb, c.postUrl());
        sb.append(",\"title\":");
        writeString(sb, c.title());
        sb.append(",\"snippet\":");
        writeString(sb, c.snippet());
        sb.append(",\"score\":").append(c.score() == null ? "null" : c.score().toString());
        sb.append('}');
    }

    private static void writeList(StringBuilder sb, List<?> list) {
        sb.append('[');
        for (int i = 0; i < list.size(); i++) {
            if (i > 0) {
                sb.append(',');
            }
            writeValue(sb, list.get(i));
        }
        sb.append(']');
    }

    private static void writeMap(StringBuilder sb, Map<?, ?> map) {
        sb.append('{');
        boolean first = true;
        for (Map.Entry<?, ?> e : map.entrySet()) {
            if (!first) {
                sb.append(',');
            }
            first = false;
            writeString(sb, String.valueOf(e.getKey()));
            sb.append(':');
            writeValue(sb, e.getValue());
        }
        sb.append('}');
    }

    private static void writeString(StringBuilder sb, String s) {
        if (s == null) {
            sb.append("null");
            return;
        }
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
                }
            }
        }
        sb.append('"');
    }

    /** 从 JSON 字符串中提取字符串字段值。 */
    public static String getString(String json, String field, String defaultValue) {
        String pattern = "\"" + field + "\"\\s*:\\s*\"";
        int idx = indexOfRegex(json, pattern);
        if (idx < 0) {
            // 尝试无引号（数字/null）
            pattern = "\"" + field + "\"\\s*:\\s*";
            idx = indexOfRegex(json, pattern);
            if (idx < 0) {
                return defaultValue;
            }
            int start = idx + field.length() + 2;
            // 跳过空白
            while (start < json.length() && Character.isWhitespace(json.charAt(start))) {
                start++;
            }
            if (start >= json.length()) {
                return defaultValue;
            }
            if (json.charAt(start) == '"') {
                int end = json.indexOf('"', start + 1);
                return end > start ? json.substring(start + 1, end) : defaultValue;
            }
            int end = start;
            while (end < json.length() && json.charAt(end) != ',' && json.charAt(end) != '}') {
                end++;
            }
            String val = json.substring(start, end).trim();
            return "null".equals(val) ? defaultValue : val;
        }
        int start = idx;
        // 跳过到值的开始
        int colon = json.indexOf(':', idx);
        if (colon < 0) {
            return defaultValue;
        }
        int quoteStart = json.indexOf('"', colon);
        if (quoteStart < 0) {
            return defaultValue;
        }
        int quoteEnd = findClosingQuote(json, quoteStart);
        if (quoteEnd < 0) {
            return defaultValue;
        }
        return json.substring(quoteStart + 1, quoteEnd);
    }

    /** 从 JSON 字符串中提取整数字段值。 */
    public static Integer getInt(String json, String field, Integer defaultValue) {
        String pattern = "\"" + field + "\"\\s*:\\s*";
        int idx = indexOfRegex(json, pattern);
        if (idx < 0) {
            return defaultValue;
        }
        int start = idx + field.length() + 2;
        while (start < json.length() && (Character.isWhitespace(json.charAt(start)) || json.charAt(start) == ':')) {
            start++;
        }
        int end = start;
        while (end < json.length() && (Character.isDigit(json.charAt(end)) || json.charAt(end) == '-')) {
            end++;
        }
        if (end == start) {
            return defaultValue;
        }
        try {
            return Integer.parseInt(json.substring(start, end));
        } catch (NumberFormatException e) {
            return defaultValue;
        }
    }

    private static int indexOfRegex(String text, String regex) {
        // 极简实现：不依赖 java.util.regex，直接字面匹配关键部分
        String literal = "\"" + regex.split("\"")[1] + "\"";
        int idx = text.indexOf(literal);
        if (idx < 0) {
            return -1;
        }
        return idx;
    }

    private static int findClosingQuote(String json, int openQuote) {
        int i = openQuote + 1;
        while (i < json.length()) {
            char c = json.charAt(i);
            if (c == '\\') {
                i += 2;
                continue;
            }
            if (c == '"') {
                return i;
            }
            i++;
        }
        return -1;
    }
}
