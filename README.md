# 校园实时舆情与数字孪生动态圈子系统

以校园社区内容为数据源，把发帖、点赞、评论折算为宿舍区、教学楼 A、图书馆、第三食堂、操场五个区块的热度与情绪信号，映射到可交互的 2.5D 沙盘，并与内容风控、审核台串成"发现—判断—处置—复盘"闭环。

课程项目（软件工程 A），五人分工；本仓库包含可运行原型、需求与设计文档、设计图。

## 技术栈

- 运行时：Node.js ≥ 22.5，使用内置 `node:sqlite`，零第三方依赖，无需 `npm install`
- 后端：`node:http` 原生路由，ESM 模块，不引入 Web 框架
- 计算引擎：C++17 单文件，编译为独立进程，回环 HTTP 7071
- AI 层：Python 3 标准库薄服务，回环 HTTP 7072，BM25 检索 + 可选 LLM，故障自动降级
- 数据层：SQLite 单库，WAL 模式
- 前端：原生 HTML/CSS/JS，哈希路由，纯 SVG 等距沙盘，无框架无构建链
- 部署：2C4G 单机；本期不引入 Redis、消息队列与多实例

逐层选型理由、不引入项、不可擅改的技术约定与目标态演进路径，见 [技术栈定稿](docs/技术栈.md)。

## 目录结构

```
.
├─ campus-circle/        原型代码（Node 服务、C++ 引擎、Python 语义服务、前端）
├─ docs/
│  ├─ 技术栈.md            技术栈定稿：选型、理由、约定与演进路径
│  ├─ requirements/      产品需求文档、需求规格说明书、数据流图与数据字典
│  ├─ diagrams/          导出的设计图（用例图、类图、顺序图、部署图等）
│  └─ prd/               产品需求文档的 HTML 版本与生成脚本
├─ 软件设计/              软件设计说明书与配套图片、CodeArts 模型
├─ dfd_images/           数据流图源图
└─ gen_dfd.cjs           数据流图生成脚本
```

## 运行

要求 Node.js ≥ 22.5、Python 3.8+，以及 MinGW-w64 的 `g++` 或 Visual Studio 的 MSVC 工具链。

```powershell
cd campus-circle
engine\build.cmd      # 仅在 C++ 引擎源码变更后执行
node server.js
```

统一控制台 http://localhost:3000 ，包含信息流、舆情看板、热榜、审核台、数字孪生沙盘、知识库问答六个视图。

服务启动后可执行冒烟测试：

```powershell
node scripts/smoke.mjs
```

## 文档索引

- 产品需求文档：`docs/requirements/校园实时舆情与数字孪生动态圈子系统-产品需求文档-v1.0.docx`
- 需求规格说明书：`docs/requirements/数字孪生模块软件需求规格说明书-v1.0.docx`
- 软件设计说明书：`软件设计/数字孪生模块-软件设计说明书.docx`
- 设计与文档图片：`docs/diagrams/`、`软件设计/图片/`

## 协作约定

`main` 分支受保护：必须提交 Pull Request 并由 1 位组员审批，只允许线性历史，禁止强推与删除分支，管理员同样受约束。

- 分支命名：`feat/xxx`、`fix/xxx`、`docs/xxx`、`refactor/xxx`、`test/xxx`
- 提交信息前缀沿用 `feat` / `fix` / `docs` / `refactor` / `test`
- 合并方式统一为 Squash，合并后源分支自动删除
- 密钥（`llm.key`、`data/secret.key`）、SQLite 数据库文件、含个人信息的实验报告不入库，规则见 `.gitignore`
- 接口契约以 `campus-circle/README.md` 为准，改动接口需同步更新该文档

日常流程：

```powershell
git switch main
git pull
git switch -c feat/xxx

# 改动后
git add -A
git commit -m "feat: 说明这次改了什么"
git push -u origin feat/xxx
gh pr create --fill --base main
```

审批与合并：

```powershell
gh pr view --web      # 网页里查看 diff、审批、Squash 合并
gh pr status          # 命令行查看自己相关 PR 的状态
```

紧急情况需要绕过审批时，先由仓库管理员临时把审批数降为 0 或关闭分支保护，处理完立即恢复，并在 PR 里说明原因。

