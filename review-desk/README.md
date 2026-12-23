# ReviewDesk · 校园圈内容审核台服务

> 校园圈系统「内容审核台」模块的**独立子系统工程（可运行服务 + 内嵌审核工作台）**：**任务接入 → AI 初审 → 人工复审（含批量）→ 申诉复核 → 审计留痕**。
> 课程设计交付物，Spring Boot 3.2.5 + JDK 17 + MyBatis-Plus 3.5.7；默认 H2 内存库**开箱即跑**，支持 **H2 文件库持久化**、**MySQL 8** 与 **Docker Compose 一键部署**。
> 可独立部署，也可与校园论坛主系统合并：主系统调 `POST /api/v1/internal/tasks` 送审，审核结论通过 **webhook 事件**回写主系统（见 §10 与 `docs/系统集成对接指南.md`）。

| 项 | 值 |
|---|---|
| 需求覆盖 | FR-01 任务接入与分发 · FR-02 AI 初审 · FR-04 人工复审 · FR-05 批量处理 · FR-06 申诉复核 · FR-07 日志与审计（另含规则与模型配置） |
| 架构决策 | ADR-01 四层单体 · ADR-02 本地消息表 outbox + webhook 事件回写 · ADR-03 AI 同步调用 800ms 超时 + 降级转人工 · ADR-04 优先级队列 · ADR-05 审计哈希链 |
| 规模 | 主代码 120 个 Java 文件 / 约 7 500 行；内嵌工作台 3 个静态文件 / 约 2 300 行（零前端依赖）；测试 14 个文件 / 约 1 700 行 |
| 验证 | `mvn test`：**53 个测试全部通过**；`java -jar target/review-desk.jar` 启动约 5 秒；`scripts/smoke.py` 16 步端到端冒烟在 H2 内存 / H2 文件库 / MySQL 8 上全部通过；重启后数据仍在；内嵌工作台用浏览器实测截图 |
| 部署与使用 | 工作台页面：`http://127.0.0.1:8080/`；部署方式见 `docs/生产部署指南.md`；页面操作见 `docs/审核台使用说明.md`；v1.3.0 变更见 `docs/v1.3.0迭代说明.md` |
| 外部对接 | 内部送审接口（`X-Internal-Token`）+ 事件 webhook（`moderation.decided` 等 4 个 topic，至少一次投递） |
| AI 引擎（v1.3.0） | `moderation.ai.provider`：`lexicon` 词典规则（默认）/ `llm` OpenAI 兼容大模型 / `auto` 大模型优先、失败自动回退词典并标记 `LEXICON_FALLBACK`；结果落库 `engine` 字段并可在工作台查看 |
| 建模对照 | `codearts-modeling/`（11 张图）、`oo-modeling/`（面向对象图例）、`codearts-modeling/java/`（领域层源码基线） |

---

## 1. 快速开始（3 条命令）

前提：已装 **JDK 17**（`java -version` 显示 17.x）。项目自带 Maven Wrapper（`mvnw` / `mvnw.cmd`），**不需要另装 Maven**。

```bash
# ① 进入工程目录并（可选）跑测试：53 个用例，约 30~60 秒
cd review-desk
./mvnw.cmd test            # Windows CMD / PowerShell；Git Bash 用 ./mvnw test

# ② 直接启动（默认 8080 端口，H2 内存库自动建表灌数据）
./mvnw.cmd spring-boot:run

# ③ 或先打包再运行（产物 target/review-desk.jar）
./mvnw.cmd -DskipTests package
java -jar target/review-desk.jar --server.port=8080
```

启动成功后浏览器打开 **<http://127.0.0.1:8080/>** 就是内嵌审核工作台（右上角切换审核员身份：张敏 2001 / 李静 2003 / 赵管理员 2005 等），也可以先跑 `python scripts/smoke.py` 或继续看接口演示。

启动成功的标志（控制台最后几行）：

```
Tomcat started on port 8080 (http) with context path ''
Started ReviewDeskApplication in 5.4 seconds
```

> 首次执行 `mvnw` 会从阿里云镜像下载 Maven 3.9.9 与依赖（约 100 MB，几分钟）；之后走本机 `~/.m2` 缓存。
> 内网不通时，可改用本机已安装的 `mvn` 执行同样的命令。
> H2 是**内存库**：进程重启后数据清空、重新灌 `db/data.sql` 的种子数据（审核员、标签、规则、模型版本）。演示够用；**要留存数据**用文件库模式 `java -jar target/review-desk.jar --spring.profiles.active=file`（写入 `./data/reviewdesk.mv.db`，重启不丢），正式部署用 MySQL 8 或 Docker Compose，详见 `docs/生产部署指南.md`。

### 1.1 一键冒烟（服务启动后另开一个终端）

```bash
python scripts/smoke.py                 # 默认 http://127.0.0.1:8080
python scripts/smoke.py http://127.0.0.1:18080
```

脚本只用 Python 标准库，把"接入 P2 广告 → 接入 P0 涉毒自动拦截 → 接入 P3 正常自动放行 → 筛选 → 领取 → 驳回 → 申诉 → 受理 → 终审改判 → 审计校验 → 统计看板 → 旧版本号 409 → 初审引擎查询 → 近 7 日运行看板"共 16 步跑一遍并逐步打印 PASS/FAIL。脚本对任务/申诉/记录 ID **动态取值**，可在同一进程上重复执行。

### 1.2 与主系统合并联调（webhook 回写审核结论）

```bash
# 终端 A：模拟校园论坛主系统的 webhook 接收器（默认 127.0.0.1:8099，打印收到的事件）
python scripts/webhook-receiver.py --port 8099 --token group-token

# 终端 B：审核台把审核结论事件推给主系统
java -jar target/review-desk.jar --server.port=8080 ^
  --moderation.outbox.webhook-url=http://127.0.0.1:8099/moderation/events ^
  --moderation.outbox.webhook-token=group-token --moderation.outbox.relay-interval-ms=1000
```

不配 `moderation.outbox.webhook-url` 时，事件仅打印日志（课程离线演示）。主系统如何送审、按事件更新帖子状态、合并的三种路径见 `docs/系统集成对接指南.md`。

---

## 2. 身份与鉴权（课程简化约定）

| 场景 | 传递方式 | 说明 |
|---|---|---|
| 主系统推送任务 | 请求头 `X-Internal-Token: campus-circle-internal-dev` | 对应配置 `moderation.internal-token`；缺失/不匹配返回 401 |
| 审核员 / 管理员操作 | 请求头 `X-User-Id: <审核员ID>` | 以审核员 ID 识别身份与角色；缺头返回 401 |

种子账号（`db/data.sql`）：

| ID | 姓名 | 角色 | 能做什么 |
|---|---|---|---|
| 2001 | 张敏 | `REVIEWER` | 查看/领取/处置审核任务、批量处置与撤销、发起申诉 |
| 2002 | 王磊 | `REVIEWER` | 同上 |
| 2003 | 李静 | `SENIOR_REVIEWER` | 复核申诉：受理、补充材料、终审 |
| 2004 | 周航 | `SENIOR_REVIEWER` | 同上 |
| 2005 | 赵管理 | `ADMIN` | 统计看板、审核规则配置、模型版本上下线；也可查看审计日志 |

> 本工程是"内容审核台"单模块课程作业，**没有实现统一登录/发 Token**：网关或主系统认证后把审核员 ID 放进 `X-User-Id` 即可。生产环境需替换为真实认证并关闭默认内部令牌。

---

## 3. 接口清单（8 个控制器 25 个 API 端点，前缀 `/api/v1`）

| # | 方法 | 路径 | 角色 | 说明 |
|---|---|---|---|---|
| 1 | POST | `/internal/tasks` | 主系统（`X-Internal-Token`） | 推送帖子内容建审核任务；重复 `(postId, contentVersion)` 幂等返回 **200**，新建 **201** |
| 2 | GET | `/review/tasks` | REVIEWER+ | 待审/审核列表；`status`（默认 `PENDING_MANUAL`）、`riskLevel`、`label`、`page`、`size` 筛选，按优先级分页排序 |
| 3 | GET | `/review/tasks/{taskId}` | REVIEWER+ | 任务详情：任务 + 帖子正文与可见性 + AI 结果（模型/置信度/标签/命中规则）+ 证据快照 + 处置记录；带乐观锁 `version` |
| 4 | POST | `/review/tasks/{taskId}/claim` | REVIEWER | 领取任务（`PENDING_MANUAL→IN_REVIEW`），请求体 `{"expectedVersion":0}` |
| 5 | POST | `/review/tasks/{taskId}/actions` | REVIEWER（仅领取人） | 提交处置：`{"action":"REJECT","reason":"…","expectedVersion":1}`；按 `Action.allowedFor(风险等级)` 动作矩阵校验 |
| 6 | POST | `/review/batch-actions` | REVIEWER | 批量处置（≤100 条），必须 `"confirmed":true` 二次确认；返回批次号 `B<yyyyMMddHHmmss>-<4位序号>` 与逐条结果 |
| 7 | POST | `/review/batches/{batchNo}/revoke` | 提交人本人 | 5 分钟内按批次整体撤回；任务回退 `PENDING_MANUAL`、帖子恢复可见 |
| 8 | POST | `/appeals` | 审核员（代作者提交） | 发起申诉：201 新建 / 200 重复提交幂等 |
| 9 | GET | `/appeals` | REVIEWER+ | 申诉列表（`status`、`page`、`size`） |
| 10 | GET | `/appeals/{appealId}` | REVIEWER+ | 申诉详情（时限、是否超期、复核人、补充说明、法律依据） |
| 11 | POST | `/appeals/{appealId}/claim` | SENIOR_REVIEWER | 受理申诉（`SUBMITTED→REVIEWING`）；**原审核员回避**（403） |
| 12 | POST | `/appeals/{appealId}/supplement` | SENIOR_REVIEWER | 记录补充材料说明 `{"note":"…"}` |
| 13 | POST | `/appeals/{appealId}/finalize` | SENIOR_REVIEWER | 一次性终审：`{"conclusion":"UPHELD|DOWNGRADED|REVOKED|UPGRADED_DELETE","lawBasis":"…"}`；`UPHELD` 维持原判、`DOWNGRADED` 降级、`REVOKED` 撤销原判、`UPGRADED_DELETE` 改判删除；改判必须填 `lawBasis` |
| 14 | GET | `/rules` | ADMIN | 规则列表 |
| 15 | POST | `/rules` | ADMIN | 新建规则（版本自增） |
| 16 | PATCH | `/rules/{ruleId}` | ADMIN | 启停规则 |
| 17 | GET | `/models` | ADMIN | 模型版本列表 |
| 18 | PATCH | `/models/{versionId}` | ADMIN | 模型版本状态切换（ONLINE / GRAYSCALE / OFFLINE） |
| 19 | GET | `/audit/logs`、`/audit/verify` | ADMIN | 审计日志分页（可按 `taskId`）；全链哈希校验 |
| 20 | GET | `/stats/overview` | ADMIN | 统计看板：任务总量/状态分布/风险分布/积压/AI 降级率/申诉情况/审计条数 |
| 21 | GET | `/auth/accounts` | 无（仅 `demo-login-enabled=true`） | 内嵌工作台身份下拉：返回种子审核员列表；接入统一身份认证后关闭则返回空列表 |
| 22 | GET | `/auth/me` | REVIEWER+ | 返回 `X-User-Id` 对应审核员档案、角色与在办负载 |
| 23 | GET | `/`、`/index.html`、`/app.js`、`/style.css` | 无 | 内嵌审核工作台静态资源（随 jar 发布，无需单独部署前端） |
| 24 | GET | `/models/engine` | ADMIN | 当前生效的 AI 初审引擎：provider、大模型名称与接口主机（不返回密钥）、是否已配置、超时与置信度下限 |
| 25 | GET | `/stats/dashboard` | ADMIN | 近 7 日运行看板：每日新建/处置趋势、AI 结论分布、推理引擎分布、处置动作分布、审核员工作量 |

`X-User-Id` 缺失或未登记返回 401，角色不足 403。错误响应统一为 `{"code":"…","message":"…","path":"…","timestamp":"…"}`，状态码语义：400 参数或业务规则不满足、401 未认证、403 越权/回避/非领取人、404 不存在、409 乐观锁冲突或状态不允许（如重复终审、未领取就处置）、500 内部错误。

### 3.1 curl 演示（Git Bash / Linux / macOS；Windows CMD 请把 `curl` 写成 `curl.exe`）

```bash
BASE=http://127.0.0.1:8080/api/v1
TOKEN="X-Internal-Token: campus-circle-internal-dev"

# 1) 推送一条 P2 广告引流内容 → 201，status=PENDING_MANUAL，fallbackReason 以 AI_MANUAL 开头
curl -s -X POST "$BASE/internal/tasks" -H "$TOKEN" -H "Content-Type: application/json" \
  -d '{"postId":9001,"authorId":3001,"contentType":"TEXT","contentVersion":1,"content":"加微信 abc12345 领取免费学习资料，先到先得"}'

# 2) 推送一条 P0 涉毒内容 → 自动 BLOCK，status=RESOLVED，帖子 visible=false
curl -s -X POST "$BASE/internal/tasks" -H "$TOKEN" -H "Content-Type: application/json" \
  -d '{"postId":9002,"authorId":3002,"contentType":"TEXT","contentVersion":1,"content":"出冰毒 私聊报价 同城可送"}'

# 3) 推送一条 P3 正常内容 → 自动 PASS（置信度 ≥0.90）
curl -s -X POST "$BASE/internal/tasks" -H "$TOKEN" -H "Content-Type: application/json" \
  -d '{"postId":9003,"authorId":3003,"contentType":"TEXT","contentVersion":1,"content":"今天图书馆人好多，找个一起自习的同学，二楼靠窗"}'

# 4) 张敏（2001）查看待人工复审列表，按标签筛选
curl -s "$BASE/review/tasks?label=广告引流" -H "X-User-Id: 2001"

# 5) 查看详情（记下 version，假设为 0）并领取
curl -s "$BASE/review/tasks/<taskId>" -H "X-User-Id: 2001"
curl -s -X POST "$BASE/review/tasks/<taskId>/claim" -H "X-User-Id: 2001" -H "Content-Type: application/json" \
  -d '{"expectedVersion":0}'

# 6) 驳回（P2 可选动作：PASS / REJECT / DELETE；非 PASS 理由 ≥10 字）
curl -s -X POST "$BASE/review/tasks/<taskId>/actions" -H "X-User-Id: 2001" -H "Content-Type: application/json" \
  -d '{"action":"REJECT","reason":"正文含微信号引流，违反社区广告规范","expectedVersion":1}'

# 7) 作者申诉（以审核员 2001 代提交）→ 201
curl -s -X POST "$BASE/appeals" -H "X-User-Id: 2001" -H "Content-Type: application/json" \
  -d '{"postId":9001,"reason":"这是我自己的学习资料分享，不是广告"}'

# 8) 高级审核员李静（2003）受理并终审改判（改判必须给 lawBasis）
curl -s -X POST "$BASE/appeals/<appealId>/claim" -H "X-User-Id: 2003"
curl -s -X POST "$BASE/appeals/<appealId>/finalize" -H "X-User-Id: 2003" -H "Content-Type: application/json" \
  -d '{"conclusion":"REVOKED","lawBasis":"《校园圈社区公约》第 5 条：非商业目的的学习资料分享不构成广告引流"}'

# 9) 审计哈希链校验与统计看板（赵管理 2005）
curl -s "$BASE/audit/verify" -H "X-User-Id: 2005"
curl -s "$BASE/stats/overview" -H "X-User-Id: 2005"
```

> 任务、申诉、记录 ID 由 `id_sequence` 表生成，每次启动从 `1001 / 7001 / 20001` 起；实际值以响应为准，或用 `python scripts/smoke.py` 自动串起来跑（推荐用它验证环境）。

---

## 4. 工程结构（四层，依赖只朝内）

```
review-desk/
├── pom.xml / mvnw / mvnw.cmd / .mvn/          Maven Wrapper（阿里云镜像）
├── Dockerfile / docker-compose.yml / .env.example   一键部署（MySQL 8 + 审核台）
├── scripts/smoke.py                            端到端 16 步冒烟脚本（仅标准库）
├── scripts/webhook-receiver.py                 模拟主系统接收 webhook 事件的演示服务器（仅标准库）
├── tools/push-to-github.bat / .ps1            一键推送到小组 GitHub 仓库（登录 + 空仓检测）
├── .github/workflows/ci.yml                   GitHub Actions：自动运行 53 个测试并打包
├── docs/
│   ├── v1.3.0迭代说明.md                       本次迭代范围、AI 双引擎配置、数据看板、升级迁移与验证记录
│   ├── 生产部署指南.md                          Docker Compose / MySQL / 文件库三种落地方式、上线检查清单与排错
│   ├── 审核台使用说明.md                        内嵌工作台各分区功能、身份权限、操作与接口对照
│   ├── 架构说明.md                            分层、模块、事务边界、ADR 落地与差异
│   ├── 需求追溯表.md                          需求编号 → 代码 → 测试
│   ├── 系统集成对接指南.md                    与校园论坛主系统对接：送审契约、事件/webhook、合并三条路径
│   ├── CodeArts推送操作指南.md                手把手把仓库推到华为云 CodeArts Repo
│   └── GitHub推送操作指南.md                  手把手把仓库推到小组 GitHub 仓库（含 PAT/排错）
└── src/main/
    ├── resources/static/                      内嵌审核工作台：index.html + style.css + app.js（零依赖）
    │                                          （application.yml / -file.yml / -mysql.yml 三套配置）
    ├── resources/db/                          schema.sql（14 张表）、data.sql（种子数据）
    └── java/com/campus/circle/moderation/
    ├── ReviewDeskApplication.java             Spring Boot 入口（@EnableScheduling、@MapperScan）
    ├── interfaces/rest/                       ① 接口层：8 个 Controller（含 AuthController）+ DTO + 全局异常处理
    ├── application/                           ② 应用层
    │   ├── service/                           TaskIntakeService、AiReviewOrchestrator、ReviewService、
    │   │                                      BatchReviewService、AppealService、AdminService、
    │   │                                      AuditService、StatsService、TaskLifecycleService、ActorService
    │   ├── port/out/                          仓储/网关/事件/ID 生成器接口（依赖倒置）
    │   └── exception/                         业务异常（映射 400/401/403/404/409）
    ├── domain/                                ③ 领域层（纯 Java，无框架依赖）
    │   ├── model/                             11 个实体：ReviewTask（聚合根+状态机）、Post、AiReviewResult、
    │   │                                      ReviewRecord、Reviewer、EvidenceSnapshot、AppealOrder、
    │   │                                      ReviewRule、ModelVersion、ViolationLabel、AuditLog
    │   ├── enums/                             10 个枚举（Action 携带按风险等级的动作矩阵）
    │   └── value/                             Hit / Evidence / Hashes
    └── infrastructure/                        ④ 基础设施层
        ├── persistence/po|mapper|repository/  MyBatis-Plus PO、Mapper、Repository 实现（restore 重建聚合）
        ├── ai/LexiconModelGateway.java        词典 + 规则引擎（默认，离线可用，engine=LEXICON）
        ├── ai/LlmModelGateway.java            OpenAI 兼容大模型适配器（/chat/completions，强超时，engine=LLM）
        ├── ai/RoutingModelGateway.java        @Primary 路由器：lexicon / llm / auto（失败回退并标记 LEXICON_FALLBACK）
        ├── event/                             OutboxEventPublisher（写本地消息表）、OutboxRelay（定时投递：webhook POST 或日志模拟）
        └── scheduler/LifecycleScheduler.java  定时巡检：4h 升级、24h 无申诉归档、30 日终审归档、申诉超时
```

依赖方向：`interfaces → application → domain`，`infrastructure` 实现 `application.port.out` 的接口；**domain 不依赖 Spring / MyBatis**，因此 10 个领域不变式用例可以脱离容器直接跑。

数据库对象（`src/main/resources/db/schema.sql`，14 张表）：`post`、`review_task`、`ai_review_result`、`evidence_snapshot`、`review_record`、`appeal_order`、`audit_log`、`review_rule`、`model_version`、`violation_label`、`reviewer`、`batch_item`、`event_outbox`、`id_sequence`。

---

## 5. 配置说明（`src/main/resources/application.yml`）

| 配置项 | 默认 | 含义 |
|---|---|---|
| `server.port` | `8080` | HTTP 端口 |
| `moderation.internal-token` | `campus-circle-internal-dev` | 接入接口令牌（生产改环境变量） |
| `moderation.ai.provider` | `lexicon` | 初审引擎：`lexicon` 内置词典规则 / `llm` OpenAI 兼容大模型 / `auto` 大模型优先、超时或异常自动回退词典（结果 engine 记 `LEXICON_FALLBACK`） |
| `moderation.ai.llm.base-url` | 空 | OpenAI 兼容接口根地址（写到 `/v1`，如 `https://api.deepseek.com/v1`）；`provider=llm/auto` 时生效；环境变量 `MODERATION_AI_LLM_BASE_URL` |
| `moderation.ai.llm.api-key` | 空 | 大模型 API Key（环境变量 `MODERATION_AI_LLM_API_KEY`，不会被接口返回） |
| `moderation.ai.llm.model` | `deepseek-chat` | 模型名称（环境变量 `MODERATION_AI_LLM_MODEL`） |
| `moderation.ai.timeout-ms` | `800` | ADR-03 同步调用强超时阈值；超时即降级转人工（`fallbackReason` 以 `MODEL_TIMEOUT` 开头）。调用真实大模型时可视网络延迟调大（如 2500） |
| `moderation.ai.simulate-timeout` | `false` | 置 `true` 时网关必超时，用于演示/测试降级（`AiTimeoutFallbackIntegrationTest` 即如此） |
| `moderation.ai.min-confidence` | `0.60` | 低于此值强制转人工（数据字典 3.2） |
| `moderation.sla.p0/p1/p2/p3-minutes` | `30/120/240/720` | 各风险等级处置截止时限（分钟），写入 `review_task.deadline` |
| `moderation.scheduler.enabled` | `true` | 是否启用定时生命周期巡检 |
| `moderation.scheduler.lifecycle-interval-ms` | `300000` | 巡检间隔（5 分钟） |
| `moderation.outbox.relay-interval-ms` | `15000` | outbox 中继扫描间隔（15 秒）；联调可调小到 1000 |
| `moderation.outbox.webhook-url` | 空 | 主系统接收审核事件的地址；非空时 `OutboxRelay` 把事件 POST 过去（2xx 置 SENT，失败保留 PENDING 重试）；留空则打印日志模拟投递 |
| `moderation.outbox.webhook-token` | 空 | 非空时 webhook 请求携带 `X-Webhook-Token` 头 |
| `moderation.cors.allowed-origin-patterns` | 空列表 | 允许跨域的前端来源（如 `http://localhost:5173`）；空 = 不开启跨域 |
| `moderation.demo-hint` | `true` | 启动时打印演示提示 |
| `moderation.demo-login-enabled` | `true` | 工作台 `GET /auth/accounts` 是否返回种子账号列表供切换身份；接入统一身份认证后置 `false` |

**三套 Profile 与部署方式**（完整步骤、上线检查清单与排错见 `docs/生产部署指南.md`）：

| Profile / 方式 | 启动 | 数据 | 场景 |
|---|---|---|---|
| 默认（H2 内存） | `java -jar target/review-desk.jar` | 重启清空，回种子数据 | 冒烟 / 测试 |
| `file`（H2 文件库） | `java -jar target/review-desk.jar --spring.profiles.active=file` | `./data/reviewdesk.mv.db`，**重启不丢** | 只装 JDK 的电脑、答辩演示 |
| `mysql`（MySQL 8） | 先导入 `db/schema.sql`、`db/data.sql`，再用环境变量启动（见下） | MySQL 8，utf8mb4 | 正式部署 |
| Docker Compose | `cp .env.example .env && docker compose up -d --build` | MySQL 8 + 命名卷，一键起服务与库 | 服务器上线 |

```bash
# MySQL 8：先建库建账号并导入 db/schema.sql、db/data.sql，再启动
export SPRING_PROFILES_ACTIVE=mysql MYSQL_HOST=127.0.0.1 MYSQL_PORT=3306 MYSQL_DB=review_desk
export MYSQL_USER=review_desk MYSQL_PASSWORD='你的强密码' MODERATION_INTERNAL_TOKEN='随机长串'
java -jar target/review-desk.jar
```

（`application-mysql.yml` 中 `spring.sql.init.mode: never`，不会自动建表；`MODERATION_INTERNAL_TOKEN`、`MODERATION_DEMO_LOGIN_ENABLED` 等均可用环境变量覆盖。）

**演示 AI 降级**：`java -jar target/review-desk.jar --moderation.ai.simulate-timeout=true`，再推送任意内容，返回 `status=PENDING_MANUAL`、`fallbackReason` 以 `MODEL_TIMEOUT` 开头、无 AI 结果，任务不会丢失。

**接入真实大模型（v1.3.0）**：

```bash
# 示例：DeepSeek；provider=auto 时大模型超时/异常会自动回退词典引擎，审核不中断
java -jar target/review-desk.jar --moderation.ai.provider=auto \
  --moderation.ai.llm.base-url=https://api.deepseek.com/v1 \
  --moderation.ai.llm.api-key=sk-你的密钥 --moderation.ai.llm.model=deepseek-chat \
  --moderation.ai.timeout-ms=2500
```

不配置密钥时保持默认 `provider=lexicon` 即可离线演示；工作台「模型版本」分区会显示当前引擎与配置状态。

---

## 6. 核心业务规则速查

| 规则 | 代码位置 |
|---|---|
| 风险分级：P0/P1 命中 → 自动 `BLOCK`；P3 且置信度 ≥0.90 → 自动 `PASS`；其余 `MANUAL`（转人工） | `domain/model/AiReviewResult.autoVerdict()` |
| 置信度 <0.60 强制转人工；无 AI 结果时任务风险等级保守取 P2 | `AiReviewOrchestrator`、`ReviewTask.grade()` |
| 8 状态机：`PENDING_MANUAL / IN_REVIEW / RESOLVED / APPEALING / FINAL / ESCALATED / EXPIRED_ARCHIVED / ARCHIVED`，非法迁移抛异常 | `ReviewTask.transit()`、`TaskStatus`、`TaskEvent`（INV-1） |
| P0/P1 不可进入人工队列；终态不可回退（仅按批次撤销的回退路径例外） | `ReviewTask` 状态机守卫（INV-2） |
| 动作矩阵：P0 只能 `DELETE/BAN`；P1 `REJECT/DELETE/BAN`；P2 `PASS/REJECT/DELETE`；P3 `PASS/REJECT`；除 `PASS` 外理由 ≥10 字 | `domain/enums/Action.allowedFor(RiskLevel)`、`ReviewRecord.submit()` |
| 先领取（`claim`）才能处置；仅领取人可提交；乐观锁 `expectedVersion` 不一致返回 409 | `ReviewService`、`MybatisTaskRepository.update()` |
| 批量 ≤100 条、需 `confirmed=true`、按批次号可整体撤销；仅提交人且 5 分钟内，任务 `RESOLVED→PENDING_MANUAL`、帖子恢复可见 | `BatchReviewService`、`ReviewRecord.revoke()`、`ReviewTask.reopenAfterRevoke()` |
| 申诉：仅对 `RESOLVED` 且可申诉的处置（7 日窗口）发起；24 小时受理 SLA，超时巡检标记 `overdue`；原审核员回避；终审一次性且改判必填 `lawBasis`；重复提交幂等 | `AppealService`、`AppealOrder.create()` |
| 定时器：`PENDING_MANUAL` 超 4h → `ESCALATED`；`RESOLVED` 超 24h 无申诉 → `EXPIRED_ARCHIVED`；`FINAL` 超 30 日 → `ARCHIVED`；申诉超 24h 未终结 → 审计 `APPEAL_OVERDUE` | `TaskLifecycleService.runOnce()`、`AppealOrder` |
| 审计只追加：`hash = SHA-256(prevHash + content)`，创世哈希 64 个 `0`；`/audit/verify` 全链复算定位断链日志；审计写入与业务同事务 | `AuditService`、`AuditLog`、`Hashes`（INV-4） |

状态与字段的完整语义见 `docs/架构说明.md`。

---

## 7. 测试

```bash
./mvnw.cmd test
# 预期：Tests run: 53, Failures: 0, Errors: 0, Skipped: 0  ->  BUILD SUCCESS
```

| 测试类 | 用例数 | 覆盖 |
|---|---|---|
| `DomainInvariantsTest` | 10 | 纯领域测试：自动判定、置信度、动作矩阵、申诉窗口/回避、升级归档计时、哈希链篡改检测、可见性联动（无需 Spring） |
| `TaskIntakeFlowIntegrationTest` | 7 | 接入全链路：P0 自动拦截并隐藏、P3 自动放行、P2 转人工、低置信度转人工、幂等与版本新建、内部令牌、参数校验 |
| `ManualReviewFlowIntegrationTest` | 5 | 列表/详情/领取/处置全流程、仅领取人可提交与动作矩阵、未领取处置 409、角色与分页边界、过期版本 409 与风险筛选 |
| `BatchAndAppealIntegrationTest` | 5 | 批量二次确认与 5 分钟撤销、批量上限与逐条失败收集、申诉维持原判、改判需法律依据并恢复可见、原审核员回避与需已处置任务 |
| `RuleAuditStatsIntegrationTest` | 4 | 规则增改与生效、模型版本与状态切换、审计查询与篡改检测、统计看板权限 |
| `LifecycleIntegrationTest` | 1 | 回拨数据库时间模拟时钟：超时升级、无申诉归档、终审归档、申诉超期标记 |
| `AiTimeoutFallbackIntegrationTest` | 1 | 模型超时降级转人工且任务不丢失、无 AI 结果 |
| `PlatformWebhookIntegrationTest` | 2 | 与主系统对接：第一轮 503 后事件重试送达且 `eventId` 不变、outbox 置 SENT；配置来源的 CORS 预检 |
| `ConsoleAuthIntegrationTest` | 3 | 内嵌工作台：账号列表 5 名种子审核员与角色标签、`/auth/me` 身份解析与 401、静态页面与脚本 / 样式可访问 |
| `LlmModelGatewayTest` | 6 | 本地 HttpServer 模拟 OpenAI 兼容接口：JSON 解析与提示词内容、超时、非 JSON、置信度越界、HTTP 错误、未配置地址（v1.3.0） |
| `RoutingModelGatewayTest` | 6 | provider 路由：lexicon / llm / auto 成功 / auto 超时回退标记 LEXICON_FALLBACK / 模拟超时传播 / 未知 provider 兜底（v1.3.0） |
| `AiEngineAndDashboardIntegrationTest` | 2 | `/models/engine` 权限与默认词典引擎、引擎标识落库回读、`/stats/dashboard` 聚合与 7 日趋势（v1.3.0） |
| `AiAutoFallbackIntegrationTest` | 1 | auto 模式下大模型不可达：自动回退词典完成初审、任务转人工、结果 engine=LEXICON_FALLBACK 落库（v1.3.0） |

测试用 H2 内存库（每个 Spring 上下文独立库名），不依赖外部 MySQL / Redis / MQ / 外网大模型（LLM 用本地 HttpServer 模拟）。

---

## 8. 与设计文档 / 模型的已知差异（答辩口径）

本工程为了让课程环境**零外部中间件即可运行**，在保持领域规则与接口契约不变的前提下做了以下替代，均留有替换点：

| 设计文档 / ADR | 本工程实现 | 接入真实设施时的改法 |
|---|---|---|
| ADR-02 用 RocketMQ 事务消息异步解耦 | 本地消息表 `event_outbox`（与业务同事务写入 PENDING），`OutboxRelay` 定时扫描：配置 `moderation.outbox.webhook-url` 时把事件 POST 给主系统（2xx 置 SENT，失败保留 PENDING 下轮重试，至少一次投递）；留空则用**结构化日志模拟投递**；topic 已按契约命名：`moderation.decided`、`moderation.appeal.created`、`moderation.appeal.finalized`、`moderation.appeal.overdue` | 把 `OutboxRelay.deliver()` 换成 MQ 生产者发送；发送成功再置 SENT |
| ADR-04 用 Redis ZSet 做优先级队列 | `review_task.priority_score` 数值列（P0=300 / P1=200 / P2=100 / P3=40，升级 +30）加索引排序，分页查询按 `priority_score DESC, created_at ASC` | 用 ZSet 重写 `ReviewTaskMapper.search` 的排序与分页，或双写 |
| ADR-03 调用真实大模型 | 端口 `ModelGateway` 下有两套实现：`LexiconModelGateway`（内置词库标签 + 规则匹配，默认，离线可用）与 `LlmModelGateway`（OpenAI 兼容 `/chat/completions`，要求模型返回 JSON，800ms 强超时）；`RoutingModelGateway` 按 `moderation.ai.provider` 路由，`auto` 模式大模型失败自动回退词典并记 `LEXICON_FALLBACK`；`simulate-timeout` 仍可演示超时降级 | 要换其它厂商只需新增一个 `ModelGateway` 实现并在路由中注册；密钥放环境变量，不落库 |
| 统一认证 / 网关 | `X-User-Id` 请求头 + 种子审核员表；内部接口用 `X-Internal-Token` | 接网关鉴权或 Spring Security，替换 `ActorService` 的身份来源 |
| 多实例部署（REL-02/03） | 单实例可运行；`AuditService.append` 用 `synchronized` 串行取链尾；H2 内存库 | 审计链改为数据库行锁（`SELECT … FOR UPDATE` 链尾行或独立锁表）；数据源切 MySQL；会话与定时任务加分布锁 |
| 建模图里的 `PASSED/BLOCKED` 状态 | 它们是**初审结果态**（`Verdict`），不是 `TaskStatus` 的取值；任务状态机只保留 8 个 `TaskStatus` | 与建模文档口径一致，答辩时按此解释 |
| 提交处置的 HTTP 语义 | 新任务 201、幂等重放 200；重复终审 409；乐观锁冲突 409；未领取就处置 409 | — |

---

## 9. 代码仓库与提交规范

- 远端：华为云 CodeArts Repo `ReviewDesk`（`origin`）、小组 GitHub 仓库（`github`，推送时按指南添加，二者互不影响）。
- 分支：`master`（主）、`dev`（开发）；标签：`v0.1.0` 领域层基线、`v1.0.0` 完整服务、`v1.1.0` 对接增强、`v1.2.0` 内嵌工作台与落地部署、`v1.3.0` AI 双引擎与数据看板。
- 提交信息：`<type>(<scope>): <中文摘要>`，如 `feat(server): 补齐审核台应用层与 REST 接口`。
- 不提交 `target/`、`*.jar`、`*.zip`、`*.log`、`data/`、`.env`（见 `.gitignore`）。
- 持续集成：`.github/workflows/ci.yml` 在 push 到 `master`/`dev` 及向 `master` 提 PR 时自动执行 `mvn -B -ntp test`（53 个用例）与打包，产物 `target/review-desk.jar` 作为 Artifact 保留 7 天。
- 推送到华为云：`docs/CodeArts推送操作指南.md`；推送到小组 GitHub：**双击 `tools/push-to-github.bat`** 粘贴仓库地址即可（详见 `docs/GitHub推送操作指南.md`）。

---

## 10. 作为独立子系统并入校园论坛

本工程按**独立子系统**组织：独立进程、独立端口、独立数据库 schema、独立仓库，只通过契约与主系统通信，**不依赖主系统代码**。

| 方向 | 契约 | 用途 |
|---|---|---|
| 主论坛 → 审核台 | `POST /api/v1/internal/tasks`（`X-Internal-Token`） | 发帖/改帖时送审；响应 `RESOLVED` 自动放行或拦截，`PENDING_MANUAL` 转人工 |
| 审核台 → 主论坛 | webhook POST 到 `moderation.outbox.webhook-url`（`X-Webhook-Token`） | 回写审核结论：`moderation.decided`、`moderation.appeal.created`、`moderation.appeal.finalized`、`moderation.appeal.overdue`，按 `eventId` 幂等 |
| 管理端 → 审核台 | `/review/**`、`/appeals/**`、`/rules/**`、`/models/**`、`/audit/**`、`/stats/**`（`X-User-Id`） | 审核工作台；跨域配 `moderation.cors.allowed-origin-patterns` 或经网关代理 |

- **合并三条路径**：A. 独立部署、HTTP 对接（推荐，适合主论坛是 Node 等异构技术栈）；B. 整包并入同一个 Spring Boot 主工程；C. 主系统管理端调用本服务接口。
- **对接细节**：送审字段与响应处理、事件 payload 字段与主系统状态更新、数据库表清单与重名提醒、联调步骤和排错表，全部在 **`docs/系统集成对接指南.md`**。
- **已验证**：`PlatformWebhookIntegrationTest` 验证 webhook 首投 503 后重试送达（`eventId` 不变）与 CORS 预检；本机用 `webhook-receiver.py` 实测，P0 自动拦截与 P2 人工驳回分别产生一条 `moderation.decided` 事件并被“主系统”收到。
