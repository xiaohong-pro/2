param(
    [string]$RepoUrl = ""
)

# ReviewDesk 完整审核台工程 -> 小组 GitHub 仓库 推送助手
# 用法：双击 tools\push-to-github.bat，或：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\push-to-github.ps1 "https://github.com/组名/仓库名.git"

$ErrorActionPreference = 'Continue'
Set-Location (Split-Path -Parent $PSScriptRoot)

function Pause-End {
    Write-Host ""
    try { Read-Host "按回车键关闭窗口" -ErrorAction SilentlyContinue | Out-Null } catch { }
}

function Show-Fail([string]$Title) {
    Write-Host ""
    Write-Host "[错误] $Title" -ForegroundColor Red
}

Write-Host "============================================================"
Write-Host "  ReviewDesk 完整审核台工程 -> 小组 GitHub 仓库 推送助手"
Write-Host "  工程目录: $(Get-Location)"
Write-Host "============================================================"
Write-Host ""

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Show-Fail "没有找到 git 命令。请先安装 Git for Windows: https://git-scm.com/download/win，装好后重新运行。"
    Pause-End
    exit 1
}

if ([string]::IsNullOrWhiteSpace($RepoUrl)) {
    Write-Host "请先打开小组的 GitHub 仓库页面，点绿色 [Code] 按钮，复制 HTTPS 地址，"
    Write-Host "形如: https://github.com/组名/仓库名.git"
    Write-Host ""
    $RepoUrl = Read-Host "把地址粘贴到这里后按回车"
}

$RepoUrl = ($RepoUrl -replace '"', '').Trim()
if ([string]::IsNullOrWhiteSpace($RepoUrl)) {
    Show-Fail "没有输入仓库地址，已取消。"
    Pause-End
    exit 1
}

if ($RepoUrl -notmatch '^https://github\.com/[^/\s]+/[^/\s]+$' -and $RepoUrl -notmatch '^git@github\.com:[^/\s]+/[^/\s]+$') {
    Write-Host "[提示] 这个地址看起来不像 GitHub 仓库地址（应为 https://github.com/组名/仓库名），仍按你输入的地址继续。" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "目标仓库: $RepoUrl"
Write-Host ""

& git remote get-url github 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    & git remote add github $RepoUrl
} else {
    & git remote set-url github $RepoUrl
}
if ($LASTEXITCODE -ne 0) {
    Show-Fail "写入 git 远端 github 失败，请把上面的报错发我。"
    Pause-End
    exit 1
}

Write-Host "[1/3] 正在检查远端仓库（首次操作会弹出 GitHub 登录/授权窗口，请在弹出的窗口里完成登录）..."
$errLines = @()
$heads = @()
$raw = & git ls-remote --heads github 2>&1
$code = $LASTEXITCODE
foreach ($item in @($raw)) {
    if ($item -is [System.Management.Automation.ErrorRecord]) {
        $msg = $item.Exception.Message
        if ($msg) { $errLines += $msg }
    } elseif ("$item".Trim() -ne '') {
        $heads += "$item"
    }
}
if ($code -ne 0) {
    Show-Fail "无法访问远端仓库。git 报错信息如下:"
    foreach ($line in $errLines) { Write-Host "  $line" }
    Write-Host ""
    Write-Host "常见原因与处理:"
    Write-Host "  1. 地址粘贴错了 -> 重新运行脚本，确认地址形如 https://github.com/组名/仓库名.git"
    Write-Host "  2. 私有仓库没登录或没权限 -> 确认你是该仓库成员，弹窗里用有权限的 GitHub 账号登录"
    Write-Host "  3. 浏览器授权没完成，或 Git 没带 Credential Manager -> 看 docs\GitHub推送操作指南.md 第 4 节，改用 Personal Access Token"
    Write-Host "  4. 网络/代理问题 -> 浏览器能打开 github.com 的前提下，检查系统代理设置"
    Pause-End
    exit 1
}

$web = $RepoUrl
if ($web -match '^git@github\.com:(.+?)(\.git)?$') {
    $web = "https://github.com/" + $Matches[1]
}
$web = ($web -replace '\.git$', '').TrimEnd('/')

$hasHeads = @($heads | Where-Object { $_ -and $_.Trim() -ne '' }).Count -gt 0

function Show-PushFail {
    Show-Fail "推送没有成功，请把上面的错误信息截图发我。常见原因:"
    Write-Host "  - 没有该仓库的写入权限 -> 让小组仓库管理员把你的 GitHub 账号加为 Collaborator（Write 权限）"
    Write-Host "  - review-desk-v1.0.0 分支在远端已存在 -> 到 GitHub 网页删除旧分支后重跑，或把报错发我"
    Write-Host "  - 登录凭据过期 -> 控制面板 - 凭据管理器 - Windows 凭据，删除 git:https://github.com 后重跑"
}

if (-not $hasHeads) {
    Write-Host "      远端是空仓库，直接推送 master、dev 和标签。" -ForegroundColor Green
    Write-Host ""
    Write-Host "[2/3] 推送 master 分支..."
    & git push github master
    if ($LASTEXITCODE -ne 0) { Show-PushFail; Pause-End; exit 1 }

    Write-Host "[3/3] 推送 dev 分支与标签..."
    & git push github dev
    if ($LASTEXITCODE -ne 0) { Show-PushFail; Pause-End; exit 1 }
    & git push github v0.1.0 v1.0.0
    if ($LASTEXITCODE -ne 0) { Show-PushFail; Pause-End; exit 1 }

    Write-Host ""
    Write-Host "============================================================" -ForegroundColor Green
    Write-Host "  推送完成！打开仓库页面刷新即可看到:" -ForegroundColor Green
    Write-Host "  - 默认分支 master（完整工程源码）"
    Write-Host "  - 分支 dev"
    Write-Host "  - 标签 v0.1.0 与 v1.0.0"
    Write-Host "  仓库首页: $web"
    Write-Host "============================================================" -ForegroundColor Green
    Pause-End
    exit 0
}

Write-Host "      远端已有分支，为避免覆盖其他组员的内容，不会强推 master。" -ForegroundColor Yellow
Write-Host "      改为推送新分支 review-desk-v1.0.0 和标签，之后请在网页上发起 Pull Request。"
Write-Host ""

Write-Host "[2/3] 推送分支 review-desk-v1.0.0..."
& git push github "master:refs/heads/review-desk-v1.0.0"
if ($LASTEXITCODE -ne 0) { Show-PushFail; Pause-End; exit 1 }

Write-Host "[3/3] 推送标签..."
& git push github v0.1.0 v1.0.0
if ($LASTEXITCODE -ne 0) { Show-PushFail; Pause-End; exit 1 }

Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  已推送到新分支 review-desk-v1.0.0。" -ForegroundColor Green
Write-Host "  请打开仓库页面，点 [Compare and pull request] -> [Create pull request]，"
Write-Host "  让小组维护人合并；合并后可在网页上删除该分支。"
Write-Host "  仓库首页: $web"
Write-Host "============================================================" -ForegroundColor Green
Pause-End
exit 0
