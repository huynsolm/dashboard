# BINY AI 보고 프로그램 제거 (Windows PowerShell 5.1 이상)
# 사용: irm https://ai.biny.cloud/agent/uninstall.ps1 | iex
& {
$ErrorActionPreference = 'Stop'
$prevEncoding = [Console]::OutputEncoding
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

# 외부 명령을 실행한다. 오류 출력은 화면에만 보이고 성공 여부는 $LASTEXITCODE로 판단한다(PowerShell 5.1).
function Invoke-Native {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $global:LASTEXITCODE = 1
  try {
    & $args[0] 2>&1 | ForEach-Object { if ($_ -is [System.Management.Automation.ErrorRecord]) { Write-Host $_.ToString() } else { $_ } }
  } finally {
    $ErrorActionPreference = $prev
  }
}

try {
  $dir = Join-Path $env:LOCALAPPDATA 'BinyAI'
  if (-not (Test-Path -LiteralPath $dir)) { Write-Host 'BINY AI 보고 프로그램이 설치되어 있지 않습니다.'; return }
  $report = Join-Path $dir 'aidash-report.cjs'

  # hook을 먼저 지우고 확인한다. 하나라도 남으면 보고 프로그램과 설치 기록을 지우지 않는다
  # (남은 hook이 없는 파일을 부르게 되고, 다시 제거할 단서가 사라지므로).
  if (Test-Path -LiteralPath $report) {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host 'node를 찾지 못해 hook을 지울 수 없습니다. Node.js를 확인한 뒤 다시 실행하세요.'; return }
    Invoke-Native { node $report --uninstall-hooks }
    if ($LASTEXITCODE -ne 0) { Write-Host 'hook을 지우지 못했습니다. 파일은 그대로 두었습니다. 위 안내를 확인하고 다시 실행하세요.'; return }
    Write-Host ''
    Write-Host '제거 확인:'
    Invoke-Native { node $report --verify-uninstall }
    if ($LASTEXITCODE -ne 0) {
      Write-Host ''
      Write-Host 'BINY hook이 아직 남아 있어 보고 프로그램과 설치 기록은 지우지 않았습니다.'
      Write-Host '위에서 항목이 남은 도구의 설정에서 --biny-ai 항목을 지운 뒤 이 제거를 다시 실행하세요.'
      return
    }
  } else {
    # 보고 프로그램이 없는데 설치 기록이 남아 있으면 멈춘다. 기록과 백업은 hook을 지울 단서다(검수 J-04).
    if (Test-Path -LiteralPath (Join-Path $dir 'install-state.json')) {
      Write-Host '보고 프로그램(aidash-report.cjs)이 없어 hook을 지울 수 없습니다. 백신이 격리했거나 지워졌을 수 있습니다.'
      Write-Host '설치 기록과 백업은 그대로 두었습니다. 설치를 다시 실행해 보고 프로그램을 복구하고(도구마다 묻는 질문에는 N),'
      Write-Host '그다음 이 제거를 다시 실행하세요.'
      return
    }
    Write-Host '보고 프로그램 파일과 설치 기록이 없어 hook 제거를 건너뜁니다. 각 도구 설정에 --biny-ai 항목이 남아 있으면 직접 지우세요.'
  }

  $failed = @()
  $targets = @('config.json', 'queue', 'queue-orphaned', 'state', 'aidash-report.cjs', 'install-state.json', 'pending-install.json') | ForEach-Object { Join-Path $dir $_ }
  $targets += @(Get-ChildItem -LiteralPath $dir -Force | Where-Object { $_.Name -like 'flush.lock*' -or $_.Name -like 'config-*.tmp' } | ForEach-Object { $_.FullName })
  foreach ($p in $targets) {
    if (-not (Test-Path -LiteralPath $p)) { continue }
    try { Remove-Item -LiteralPath $p -Recurse -Force } catch { $failed += $p }
  }

  Write-Host ''
  if ($failed.Count -gt 0) {
    Write-Host '다음 파일은 지우지 못했습니다. 세 도구를 모두 닫고 제거를 다시 실행하세요:'
    foreach ($p in $failed) { Write-Host "  $p" }
  } else {
    Write-Host '제거를 마쳤습니다.'
  }
  Write-Host "- 설정 백업은 남겨 두었습니다: $(Join-Path $dir 'backup')"
  Write-Host "- 오류 기록: $(Join-Path $dir 'agent.log')"
  Write-Host '- 대시보드 설정 화면에서 이 기기 토큰을 폐기하세요.'
} finally {
  [Console]::OutputEncoding = $prevEncoding
}
}
