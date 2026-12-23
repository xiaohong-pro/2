param(
    [switch]$DryRun,
    [switch]$NoPause
)

# ReviewDesk 内容审核台（独立子系统）-> 小组 GitHub 仓库 review-desk/ 子目录，一键提 PR
# 用法：双击 tools\push-to-group-repo.bat，或在 review-desk 目录执行：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/push-to-group-repo.ps1

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$ProjectDir = Split-Path -Parent $PSScriptRoot
$Owner = 'muneshu'
$Repo = 'campus-public-sentiment'
$Branch = 'feat/review-desk-subsystem'
$TargetDir = 'review-desk'
$ForkOwner = '257-chain'
$CloneUrl = "https://github.com/$Owner/$Repo.git"
$ForkUrl = "https://github.com/$ForkOwner/$Repo.git"
$LogFile = Join-Path $env:TEMP 'review-desk-push-log.txt'
$PrTitle = 'feat(review-desk): 引入内容审核台独立子系统 v1.3.0'
$PrBody = @'
## 这个 PR 做了什么

在仓库根新增 `review-desk/` 目录，放入我负责的 **内容审核台** 独立子系统（JDK 17 + Spring Boot 3.2.5 + MyBatis-Plus，四层架构），与 `campus-circle`、`campus-wall-qa` 同级，不改动现有任何文件。

- 业务闭环：送审接入 → AI 初审（可插拔词典 / OpenAI 兼容大模型双引擎，800ms 超时降级转人工）→ 人工复审（乐观锁、批量处置与撤销）→ 申诉复核（7 日窗、24h SLA、原审核员回避）→ 审计哈希链
- 内嵌审核工作台：`/` 六个分区（待审队列 / 申诉复核 / 审计日志 / 规则库 / 模型版本 / 数据看板）+ 送审接入，原生 JS 零依赖
- 存储三形态：H2 内存库（默认）、H2 文件库（`--spring.profiles.active=file`）、MySQL 8（`--spring.profiles.active=mysql`）
- 部署：`Dockerfile`、`docker-compose.yml`、`.env.example`
- 与主系统对接：`POST /api/v1/internal/tasks`（`X-Internal-Token`、按 postId+contentVersion 幂等）+ 4 类 webhook 事件（`moderation.decided` / `appeal.created` / `appeal.finalized` / `appeal.overdue`）

## 本地验证

- `mvn test`：53 个测试全部通过（领域不变式 + 9 组集成测试）
- `scripts/smoke.py`：16 步端到端冒烟，H2 内存 / H2 文件库 / MySQL 8 三种模式均 PASS 16 / FAIL 0
- 使用说明、集成对接指南、生产部署指南、架构与需求追溯表均在 `review-desk/docs/`

## 运行（答辩演示）

```
cd review-desk
mvnw.cmd -q -DskipTests package
java -jar target/review-desk.jar --spring.profiles.active=file --server.port=8080
```

打开 http://localhost:8080/ ，右上角可切换 5 个演示审核员账号。

## 说明

- 仅新增 `review-desk/` 目录，不影响 `campus-circle` 现有运行
- 审核台演进到独立 Spring Boot 服务是为了满足「独立部署 + HTTP 契约对接」；组内 Node 版规则引擎与审核入口（`campus-circle/engine/`、`src/rules.js`、`src/engine.js`、`public/admin.*`）保持不变
- 详细推送与合并步骤见 `review-desk/docs/生产部署指南.md`、`review-desk/docs/系统集成对接指南.md`
'@

function Write-Log([string]$Text, [string]$Color = '') {
    if ($Color) {
        Write-Host $Text -ForegroundColor $Color
    } else {
        Write-Host $Text
    }
    try { Add-Content -Path $LogFile -Value ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $Text) -Encoding UTF8 } catch { }
}

function Pause-End {
    if (-not $NoPause) {
        Write-Host ""
        try { Read-Host "按回车键关闭窗口" -ErrorAction SilentlyContinue | Out-Null } catch { }
    }
}

function Fail([string]$Message) {
    Write-Log ""
    Write-Log "[失败] $Message" 'Red'
    Write-Log "排查日志: $LogFile"
    Pause-End
    exit 1
}

# 安全执行 git：避免 PowerShell 5.1 在 $ErrorActionPreference=Stop 时把 stderr 当成异常中断脚本
function Invoke-Git {
    param([string[]]$GitArgs, [string]$WorkDir = $ProjectDir)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $lines = & git -C $WorkDir @GitArgs 2>&1 | ForEach-Object { "$_" }
        $code = $LASTEXITCODE
    } catch {
        $lines = @("$($_.Exception.Message)")
        $code = 1
    } finally {
        $ErrorActionPreference = $prev
    }
    $clean = @($lines | Where-Object { $null -ne $_ -and "$_".Trim() -ne '' })
    return [pscustomobject]@{ Code = $code; Output = ($clean -join "`n").Trim() }
}

# 去掉进程内代理环境变量后执行 git（部分环境 HTTP_PROXY 失效会导致 502 / 超时）
function Invoke-GitDirect {
    param([string[]]$GitArgs, [string]$WorkDir = $ProjectDir)
    $names = @('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy')
    $saved = @{}
    foreach ($n in $names) {
        $saved[$n] = [Environment]::GetEnvironmentVariable($n, 'Process')
        [Environment]::SetEnvironmentVariable($n, $null, 'Process')
    }
    try {
        $withCfg = @('-c', 'http.proxy=', '-c', 'https.proxy=') + $GitArgs
        return Invoke-Git -GitArgs $withCfg -WorkDir $WorkDir
    } finally {
        foreach ($n in $names) {
            if ($null -ne $saved[$n]) { [Environment]::SetEnvironmentVariable($n, $saved[$n], 'Process') }
        }
    }
}

# 启用系统自带 Git Credential Manager（只作用于本次临时仓库，不改全局配置）
function Enable-Gcm([string]$RepoDir) {
    $gitCmd = Get-Command git -ErrorAction SilentlyContinue
    $gcmDir = $null
    if ($gitCmd) {
        $root = Split-Path -Parent (Split-Path -Parent $gitCmd.Source)
        foreach ($rel in @('mingw64\bin', 'mingw64\libexec\git-core', 'cmd')) {
            $dir = Join-Path $root $rel
            if ((Test-Path (Join-Path $dir 'git-credential-manager.exe')) -or (Test-Path (Join-Path $dir 'git-credential-manager-core.exe'))) {
                $gcmDir = $dir
                break
            }
        }
    }
    if ($gcmDir) {
        Invoke-Git -WorkDir $RepoDir -GitArgs @('config', '--local', '--replace-all', 'credential.helper', 'manager') | Out-Null
        if ($env:PATH -notlike "*$gcmDir*") { $env:PATH = "$env:PATH;$gcmDir" }
        $env:GIT_TERMINAL_PROMPT = '1'
        Write-Log "已启用 GitHub 登录助手: $gcmDir"
    } else {
        Write-Log "未找到 git-credential-manager，沿用系统凭据配置。" 'DarkYellow'
    }
}

try { Remove-Item -Path $LogFile -Force -ErrorAction SilentlyContinue } catch { }

Write-Log "============================================================"
Write-Log "  内容审核台 review-desk -> 小组仓库 $Owner/$Repo"
Write-Log "  目标位置: 仓库根目录 $TargetDir/  分支: $Branch"
Write-Log "============================================================"
Write-Log ""

if (-not (Test-Path (Join-Path $ProjectDir 'pom.xml'))) {
    Fail "没找到 pom.xml，请确认本脚本位于 review-desk\tools\ 目录下，且从工程目录运行。"
}
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Fail "没有找到 git 命令。请先安装 Git for Windows: https://git-scm.com/download/win"
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$work = Join-Path $env:TEMP "review-desk-gh-$stamp"
$zip = Join-Path $env:TEMP "review-desk-src-$stamp.zip"

# 1) 导出本地已跟踪文件（尊重 .gitignore，不带 target/、data/、.env）
Write-Log "[1/5] 导出本地工程已跟踪文件..."
$r = Invoke-Git -GitArgs @('archive', '--format=zip', '-o', $zip, 'HEAD')
if ($r.Code -ne 0) { Fail "导出工程失败: $($r.Output)" }

# 2) 获取可用的仓库工作目录：浅克隆（重试）或复用上次已克隆好的临时目录
$gotRepo = $false
$reused = $false
$lastErr = ''
for ($i = 1; $i -le 3; $i++) {
    $tryDir = Join-Path $env:TEMP "review-desk-gh-$stamp-t$i"
    Write-Log "[2/5] 克隆小组仓库（第 $i/3 次尝试，浅克隆）..."
    $r = Invoke-Git -GitArgs @('clone', '--quiet', '--depth', '1', '--single-branch', '--branch', 'main', $CloneUrl, $tryDir)
    if ($r.Code -ne 0) {
        $lastErr = $r.Output
        Remove-Item -Recurse -Force $tryDir -ErrorAction SilentlyContinue
        Write-Log "  第 $i 次失败: $lastErr" 'DarkYellow'
        if ($i -lt 3) {
            Start-Sleep -Seconds (2 * $i)
        }
        continue
    }
    $work = $tryDir
    $gotRepo = $true
    break
}

if (-not $gotRepo) {
    # 克隆不通时，复用上次已完整克隆的临时仓库，直接进入推送（网络恢复后不必重新下载）
    Write-Log "克隆仓库失败（github.com 网络不通或波动），尝试复用上次已克隆的临时目录..." 'Yellow'
    $candidate = $null
    $dirs = Get-ChildItem -Path $env:TEMP -Directory -Filter 'review-desk-gh-*' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending
    foreach ($d in $dirs) {
        if (Test-Path (Join-Path $d.FullName '.git')) {
            if (Test-Path (Join-Path $d.FullName "$TargetDir\pom.xml")) {
                $candidate = $d
                break
            }
        }
    }
    if ($null -eq $candidate) {
        Fail "无法访问 github.com（已重试 3 次均超时/失败），且本机没有可复用的临时克隆。请检查网络/代理后重试。原始信息: $lastErr"
    }
    Write-Log "复用临时仓库: $($candidate.FullName)" 'Yellow'
    Copy-Item -Path $candidate.FullName -Destination $work -Recurse -Force
    $reused = $true
    $gotRepo = $true
}

# 3) 切到目标分支
if (-not $reused) {
    $r = Invoke-Git -WorkDir $work -GitArgs @('checkout', '-q', '-b', $Branch)
    if ($r.Code -ne 0) { Fail "创建分支失败: $($r.Output)" }
} else {
    Invoke-Git -WorkDir $work -GitArgs @('checkout', '-q', $Branch) | Out-Null
    $curBranch = (Invoke-Git -WorkDir $work -GitArgs @('rev-parse', '--abbrev-ref', 'HEAD')).Output
    if ($curBranch -ne $Branch) { Fail "复用的临时仓库分支不正确（当前 $curBranch）。" }
}

# 4) 把最新导出的工程同步到 review-desk/ 并提交
$dest = Join-Path $work $TargetDir
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
New-Item -ItemType Directory -Path $dest -Force | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $dest)

$userName = (& git -C $ProjectDir config user.name 2>$null)
if ([string]::IsNullOrWhiteSpace($userName)) { $userName = '陈立淞' }
$userMail = '292720095+257-chain@users.noreply.github.com'
Invoke-Git -WorkDir $work -GitArgs @('config', 'user.name', $userName) | Out-Null
Invoke-Git -WorkDir $work -GitArgs @('config', 'user.email', $userMail) | Out-Null
Invoke-Git -WorkDir $work -GitArgs @('add', '-A', $TargetDir) | Out-Null

$staged = Invoke-Git -WorkDir $work -GitArgs @('diff', '--cached', '--name-only')
$changed = @($staged.Output -split "`n" | Where-Object { $_.Trim() -ne '' }).Count
$tracked = (Invoke-Git -WorkDir $work -GitArgs @('ls-files', $TargetDir)).Output
$fileCount = @($tracked -split "`n" | Where-Object { $_.Trim() -ne '' }).Count
$headSubject = (Invoke-Git -WorkDir $work -GitArgs @('log', '-1', '--format=%s')).Output
$isOurCommit = $headSubject -like 'feat(review-desk):*'

if ($changed -gt 0 -or -not $isOurCommit) {
    if ($isOurCommit -and $changed -gt 0) {
        Write-Log "[3/5] 更新既有提交: 变更 $changed 个文件（目标目录共 $fileCount 个文件，作者 $userName）..."
        $r = Invoke-Git -WorkDir $work -GitArgs @('commit', '-q', '--amend', '--no-edit')
    } else {
        Write-Log "[3/5] 生成提交: $fileCount 个文件（作者 $userName）..."
        $r = Invoke-Git -WorkDir $work -GitArgs @('commit', '-q', '-m', 'feat(review-desk): 引入内容审核台独立子系统 v1.3.0（Spring Boot 四层服务 + 内嵌审核工作台）')
    }
    if ($r.Code -ne 0) { Fail "提交失败: $($r.Output)" }
} else {
    Write-Log "[3/5] 工程内容与既有提交一致，复用现有提交（$fileCount 个文件）。"
}

if ($DryRun) {
    Write-Log "[DryRun] 跳过推送。临时目录: $work" 'Yellow'
    Write-Log (Invoke-Git -WorkDir $work -GitArgs @('log', '--oneline', '-1')).Output
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
    Remove-Item -Force $zip -ErrorAction SilentlyContinue
    Pause-End
    exit 0
}

# 5) 启用登录助手并推送（网络波动时自动重试）
Enable-Gcm $work
Write-Log "[4/5] 推送分支到 GitHub（若弹出登录窗口，请登录 $ForkOwner 账号并授权）..."
$push = $null
for ($i = 1; $i -le 4; $i++) {
    if ($i % 2 -eq 1) {
        $push = Invoke-Git -WorkDir $work -GitArgs @('push', '-u', 'origin', "HEAD:refs/heads/$Branch")
    } else {
        $push = Invoke-GitDirect -WorkDir $work -GitArgs @('push', '-u', 'origin', "HEAD:refs/heads/$Branch")
    }
    if ($push.Code -eq 0) { break }
    Write-Log "  第 $i 次推送失败: $($push.Output)" 'DarkYellow'
    # 认证类问题重试无意义，直接跳出
    if ($push.Output -match 'Authentication failed|could not read Username|terminal prompts disabled|Invalid username|401|Support for password authentication') { break }
    if ($i -lt 4) { Start-Sleep -Seconds (3 * $i) }
}

$usedFork = $false
if ($push.Code -ne 0) {
    $msg = $push.Output
    if ($msg -match 'Authentication failed|could not read Username|terminal prompts disabled|Invalid username|401|Support for password authentication|Permission denied \(publickey') {
        Fail "GitHub 登录未完成：若弹出了登录/授权窗口，请用 $ForkOwner 账号登录并点授权；若没有任何弹窗，请把本日志发我（已尝试启用系统自带凭据管理器）。原始信息: $msg"
    }
    if ($msg -match '403|denied|not permitted|not accessible|permission') {
        # 当前账号对上游仓库无写权限：改走 fork 流程
        Write-Log "当前账号对 $Owner/$Repo 没有直接写权限，改用 Fork 流程（推到 $ForkOwner/$Repo 再向上游提 PR）..." 'Yellow'
        $forkCheck = Invoke-Git -WorkDir $work -GitArgs @('ls-remote', '--heads', $ForkUrl, 'main')
        if ($forkCheck.Code -ne 0 -or [string]::IsNullOrWhiteSpace($forkCheck.Output)) {
            try { Start-Process "https://github.com/$Owner/$Repo/fork" } catch { Write-Log "请手动打开: https://github.com/$Owner/$Repo/fork" }
            Fail "你的账号还没有该仓库的 fork。已为你打开 fork 页面：点绿色 [Create fork]，等几秒创建完成后，再重新双击本脚本即可（会自动推到你的 fork 并打开提 PR 页面）。"
        }
        $pushFork = Invoke-Git -WorkDir $work -GitArgs @('push', $ForkUrl, "HEAD:refs/heads/$Branch")
        if ($pushFork.Code -ne 0) {
            $pushFork = Invoke-GitDirect -WorkDir $work -GitArgs @('push', $ForkUrl, "HEAD:refs/heads/$Branch")
        }
        if ($pushFork.Code -ne 0) { Fail "推送到你的 fork 失败: $($pushFork.Output)" }
        $usedFork = $true
    } else {
        Fail "推送失败（已重试 4 次）：$msg。多为网络访问 github.com 不稳定，请稍后重试或切换网络/代理。"
    }
}

# 6) 打开提 PR 页面（标题与正文已预填）
Write-Log "[5/5] 推送成功！正在打开提 PR 页面..." 'Green'
$titleEnc = [uri]::EscapeDataString($PrTitle)
$bodyEnc = [uri]::EscapeDataString($PrBody)
if ($usedFork) {
    $prUrl = "https://github.com/$Owner/$Repo/compare/main...${ForkOwner}:${Branch}?expand=1&title=$titleEnc&body=$bodyEnc"
} else {
    $prUrl = "https://github.com/$Owner/$Repo/compare/main...${Branch}?expand=1&title=$titleEnc&body=$bodyEnc"
}
try { Start-Process $prUrl } catch { Write-Log "请手动复制打开: $prUrl" }

Write-Log ""
Write-Log "完成。接下来在打开的网页里点绿色 [Create pull request] 按钮。" 'Green'
Write-Log "合并需要仓库管理员 @muneshu 审批（main 受保护且 CODEOWNERS 默认归管理员）。" 'Green'
if ($usedFork) {
    Write-Log "PR 页面地址: $prUrl"
} else {
    Write-Log "分支页面: https://github.com/$Owner/$Repo/tree/$Branch/$TargetDir"
}
Write-Log ""

Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
Remove-Item -Force $zip -ErrorAction SilentlyContinue
Pause-End
