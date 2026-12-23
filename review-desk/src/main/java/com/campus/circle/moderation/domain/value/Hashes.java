package com.campus.circle.moderation.domain.value;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * 摘要工具：证据快照与审计日志哈希链统一使用 SHA-256（INV-4，SR-10）。
 * <p>输出为小写十六进制字符串，长度固定 64，可直接落库 VARCHAR(64)。</p>
 */
public final class Hashes {

    private static final char[] HEX = "0123456789abcdef".toCharArray();

    private Hashes() {
    }

    /** 计算 UTF-8 字节的 SHA-256 摘要，返回 64 位小写十六进制字符串。 */
    public static String sha256Hex(String input) {
        if (input == null) {
            throw new IllegalArgumentException("待摘要内容不能为 null");
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            char[] chars = new char[bytes.length * 2];
            for (int i = 0; i < bytes.length; i++) {
                int v = bytes[i] & 0xFF;
                chars[i * 2] = HEX[v >>> 4];
                chars[i * 2 + 1] = HEX[v & 0x0F];
            }
            return new String(chars);
        } catch (NoSuchAlgorithmException e) {
            // JDK 17 必须内置 SHA-256，走到这里说明运行环境被裁剪
            throw new IllegalStateException("当前运行环境缺少 SHA-256 实现", e);
        }
    }

    /** 定长比较，避免摘要校验被时序侧信道利用。 */
    public static boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null) {
            return false;
        }
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }
}
