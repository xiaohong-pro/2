# 编译构建与制品（本地零依赖构建：javac + jar）
# 规范：docs/engineering/05-编译构建与制品.md
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/build.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/build.ps1 -Smoke
[CmdletBinding()]
param(
    [switch]$Smoke
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$utf8 = New-Object System.Text.UTF8Encoding($false)
$srcMain = 'src\main\java'
$outDir = 'out\build'
$distDir = 'dist'
$recordFile = 'docs\engineering\records\制品清单.md'

# 版本号唯一来源：pom.xml
$pom = Get-Content (Join-Path $root 'pom.xml') -Raw -Encoding UTF8
$match = [regex]::Match($pom, '<version>([^<]+)</version>')
if (-not $match.Success) { throw '未在 pom.xml 中解析到版本号' }
$version = $match.Groups[1].Value.Trim()

$jarName = "campus-wall-qa-$version.jar"
$jarPath = Join-Path $distDir $jarName

$mainFiles = @(Get-ChildItem -Path $srcMain -Recurse -Filter *.java)
$testFiles = @(Get-ChildItem -Path 'src\test\java' -Recurse -Filter *.java)

if (Test-Path $outDir) { Remove-Item -Recurse -Force $outDir }
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
New-Item -ItemType Directory -Force -Path $distDir | Out-Null

$argFile = Join-Path $root 'out\build-srcs.txt'
[System.IO.File]::WriteAllLines($argFile, ($mainFiles | ForEach-Object { $_.FullName }), $utf8)

Write-Output "== 编译（--release 17, -Xlint:all -Werror）=="
$ErrorActionPreference = 'Continue'
$compileRaw = & javac -encoding UTF-8 -Xlint:all -Werror --release 17 -d $outDir "@$argFile" 2>&1 | Out-String
$compileCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($compileRaw.Trim().Length -gt 0) { Write-Output $compileRaw.TrimEnd() }
if ($compileCode -ne 0) {
    Write-Output '== 构建失败：编译未通过 =='
    exit 1
}

$manifest = @(
    'Manifest-Version: 1.0',
    'Main-Class: com.campuswall.qa.QaApplication',
    'Implementation-Title: campus-wall-qa',
    "Implementation-Version: $version",
    'Build-Tool: tools/build.ps1'
) -join "`r`n"
$manifestFile = Join-Path $root 'out\MANIFEST.MF'
[System.IO.File]::WriteAllText($manifestFile, $manifest + "`r`n", $utf8)

Write-Output "== 打包（$jarName）=="
if (Test-Path $jarPath) { Remove-Item -Force $jarPath }
& jar --create --file $jarPath --manifest $manifestFile -C $outDir .
if ($LASTEXITCODE -ne 0) {
    Write-Output '== 构建失败：打包未通过 =='
    exit 1
}

$sha = (Get-FileHash -Path $jarPath -Algorithm SHA256).Hash.ToLower()
$size = (Get-Item $jarPath).Length
$shaFile = Join-Path $distDir 'SHA256SUMS.txt'
[System.IO.File]::WriteAllText((Join-Path $root $shaFile), "$sha  $jarName`n", $utf8)

$commit = 'N/A'
$branch = 'N/A'
$ErrorActionPreference = 'Continue'
try {
    $commit = (& git rev-parse --short HEAD 2>$null | Out-String).Trim()
    $branch = (& git rev-parse --abbrev-ref HEAD 2>$null | Out-String).Trim()
} catch {
    $commit = 'N/A'
}
$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($commit)) { $commit = 'N/A' }
if ([string]::IsNullOrWhiteSpace($branch)) { $branch = 'N/A' }

$ErrorActionPreference = 'Continue'
$javaVersionRaw = & java -version 2>&1 | Out-String
$javaVersionMatch = [regex]::Match($javaVersionRaw, 'version "([^"]+)"')
$javaVersion = 'JDK'
if ($javaVersionMatch.Success) { $javaVersion = 'JDK ' + $javaVersionMatch.Groups[1].Value }
$ErrorActionPreference = 'Stop'
$builtAt = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
$classCount = @(Get-ChildItem -Path $outDir -Recurse -Filter *.class).Count

$info = [ordered]@{
    version    = $version
    artifact   = $jarName
    sha256     = $sha
    sizeBytes  = $size
    builtAt    = $builtAt
    commit     = $commit
    branch     = $branch
    java       = $javaVersion
    mainClass  = 'com.campuswall.qa.QaApplication'
    sourceFiles = $mainFiles.Count
    testFiles   = $testFiles.Count
    classFiles  = $classCount
}
$infoPath = Join-Path $distDir 'build-info.json'
[System.IO.File]::WriteAllText((Join-Path $root $infoPath), ($info | ConvertTo-Json -Depth 4), $utf8)

$smokeResult = '未执行'
if ($Smoke) {
    Write-Output '== 冒烟（java -jar）=='
    $ErrorActionPreference = 'Continue'
    $smokeRaw = & java '-Dfile.encoding=UTF-8' -jar $jarPath 2>&1 | Out-String
    $smokeCode = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    [System.IO.File]::WriteAllText((Join-Path $root (Join-Path $distDir 'smoke.log')), $smokeRaw, $utf8)
    Write-Output $smokeRaw.TrimEnd()
    if ($smokeCode -eq 0 -and $smokeRaw.Contains('FALLBACK')) {
        $smokeResult = '通过（R4 兜底链路，符合骨架期预期）'
    } else {
        $smokeResult = "失败（exit=$smokeCode）"
    }
}

$recordDir = Split-Path -Parent $recordFile
New-Item -ItemType Directory -Force -Path $recordDir | Out-Null
$md = New-Object System.Text.StringBuilder
[void]$md.AppendLine('# 制品清单')
[void]$md.AppendLine('')
[void]$md.AppendLine('> 由 `tools/build.ps1` 生成，每次构建覆盖为最新制品；发布记录以本文件 + `dist/SHA256SUMS.txt` 为准。')
[void]$md.AppendLine('')
[void]$md.AppendLine('| 项 | 值 |')
[void]$md.AppendLine('|---|---|')
[void]$md.AppendLine("| 版本 | $version |")
[void]$md.AppendLine("| 制品 | ``$jarName`` |")
[void]$md.AppendLine("| 大小 | $size 字节 |")
[void]$md.AppendLine("| SHA-256 | ``$sha`` |")
[void]$md.AppendLine("| 构建时间 | $builtAt |")
[void]$md.AppendLine("| 提交 | ``$commit``（$branch） |")
[void]$md.AppendLine("| JDK | $javaVersion |")
[void]$md.AppendLine("| 主类 | com.campuswall.qa.QaApplication |")
[void]$md.AppendLine("| 规模 | 源码 $($mainFiles.Count) 个 / 用例 $($testFiles.Count) 个 / 字节码 $classCount 个 |")
[void]$md.AppendLine("| 冒烟 | $smokeResult |")
[void]$md.AppendLine('')
[void]$md.AppendLine('## 复现方式')
[void]$md.AppendLine('')
[void]$md.AppendLine('```powershell')
[void]$md.AppendLine('powershell -NoProfile -ExecutionPolicy Bypass -File tools/build.ps1 -Smoke')
[void]$md.AppendLine('powershell -NoProfile -ExecutionPolicy Bypass -File tools/gate.ps1 -Stage release')
[void]$md.AppendLine('```')
[void]$md.AppendLine('')
[void]$md.AppendLine('## 构建矩阵')
[void]$md.AppendLine('')
[void]$md.AppendLine('| 用途 | 命令 | 制品 |')
[void]$md.AppendLine('|---|---|---|')
[void]$md.AppendLine("| 本地 | ``tools/build.ps1`` | ``dist/$jarName`` |")
[void]$md.AppendLine("| CI / 建模导入 | ``mvn -q clean package`` | ``target/$jarName``（manifest 一致） |")
[void]$md.AppendLine('')
[void]$md.AppendLine('制品不入库（`dist/` 已忽略），通过本清单与 SHA-256 留痕；正式发布归档到发布库。')
[System.IO.File]::WriteAllText((Join-Path $root $recordFile), $md.ToString().Replace("`r`n", "`n"), $utf8)

Write-Output "== 构建完成 =="
Write-Output ("制品    : " + $jarPath)
Write-Output ("SHA-256 : " + $sha)
Write-Output ("构建清单: " + $infoPath)
Write-Output ("制品记录: " + $recordFile)
if ($smokeResult.StartsWith('失败')) { exit 1 }
exit 0
