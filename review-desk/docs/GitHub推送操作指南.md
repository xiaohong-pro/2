# 把审核台 review-desk 推到小组 GitHub 仓库（手把手）

> 目标仓库：`muneshu/campus-public-sentiment`（小组 GitHub 仓库）
> 推送位置：仓库根目录 `review-desk/`（与 `campus-circle`、`campus-wall-qa` 同级）
> 推送分支：`feat/review-desk-subsystem` → 推完后在网页提 Pull Request，等仓库管理员 `@muneshu` 审批合并

审核台是独立子系统（JDK 17 + Spring Boot 3.2.5），**只新增 `review-desk/` 目录，不改组员任何文件**。`main` 受保护，不能直接推，必须走「分支 + PR」。

---

## 0. 为什么需要你本机点一下

WorkBuddy 里连接的 GitHub 账号 `257-chain` 授权是**只读**的（尝试建分支时 GitHub 返回 `403 Resource not accessible by integration`），我无法代你写入仓库。所以需要你在自己电脑上执行一次推送，用本机登录的 GitHub 账号完成写入。下面的脚本会帮你做完所有 git 操作，你只需要**双击 + 在弹出的窗口登录一次**。

---

## 1. 一键脚本（推荐）

1. 打开文件夹 `output\review-desk\tools\`；
2. 双击 **`push-to-group-repo.bat`**（会弹出一个黑色窗口）；
3. 脚本自动执行：导出本地工程已跟踪文件（162 个文件，含 7 张截图）→ 克隆小组仓库到临时目录 → 新建分支 `feat/review-desk-subsystem` → 把工程放进 `review-desk/` → 提交（作者：陈立淞）→ 推送；
4. 推送时如果弹出 **GitHub 登录/授权窗口**：登录 **257-chain** 账号并点授权（Windows 凭据管理器只会弹这一次，以后不用再登）；
5. 推送成功后脚本会自动打开浏览器到 **创建 Pull Request** 页面（标题和正文已预填），点绿色 **`Create pull request`** 按钮即可；
6. 把 PR 链接发给仓库管理员 `@muneshu` 审批，审批通过后他会点 **Squash and merge**，合并后源分支自动删除。

> 脚本已改为：无论成功失败，窗口都不会闪退；每一步执行记录会写入 `%TEMP%\review-desk-push-log.txt`（窗口末尾也会显示该路径）。若停在 `[4/5] 推送失败`，把窗口里的红色提示或这个日志发我即可。
>
> 如果 `257-chain` 对小组仓库没有直接写权限（推送返回 403），脚本会**自动改走 Fork 流程**：首次会打开 fork 页面，你点绿色 `Create fork` 后重新双击脚本，脚本就会把分支推到你自己的 fork 并打开跨仓库提 PR 页面，仍然由 `@muneshu` 审批。

### 脚本只读预演（不推送，可随时确认安全）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\push-to-group-repo.ps1 -DryRun
```

它会在临时目录克隆、拷贝、提交并打印文件数，**不会 push、不会弹登录**，验证完自动清理临时目录。

### 登录弹窗不可用？用 PAT（Personal Access Token）

> 脚本已内置修复：若本机 `~/.gitconfig` 把 `credential.helper` 设为空值（会屏蔽系统自带的 Git Credential Manager 导致不弹窗），脚本会在**临时仓库内**自动改回 `manager` 并临时把 `git-credential-manager.exe` 所在目录加入本次进程 PATH，不动你的全局配置。重新双击脚本即可看到 GitHub 登录/授权弹窗。若仍无弹窗，按下面方式用 PAT。

1. GitHub 右上角头像 → **Settings** → 左下 **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**；
2. Token name 随意（如 `review-desk-push`）；Expiration 选 7 天即可；
3. Repository access 选 **Only select repositories** → 勾选 `muneshu/campus-public-sentiment`；
4. Permissions → Repository permissions → **Contents: Read and write**（Metadata 自动变 Read）；
5. 点 **Generate token**，复制 `github_pat_` 开头的字符串（只显示一次）；
6. 弹窗提示 `Username` 时填 **257-chain**，提示 `Password` 时**粘贴 PAT**（不是 GitHub 登录密码）；
7. 推完可回该页面 **Revoke** 撤销这个 token。

---

## 2. 手动命令（与脚本等价，5 条）

在 PowerShell 里进入 `output\review-desk`：

```powershell
# ① 导出本工程已跟踪文件（不含 target/、data/、.env）
git archive --format=zip -o "$env:TEMP\review-desk-src.zip" HEAD

# ② 克隆小组仓库到临时目录
git clone https://github.com/muneshu/campus-public-sentiment.git "$env:TEMP\review-desk-gh"

# ③ 进临时目录建分支
cd "$env:TEMP\review-desk-gh"
git checkout -b feat/review-desk-subsystem origin/main

# ④ 解压到 review-desk/ 并提交
Expand-Archive -Path "$env:TEMP\review-desk-src.zip" -DestinationPath "review-desk" -Force
git add -f review-desk
git commit -m "feat(review-desk): 引入内容审核台独立子系统 v1.3.0（Spring Boot 四层服务 + 内嵌审核工作台）"

# ⑤ 推送（首次会弹出 GitHub 登录窗口）
git push -u origin HEAD:refs/heads/feat/review-desk-subsystem
```

推完在浏览器打开：
`https://github.com/muneshu/campus-public-sentiment/compare/main...feat/review-desk-subsystem?expand=1`
填标题、点 `Create pull request`。

---

## 3. 推送后验证（网页上逐项看）

1. 打开分支页面：`https://github.com/muneshu/campus-public-sentiment/tree/feat/review-desk-subsystem/review-desk`
   - 能看到 `README.md`、`pom.xml`、`src/`、`docs/`、`Dockerfile`、`docker-compose.yml`、`scripts/`；
   - `docs/screenshots/` 有 7 张 png，`docs/审核台使用说明.md` 的图片能显示。
2. 打开 **Pull requests** 标签页：有刚创建的 PR，`Files changed` 里**全部是 `review-desk/` 下的新增文件**，没有删改组员文件。
3. 等管理员审阅；审批通过后由管理员点 **Squash and merge**。

---

## 4. 组内协作约定提醒（仓库 README 规定）

- 分支命名：`feat/xxx`（本次为 `feat/review-desk-subsystem`）；
- 提交信息前缀：`feat` / `fix` / `docs` / `refactor` / `test`；
- 合并方式：**Squash**，合并后源分支自动删除；
- 不要推 `target/`、`data/`、`.env`、`.db` 等本地文件（`.gitignore` 已排除，脚本用 `git archive HEAD` 只导出已跟踪文件，天然不会带上）；
- `CODEOWNERS` 未显式列出的新目录默认归仓库管理员 `@muneshu`，所以这个 PR 需要 `@muneshu` 审批。

---

## 5. 备选：推成个人独立仓库（可选）

如果之后想把审核台单独放一个仓库（比如 `257-chain/campus-review-desk`），可继续用旧脚本 `tools\push-to-github.bat`，按提示粘贴新仓库地址即可（会把本地 `master`、`dev` 分支和标签一起推上去）。

---

## 6. 常见报错对照

| 现象 | 原因 | 解决 |
|---|---|---|
| `403 Resource not accessible by integration` | WorkBuddy 里的 GitHub 连接器是只读授权，不能代你写仓库 | 用本机脚本（§1）以你的 GitHub 账号推送 |
| `403 Permission denied` / `not permitted` | 本机登录的 GitHub 账号没有该仓库写权限 | 确认登录的是 `257-chain`；请管理员加协作者（Write） |
| `Authentication failed` 弹窗 | 本机凭据过期 | 打开「Windows 凭据管理器」删掉 `git:https://github.com`，重跑脚本重新登录 |
| `remote: error: GH006: Protected branch` | 直接推了 `main` | 按脚本推 `feat/review-desk-subsystem`，再走 PR |
| 窗口一闪而过 | 旧版脚本未等待按键；新版已修复 | 用 §1 的 PowerShell 命令运行，或直接看 `%TEMP%\review-desk-push-log.txt` |
| `CONNECT tunnel failed, response 502` / `Could not connect to server` | 本机代理不可用或网络访问不到 github.com | 脚本会自动去代理直连重试一次；仍失败时请确认浏览器能打开 https://github.com 或换网络 |
| 停在 `[2/5] 克隆小组仓库失败`（`Could not connect to server` / `Failed to connect ... port 443`） | 本机网络当前连不上 github.com（时好时坏），或代理未开启 | 脚本已自动：浅克隆重试 3 次 → 仍失败则复用上次克隆好的临时仓库（`%TEMP%\review-desk-gh-*`，无需重新下载）→ 推送重试 4 次。若仍失败：开启你的代理/加速器（或在 cmd 里 `set HTTPS_PROXY=http://127.0.0.1:端口` 后运行 bat），或切换手机热点再双击 |
| 停在 `[4/5]` 且提示登录未完成、`could not read Username` / `/dev/tty: No such device` | 全局 `~/.gitconfig` 的 `credential.helper =`（空值）屏蔽了系统 Git Credential Manager，导致不弹登录窗 | 新版脚本已在临时仓库内自动改回 `manager` 并补 PATH；重新双击即可。仍不行时用 §1 PAT 方式 |

### 管理员说“没收到请求/PR”怎么排查

1. 先看 GitHub 仓库 **Branches** 里有没有 `feat/review-desk-subsystem`，**Pull requests** 里有没有对应 PR：
   - 两者都没有 = 分支没推送成功或 PR 页面没点 `Create pull request`，脚本停在 `[4/5]` 或打开的页面没提交；
   - 有分支但没 PR = 已推送成功，但提 PR 页面没点绿色按钮，用页面链接重开并创建即可。
2. 本地看 `%TEMP%\review-desk-push-log.txt` 里 `[4/5]` 之后的原文报错；
3. PR 创建后需要把 PR 链接主动发给 `@muneshu`（GitHub 只有在 PR 存在并请求审阅时才会通知管理员）。
