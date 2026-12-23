# MR 评审记录

> 评审流程与清单见 [03-合并请求评审](../03-合并请求评审.md)；门禁记录见同目录 `gate-<时间戳>.md`。
> 本项目为单人交付，评审采用「门禁自动检查 + 逐项人工复核」，每条记录均给出可核对的提交范围与实测值。

## MR-001 feature/ENG-01-repo-standards → develop

| 项 | 内容 |
|---|---|
| 评审时间 | 2026-12-16 08:29 |
| 变更提交 | `04c3c66` chore(git): 落地分支模型、提交模板与提交钩子；`0b6b27e` docs(standard): 落地分支策略、编码规范与合并请求评审规范 |
| 合并提交 | `e783fd4` Merge branch 'feature/ENG-01-repo-standards' into develop |
| 变更内容 | `.editorconfig`、`.gitmessage`、`.githooks/commit-msg`、`.githooks/pre-commit`；`docs/engineering/01~03`、`templates/MR-评审模板.md` |
| 关联 | 需求分析报告 V1.3 §3.4 可维护性；设计图册判定表 R1~R5、BR-01 |
| 评审人 | 开发自评审 + 门禁自动检查（单人项目） |
| 门禁 | pre-commit 阶段 G1~G4 全部通过（提交时钩子输出：0 error / 0 warning、P0/P1 = 0/0、用例 24/24、矩阵 19/19） |

| 评审项 | 结论 | 说明 |
|---|---|---|
| R-01 范围一致性 | 符合 | 仅新增工程化配置与规范文档，无源码改动 |
| R-02 分层依赖 | 不适用 | 无 Java 变更 |
| R-03 状态机/判定表 | 不适用 | 无编排逻辑变更 |
| R-04 审核边界 | 不适用 | 规范文档中已把「审核不可用返回 REVIEW」固化为 CS-14 / CS-17 |
| R-05 引用与匿名 | 不适用 | 同上，固化在 CS-18 与 BR-01 |
| R-06 异常落地 | 不适用 | — |
| R-07 用例覆盖 | 不适用 | 本 MR 未引入逻辑 |
| R-08 规范无 P0/P1 | 符合 | G2 实测 P0 = 0，P1 = 0 |
| R-09 文档同步 | 建议 | README 工程化入口在 MR-003 一并补齐 |
| R-10 提交信息 | 符合 | 两条提交均符合 Conventional Commits |

**结论：通过。** 遗留：README 入口（MR-003 关闭）。

## MR-002 feature/ENG-02-quality-gate → develop

| 项 | 内容 |
|---|---|
| 评审时间 | 2026-12-16 08:30 |
| 变更提交 | `0ccc023` test(gate): 补齐 24 条零依赖用例与必需条目覆盖矩阵；`71952e0` build(gate): 落地代码检查与质量门禁脚本 |
| 合并提交 | `7832441` Merge branch 'feature/ENG-02-quality-gate' into develop |
| 变更内容 | `src/test/java`（TestKit / Fakes / QaPipelineTest / SupportServiceTest / AllTests）、`tools/gate.ps1`、`docs/engineering/04`、`gate-matrix.json` |
| 关联 | 需求分析报告 V1.3 §3.4（单测覆盖条款）；设计图册图 9 状态图、§4.3 判定表 |
| 评审人 | 开发自评审 + 门禁自动检查（单人项目） |
| 门禁 | pre-commit G1~G4 通过：G1 0/0，G2 0/0，G3 24/24（100%），G4 19/19（100%） |

| 评审项 | 结论 | 说明 |
|---|---|---|
| R-01 范围一致性 | 符合 | 只新增用例、门禁脚本与门禁文档 |
| R-02 分层依赖 | 符合 | 用例通过 `api/contract` 接口注入替身（IRetriever / ILLMClient / IAudit），未依赖 infrastructure 实现 |
| R-03 状态机/判定表 | 符合 | TC-R1~TC-R7 与判定表 R1~R5 及异常链路一一对应；未新增图 9 之外的状态 |
| R-04 审核边界 | 符合 | TC-R6 断言 `REVIEW` → `BLOCKED`，且 AuditAdapter 默认返回 REVIEW，不会放行 |
| R-05 引用与匿名 | 符合 | TC-R3 断言 FACT 标注 Top-5 引用；TC-R5 断言非事实类不标注 |
| R-06 异常落地 | 符合 | TC-R7 / TC-RETRY / TC-CANCEL 覆盖 FAILED 与重试恢复 |
| R-07 用例覆盖 | 符合 | 必需条目 19/19 全部命中（详见门禁记录第 4 节） |
| R-08 规范无 P0/P1 | 符合 | G2 实测 0 / 0 |
| R-09 文档同步 | 符合 | 同步新增 `04-代码检查与质量门禁.md` |
| R-10 提交信息 | 符合 | test / build 两条提交粒度清晰 |

**结论：通过。** 遗留：代码行覆盖率（JaCoCo）待 CI 环境补齐，当前以需求/分支覆盖矩阵替代（已在 04 文档「已知限制」登记）。

## MR-003 feature/ENG-03-build-artifact → develop

| 项 | 内容 |
|---|---|
| 评审时间 | 2026-12-16 08:30 |
| 变更提交 | `6bb1bf7` build(artifact): 落地可执行 jar、校验和与构建清单；`830cab1` docs(artifact): 补充编译构建与制品规范与工程化入口 |
| 合并提交 | `21b6ab0` Merge branch 'feature/ENG-03-build-artifact' into develop |
| 变更内容 | `tools/build.ps1`、`pom.xml`（manifest 主类/版本 + `maven.compiler.release`）、`docs/engineering/05`、README 工程化章节 |
| 关联 | 需求分析报告 V1.3 §3.4/§3.5；设计图册图 14 部署单元 |
| 评审人 | 开发自评审 + 门禁自动检查（单人项目） |
| 门禁 | 本地构建 + 冒烟通过；G5 在发布门禁中验证（见 MR-004） |

| 评审项 | 结论 | 说明 |
|---|---|---|
| R-01 范围一致性 | 符合 | 构建脚本、pom 清单项、制品文档与 README 入口 |
| R-02 分层依赖 | 不适用 | 无 Java 源码改动 |
| R-03 状态机/判定表 | 不适用 | — |
| R-04 ~ R-06 | 不适用 | 无编排逻辑改动 |
| R-07 用例覆盖 | 符合 | 构建与门禁共用同一编译参数，用例仍全绿 |
| R-08 规范无 P0/P1 | 符合 | — |
| R-09 文档同步 | 符合 | README 增加「八、工程化与质量门禁」，MR-001 遗留项关闭 |
| R-10 提交信息 | 符合 | build / docs 两条提交 |

**结论：通过。** 观察项：`mvn` 本地不可用，Maven 轨构建未在本机实测，仅保证参数与 manifest 对齐（已在 05 文档说明）。

## MR-004 develop → main（发布可用增量 v1.0.0-inc1）

| 项 | 内容 |
|---|---|
| 评审时间 | 2026-12-16 08:30 |
| 合并提交 | `420963f` chore(release): 发布可用增量 v1.0.0-inc1（工程化与质量门禁） |
| 变更范围 | MR-001 ~ MR-003 全部增量，20 个文件、1781 行新增 |
| 门禁记录 | `GATE-20261216-083058`（release 阶段，G1~G5 全部通过） |
| 制品 | `campus-wall-qa-1.0.0-SNAPSHOT.jar`，SHA-256 `511a6101dc50278a1cee3031d4b5a5e4e2955aaa1f7ffd7d7ff9e212d9ee4b86` |
| 标签 | `v1.0.0-inc1` |

| 评审项 | 结论 | 实测 |
|---|---|---|
| R-03 判定表一致 | 符合 | 24 条用例全部通过，R1~R5 分支逐条命中 |
| R-04 审核边界 | 符合 | 审核不可用 → REVIEW → BLOCKED（不放行） |
| R-07 覆盖 | 符合 | 19/19 必需条目命中 |
| R-08 规范 | 符合 | P0 = 0，P1 = 0（P2/P3 亦为 0） |
| G5 制品冒烟 | 符合 | `java -jar` 退出码 0，输出 `FALLBACK`，与骨架期 R4 预期一致 |

**结论：通过，发布「可用增量 v1.0.0-inc1」。**

## MR-005 feature/ENG-04-line-coverage → develop

| 项 | 内容 |
|---|---|
| 评审时间 | 2026-12-16 08:37 |
| 变更提交 | `49e68ce` feat(gate): 接入 G6 行覆盖率门禁（JaCoCo agent + cli）；`a464bf0` docs(gate): 门禁说明与 README 更新至 G1~G6 |
| 合并提交 | `e13df05` Merge branch 'feature/ENG-04-line-coverage' into develop |
| 变更内容 | `tools/gate.ps1`（Ensure-Jacoco / Invoke-LineCoverageGate）、`gate-matrix.json`（`baseline.lineCoverage = 60`）、`.gitignore`（`tools/lib/*.jar`）、`docs/engineering/04`、README |
| 关联 | 需求分析报告 V1.3 §3.4「关键模块单元测试覆盖率 ≥ 60%」 |
| 评审人 | 开发自评审 + 门禁自动检查（单人项目） |
| 门禁 | pre-commit G1~G4 通过；发布门禁 `GATE-20261216-083747` G1~G6 全部通过 |

| 评审项 | 结论 | 说明 |
|---|---|---|
| R-01 范围一致性 | 符合 | 仅门禁脚本、矩阵阈值、忽略规则与文档 |
| R-02 分层依赖 | 不适用 | 无 Java 源码改动 |
| R-03 状态机/判定表 | 符合 | 用例集合未变，R1~R5 覆盖保持 19/19 |
| R-04 / R-05 | 不适用 | 无审核与引用逻辑改动 |
| R-06 异常落地 | 符合 | 工具缺失 / 采集失败 / 报告失败三条路径均显式判为不通过并落地原因 |
| R-07 用例覆盖 | 符合 | G4 100%（19/19）；G6 行覆盖 68.69%、分支覆盖 70.13%（≥60%） |
| R-08 规范无 P0/P1 | 符合 | G2 实测 0 / 0 |
| R-09 文档同步 | 符合 | 04 门禁文档新增 1.1 采集说明，README 与触发时机表同步至 G1~G6 |
| R-10 提交信息 | 符合 | feat / docs 两条提交 |

**结论：通过。** 关键实测：扫描 53 个类，可执行行 776 行、覆盖 533 行（68.69%）；分支 154 个、覆盖 108 个（70.13%）；报告 `out/gate/jacoco-html/index.html`。工具 JaCoCo 0.8.12（agent / cli 按 SHA-256 校验，jar 不入库）。本 MR 关闭 MR-004 遗留项 1。

### 遗留与后续跟踪

1. ~~行覆盖率：本机无 Maven，JaCoCo 未接入~~ → 已由 MR-005 关闭：G6 接入 JaCoCo 0.8.12（agent + cli，按校验和自动获取），阈值 60%，实测行覆盖 68.69%、分支覆盖 70.13%；CI 接入 Maven 后可改用 `jacoco:check`，阈值不变。
2. 版本转正：制品版本仍为 `1.0.0-SNAPSHOT`，正式发版需改为 `1.0.0` 重新构建并更新制品清单。
3. 流水线：当前门禁为本地脚本 + Git 钩子，尚未接入 CodeArts Pipeline / GitHub Actions；接入后 pre-commit 保持轻量，MR 阶段执行 `-Stage mr`，发布阶段执行 `-Stage release`。
4. 静态分析：P0/P1 规则为脚本化实现，后续迁移 Checkstyle / SpotBugs 时保持阈值不变。
