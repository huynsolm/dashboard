# PC 보고 프로그램 파일 해시 (sha256)

설치·제거 전에 서버에서 받은 파일이 이 저장소의 파일과 같은지 확인하는 용도입니다. 서버와 GitHub은 서로 다른 곳이라, 한쪽만 바뀌면 해시가 맞지 않습니다.

```powershell
irm https://ai.biny.cloud/agent/install.ps1 -OutFile $env:TEMP\biny-install.ps1; Get-FileHash $env:TEMP\biny-install.ps1
```

`Get-FileHash`가 보여 준 값(대소문자 무시)이 아래 값과 같을 때만 `& $env:TEMP\biny-install.ps1`로 실행하세요. 다르면 실행하지 말고, 배포 직후일 수 있으니 잠시 뒤 다시 확인하세요. 보고 프로그램(`aidash-report.cjs`)은 설치 스크립트가 직접 해시를 확인합니다.

이 파일은 세 파일과 같은 커밋에서 바뀝니다. 테스트(`server/test/agent/scripts.test.ts`)와 이미지 빌드의 스모크 검사가 값이 맞는지 확인합니다.

`5a8892ed954f225a036d56a0b3aa492478c229958ab2811af85557df106ecb61`  aidash-report.cjs

`cb83bd32ba5337b63ed8ce6511d87f8f02f5e18b642b553c1a1e5be531ea22b6`  install.ps1

`09daced687251f52db370d05a7323cb1ca19407dc37bac24de47ef370823dd22`  uninstall.ps1

