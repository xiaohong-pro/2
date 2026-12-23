package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.time.LocalDateTime;

/** evidence_snapshot 表 PO。 */
@TableName("evidence_snapshot")
public class EvidenceSnapshotPO {
    @TableId(value = "evidence_id", type = IdType.INPUT)
    public Long evidenceId;
    public Long taskId;
    public String contentHash;
    public String storageKey;
    public LocalDateTime captureAt;
}
