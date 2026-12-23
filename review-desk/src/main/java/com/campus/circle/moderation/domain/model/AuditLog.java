package com.campus.circle.moderation.domain.model;

import com.campus.circle.moderation.domain.value.Hashes;

import java.time.LocalDateTime;

/**
 * 审计日志（AuditLog）——任务全部状态变更与关键操作的留痕，按哈希链防篡改（SR-10）。
 * <p>不变式 INV-4：{@code hash = SHA-256(prevHash + 本条内容)}；链首 prevHash 取
 * {@link #GENESIS_HASH}。记录一经构造即不可变，{@link #verify()} 重新计算摘要并定长比对。</p>
 */
public class AuditLog {

    /** 链首前序哈希：64 个 '0'。 */
    public static final String GENESIS_HASH = "0".repeat(64);

    private final Long logId;
    private final Long taskId;
    /** 操作类型，如 TASK_TRANSIT / SUBMIT_ACTION / ESCALATE 等。 */
    private final String operation;
    private final String prevHash;
    /** 本条日志内容（操作要素的规范化文本）。 */
    private final String content;
    private final String hash;
    private final LocalDateTime createdAt;

    /**
     * 构造一条审计日志并按 INV-4 计算 {@code hash}。
     *
     * @param logId     日志 ID
     * @param taskId    所属任务 ID
     * @param operation 操作类型
     * @param content   本条内容
     * @param prevHash  前一条日志的哈希（链首传 {@link #GENESIS_HASH}）
     * @param createdAt 记录时刻
     */
    public AuditLog(Long logId, Long taskId, String operation, String content, String prevHash, LocalDateTime createdAt) {
        if (logId == null || taskId == null) {
            throw new IllegalArgumentException("logId / taskId 不能为空");
        }
        if (operation == null || operation.isBlank()) {
            throw new IllegalArgumentException("operation 不能为空");
        }
        if (content == null) {
            throw new IllegalArgumentException("content 不能为空");
        }
        if (prevHash == null || prevHash.isBlank()) {
            throw new IllegalArgumentException("prevHash 不能为空，链首请使用 GENESIS_HASH");
        }
        if (createdAt == null) {
            throw new IllegalArgumentException("createdAt 不能为空");
        }
        this.logId = logId;
        this.taskId = taskId;
        this.operation = operation;
        this.content = content;
        this.prevHash = prevHash;
        this.createdAt = createdAt;
        this.hash = Hashes.sha256Hex(prevHash + content);
    }

    /**
     * 校验本条日志是否被篡改：重新计算 SHA-256(prevHash + content) 并与落库 hash 定长比对。
     *
     * @return 一致返回 true；content、prevHash 或 hash 任一被改动均返回 false
     */
    public boolean verify() {
        String expected = Hashes.sha256Hex(prevHash + content);
        return Hashes.constantTimeEquals(expected, hash);
    }

    public Long getLogId() {
        return logId;
    }

    public Long getTaskId() {
        return taskId;
    }

    public String getOperation() {
        return operation;
    }

    public String getPrevHash() {
        return prevHash;
    }

    public String getContent() {
        return content;
    }

    public String getHash() {
        return hash;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }
}
