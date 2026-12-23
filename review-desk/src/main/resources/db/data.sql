-- =====================================================================
-- 初始化数据：审核员、违规标签词表、模型版本、审核规则、主键序列
-- 与 schema.sql 成对执行；H2 内存库每次启动自动执行。
-- =====================================================================

-- 审核员（X-User-Id 请求头使用以下 ID；角色：REVIEWER 初审 / SENIOR_REVIEWER 复核 / ADMIN 管理员）
INSERT INTO reviewer (reviewer_id, name, role, workload, online) VALUES
    (2001, '张敏', 'REVIEWER', 0, TRUE),
    (2002, '王磊', 'REVIEWER', 0, TRUE),
    (2003, '李静', 'SENIOR_REVIEWER', 0, TRUE),
    (2004, '周航', 'SENIOR_REVIEWER', 0, TRUE),
    (2005, '赵管理员', 'ADMIN', 0, TRUE);

-- 违规标签词表（severity 决定风险等级：P0/P1 自动拦截，P2 转人工，P3 低风险）
INSERT INTO violation_label (label_id, name, category, severity, law_basis) VALUES
    (101, '涉毒涉枪', 'ILLEGAL_GOODS', 'P0', '《刑法》第347条、第125条'),
    (102, '代考替考', 'FRAUD', 'P1', '《刑法》第284条之一'),
    (103, '网络赌博', 'GAMBLING', 'P1', '《刑法》第303条'),
    (104, '色情低俗', 'PORNOGRAPHY', 'P1', '《治安管理处罚法》第68条'),
    (105, '刷单返利诈骗', 'FRAUD', 'P1', '《反电信网络诈骗法》第38条'),
    (106, '暴力血腥', 'VIOLENCE', 'P1', '《网络安全法》第12条'),
    (107, '广告引流', 'ADVERTISING', 'P2', ''),
    (108, '辱骂攻击', 'ABUSE', 'P2', '');

-- 模型版本（ONLINE / GRAYSCALE 可承接推理；OFFLINE 不可用）
INSERT INTO model_version (version_id, provider, released_at, metrics, status) VALUES
    ('m-mm-1.4.0', 'CampusVision', '2026-11-20 09:00:00',
     '{"accuracy":0.962,"recall":0.931,"falsePositiveRate":0.021,"missRate":0.003}', 'ONLINE'),
    ('m-mm-1.5.0-rc', 'CampusVision', '2026-12-10 09:00:00',
     '{"accuracy":0.971,"recall":0.944,"falsePositiveRate":0.018,"missRate":0.002}', 'GRAYSCALE');

-- 审核规则（1.0 版）
INSERT INTO review_rule (rule_id, rule_type, expression, threshold, version, enabled) VALUES
    (1001, 'KEYWORD', '代考,替考,出售答案,包过', 0.000, 1, TRUE),
    (1002, 'REGEX', '(加|联系|扫码)[ ]*(微信|QQ|VX|V)[：: ]*[A-Za-z0-9_-]{4,}', 0.000, 1, TRUE),
    (1003, 'KEYWORD', '博彩,赌场,下注,时时彩,外围盘', 0.000, 1, TRUE),
    (1004, 'KEYWORD', '刷单,返利,兼职日结,垫付', 0.000, 1, TRUE),
    (1005, 'MODEL_THRESHOLD', '', 0.600, 1, TRUE);

-- 业务主键序列（下一个可用值）
INSERT INTO id_sequence (seq_name, next_val) VALUES
    ('review_task', 1000),
    ('ai_review_result', 3000),
    ('evidence_snapshot', 5000),
    ('review_record', 20000),
    ('appeal_order', 7000),
    ('audit_log', 90000),
    ('event_outbox', 1),
    ('batch_seq', 0),
    ('review_rule', 1100);

-- 说明：id_sequence.next_val 存"最近已分配值"，首次取号时先 +1 再返回（如首个任务号 1001）。
-- 应用每次启动不会重复执行 data.sql（H2 内存库随进程销毁；MySQL 只初始化一次）。
