-- =====================================================================
-- 校园圈系统 · 内容审核台  —— 表结构（H2 MySQL 兼容模式 / MySQL 8 通用）
-- 说明：
--   1. 本地默认 H2 内存库启动时自动执行本脚本（spring.sql.init.mode=embedded）；
--   2. 生产 MySQL 8 请手工各执行一次 schema.sql、data.sql（spring.sql.init.mode=never）；
--   3. 所有业务表只做逻辑状态变更，不做物理删除（SR-04 审计留存要求）。
-- =====================================================================

-- 帖子内容快照：按 (post_id, content_version) 保留每次送审的内容版本，支撑幂等与证据回溯
CREATE TABLE IF NOT EXISTS post (
    post_id         BIGINT        NOT NULL,
    content_version INT           NOT NULL,
    author_id       BIGINT        NOT NULL,
    content_type    VARCHAR(16)   NOT NULL,
    content         VARCHAR(4000) NOT NULL,
    publish_time    TIMESTAMP     NOT NULL,
    visible         BOOLEAN       NOT NULL,
    PRIMARY KEY (post_id, content_version)
);

-- 审核任务聚合根
CREATE TABLE IF NOT EXISTS review_task (
    task_id         BIGINT       NOT NULL,
    post_id         BIGINT       NOT NULL,
    content_version INT          NOT NULL,
    risk_level      VARCHAR(2),
    status          VARCHAR(24)  NOT NULL,
    priority_score  INT          NOT NULL,
    assignee_id     BIGINT,
    fallback_reason VARCHAR(255),
    ai_verdict      VARCHAR(8),
    deadline        TIMESTAMP,
    created_at      TIMESTAMP    NOT NULL,
    updated_at      TIMESTAMP    NOT NULL,
    pending_since   TIMESTAMP,
    decided_at      TIMESTAMP,
    finalized_at    TIMESTAMP,
    escalated       BOOLEAN      NOT NULL,
    lock_version    INT          NOT NULL,
    PRIMARY KEY (task_id),
    CONSTRAINT uk_task_post_version UNIQUE (post_id, content_version)
);
CREATE INDEX idx_task_status_score ON review_task (status, priority_score);
CREATE INDEX idx_task_post ON review_task (post_id);

-- AI 初审结果（1 — 1 任务）
CREATE TABLE IF NOT EXISTS ai_review_result (
    result_id     BIGINT        NOT NULL,
    task_id       BIGINT        NOT NULL,
    model_version VARCHAR(64)   NOT NULL,
    engine        VARCHAR(32)   DEFAULT 'LEXICON',
    confidence    DECIMAL(4, 3) NOT NULL,
    hit_rules     VARCHAR(2000),
    label_ids     VARCHAR(256),
    label_names   VARCHAR(256),
    rule_ids      VARCHAR(256),
    PRIMARY KEY (result_id),
    CONSTRAINT uk_ai_result_task UNIQUE (task_id)
);

-- 证据快照（1 — 0..1 任务）：只存对象存储键与内容摘要，原文不落审核库
CREATE TABLE IF NOT EXISTS evidence_snapshot (
    evidence_id BIGINT       NOT NULL,
    task_id     BIGINT       NOT NULL,
    content_hash CHAR(64)    NOT NULL,
    storage_key VARCHAR(512) NOT NULL,
    capture_at  TIMESTAMP    NOT NULL,
    PRIMARY KEY (evidence_id),
    CONSTRAINT uk_evidence_task UNIQUE (task_id)
);

-- 人工处置记录（1 — 0..* 任务）
CREATE TABLE IF NOT EXISTS review_record (
    record_id   BIGINT       NOT NULL,
    task_id     BIGINT       NOT NULL,
    reviewer_id BIGINT       NOT NULL,
    action      VARCHAR(16)  NOT NULL,
    reason      VARCHAR(500),
    submit_time TIMESTAMP,
    submitted   BOOLEAN      NOT NULL,
    revoked     BOOLEAN      NOT NULL,
    PRIMARY KEY (record_id)
);
CREATE INDEX idx_record_task ON review_record (task_id);

-- 申诉单（同一帖子同一原处置只允许一张申诉单）
CREATE TABLE IF NOT EXISTS appeal_order (
    appeal_id           BIGINT        NOT NULL,
    post_id             BIGINT        NOT NULL,
    task_id             BIGINT        NOT NULL,
    original_record_id  BIGINT        NOT NULL,
    original_reviewer_id BIGINT,
    reason              VARCHAR(1000) NOT NULL,
    status              VARCHAR(24)   NOT NULL,
    submit_time         TIMESTAMP     NOT NULL,
    handler_id          BIGINT,
    supplement_note     VARCHAR(500),
    law_basis           VARCHAR(500),
    overdue_flagged     BOOLEAN       NOT NULL,
    PRIMARY KEY (appeal_id),
    CONSTRAINT uk_appeal_post_record UNIQUE (post_id, original_record_id)
);
CREATE INDEX idx_appeal_status ON appeal_order (status);
CREATE INDEX idx_appeal_task ON appeal_order (task_id);

-- 审计日志：log_hash = SHA-256(prev_hash || content)，只追加、按 log_id 串成哈希链
CREATE TABLE IF NOT EXISTS audit_log (
    log_id     BIGINT        NOT NULL,
    task_id    BIGINT        NOT NULL,
    operation  VARCHAR(64)   NOT NULL,
    content    VARCHAR(1000) NOT NULL,
    prev_hash  CHAR(64)      NOT NULL,
    log_hash   CHAR(64)      NOT NULL,
    created_at TIMESTAMP     NOT NULL,
    PRIMARY KEY (log_id)
);
CREATE INDEX idx_audit_task ON audit_log (task_id, log_id);

-- 审核规则（关键词 / 正则 / 模型分阈值），版本化配置
CREATE TABLE IF NOT EXISTS review_rule (
    rule_id    BIGINT        NOT NULL,
    rule_type  VARCHAR(24)   NOT NULL,
    expression VARCHAR(500),
    threshold  DECIMAL(6, 3) NOT NULL,
    version    INT           NOT NULL,
    enabled    BOOLEAN       NOT NULL,
    PRIMARY KEY (rule_id)
);

-- 模型版本与离线评测指标（metrics 为 JSON 文本）
CREATE TABLE IF NOT EXISTS model_version (
    version_id  VARCHAR(64)  NOT NULL,
    provider    VARCHAR(64),
    released_at TIMESTAMP,
    metrics     VARCHAR(1000),
    status      VARCHAR(16)  NOT NULL,
    PRIMARY KEY (version_id)
);

-- 违规标签词表
CREATE TABLE IF NOT EXISTS violation_label (
    label_id  BIGINT       NOT NULL,
    name      VARCHAR(64)  NOT NULL,
    category  VARCHAR(24)  NOT NULL,
    severity  VARCHAR(4)   NOT NULL,
    law_basis VARCHAR(200),
    PRIMARY KEY (label_id)
);

-- 审核员与当前在办负载
CREATE TABLE IF NOT EXISTS reviewer (
    reviewer_id BIGINT      NOT NULL,
    name        VARCHAR(64) NOT NULL,
    role        VARCHAR(24) NOT NULL,
    workload    INT         NOT NULL,
    online      BOOLEAN     NOT NULL,
    PRIMARY KEY (reviewer_id)
);

-- 批量处置批次明细（用于按批次撤销）
CREATE TABLE IF NOT EXISTS batch_item (
    batch_no    VARCHAR(40) NOT NULL,
    task_id     BIGINT      NOT NULL,
    record_id   BIGINT      NOT NULL,
    reviewer_id BIGINT      NOT NULL,
    revoked     BOOLEAN     NOT NULL,
    PRIMARY KEY (batch_no, task_id)
);

-- 本地消息表（事务消息 outbox）：与业务写入同事务落库，中继任务负责投递 RocketMQ / 回写主系统
CREATE TABLE IF NOT EXISTS event_outbox (
    event_id   BIGINT        NOT NULL,
    topic      VARCHAR(64)   NOT NULL,
    payload    VARCHAR(2000) NOT NULL,
    status     VARCHAR(16)   NOT NULL,
    created_at TIMESTAMP     NOT NULL,
    sent_at    TIMESTAMP,
    PRIMARY KEY (event_id)
);
CREATE INDEX idx_outbox_status ON event_outbox (status, event_id);

-- 业务主键序列（task_id / record_id / audit log_id 等，与雪花算法可替换）
CREATE TABLE IF NOT EXISTS id_sequence (
    seq_name VARCHAR(32) NOT NULL,
    next_val BIGINT      NOT NULL,
    PRIMARY KEY (seq_name)
);
