# 2단계 구현 검수 요청 (Windows 자동 수집)

## 검수 대상

- 저장소: `huynsolm/dashboard`, 브랜치 `claude/bold-mccarthy-pqbsjw`
- 범위: `99af329`(현재 main) → `8d22001`. 커밋 15개, 계획서의 작업 8개 전부.
- 설계: `docs/superpowers/specs/2026-12-17-stage2-windows-collector-design.md`
- 계획: `docs/superpowers/plans/2026-12-17-stage2-windows-collector.md`
- 이전 검수 대응: `docs/review-response-stage2-plan.md`(1차 S2, 2차 R2)
- 아직 `main` 병합·서버 배포 전입니다.

## 바뀐 것

| 영역 | 파일 |
|---|---|
| PC 보고 프로그램(의존성 없는 Node 단일 파일) | `web/public/agent/aidash-report.cjs` |
| 설치·제거 스크립트(PowerShell 5.1, UTF-8 BOM) | `web/public/agent/install.ps1`, `uninstall.ps1` |
| 파일 해시 | `docs/agent-checksums.md`, `.gitattributes`(`web/public/agent/* -text`) |
| 서버 | `005_event_device.sql`, `server/src/agent/routes.ts`(`GET /api/agent/ping`), `events/ingest.ts`, `events/rateLimit.ts`, `events/routes.ts`, `devices/repo.ts`·`routes.ts`(`GET /api/devices/:id/events`), `tasks/repo.ts`(업무별 기기), `auth/routes.ts`(공개 경로) |
| 화면 | `web/src/pages/Settings.tsx`(설치·제거 안내, 최근 이벤트) |
| CI | `.github/workflows/agent-windows.yml`(신규), `image.yml`(스모크: 컨테이너가 내주는 `/agent/*` 해시 확인) |
| 문서 | `docs/stage2-field-check.md`, `docs/integrations.md`, `docs/stage1-implementation-notes.md` |

## 테스트 결과

- `npm test`: 서버 283개, 웹 115개 통과. `npm run build` 통과, `web/dist/agent/`에 세 파일, 해시가 `docs/agent-checksums.md`와 같음.
- Windows CI(`agent-windows`, `windows-latest`, `33fbf42`): 보고 프로그램 테스트 95개 통과. Windows PowerShell 5.1.26100에서 두 스크립트 구문 오류 0개.
- 실제 PC 설치·hook 동작은 아직 확인 전입니다(`docs/stage2-field-check.md`로 배포 후 사용자가 확인).

## 설계·계획과 다르게 정한 점 (판단 기록)

1. 전송 결과에 `stoppedBy: 'lost'`(전송 중 잠금을 빼앗김)를 더했고, 이때는 후속 전송을 띄우지 않음.
2. `--install-hooks` 적용은 미리보기(`--dry-run`)가 남긴 `pending-install.json`이 있어야 함.
3. 제거는 백업을 읽어 설치 전부터 있던 빈 `hooks`·빈 배열을 남김. 백업이 없으면 빈 묶음을 지우지 않음.
4. `install-state.json`은 `도구|경로`로 기록(`CODEX_HOME`이 바뀌어도 두 경로 모두 제거).
5. 계획의 "오피스 자리의 기기는 B" 확인은 오피스에 기기 표시가 없어 `agent_sessions.device_id`와 업무 상세로 확인.
6. 미리보기에 `--json`을 더함(도구, 이름, 경로, 상태, 추가 항목, 안내만. 설정 내용 없음). 설치 스크립트가 도구마다 물을 때 씀.
7. 두 스크립트는 `& { ... }` 안에서 `return`으로 끝남(`irm | iex`에서 `exit`는 PowerShell 창을 닫음).
8. `config.json`은 `New-Object Text.UTF8Encoding($false)`로 씀(BOM 없음).
9. 제거 스크립트는 hook 제거가 실패하면 파일을 지우지 않음.
10. Windows CI는 `npm ci --ignore-scripts`로 설치(러너에 네이티브 모듈 컴파일 도구가 없고, 보고 프로그램 테스트는 필요 없음).
11. 설정 화면: 설치 명령은 토큰 발급 직후 알림에만, 제거 명령(바로·확인 후)은 기기 목록 아래에 항상 보임.

## 특히 봐 주실 곳

1. **잠금과 전송**(`acquireLock`, `flush`): 60초 넘는 전송, 죽은 프로세스, 비었거나 깨진 잠금 파일, 두 프로세스의 동시 회수. 중복 전송이 없고 남의 잠금을 지우지 않는지.
2. **전송 중에 들어온 마지막 `Stop`**: 다음 hook 없이도 후속 전송으로 도착하는지.
3. **설정 병합·제거**(`mergeInstall`, `mergeUninstall`, `applyInstall`): BOM, 깨진 JSON, 한글·공백 경로, 다시 설치, 미리보기 뒤 파일이 바뀐 경우.
4. **보내는 값**: `title`·`cwd`·로컬 경로·토큰 품은 원격 주소가 서버로 가지 않는지(`buildEvent`, `normalizeRemote`, `gitInfo`).
5. **설치 스크립트**: PowerShell 5.1에서 외부 명령 실패 처리(`$LASTEXITCODE`, `Get-Command`), 토큰이 변수·기록에 남는 범위, 폴더 권한 확인(SID 비교) 전에 토큰을 쓰지 않는지, 리다이렉트 거부.
6. **서버**: `/api/agent/ping`이 공개 경로지만 기기 토큰과 분당 120건 한도(이벤트와 공유)를 지키는지, 마이그레이션 005와 이전 백업 불러오기, `TASK_SELECT`의 하위 질의 비용(`agent_events(task_id)` 색인 있음).

## 답변 형식

- 항목마다 `I-01`부터 번호, 심각도(높음/중간/낮음), 파일:줄, 문제, 실제로 생기는 상황, 고칠 방법.
- 마지막에 결론 하나: **병합 진행** / **고친 뒤 병합** / **다시 설계**.
- 공개 저장소이므로 답변에 IP·토큰·서버 내부 주소를 적지 말아 주세요.
