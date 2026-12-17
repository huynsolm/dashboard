# BINY AI 보고 프로그램 제거 (Windows PowerShell 5.1 이상)
# 사용: irm https://ai.biny.cloud/agent/uninstall.ps1 | iex
& {
$ErrorActionPreference = 'Stop'
$prevEncoding = [Console]::OutputEncoding
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
  $dir = Join-Path $env:LOCALAPPDATA 'BinyAI'
  if (-not (Test-Path $dir)) { Write-Host 'BINY AI 보고 프로그램이 설치되어 있지 않습니다.'; return }
  $report = Join-Path $dir 'aidash-report.cjs'

  # hook을 먼저 지운다. 실패하면 파일을 지우지 않는다(남은 hook이 없는 파일을 부르게 되므로).
  if (Test-Path $report) {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host 'node를 찾지 못해 hook을 지울 수 없습니다. Node.js를 확인한 뒤 다시 실행하세요.'; return }
    & node $report --uninstall-hooks
    if ($LASTEXITCODE -ne 0) { Write-Host 'hook을 지우지 못했습니다. 파일은 그대로 두었습니다. 다시 실행하세요.'; return }
    Write-Host ''
    Write-Host '제거 확인:'
    & node $report --verify-uninstall
  } else {
    Write-Host '보고 프로그램 파일이 없어 hook 제거를 건너뜁니다. 각 도구 설정에 --biny-ai 항목이 남아 있으면 직접 지우세요.'
  }

  foreach ($name in @('config.json', 'queue', 'queue-orphaned', 'state', 'aidash-report.cjs', 'install-state.json', 'pending-install.json')) {
    $p = Join-Path $dir $name
    if (Test-Path $p) { Remove-Item -Recurse -Force $p }
  }
  Get-ChildItem -Path $dir -Filter 'flush.lock*' -Force | Remove-Item -Force

  Write-Host ''
  Write-Host '제거를 마쳤습니다.'
  Write-Host "- 설정 백업은 남겨 두었습니다: $(Join-Path $dir 'backup')"
  Write-Host "- 오류 기록: $(Join-Path $dir 'agent.log')"
  Write-Host '- 대시보드 설정 화면에서 이 기기 토큰을 폐기하세요.'
} finally {
  [Console]::OutputEncoding = $prevEncoding
}
}
