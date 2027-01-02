# BINY AI 검수 실행기 입구. 인자를 그대로 runner.cjs에 넘기고, 그 종료 코드로 끝납니다.
# 예: .\scripts\review\review.ps1 docs/review-request-<이름>.md
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host 'Node 22 이상이 필요합니다'
  exit 5
}
$major = & node -p "process.versions.node.split('.')[0]"
if (-not ($major -match '^[0-9]+$') -or [int]$major -lt 22) {
  Write-Host 'Node 22 이상이 필요합니다'
  exit 5
}

& node "$PSScriptRoot\runner.cjs" @args
exit $LASTEXITCODE
