# 把 ReviewDesk 完整工程推到华为云 CodeArts Repo（手把手）

> 面向不熟悉 Git 的同学：每一步都能直接复制粘贴。**先看 §1 的最短路径**，正常情况 3 条命令结束；出问题再看 §3 的报错对照表。

本目录（`review-desk`）已经是一个初始化好的 Git 仓库：

- 当前分支 `master`，提交历史 5 条（`65442ad` 基线 → 服务代码 → 测试 → 文档 → 换行规范与本指南）
- 另有 `dev` 分支，标签 `v0.1.0`（领域层基线）、`v1.0.0`（完整服务）
- 远端 `origin` 已指向你的 CodeArts Repo：`ReviewDesk`
- 已跟踪 124 个文件（`target/`、`*.jar`、`*.zip`、`*.log` 不入库）

---

## 1. 最短路径：打开终端，进入工程目录，推送

### 1.1 打开终端

- 在文件资源管理器里打开 `D:\workbbudy\subject\2026-12-02-09-21-32\output\review-desk`；
- 在地址栏输入 `cmd` 回车（或在文件夹空白处右键 →「在终端中打开」）。

### 1.2 先自检（可选但推荐，约 1 分钟）

```bat
mvnw.cmd test
```

看到 `Tests run: 38, Failures: 0, Errors: 0, Skipped: 0` 与 `BUILD SUCCESS` 即可。第一次会从阿里云镜像下载依赖，耗时数分钟；如果公司/学校网络拦截，可跳过直接推送（代码仓库不依赖本地跑通）。

### 1.3 推送（复制粘贴，逐行回车）

```bat
git status
git push -u origin master
git push origin dev
git push origin v1.0.0
```

- `git status` 应显示 `nothing to commit, working tree clean`（或只有被忽略的 `target/`）。
- 第一条 `git push` 如果弹出登录框：选「浏览器登录 / 华为云账号」，按提示授权即可；或者用账号密码（见 §2.2）。
- 三条命令都无报错，且最后一行类似 `65442ad..xxxxxxx  master -> master`（`xxxxxxx` 是本地最新提交号），就是推送成功。

如果 `dev` 分支还没跟上最新提交，先执行一次合并（快进）：

```bat
git switch dev
git merge --ff-only master
git push -u origin dev
git switch master
```

### 1.4 在网页上验证

打开 CodeArts Repo 的 `ReviewDesk` 仓库页面：

1. 顶部应显示最新提交信息 `docs(docs): 补充 CodeArts 推送操作指南`；
2. 文件列表应包含：`README.md`、`pom.xml`、`mvnw`、`mvnw.cmd`、`src/`、`docs/`、`scripts/`、`.mvn/`；
3. 「分支」页应有 `master`、`dev`；
4. 「标签」页应有 `v0.1.0`、`v1.0.0`；
5. 点进 `docs/` 应能看到 `架构说明.md`、`需求追溯表.md`、`CodeArts推送操作指南.md`。

> 网页端文件数若显示 124 个左右即为完整工程；只看到 28 个文件说明只推上了旧的领域层基线（提交号 `65442ad`），回到 §1.3 重新推送。

---

## 2. 可能遇到的认证问题

### 2.1 弹出登录窗口

选华为云账号登录（OAuth）最省事；按窗口提示点「授权」即可。若窗口一闪而过或提示 `Authentication failed`，看下一条。

### 2.2 要求输入用户名密码

- 用户名：你的华为云账号名（或 IAM 用户名，不是手机号/邮箱）；
- 密码：**不是** 华为云登录密码，而是 CodeArts 的「HTTPS 密码」：
  华为云控制台右上角头像 →「我的凭证」/「个人设置」→ 找到 CodeArts 相关页面的「HTTPS 密码」→ 设置/重置后复制；
  部分版本在 CodeArts 首页右上角头像 →「个人设置」→「HTTPS 密码」。
- Windows 会把它存进「凭据管理器」（控制面板 → 凭据管理器 → Windows 凭据 → `git:https://codehub.devcloud...`），下次不用再输。密码改了或账号换了：删掉该条凭据再 `git push`。

### 2.3 尚未配置远端（换电脑/新克隆时）

```bat
git remote -v
```

若输出为空，执行：

```bat
git remote add origin https://codehub.devcloud.cn-north-4.huaweicloud.com/9e5750d4d6e6490c86cdf9c6d2706b8f/ReviewDesk.git
```

若地址不对，用 `git remote set-url origin <正确地址>` 更正。

---

## 3. 报错对照表

| 现象 | 原因 | 处理 |
|---|---|---|
| `fatal: not a git repository` | 终端不在 `review-desk` 目录 | `cd /d D:\workbbudy\subject\2026-12-02-09-21-32\output\review-desk` 后重试 |
| `Authentication failed` / `remote: Unauthorized` | 密码错/未用 HTTPS 密码 | 见 §2.2，清理凭据后重试 |
| `[rejected] master -> master (non-fast-forward)` / `fetch first` | 远端有你本地没有的提交（例如网页上直接改过文件） | `git pull --rebase origin master`，解决冲突后再 `git push`；**不要**一上来就 `-f` |
| `error: src refspec v1.0.0 does not match any` | 本地没有该标签 | `git tag -a v1.0.0 -m "内容审核台完整服务 v1.0.0"` 后再推 |
| `LF will be replaced by CRLF` | Windows 换行提示，**不是错误** | 忽略 |
| `HTTP 413` / `File too large` | 误把 `target/` 或 jar 加进了暂存区 | `git reset HEAD target` 或确认 `.gitignore` 生效（`git status --ignored` 应显示 `target/` 被忽略） |
| `Permission denied (publickey)` | 用了 SSH 地址但没配 SSH 公钥 | 改用本仓库的 HTTPS 地址（`git remote -v` 查看），或在 CodeArts 个人设置里添加 SSH 公钥 |

### 3.1 真的需要强制覆盖时（谨慎）

仅在"远端仓库是空的/里面只有你之前推错的旧内容，且确认不需要保留远端历史"时使用：

```bat
git push -f origin master
git push -f origin dev
```

`-f` 会丢弃远端旧提交，多人协作仓库**禁用**。本仓库的远端目前只有基线提交 `65442ad`，正常应快进成功，不需要 `-f`。

---

## 4. 可选：在 CodeArts Build 上配一条流水线（让你在网页上点一下就跑 53 个测试）

1. 进入 CodeArts 首页 →「构建」/ Build →「新建任务」；
2. 任务名称填 `ReviewDesk-CI`；代码源选「CodeArts Repo」→ 仓库 `ReviewDesk` → 分支 `master`；
3. 构建环境（执行机）选内置 Linux/Windows 镜像，工具选 **JDK 17** 与 **Maven 3.9.x**（镜像里没有时用「工具版本」或改为自定义脚本下载，通常内置即可）；
4. 「构建步骤」添加「Maven 构建」（或「Shell 脚本」），执行命令：

   ```bash
   mvn -B clean test
   ```

   想顺带出包，再加一步：

   ```bash
   mvn -B -DskipTests package
   ```

   并把产物路径填 `target/review-desk.jar`（上传到制品仓库，可选）；
5. 保存 → 点「执行」；日志出现 `Tests run: 38, Failures: 0` 与 `BUILD SUCCESS` 即通过。

> 各版本 CodeArts Build 的菜单文案可能略有差异（「任务」/「流水线」、「执行」/「运行」），按相同含义选择即可。使用 Maven Wrapper 亦可：把命令换成 `./mvnw -B clean test`（Linux 执行机）或 `mvnw.cmd -B clean test`（Windows 执行机）。

---

## 5. 日常改代码后的提交流程（给组员的约定）

```bat
git switch dev
git pull origin dev
:: ...改代码、本地 mvnw.cmd test 通过...
git add -A
git commit -m "feat(review): 说明这次改了什么（<type>(<scope>): <中文摘要>）"
git push origin dev
```

功能完成并回归通过后，由仓库管理员在 CodeArts 网页发起 `dev → master` 的合并请求（MR），评审通过再合入 `master`。`master` 只接受 MR 合入，不直接推。

---

## 6. 命令行速查

| 目的 | 命令 |
|---|---|
| 看当前状态 | `git status` |
| 看提交历史（一行一条） | `git log --oneline -10 --decorate` |
| 看分支 | `git branch -vv` |
| 看远端地址 | `git remote -v` |
| 看标签 | `git tag -n` |
| 撤销还没 `git add` 的修改 | `git restore <文件>` |
| 取消暂存 | `git restore --staged <文件>` |
| 改最近一次提交说明（未推送时） | `git commit --amend -m "新说明"` |
