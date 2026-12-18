# BINY AI 보고 프로그램 설치 (Windows PowerShell 5.1 이상, 관리자 권한 불필요)
# 사용: irm https://ai.biny.cloud/agent/install.ps1 | iex
# 토큰은 숨김 입력으로만 받습니다. 명령 줄과 PowerShell 기록에 남지 않습니다.
& {
$ReportSha256 = 'c143a8be1f59d5a81f64d792328c8c2743f49d98cf5c8319fbc36899b5ab77dd'
$ErrorActionPreference = 'Stop'
$prevEncoding = [Console]::OutputEncoding
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

# 외부 명령을 실행한다. PowerShell 5.1은 외부 명령의 오류 출력을 Stop 오류로 바꾸므로,
# 오류 출력은 화면에만 보이고 성공 여부는 $LASTEXITCODE로 판단한다.
function Invoke-Native {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $global:LASTEXITCODE = 1 # 명령을 찾지 못하면 실패로 남는다
  try {
    & $args[0] 2>&1 | ForEach-Object { if ($_ -is [System.Management.Automation.ErrorRecord]) { Write-Host $_.ToString() } else { $_ } }
  } finally {
    $ErrorActionPreference = $prev
  }
}

# 현재 사용자, SYSTEM(S-1-5-18), Administrators(S-1-5-32-544) 외의 권한이 없으면 $true.
# 한글 Windows에서는 이름이 다르게 보이므로 SID로 비교한다.
function Test-OnlyMe {
  $allowed = @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18', 'S-1-5-32-544')
  $others = @((Get-Acl -LiteralPath $args[0]).Access | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } | Where-Object { $allowed -notcontains $_ })
  return $others.Count -eq 0
}

$token = $null
$temp = $null
$configTemp = $null
$configOld = $null
$configPath = $null
$configPlaced = $false
$configVerified = $false
try {
  Write-Host 'BINY AI 보고 프로그램을 설치합니다.'

  # 1. Node.js 18 이상과 git 확인. PowerShell과 cmd(도구가 hook을 부르는 방식) 양쪽에서 본다.
  $nodeVersion = $null
  if (Get-Command node -ErrorAction SilentlyContinue) {
    # 출력을 다 받은 뒤 첫 줄을 고른다. 파이프에서 -First로 끊으면 $LASTEXITCODE가 갱신되지 않을 수 있다
    $out = @(Invoke-Native { node -v })
    $nodeVersion = [string]($out | Select-Object -First 1)
    if ($LASTEXITCODE -ne 0) { $nodeVersion = $null }
  }
  if (-not ($nodeVersion -match '^v(\d+)\.') -or [int]$Matches[1] -lt 18) {
    Write-Host 'Node.js 18 이상이 필요합니다. https://nodejs.org 에서 설치한 뒤 다시 실행하세요.'
    return
  }
  $out = @(Invoke-Native { cmd /c node -v })
  $cmdNodeVersion = [string]($out | Select-Object -First 1)
  if ($LASTEXITCODE -ne 0 -or -not ($cmdNodeVersion -match '^v(\d+)\.') -or [int]$Matches[1] -lt 18) {
    Write-Host 'cmd에서 node를 찾지 못했습니다. Node.js를 PATH에 추가한 뒤 다시 실행하세요.'
    return
  }
  $gitOk = $false
  if (Get-Command git -ErrorAction SilentlyContinue) { Invoke-Native { git --version } | Out-Null; $gitOk = ($LASTEXITCODE -eq 0) }
  if (-not $gitOk) {
    Write-Host 'git이 필요합니다. https://git-scm.com 에서 설치한 뒤 다시 실행하세요.'
    return
  }

  # 2. 서버 주소(https:// 만, 예외는 이 PC 안의 localhost)와 기기 토큰(숨김 입력)
  $server = Read-Host '서버 주소 (Enter = https://ai.biny.cloud)'
  if ([string]::IsNullOrWhiteSpace($server)) { $server = 'https://ai.biny.cloud' }
  $server = $server.Trim().TrimEnd('/')
  if (-not ($server -match '^https://[^/\s]+$' -or $server -match '^http://(localhost|127\.0\.0\.1)(:\d+)?$')) {
    Write-Host '서버 주소는 https:// 로 시작해야 합니다.'
    return
  }
  $secure = Read-Host '기기 토큰 (설정 화면에서 기기를 추가하면 한 번 보입니다)' -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  if ([string]::IsNullOrWhiteSpace($token)) { Write-Host '토큰이 비어 있습니다.'; return }
  $token = $token.Trim()

  # 3. 토큰 확인. 리다이렉트는 따라가지 않는다.
  try {
    $ping = Invoke-RestMethod -Uri "$server/api/agent/ping" -Headers @{ Authorization = "Bearer $token" } -MaximumRedirection 0 -UseBasicParsing -TimeoutSec 15
  } catch {
    Write-Host '토큰을 확인하지 못했습니다. 서버 주소와 토큰을 확인하세요. (폐기된 토큰이거나 요청이 너무 많을 수 있습니다)'
    return
  }
  $deviceId = [int]$ping.device.id
  Write-Host "기기 확인: $($ping.device.name)"

  # 4. 보고 프로그램을 받아 이 스크립트에 적힌 해시와 비교
  $temp = Join-Path $env:TEMP ('biny-report-' + [Guid]::NewGuid().ToString('N') + '.cjs')
  try {
    Invoke-WebRequest -Uri "$server/agent/aidash-report.cjs" -OutFile $temp -MaximumRedirection 0 -UseBasicParsing -TimeoutSec 30
  } catch {
    Write-Host '보고 프로그램을 내려받지 못했습니다. 잠시 뒤 다시 실행하세요.'
    return
  }
  $hash = (Get-FileHash -Algorithm SHA256 $temp).Hash.ToLowerInvariant()
  if ($hash -ne $ReportSha256) {
    Write-Host '내려받은 보고 프로그램의 해시가 맞지 않아 설치를 멈춥니다. 배포 중일 수 있으니 잠시 뒤 다시 실행하세요.'
    return
  }

  # 5. 설치 폴더: 링크·정션이면 멈춘다. 상속을 끊고 현재 사용자 SID에만 권한. SID로 확인한 뒤에만 토큰을 쓴다.
  $dir = Join-Path $env:LOCALAPPDATA 'BinyAI'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  if ((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    Write-Host '설치 폴더가 링크(정션)입니다. 토큰을 저장하지 않고 멈춥니다.'
    return
  }
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  Invoke-Native { icacls $dir /inheritance:r /grant:r "*${sid}:(OI)(CI)F" } | Out-Null
  if ($LASTEXITCODE -ne 0) { Write-Host '설치 폴더 권한을 설정하지 못했습니다. 토큰을 저장하지 않고 멈춥니다.'; return }
  if (-not (Test-OnlyMe $dir)) { Write-Host '설치 폴더에 다른 사용자 권한이 남아 있습니다. 토큰을 저장하지 않고 멈춥니다.'; return }

  $report = Join-Path $dir 'aidash-report.cjs'
  Move-Item -Force $temp $report
  $temp = $null
  $configPath = Join-Path $dir 'config.json'
  if (Test-Path -LiteralPath $configPath) {
    try { $old = Get-Content -Raw -Encoding UTF8 -LiteralPath $configPath | ConvertFrom-Json } catch { $old = $null }
    if ($old -and ($old.deviceId -ne $deviceId -or $old.server -ne $server)) {
      Write-Host '이전 설치와 기기나 서버가 다릅니다. 남은 대기열은 다음 전송 때 queue-orphaned 폴더로 옮겨지고 새 기기로는 보내지 않습니다.'
    }
  }
  # 토큰은 새 파일에 쓴다. 그 파일의 권한을 확인한 뒤 이전 config.json(따로 준 권한이 남아 있을 수 있음)을
  # 옆으로 옮겨 두고 새 파일을 놓는다. 새 파일이 자리 잡고 권한 확인까지 끝나야 이전 것을 지운다.
  # 중간에 실패하면 finally에서 이전 것을 되돌린다(검수 J-03).
  $json = [ordered]@{ server = $server; token = $token; deviceId = $deviceId } | ConvertTo-Json -Compress
  $configTemp = Join-Path $dir ('config-' + [Guid]::NewGuid().ToString('N') + '.tmp')
  [IO.File]::WriteAllText($configTemp, $json, (New-Object Text.UTF8Encoding($false)))
  $json = $null
  $token = $null
  if (-not (Test-OnlyMe $configTemp)) { Write-Host '토큰 파일의 권한을 확인하지 못했습니다. 저장하지 않고 멈춥니다.'; return }
  if (Test-Path -LiteralPath $configPath) {
    $configOld = Join-Path $dir ('config-old-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    [IO.File]::Move($configPath, $configOld)
  }
  [IO.File]::Move($configTemp, $configPath)
  $configTemp = $null
  $configPlaced = $true
  # 권한 확인이 끝까지 성공해야 검증된 것으로 본다. 실패하거나 예외가 나면 finally가 새 파일을 지우고 이전 것을 되돌린다(검수 K-02).
  if (-not (Test-OnlyMe $configPath)) {
    Write-Host '토큰 파일에 다른 사용자 권한이 생겼습니다. 이전 설정으로 되돌리고 설치를 멈춥니다.'
    return
  }
  $configVerified = $true
  if ($configOld) { Remove-Item -LiteralPath $configOld -Force; $configOld = $null }

  # 6. 도구별 미리보기를 보여 주고, 도구마다 적용 여부를 묻는다
  $planJson = Invoke-Native { node $report --install-hooks --dry-run --json }
  if ($LASTEXITCODE -ne 0) { Write-Host 'hook 미리보기에 실패했습니다.'; return }
  $plans = @(($planJson -join "`n") | ConvertFrom-Json)
  $chosen = @()
  foreach ($p in $plans) {
    Write-Host ''
    Write-Host "$($p.name) ($($p.path))"
    foreach ($n in $p.notes) { Write-Host "  - $n" }
    if ($p.status -ne 'change') {
      $why = @{ 'skip-missing' = '설치되지 않아 건너뜁니다'; 'skip-invalid' = '설정 파일 형식을 알 수 없어 건드리지 않습니다'; 'unchanged' = '이미 설치되어 있습니다' }[$p.status]
      Write-Host "  $why"
      continue
    }
    Write-Host "  추가·갱신할 항목: $($p.changes -join ', ')"
    $answer = Read-Host "$($p.name)에 적용할까요? (y/N)"
    if ($answer -match '^[yY]') { $chosen += $p.tool }
  }
  if ($chosen.Count -eq 0) {
    Write-Host ''
    Write-Host '적용한 도구가 없습니다. 나중에 이 설치를 다시 실행하면 됩니다.'
    return
  }
  $only = $chosen -join ','
  Invoke-Native { node $report --install-hooks --only $only }
  if ($LASTEXITCODE -ne 0) { Write-Host 'hook을 적용하지 못했습니다. 위 안내대로 설치를 다시 실행하세요.'; return }

  # 7. 마무리 안내
  Write-Host ''
  Write-Host '설치를 마쳤습니다.'
  Write-Host '- 각 도구를 다시 시작해야 hook이 적용됩니다.'
  Write-Host '- Codex는 처음 한 번 /hooks 에서 BINY AI hook을 신뢰하도록 승인해야 합니다.'
  Write-Host '- 확인: 도구에서 작업을 하나 시작한 뒤 대시보드 설정 화면의 "최근 이벤트"를 보세요.'
  Write-Host "- 보내지 못한 이벤트 확인: node `"$report`" --status"
  Write-Host "- 수동 전송: node `"$report`" --flush"
} finally {
  $token = $null
  if ($temp -and (Test-Path -LiteralPath $temp)) { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
  if ($configTemp -and (Test-Path -LiteralPath $configTemp)) { Remove-Item -LiteralPath $configTemp -Force -ErrorAction SilentlyContinue }
  # 새 설정이 검증되지 않았으면 그것을 지우고, 옆에 옮겨 둔 이전 설정을 되돌린다.
  # 되돌리지 못하면 이전 설정 파일은 지우지 않고 위치를 알려 준다.
  if ($configPlaced -and -not $configVerified -and (Test-Path -LiteralPath $configPath)) {
    Remove-Item -LiteralPath $configPath -Force -ErrorAction SilentlyContinue
  }
  if ($configOld -and (Test-Path -LiteralPath $configOld)) {
    if (-not $configVerified) {
      try { [IO.File]::Move($configOld, $configPath) } catch { Write-Host "이전 설정을 되돌리지 못했습니다. 이전 설정 파일: $configOld" }
    } else {
      Remove-Item -LiteralPath $configOld -Force -ErrorAction SilentlyContinue
    }
  }
  [Console]::OutputEncoding = $prevEncoding
}
}
