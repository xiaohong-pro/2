# 校园墙 AI 智能问答子系统 · 代码骨架（CodeArts 建模导入用）

本工程由《AI智能问答模块_设计图册_DFD_SC_UML.docx》导出，类名、方法名、属性名、编号（P3.1 / F12 / D3 / IPO-2.1.4）与图册保持一致，
便于在华为云 CodeArts「软件建模」中做**代码反向工程**，或作为正向建模的落地骨架。

- 语言 / 构建：Java 17 + Maven（零第三方依赖，保证导入后类模型干净、无框架噪音）
- 规模：59 个 Java 文件，约 2.7k 行；`javac` 编译通过，`main` 可跑通一次完整问答冒烟
- 包根：`com.campuswall.qa`

## 一、导入 CodeArts 软件建模的步骤

1. 上传同级目录下的 `campus-wall-qa.zip`（根目录为 `src/` + `pom.xml`，扁平结构，路径为 POSIX 分隔符，最大层级 8）。
   若平台仍不识别，改用 `campus-wall-qa-src.zip`（只含 `com/campuswall/qa/**` 源码树）。
2. CodeArts 项目 → **软件建模** → 新建模型工程（UML / 4+1 视图均可）。
3. 打开**代码模型 / 从代码导入**入口，上传 zip 或关联代码仓库，语言选择 **Java**，执行解析。
4. 解析完成后会自动生成「包图 + 类图」。把它与图册第 7.4 节**图 12 类图**对照，通常只需人工补齐三处：
   - `LLMClient`、`AuditClient` 的 «interface» 标注；
   - `AnswerTask → LLMClient / AuditClient / PromptBuilder` 的 «use» 虚线依赖；
   - 组合关系的多重度（`User 1—* Session`、`Session 1—* Message`、`Answer 1—* Citation`、`Chunk *—1 VectorIndex`）。
5. 用例图、活动图、状态图、顺序图、通信图、部署图**无法由代码反推**，请在建模工程中按图册第 7 章重建；
   第 4 节的映射表列出了每张图对应的代码落点，照着摆元素即可。

> 不同版本 CodeArts 的菜单名称略有差异，核心是「代码 → 模型」的反向工程入口；若你的版本支持导入 XMI/UML 文件，告诉我可以再补一份 XMI。
>
> **导入按钮灰掉怎么排查**：① zip 内条目必须是正斜杠路径（Windows 自带压缩、多数脚本在 Windows 上会写成反斜杠，扫描器认不出 .java，就会出现「上传成功但导入不可点」）；② 目录层级不要超过对话框提示的 10 层；③ 代码类型选 Java 时，包路径需落在 `src/main/java`（或直接以 `com/...` 为根）；④ 单包不超过 10MB。

## 二、目录与图册元素映射

| 图册元素 | 代码位置 | 说明 |
|---|---|---|
| 0 层 DFD（P0、E1~E5） | `QaApplication`、`infrastructure/*` | 系统边界：外部实体由 `ModelGateway`(E3)、`AuditAdapter`(E4) 承接，E5 校园墙主系统在 TODO 中 |
| 1 层加工 P1 身份与会话管理 | `application/RequestValidator`、`domain/model/Session` | 令牌校验 + 会话加载 / 创建 |
| 1 层加工 P2 问题受理 | `RequestValidator`、`pipeline/ProblemPreprocessor` | 参数校验、限流、敏感词初筛、问题改写 |
| 1 层加工 P3 智能问答处理 | `application/QaService`、`application/AnswerTask` | 编排入口，2 层加工在 `pipeline/` |
| 1 层加工 P4 知识检索与索引 | `application/index/KnowledgeIndexService`、`infrastructure/retrieval/*` | 清洗 → 切分 → 向量化 → 建索引 |
| 1 层加工 P5 回答审核与反馈 | `pipeline/AuditCitationService`、`application/feedback/FeedbackService` | 审核、引用标注、反馈归档 |
| 1 层加工 P6 运营管理 | `application/OpsService`、`application/ops/OpsManageService` | 规则维护、未解决处理、统计 |
| 2 层 P3.1 ~ P3.6 | `pipeline/ProblemPreprocessor`、`HybridRetrieverService`、`PromptAssembler`、`LlmStreamService`、`AuditCitationService` | 一一对应，类注释已标编号 |
| 数据存储 D1 ~ D6 | `domain/repository/*Repository`（D6 见 `OpsManageService` 审计 TODO） | 接口 + `InMemoryRepositories` 本地替身 |
| SC 模块 1 / 2 / 2.1~2.4 / 3 | `RequestValidator` / `RequestDispatcher` / `QaService`+`KnowledgeIndexService`+`FeedbackService`+`OpsManageService` / `ResponseAssembler` | 事务中心 + 4 条支路 |
| HIPO IPO-1 ~ IPO-3 | 各模块类注释 | 编号按 IPO 表逐条对应 |
| 图 12 类图（14 类） | `domain/model/*`、`application/AnswerTask`、`pipeline/PromptAssembler`、`infrastructure/*` | 见第 3 节逐类对照 |
| 图 13 组件图（9 组件） | `QaService`、`OpsService`、`RetrievalService`、`IndexService`、`ModelGateway`、`AuditAdapter` + 4 个接口 | 接口在 `api/contract` |
| 图 14 部署图 | 类到容器的映射见第 5 节 | 部署单元不变，无需改代码 |

## 三、图 12 类图逐类对照

| 类图元素 | Java 类型 | 关系在代码中的体现 |
|---|---|---|
| `User` | `domain/model/User` | `login(): Token` 签发令牌 |
| `Session` | `domain/model/Session` | `messages` 字段承载 `Session 1—* Message`；`ask(): AnswerTask` |
| `Message` «abstract» | `domain/model/Message` | `abstract render()` |
| `Question` / `Answer` | `domain/model/Question`、`Answer` | `extends Message`（继承） |
| `Citation` | `domain/model/Citation` | `Answer.citations` 组合持有 |
| `Feedback` | `domain/model/Feedback` | `Answer *—1 Feedback` 由 `msgId` 关联 |
| `Chunk` | `domain/model/Chunk` | 检索最小单元 |
| `VectorIndex` | `infrastructure/retrieval/VectorIndex` | `upsert()` / `search()` |
| `Retriever` | `api/contract/IRetriever` + `RetrievalService` | 接口 + 实现（依赖倒置） |
| `PromptBuilder` | `pipeline/PromptAssembler` | `templateId` 字段、`build()` 方法 |
| `AnswerTask` | `application/AnswerTask` | `run()` / `cancel()` / `retry()`，`«use»` 落为字段依赖 |
| `LLMClient` «interface» | `api/contract/ILLMClient` | `ModelGateway` 实现 |
| `AuditClient` «interface» | `api/contract/IAudit` | `AuditAdapter` 实现 |

## 四、状态图与判定表的落点

- `domain/model/TaskState`：已创建 / 校验中 / 已拒绝 / 检索中 / 兜底中 / 生成中 / 已失败 / 审核中 / 已拦截 / 输出中 / 已完成，共 11 态，与图 9 一一对应。
- `AnswerTask.run()` 按 4.3 判定表实现 R1~R5：
  - R1 令牌无效 → `REJECTED`；R2 缓存命中 → 直接复用并保留原引用；R3 标准路径；R4 候选不足 → `FALLBACK` 并写未解决表；R5 非事实类意图 → 不标注出处（`AuditCitationService` 内判断）。
  - 条件桩 C3 的阈值 `0.35`、`top_k` 默认 `5`、`0.7/0.3` 权重集中在 `common/QaConstants`。

## 五、部署单元映射（图 14）

| 部署节点 | 代码 |
|---|---|
| 应用服务器（Docker，5 个服务） | `QaService`、`RetrievalService`、`IndexService`、`ModelGateway`、`AuditAdapter` |
| Redis | `application/cache/SemanticCache`（现为本地 Map 替身，替换为 Redis 实现即可） |
| PostgreSQL + pgvector | `domain/repository/*` + `infrastructure/persistence` |
| 对象存储 | 暂未编码，图片 / 附件的切片原文可按需补 `ObjectStorageClient` |
| 大模型 API / 审核 API | `ModelGateway` / `AuditAdapter`（HTTPS 出向） |

## 六、当前状态：骨架 vs TODO

**已落地**：包结构、分层依赖、14 个类图的类与关系、11 个状态、R1~R5 分支、4 个对外接口、9 个组件的骨架方法。

**留待填充**（代码中均以 `TODO` 标注，并注明对应 DFD/HIPO 编号）：
- 各仓储的 PostgreSQL 实现、Redis 缓存实现；
- embedding / pgvector 检索、关键词引擎接入；
- 模型 SSE 调用与 token 计费、审核 API 对接与降级策略（供应商不可用时返回 `REVIEW`，**默认不放行**）；
- Web 层：`QaController` 目前是普通类，接入框架时补 `POST /api/ask`、`GET /api/ask/stream`（SSE）、管理端接口与权限校验；
- 校园墙主系统的索引事件订阅（F17）与引用回写。

## 七、本地校验

```bash
find src -name "*.java" > srcs.txt
javac -encoding UTF-8 -d out @srcs.txt      # 通过，无 warning
java -cp out com.campuswall.qa.QaApplication
# == 冒烟调用完成 ==
# isFallback : true   （检索为空 → R4 兜底分支，符合预期）
# taskState  : FALLBACK
```

## 八、工程化与质量门禁

工程化规范与交付证据统一放在 `docs/engineering/`，要求关联《需求分析报告 V1.3》§3.4 可维护性（编码规范、单测覆盖率）与设计图册判定表 R1~R5。

| 主题 | 规范文档 | 落地物 |
|---|---|---|
| 分支策略与提交规范 | [01-分支策略与提交规范](docs/engineering/01-分支策略与提交规范.md) | `.githooks/commit-msg`、`.githooks/pre-commit`、`.gitmessage`、`.editorconfig` |
| 编码规范 | [02-编码规范](docs/engineering/02-编码规范.md) | `tools/gate.ps1` 的 G2 检查段（CS-01~CS-18） |
| 合并请求评审 | [03-合并请求评审](docs/engineering/03-合并请求评审.md) | `docs/engineering/templates/MR-评审模板.md`、`records/MR评审记录.md` |
| 代码检查与质量门禁 | [04-代码检查与质量门禁](docs/engineering/04-代码检查与质量门禁.md) | `tools/gate.ps1`（G1 编译 / G2 规范 / G3 用例 / G4 覆盖矩阵 / G5 制品冒烟 / G6 JaCoCo 行覆盖率）、`docs/engineering/gate-matrix.json` |
| 编译构建与制品 | [05-编译构建与制品](docs/engineering/05-编译构建与制品.md) | `tools/build.ps1`、`pom.xml`（manifest 对齐） |

用例：`src/test/java` 下 24 条零第三方依赖用例（`AllTests` 驱动），覆盖判定表 R1~R5、状态图异常链路与 P1~P6 加工；门禁 G6 用 JaCoCo 采集行覆盖率（阈值 60%），报告见 `out/gate/jacoco-html/index.html`。

```powershell
git config core.hooksPath .githooks                                              # 启用提交钩子（首次克隆后执行一次）
powershell -NoProfile -ExecutionPolicy Bypass -File tools/gate.ps1 -Stage mr      # 门禁：编译 / 规范 / 用例 / 覆盖矩阵 / JaCoCo 行覆盖率
powershell -NoProfile -ExecutionPolicy Bypass -File tools/build.ps1 -Smoke        # 构建 jar + 校验和 + 冒烟
powershell -NoProfile -ExecutionPolicy Bypass -File tools/gate.ps1 -Stage release # 发布门禁：追加制品冒烟，共 G1~G6
```

记录产出于 `docs/engineering/records/`：`gate-<时间戳>.md`（检查记录）、`MR评审记录.md`、`分支与提交记录.md`、`制品清单.md`。
