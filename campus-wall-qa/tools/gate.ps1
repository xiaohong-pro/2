# 质量门禁（G1 编译 / G2 编码规范 / G3 用例 / G4 覆盖矩阵 / G5 制品冒烟）
# 规范：docs/engineering/02-编码规范.md、docs/engineering/04-代码检查与质量门禁.md
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/gate.ps1 -Stage pre-commit
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/gate.ps1 -Stage mr
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/gate.ps1 -Stage release
[CmdletBinding()]
param(
    [ValidateSet('pre-commit', 'mr', 'release')]
    [string]$Stage = 'mr',
    [switch]$NoRecord
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$utf8 = New-Object System.Text.UTF8Encoding($false)
$strictUtf8 = New-Object System.Text.UTF8Encoding($false, $true)
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$recordId = "GATE-$timestamp"

$srcMain = 'src\main\java'
$srcTest = 'src\test\java'
$outMain = 'out\main'
$outTest = 'out\test'
$gateDir = 'out\gate'
$distDir = 'dist'
$recordDir = 'docs\engineering\records'
$matrixFile = 'docs\engineering\gate-matrix.json'

New-Item -ItemType Directory -Force -Path $gateDir | Out-Null

$blocking = New-Object System.Collections.ArrayList
$gateRows = New-Object System.Collections.ArrayList
$styleViolations = New-Object System.Collections.ArrayList
$testRows = New-Object System.Collections.ArrayList
$matrixRows = New-Object System.Collections.ArrayList
$script:coverageDetail = '未执行（pre-commit 阶段不采集行覆盖率，行覆盖率在 mr / release 阶段执行）。'
$script:coverageLow = @()

function Add-GateRow {
    param([string]$Id, [string]$Name, [string]$Metric, [string]$Threshold, [string]$Actual, [string]$Verdict)
    [void]$gateRows.Add([pscustomobject]@{ Id = $Id; Name = $Name; Metric = $Metric; Threshold = $Threshold; Actual = $Actual; Verdict = $Verdict })
    if ($Verdict -ne '通过') { [void]$blocking.Add("$Id $Name：$Actual（阈值 $Threshold）") }
}

function Invoke-CompileGate {
    $ErrorActionPreference = 'Continue'
    $results = @()
    $targets = @(
        @{ Root = $srcMain; Dest = $outMain; Cp = $null; Tag = 'main-srcs.txt' },
        @{ Root = $srcTest; Dest = $outTest; Cp = $outMain; Tag = 'test-srcs.txt' }
    )
    foreach ($t in $targets) {
        $files = @(Get-ChildItem -Path $t.Root -Recurse -Filter *.java | ForEach-Object { $_.FullName })
        if ($files.Count -eq 0) {
            Add-GateRow 'G1' "编译（$($t.Root)）" '源文件数' '> 0' '0' '不通过'
            continue
        }
        if (Test-Path $t.Dest) { Remove-Item -Recurse -Force $t.Dest }
        New-Item -ItemType Directory -Force -Path $t.Dest | Out-Null
        $argFile = Join-Path $gateDir $t.Tag
        [System.IO.File]::WriteAllLines((Join-Path $root $argFile), $files, $utf8)

        $javacArgs = @('-encoding', 'UTF-8', '-Xlint:all', '-Werror', '--release', '17', '-d', $t.Dest)
        if ($t.Cp) { $javacArgs += @('-cp', $t.Cp) }
        $javacArgs += "@$argFile"

        $raw = & javac @javacArgs 2>&1 | Out-String
        $code = $LASTEXITCODE
        $errorCount = ([regex]::Matches($raw, '(?i)(错误|error):')).Count
        $warnCount = ([regex]::Matches($raw, '(?i)(警告|warning):')).Count
        $verdict = '通过'
        if ($code -ne 0 -or $errorCount -gt 0 -or $warnCount -gt 0) { $verdict = '不通过' }
        if ($raw.Trim().Length -gt 0) {
            [System.IO.File]::WriteAllText((Join-Path $root (Join-Path $gateDir ("compile-" + $t.Tag + '.log'))), $raw, $utf8)
        }
        Add-GateRow 'G1' "编译（$($t.Root)）" 'error / warning 数' '0 / 0' "$errorCount / $warnCount" $verdict
        $results += $code
    }
    return $results
}

function Add-StyleViolation {
    param([string]$Rule, [string]$Level, [string]$File, [int]$Line, [string]$Detail)
    [void]$styleViolations.Add([pscustomobject]@{ Rule = $Rule; Level = $Level; File = $File; Line = $Line; Detail = $Detail })
}

function Invoke-StyleGate {
    $files = @(Get-ChildItem -Path $srcMain -Recurse -Filter *.java) + @(Get-ChildItem -Path $srcTest -Recurse -Filter *.java)
    foreach ($f in $files) {
        $rel = $f.FullName.Substring($root.Length + 1)
        $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
        if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
            Add-StyleViolation 'CS-01' 'P0' $rel 1 '文件带 UTF-8 BOM'
            continue
        }
        try {
            $text = $strictUtf8.GetString($bytes)
        } catch {
            Add-StyleViolation 'CS-01' 'P0' $rel 1 '文件不是合法 UTF-8'
            continue
        }
        if ($text.Contains("`r")) { Add-StyleViolation 'CS-02' 'P1' $rel 1 '文件包含 CRLF' }
        if (-not $text.EndsWith("`n")) { Add-StyleViolation 'CS-02' 'P1' $rel $text.Split("`n").Count '文件末尾缺少换行' }

        $lines = $text.Split("`n")
        for ($i = 0; $i -lt $lines.Count; $i++) {
            $line = $lines[$i]
            $no = $i + 1
            if ($line.Contains("`t")) { Add-StyleViolation 'CS-03' 'P1' $rel $no '包含制表符' }
            if ($line.Length -gt 160) { Add-StyleViolation 'CS-04' 'P2' $rel $no ("行宽 " + $line.Length + " > 160") }
            if ($line -match '^\s*import\s+[A-Za-z0-9_\.]+\.\*;') { Add-StyleViolation 'CS-08' 'P1' $rel $no '禁止通配符导入' }
            if ($rel -match '\\(api|application|domain)\\' -and $line -match '^\s*import\s+com\.campuswall\.qa\.infrastructure\.') {
                Add-StyleViolation 'CS-09' 'P1' $rel $no '上层直接依赖 infrastructure 实现（应依赖接口）'
            }
            if ($line -match 'printStackTrace\s*\(') { Add-StyleViolation 'CS-12' 'P1' $rel $no '禁止 printStackTrace' }
            if ($line -match '//\s*TODO(\s*[：:]?\s*)?$' -or $line -match '//\s*TODO\s*[。\.]?$') {
                Add-StyleViolation 'CS-15' 'P3' $rel $no 'TODO 缺少说明'
            }
            if ($line -match '(?i)(password|passwd|secret|apikey|api_key|access_key)\s*=\s*"[^"]+"') {
                Add-StyleViolation 'CS-16' 'P0' $rel $no '疑似硬编码凭据'
            }
        }

        if ($rel -notmatch 'src\\test\\' -and $f.Name -ne 'QaApplication.java' -and $text -match 'System\.(out|err)\.') {
            Add-StyleViolation 'CS-13' 'P1' $rel 0 '业务代码使用 System.out / System.err'
        }

        $base = [System.IO.Path]::GetFileNameWithoutExtension($f.Name)
        $typeMatch = [regex]::Match($text, 'public\s+(?:final\s+|abstract\s+)?(class|interface|enum|record)\s+([A-Za-z0-9_]+)')
        if ($typeMatch.Success -and $typeMatch.Groups[2].Value -ne $base) {
            Add-StyleViolation 'CS-05' 'P0' $rel 0 ("公开类型 " + $typeMatch.Groups[2].Value + " 与文件名不一致")
        }

        $pkgMatch = [regex]::Match($text, '(?m)^package\s+([A-Za-z0-9_\.]+);')
        $relDir = [System.IO.Path]::GetDirectoryName($rel)
        $expectedPkg = $relDir -replace '^src\\main\\java\\', '' -replace '^src\\test\\java\\', ''
        $expectedPkg = $expectedPkg -replace '\\', '.'
        if (-not $pkgMatch.Success) {
            Add-StyleViolation 'CS-07' 'P0' $rel 1 '缺少 package 声明'
        } elseif ($pkgMatch.Groups[1].Value -ne $expectedPkg) {
            Add-StyleViolation 'CS-07' 'P0' $rel 1 ("包名 " + $pkgMatch.Groups[1].Value + " 与路径不一致")
        }

        $staticFinals = [regex]::Matches($text, 'static\s+final\s+[A-Za-z0-9_<>\[\], ]+\s+([A-Za-z0-9_]+)\s*=')
        foreach ($m in $staticFinals) {
            if ($m.Groups[1].Value -notmatch '^[A-Z][A-Z0-9_]*$') {
                Add-StyleViolation 'CS-06' 'P2' $rel 0 ("常量命名应为 UPPER_SNAKE：" + $m.Groups[1].Value)
            }
        }

        $publicTypes = [regex]::Matches($text, '(?m)^public\s+(?:final\s+|abstract\s+)?(class|interface|enum|record)')
        foreach ($m in $publicTypes) {
            $head = $text.Substring(0, $m.Index)
            $tail = $head.Substring([Math]::Max(0, $head.Length - 300))
            if ($tail -notmatch '\*/\s*$') {
                Add-StyleViolation 'CS-11' 'P2' $rel 0 '公开类型缺少 Javadoc'
            }
        }
    }

    $p0 = @($styleViolations | Where-Object { $_.Level -eq 'P0' }).Count
    $p1 = @($styleViolations | Where-Object { $_.Level -eq 'P1' }).Count
    $p2 = @($styleViolations | Where-Object { $_.Level -eq 'P2' }).Count
    $p3 = @($styleViolations | Where-Object { $_.Level -eq 'P3' }).Count
    $verdict = '通过'
    if ($p0 -gt 0 -or $p1 -gt 0) { $verdict = '不通过' }
    Add-GateRow 'G2' '编码规范' 'P0 / P1 违规数' '0 / 0' "$p0 / $p1" $verdict
    $script:styleCounts = [pscustomobject]@{ P0 = $p0; P1 = $p1; P2 = $p2; P3 = $p3 }
}

function Invoke-TestGate {
    $ErrorActionPreference = 'Continue'
    $reportFile = Join-Path $root (Join-Path $gateDir 'test-report.txt')
    if (Test-Path $reportFile) { Remove-Item -Force $reportFile }
    $raw = & java '-Dfile.encoding=UTF-8' -cp "$outMain;$outTest" com.campuswall.qa.AllTests $reportFile 2>&1 | Out-String
    $code = $LASTEXITCODE
    [System.IO.File]::WriteAllText((Join-Path $root (Join-Path $gateDir 'test-console.log')), $raw, $utf8)
    Write-Output $raw.TrimEnd()

    $total = 0
    $passed = 0
    $failed = 0
    if (Test-Path $reportFile) {
        foreach ($line in [System.IO.File]::ReadAllLines($reportFile, $utf8)) {
            if ($line.StartsWith('TC|')) {
                $parts = $line.Split('|')
                $status = $parts[3]
                $total++
                if ($status -eq 'PASS') { $passed++ } else { $failed++ }
                [void]$testRows.Add([pscustomobject]@{
                    Id = $parts[1]; Evidence = $parts[2]; Status = $status; Message = $parts[4]
                })
            }
        }
    }
    $rate = 0
    if ($total -gt 0) { $rate = [math]::Round(($passed * 100.0) / $total, 2) }
    $verdict = '通过'
    if ($code -ne 0 -or $total -eq 0 -or $failed -gt 0) { $verdict = '不通过' }
    Add-GateRow 'G3' '用例执行' '通过率 / 用例数' '100% / ≥ 24' ("$rate% / $total") $verdict
    $script:testTotal = $total
    $script:testPassed = $passed
}

function Invoke-CoverageGate {
    if (-not (Test-Path $matrixFile)) {
        Add-GateRow 'G4' '覆盖矩阵' '必需条目覆盖率' '100%' '矩阵文件缺失' '不通过'
        return
    }
    $matrix = Get-Content $matrixFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $passIds = @($testRows | Where-Object { $_.Status -eq 'PASS' } | ForEach-Object { $_.Id })
    $covered = 0
    $required = 0
    foreach ($item in $matrix.required) {
        $required++
        $hit = $null
        foreach ($caseId in $item.cases) {
            if ($passIds -contains $caseId) { $hit = $caseId; break }
        }
        if ($hit) { $covered++ }
        [void]$matrixRows.Add([pscustomobject]@{
            Id = $item.id; Desc = $item.desc; Case = $hit; Status = '已覆盖'
        })
    }
    $rate = 0
    if ($required -gt 0) { $rate = [math]::Round(($covered * 100.0) / $required, 2) }
    $verdict = '通过'
    if ($rate -lt $matrix.baseline.matrixCoverage) { $verdict = '不通过' }
    if ($script:testTotal -lt $matrix.baseline.minCases) { $verdict = '不通过' }
    if ($script:testPassed -lt $script:testTotal) { $verdict = '不通过' }
    Add-GateRow 'G4' '覆盖矩阵' '必需条目覆盖率' ("$($matrix.baseline.matrixCoverage)%") ("$rate%（$covered/$required）") $verdict
} 

function Ensure-Jacoco {
    $ErrorActionPreference = 'Continue'
    $libDir = Join-Path $root 'tools\lib'
    New-Item -ItemType Directory -Force -Path $libDir | Out-Null
    $items = @(
        @{
            Name = 'org.jacoco.agent-0.8.12-runtime.jar'
            Sha  = '115e8e6e6593ca3a9892dfef695df4d487c706e59e71e64dc0ab95716ee02622'
            Url  = 'https://repo1.maven.org/maven2/org/jacoco/org.jacoco.agent/0.8.12/org.jacoco.agent-0.8.12-runtime.jar'
        },
        @{
            Name = 'org.jacoco.cli-0.8.12-nodeps.jar'
            Sha  = '594c01125b84864a7fc5a9efab19b71b7de36b27346863f6d7cd0cd45400ceb0'
            Url  = 'https://repo1.maven.org/maven2/org/jacoco/org.jacoco.cli/0.8.12/org.jacoco.cli-0.8.12-nodeps.jar'
        }
    )
    foreach ($item in $items) {
        $path = Join-Path $libDir $item.Name
        $ok = $false
        if (Test-Path $path) {
            if ((Get-FileHash -Path $path -Algorithm SHA256).Hash.ToLower() -eq $item.Sha) { $ok = $true }
        }
        if (-not $ok) {
            $ProgressPreference = 'SilentlyContinue'
            try {
                Invoke-WebRequest -Uri $item.Url -OutFile $path -UseBasicParsing -TimeoutSec 120
            } catch {
                Write-Output ("[G6] JaCoCo 下载失败：" + $item.Name + " - " + $_.Exception.Message)
                return $null
            }
            if ((Get-FileHash -Path $path -Algorithm SHA256).Hash.ToLower() -ne $item.Sha) {
                Write-Output ("[G6] JaCoCo 校验和不匹配：" + $item.Name)
                return $null
            }
        }
    }
    return [pscustomobject]@{
        Agent = (Join-Path $libDir 'org.jacoco.agent-0.8.12-runtime.jar')
        Cli   = (Join-Path $libDir 'org.jacoco.cli-0.8.12-nodeps.jar')
    }
}

function Invoke-LineCoverageGate {
    $ErrorActionPreference = 'Continue'
    $matrix = Get-Content $matrixFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $threshold = 60
    if ($matrix.baseline.lineCoverage) { $threshold = $matrix.baseline.lineCoverage }

    $tools = Ensure-Jacoco
    if ($null -eq $tools) {
        Add-GateRow 'G6' '行覆盖率（JaCoCo）' '行覆盖率' ("≥ " + $threshold + "%") '工具不可用（下载失败或校验和不符）' '不通过'
        $script:coverageDetail = 'JaCoCo 工具不可用，未生成覆盖率数据。请检查网络后重试，或手动把 agent / cli 放入 tools/lib。'
        return
    }

    $execFile = Join-Path $root (Join-Path $gateDir 'jacoco.exec')
    $csvFile = Join-Path $root (Join-Path $gateDir 'jacoco.csv')
    $xmlFile = Join-Path $root (Join-Path $gateDir 'jacoco.xml')
    $htmlDir = Join-Path $root (Join-Path $gateDir 'jacoco-html')
    $testReport = Join-Path $root (Join-Path $gateDir 'test-report.txt')
    foreach ($p in @($execFile, $csvFile, $xmlFile)) { if (Test-Path $p) { Remove-Item -Force $p } }

    $agentArg = '-javaagent:' + $tools.Agent + '=destfile=' + $execFile + ',append=false'
    $runRaw = & java $agentArg '-Dfile.encoding=UTF-8' -cp "$outMain;$outTest" com.campuswall.qa.AllTests $testReport 2>&1 | Out-String
    $runCode = $LASTEXITCODE
    [System.IO.File]::WriteAllText((Join-Path $root (Join-Path $gateDir 'coverage-run.log')), $runRaw, $utf8)
    if ($runCode -ne 0 -or -not (Test-Path $execFile)) {
        Add-GateRow 'G6' '行覆盖率（JaCoCo）' '行覆盖率' ("≥ " + $threshold + "%") '覆盖率数据采集失败（用例进程退出码 ' + $runCode + '）' '不通过'
        $script:coverageDetail = '覆盖率采集失败，详见 out/gate/coverage-run.log。'
        return
    }

    $reportRaw = & java -jar $tools.Cli report $execFile --classfiles $outMain --sourcefiles (Join-Path $root 'src\main\java') --csv $csvFile --xml $xmlFile --html $htmlDir 2>&1 | Out-String
    [System.IO.File]::WriteAllText((Join-Path $root (Join-Path $gateDir 'coverage-report.log')), $reportRaw, $utf8)
    if (-not (Test-Path $csvFile)) {
        Add-GateRow 'G6' '行覆盖率（JaCoCo）' '行覆盖率' ("≥ " + $threshold + "%") '报告生成失败' '不通过'
        $script:coverageDetail = 'JaCoCo 报告生成失败，详见 out/gate/coverage-report.log。'
        return
    }

    $rows = @(Import-Csv $csvFile)
    $lineMissed = [int](($rows | Measure-Object -Property LINE_MISSED -Sum).Sum)
    $lineCovered = [int](($rows | Measure-Object -Property LINE_COVERED -Sum).Sum)
    $branchMissed = [int](($rows | Measure-Object -Property BRANCH_MISSED -Sum).Sum)
    $branchCovered = [int](($rows | Measure-Object -Property BRANCH_COVERED -Sum).Sum)
    $lineTotal = $lineMissed + $lineCovered
    $branchTotal = $branchMissed + $branchCovered
    $lineRate = 0
    if ($lineTotal -gt 0) { $lineRate = [math]::Round(($lineCovered * 100.0) / $lineTotal, 2) }
    $branchRate = 0
    if ($branchTotal -gt 0) { $branchRate = [math]::Round(($branchCovered * 100.0) / $branchTotal, 2) }

    $verdict = '通过'
    if ($lineRate -lt $threshold) { $verdict = '不通过' }
    Add-GateRow 'G6' '行覆盖率（JaCoCo）' '行覆盖率 / 分支覆盖率' ("≥ " + $threshold + "%") ("行 $lineRate%（$lineCovered/$lineTotal），分支 $branchRate%（$branchCovered/$branchTotal）") $verdict
    $script:coverageDetail = "扫描类 $($rows.Count) 个；行覆盖 $lineCovered / $lineTotal（$lineRate%），分支覆盖 $branchCovered / $branchTotal（$branchRate%）。工具 JaCoCo 0.8.12（agent / cli 校验和一致）；报告：out/gate/jacoco.csv、jacoco.xml、jacoco-html/index.html。"

    $lowRows = @($rows | Where-Object {
            ([int]$_.LINE_COVERED + [int]$_.LINE_MISSED) -gt 0 -and
            ([int]$_.LINE_COVERED * 100.0 / ([int]$_.LINE_COVERED + [int]$_.LINE_MISSED)) -lt $threshold
        } | Sort-Object { [int]$_.LINE_COVERED } | Select-Object -First 8)
    $script:coverageLow = @()
    foreach ($r in $lowRows) {
        $t = [int]$r.LINE_COVERED + [int]$r.LINE_MISSED
        $script:coverageLow += ("| " + $r.CLASS + " | " + $r.LINE_COVERED + " / " + $t + " | " + [math]::Round(([int]$r.LINE_COVERED * 100.0) / $t, 2) + "% |")
    }
}

function Invoke-ArtifactGate {
    $ErrorActionPreference = 'Continue'
    $jar = @(Get-ChildItem -Path $distDir -Filter *.jar -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
    if ($jar.Count -eq 0) {
        Add-GateRow 'G5' '制品与冒烟' 'jar 存在 / 冒烟通过' '均满足' '未找到 dist/*.jar' '不通过'
        return
    }
    $artifact = $jar[0]
    $sha = (Get-FileHash -Path $artifact.FullName -Algorithm SHA256).Hash.ToLower()
    $infoFile = Join-Path $distDir 'build-info.json'
    $hashMatch = '清单缺失'
    if (Test-Path $infoFile) {
        $info = Get-Content $infoFile -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($info.sha256 -eq $sha) { $hashMatch = '一致' } else { $hashMatch = "不一致（清单 " + $info.sha256 + "）" }
    }
    $raw = & java '-Dfile.encoding=UTF-8' -jar $artifact.FullName 2>&1 | Out-String
    $ok = $LASTEXITCODE -eq 0 -and $raw.Contains('FALLBACK')
    [System.IO.File]::WriteAllText((Join-Path $root (Join-Path $gateDir 'smoke.log')), $raw, $utf8)
    $verdict = '通过'
    if (-not $ok -or $hashMatch -ne '一致') { $verdict = '不通过' }
    Add-GateRow 'G5' '制品与冒烟' 'jar / SHA-256 / 冒烟' '均满足' ("jar=" + $artifact.Name + "；SHA-256 " + $hashMatch + "；冒烟=" + $(if ($ok) { '通过' } else { '失败' })) $verdict
}

function Get-CommitInfo {
    $ErrorActionPreference = 'Continue'
    $hash = 'N/A'
    $branch = 'N/A'
    $subject = 'N/A'
    try {
        $hash = (& git rev-parse --short HEAD 2>$null)
        $branch = (& git rev-parse --abbrev-ref HEAD 2>$null)
        $subject = (& git log -1 --pretty=%s 2>$null)
    } catch {
        $hash = 'N/A'
    }
    return [pscustomobject]@{ Hash = "$hash".Trim(); Branch = "$branch".Trim(); Subject = "$subject".Trim() }
}

# ---------------- 执行 ----------------
$commit = Get-CommitInfo
$ErrorActionPreference = 'Continue'
$javaVersionRaw = & java -version 2>&1 | Out-String
$javaVersionMatch = [regex]::Match($javaVersionRaw, 'version "([^"]+)"')
$javaVersion = 'JDK'
if ($javaVersionMatch.Success) { $javaVersion = 'JDK ' + $javaVersionMatch.Groups[1].Value }
$ErrorActionPreference = 'Stop'

Write-Output "== 质量门禁开始（$recordId，阶段 $Stage）=="
Write-Output ("提交: " + $commit.Hash + " (" + $commit.Branch + ") " + $commit.Subject)

Invoke-CompileGate | Out-Null
Invoke-StyleGate
Invoke-TestGate
Invoke-CoverageGate
if ($Stage -ne 'pre-commit') {
    Invoke-LineCoverageGate
}
if ($Stage -eq 'release') {
    Invoke-ArtifactGate
}

$gateRows | ForEach-Object {
    Write-Output ("[{0}] {1}：{2}（阈值 {3}，实测 {4}）" -f $_.Verdict, $_.Id, $_.Name, $_.Threshold, $_.Actual)
}

$conclusion = '通过'
if ($blocking.Count -gt 0) { $conclusion = '不通过' }
Write-Output ("== 门禁结论：" + $conclusion + " ==")
if ($blocking.Count -gt 0) {
    foreach ($item in $blocking) { Write-Output ("  - " + $item) }
}

# ---------------- 记录 ----------------
$writeRecord = -not $NoRecord
if ($Stage -eq 'pre-commit' -and -not $PSBoundParameters.ContainsKey('NoRecord')) {
    $writeRecord = $false
}
if ($writeRecord) {
    New-Item -ItemType Directory -Force -Path $recordDir | Out-Null
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine("# 质量门禁检查记录 $recordId")
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("| 项 | 内容 |")
    [void]$sb.AppendLine("|---|---|")
    [void]$sb.AppendLine("| 记录编号 | $recordId |")
    [void]$sb.AppendLine("| 阶段 | $Stage |")
    [void]$sb.AppendLine("| 提交 | ``$($commit.Hash)`` $($commit.Subject) |")
    [void]$sb.AppendLine("| 分支 | $($commit.Branch) |")
    [void]$sb.AppendLine("| 执行时间 | $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') |")
    [void]$sb.AppendLine("| 环境 | $javaVersion / $([System.Environment]::OSVersion.VersionString) |")
    [void]$sb.AppendLine("| 结论 | **$conclusion** |")
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("## 1. 门禁项结果")
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("| 编号 | 门禁项 | 指标 | 阈值 | 实测 | 结论 |")
    [void]$sb.AppendLine("|---|---|---|---|---|---|")
    foreach ($row in $gateRows) {
        [void]$sb.AppendLine("| $($row.Id) | $($row.Name) | $($row.Metric) | $($row.Threshold) | $($row.Actual) | $($row.Verdict) |")
    }
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("## 2. 编码规范明细")
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("P0 = $($script:styleCounts.P0) 条，P1 = $($script:styleCounts.P1) 条，P2 = $($script:styleCounts.P2) 条，P3 = $($script:styleCounts.P3) 条。")
    [void]$sb.AppendLine("")
    if ($styleViolations.Count -gt 0) {
        [void]$sb.AppendLine("| 规则 | 级别 | 文件 | 行 | 说明 |")
        [void]$sb.AppendLine("|---|---|---|---|---|")
        foreach ($v in $styleViolations) {
            [void]$sb.AppendLine("| $($v.Rule) | $($v.Level) | $($v.File) | $($v.Line) | $($v.Detail) |")
        }
    } else {
        [void]$sb.AppendLine("无违规。")
    }
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("## 3. 用例执行明细")
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("| 用例 | 覆盖条目 | 结果 | 说明 |")
    [void]$sb.AppendLine("|---|---|---|---|")
    foreach ($t in $testRows) {
        [void]$sb.AppendLine("| $($t.Id) | $($t.Evidence) | $($t.Status) | $($t.Message) |")
    }
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("## 4. 覆盖矩阵（G4）")
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("| 必需条目 | 说明 | 命中用例 | 状态 |")
    [void]$sb.AppendLine("|---|---|---|---|")
    foreach ($m in $matrixRows) {
        $hit = $m.Case
        if (-not $hit) { $hit = '未命中' }
        [void]$sb.AppendLine("| $($m.Id) | $($m.Desc) | $hit | $($m.Status) |")
    }
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("## 5. 行覆盖率（G6）")
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine($script:coverageDetail)
    if ($script:coverageLow.Count -gt 0) {
        [void]$sb.AppendLine("")
        [void]$sb.AppendLine("行覆盖率低于阈值的类（供后续补测）：")
        [void]$sb.AppendLine("")
        [void]$sb.AppendLine("| 类 | 覆盖 / 可执行行 | 行覆盖率 |")
        [void]$sb.AppendLine("|---|---|---|")
        foreach ($line in $script:coverageLow) { [void]$sb.AppendLine($line) }
    }
    [void]$sb.AppendLine("")
    [void]$sb.AppendLine("## 6. 结论")
    [void]$sb.AppendLine("")
    if ($conclusion -eq '通过') {
        [void]$sb.AppendLine("全部门禁项达标，允许提交 / 合并。")
    } else {
        [void]$sb.AppendLine("存在不达标项，已阻止提交 / 合并：")
        foreach ($item in $blocking) { [void]$sb.AppendLine("- $item") }
    }
    $recordPath = Join-Path $recordDir "gate-$timestamp.md"
    [System.IO.File]::WriteAllText((Join-Path $root $recordPath), $sb.ToString().Replace("`r`n", "`n"), $utf8)
    Write-Output ("检查记录已写入: " + $recordPath)
}

if ($conclusion -ne '通过') { exit 1 }
exit 0
