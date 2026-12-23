package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.time.LocalDateTime;

/** model_version 表 PO。 */
@TableName("model_version")
public class ModelVersionPO {
    @TableId(value = "version_id", type = IdType.INPUT)
    public String versionId;
    public String provider;
    public LocalDateTime releasedAt;
    public String metrics;
    public String status;
}
