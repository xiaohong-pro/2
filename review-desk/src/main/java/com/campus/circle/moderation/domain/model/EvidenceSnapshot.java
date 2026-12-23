package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.value.Hashes;

import java.time.LocalDateTime;

/**
 * 证据快照（EvidenceSnapshot）——内容与上下文的不可篡改副本，用于申诉复核与审计举证。
 * <p>不变式 INV-4：{@code contentHash} 一经写入不可修改（字段 final，无 setter）。</p>
 */
public class EvidenceSnapshot {

    /** SHA-256 十六进制摘要格式：64 位小写十六进制。 */
    private static final String SHA256_HEX = "[0-9a-f]{64}";

    private final Long evidenceId;
    private final Long taskId;
    /** 原文内容的 SHA-256 摘要，写入后不可变。 */
    private final String contentHash;
    /** 对象存储键（evidence 表只存 URI 与摘要）。 */
    private final String storageKey;
    private final LocalDateTime captureAt;

    public EvidenceSnapshot(Long evidenceId, Long taskId, String contentHash, String storageKey, LocalDateTime captureAt) {
        if (evidenceId == null || taskId == null) {
            throw new IllegalArgumentException("evidenceId / taskId 不能为空");
        }
        if (contentHash == null || !contentHash.matches(SHA256_HEX)) {
            throw new IllegalArgumentException("contentHash 必须是 64 位小写十六进制 SHA-256 摘要");
        }
        if (storageKey == null || storageKey.isBlank()) {
            throw new IllegalArgumentException("storageKey 不能为空");
        }
        if (captureAt == null) {
            throw new IllegalArgumentException("captureAt 不能为空");
        }
        this.evidenceId = evidenceId;
        this.taskId = taskId;
        this.contentHash = contentHash;
        this.storageKey = storageKey;
        this.captureAt = captureAt;
    }

    public Long getEvidenceId() {
        return evidenceId;
    }

    public Long getTaskId() {
        return taskId;
    }

    public String getContentHash() {
        return contentHash;
    }

    public String getStorageKey() {
        return storageKey;
    }

    public LocalDateTime getCaptureAt() {
        return captureAt;
    }

    /** 证据摘要：SHA-256(contentHash + "|" + storageKey + "|" + captureAt)，用于比对快照是否被替换。 */
    public String buildDigest() {
        return Hashes.sha256Hex(contentHash + "|" + storageKey + "|" + captureAt);
    }
}
