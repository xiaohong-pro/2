package com.campus.circle.moderation.infrastructure.persistence.po;

import com.baomidou.mybatisplus.annotation.TableName;

/** batch_item 表 PO（联合主键 batch_no + task_id，读写走自定义 SQL）。 */
@TableName("batch_item")
public class BatchItemPO {
    public String batchNo;
    public Long taskId;
    public Long recordId;
    public Long reviewerId;
    public Boolean revoked;
}
