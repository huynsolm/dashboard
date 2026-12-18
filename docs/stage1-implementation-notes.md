# 1단계 구현 기록 (계획과 다르게 정한 것)

구현 중 계획서와 다르게 정하거나 계획서에 없던 것을 정한 기록이다. 형식: 결정 — 이유 — 틀렸을 때 비용.

- Task 1: Ruling: test helper uses a bare in-memory DB until Task 2 adds openDb/migrate — openDb does not exist yet — none (Task 2 swaps it)
- Task 1: Ruling: npm 'test' at root runs server then web (--if-present) — web workspace comes in Task 11 — none
- Task 3: Ruling: checkSecondFactor is async and takes now (otplib v13 verify is async) — library API — none
- Task 3: Ruling: login is refused while no TOTP secret is set (no password-only login) — spec requires 2FA — owner must run setup-totp before first login
- Task 3: Ruling: TOTP epochTolerance 30s; no replay guard for a reused code within its window — small personal app, rate limit covers brute force — a code seen over the shoulder works for ~60s
- Task 3: Ruling: added qrcode-terminal dependency for the CLI QR — plan asks for a terminal QR — tiny dep
- Task 4: Ruling: POST /api/projects returns 201 with the full project (incl. id); GET /api/projects/:id adds todos — plan names fields only — none
- Task 4: Ruling: unrecognized remote → 400 (plan silent) — must not store junk or token-bearing strings — none
- Task 4: Ruling: shared HttpError + error handler in src/http.ts (ZodError→400 Korean message) — needed by every route — none
- Task 7: Ruling: branch split only when both the open task's branch and the event branch are feature branches and differ; a task on main/master/null adopts the feature branch — rule 5 text conflicts with its own test (main→feat/a same task) — a task begun on main and moved to a branch is treated as one task
- Task 7: Ruling: work_start on an archived open task un-archives it (plan rule: archived=0) — follows plan — user-archived session that resumes reappears
- Task 7: Ruling: rate limit counts every authenticated request (incl. duplicates/invalid) in memory per device; resets on restart — simple and enough for 1 user — a restart forgives a burst
- Task 7: Ruling: session cookie does not authorize /api/events (Bearer device token only) — tests it — none
- Task 8: Ruling: stale/unconfirmed apply only to running/waiting/approval; error/canceled/done shown as-is — plan example shows done unaffected — an old error task never shows as stale
- Task 8: Ruling: manual tasks (no session) count as their own session for conflicts — plan silent — two manual tasks on same remote+branch would flag
- Task 8: Ruling: primaryUrl uses task links only (no project-link fallback) — plan lists task-link priority — task with no links shows no main button
- Task 8: Ruling: TaskView adds projectId, archived, completedAt; unarchive records no event (no kind for it in schema) — UI needs them; kinds fixed by schema — none
- Task 8: Ruling: POST /api/tasks/:id/project accepts projectId null to unassign — plan silent — none
- Task 9: Ruling: board notifications come from one onResponse hook on any successful non-GET /api/* (except login/logout/link-opens/links-parse) instead of per-route emits — covers projects/todos/devices too with one rule — a no-op write still triggers one refresh
- Task 9: Ruling: coalescing is trailing (first change schedules one flush 500ms later) — plan's test expects exactly one event for a 200ms burst — UI updates up to 0.5s late
- Task 10: Ruling: importJson is async (db.backup is async) and returns {preImportBackup, devicesRevoked} — library API — none
- Task 10: Ruling: a backup file must contain every IMPORT_ORDER table; partial files are rejected (400) — a partial file would otherwise wipe missing tables — cannot restore a hand-trimmed file
- Task 10: Ruling: unknown columns are dropped (whitelist from pragma table_info); import errors surface as 400 — avoids SQL built from file keys — none
- Task 10: Ruling (changed in review round 1 to biny-YYYYMMDD-HHmmss.db, unique suffix -2.. on collision): backup file names use KST (biny-YYYYMMDD-HHmm.db); retention is by the name's time, pre-import-*.db files are never pruned — matches what the owner sees — pre-import files accumulate until deleted by hand
- Task 11: Ruling: added GET/PATCH /api/settings (staleHours, hostingerUrl) — settings screen needs them, plan names the keys but no route — none
- Task 11: Ruling: /api/system adds appMemMb (dashboard RSS); memUsedPct is /proc/meminfo (host view) — owner wants both the 256MB app and the server — none
- Task 11: Ruling: security headers (CSP self, nosniff, no-referrer, frame DENY) on every response — not in plan; cheap hardening for a public URL — inline scripts are not allowed, so the UI must not use any
- Task 11: Ruling: tiny history-API router instead of react-router; types hand-copied into web/src/types.ts — fewer deps for a small app — server/web types can drift (no shared package)
- Task 11: Ruling: static served with wildcard + explicit GET / and no index.html fallback for paths with a file extension — found by screenshot check (stale asset got HTML, / got 403) — none
- Task 11: Ruling: screenshots checked at 375/1280 light+dark (home), light for other pages; date inputs show the browser locale — headless browser is en-US — none
- Task 11: Ruling: added /tasks/new manual-task page and SOURCE_LABEL.server '자동(서버)' — spec 7.1 needs manual registration; server source exists in schema — none
- Task 12: Ruling: npm ci --ignore-scripts and no compiler in the image — better-sqlite3 13 and argon2 ship prebuilt binaries loaded at runtime; the image's npm otherwise ran node-gyp — a future dep needing a compile step would break the build (CI would show it)
- Task 12: Ruling: admin CLI in production is 'docker compose exec biny-ai node server/dist/auth/cli.js …' (plan said npm -w server run admin, which needs tsx, a dev dep) — prod image has no dev deps — none
- Task 12: Ruling: compose adds cap_drop ALL, no-new-privileges, log rotation 10m×3 beyond the plan — hardening, no functional cost — none
- Task 12: Ruling: workflow also runs tests on pull_request (no push) — catches failures before merge — none
- Task 12: Step 2 verified locally with Docker (proxy-only test Dockerfile copy): health ok, '1000:1000 268435456 healthy', ~40MiB RSS, CLI set-password/setup-totp, login 204, backup written to /backups
- Task 12: Step 6 (server deploy) NOT done — needs owner approval per their instruction
- Final review: self-review (no subagent tool used — session rule: no agents unless the user asks)
- Final: Ruling: board query skipped archived/old done tasks in SQL — fixed without a new RED test because visible behavior is unchanged (covered by 'old done tasks hidden from cards unless all'); suite 127/127 + 12/12 — home slowing down as history grows
- Final: minor (deferred): 'other' events (e.g. Codex PreToolUse) refresh only the session, so a 3h+ tool-only run shows '확인 필요' — plan rule; revisit in stage 2 with real hooks
- Final: minor (deferred): TOTP code can be reused within its ~60s window (no replay guard)
- Final: minor (deferred): pre-import-*.db backups are never pruned — FIXED in review round 1 (14-day pruning)
- Final: minor (deferred): web types are hand-copied from server (can drift)

## Review round 1 (Codex + Antigravity, on a019b42)

Each finding was checked against the code; every fix below has a test that failed first. See docs/review-response-stage1.md for the per-finding answers.

- Ruling: auth decides by the matched route (req.routeOptions.url), plus the decoded path for unmatched /api URLs — req.url prefix check let /%61pi/... skip login — none
- Ruling: CSRF guard rejects non-GET requests with Sec-Fetch-Site same-site/cross-site or an Origin whose host is neither the Host header nor PUBLIC_URL; requests without Origin pass; /api/events (Bearer only) exempt — SameSite=Lax cookies are sent from sibling *.biny.cloud sites — a non-browser client that forges Origin is not a CSRF threat
- Ruling: the "current task" of a session is its latest task only, when not done; older unfinished tasks are never revived — reviewer repro (done latest → old waiting task reused) — an old unfinished task stays as it is until the owner acts on it
- Ruling: work_start splits when the normalized remote differs from the task's remote — repo switch inside one session — none
- Ruling: waiting/approval/error/canceled/work_done promote the task branch from default/unknown to the event's feature branch (same repo only) — branch created mid-turn — none
- Ruling: work_start/waiting/approval reopen an ended session — resumed session without SessionStart stayed '완료 확인 필요' — none
- Ruling: conflicts skip tasks with no branch — unknown branch cannot prove a clash — two branchless sessions on one repo are not flagged
- Ruling: import validates URL columns (HttpUrlSchema) and hostinger_url, re-normalizes remotes (rejects unknown), regenerates resume_command from tool+external_id; any bad value cancels the whole import — same rules as the API — none
- Ruling: process.umask(0o077) in main and the CLI; backup dir 0700, backup files 0600 — backups hold password hash and TOTP secret — none
- Ruling: project links keep their id on save (client sends id; foreign ids become new rows); migration 002 adds triggers that drop link_opens of deleted links — ids were reused, showing a never-opened link as recent — none
- Ruling: container UID 10001 (not 1000, which is usually a real account on Ubuntu); internal port fixed at 3080 (HOST_PORT for the host side); IMAGE_TAG required (no latest) with an image history file and before-update backup (cli backup-now) for rollback — reviewer findings 01/08/10 — deploy README steps changed
- Ruling: nginx sets X-Forwarded-For to $remote_addr — nginx is the edge, client-sent chains are discarded — none
- Ruling: CI builds the image, runs it like the server (UID 10001, read-only, 256MB), checks health, web, 401 on /api/me, CLI set-password and backup-now, file mode 0600, and only then pushes; the image job also runs on PRs without pushing — reviewers asked for a run check — none
- Verified locally with Docker (base image from public.ecr.aws mirror because Docker Hub returned 429; same official image): smoke script from the workflow passed; idle container ~42MiB
- UI: task title link records opens; stale/unconfirmed rows dimmed (CSS was missing); title saves on Enter / '제목 저장' button; backup file input resets
- Deferred: Codex resume command (stage 2, needs the real CLI); home 'today' quick check; mobile link-list accordion / favorites-first collapse; trustProxy left as is (the nginx change closes the spoofing path)

## Review round 2 (Codex "fix then deploy", Antigravity "deploy ok", on 425f389)

- Ruling: session branch is replaced (not coalesced) when the remote changes; unknown new branch → null — repro A/feat-a → B/none → B/feat-b made 3 tasks — none
- Ruling: CSRF compares full origins; own origin = req.protocol (X-Forwarded-Proto via trustProxy) + req.host — scheme was ignored — none
- Ruling: backup names reserved with open(wx, 0600) then db.backup into it — concurrent calls picked the same name — an empty file is left only if the process dies mid-backup
- Ruling: import validates all rows before the pre-import backup — invalid files left a backup each time — none
- Ruling: migration 003 clears link_opens when a link's url changes — policy chosen with Codex R2-07 — renaming keeps history
- Ruling: TOTP rejects codes from an already-used 30s step (settings key totp.last_step; reset by setup-totp) — Codex raised priority for a public server — a second login within the same 30s needs the next code
- Ruling: CI builds once, smoke-tests that image (adds real login with TOTP, backup integrity, set -euo pipefail), pushes the same image by SHA only (no latest) — tested image could differ from the pushed one — none
- Ruling: rollback = down → old IMAGE_TAG → pull → restore before-update → up -d — compose start reused the new container — none
- Verified locally: rebuilt image, new smoke script passed; with the data dir not writable by 10001 the script fails (exit 1)

## Review round 3 (Codex "fix then deploy", Antigravity "deploy ok", on 43f35da)

- Ruling: TOTP last step lives in users.totp_last_step (migration 004 moves the old setting); accepted only when a conditional update (totp_last_step < step) changes one row — backups restored old state; read/verify/write was not atomic — none
- Ruling: INTERNAL_SETTINGS (backup.last, legacy totp.last_step) are not exported and are kept on import — server state, not user data — none
- Ruling: import is rehearsed on a scratch in-memory DB with the same migrations before the pre-import backup — constraint failures (duplicate slug) left a backup — import of a 20MB file briefly holds a second copy in memory
- Ruling: Vite proxy uses the object form with changeOrigin false plus X-Forwarded-Host/Proto; nginx overwrites X-Forwarded-Host — string shorthand sets changeOrigin true, so dev logins got 403 — none
- Ruling: pruning ignores ENOENT — cross-process race (cron backup vs backup-now) — not reproducible in one process, so no test
- CI smoke also checks foreign_key_check and that applied migrations equal the image's migration files
- Verified: devProxy test fails (403) with the old shorthand config and passes now; rebuilt image passes the smoke script

## Final review (Codex R4-01 "fix then deploy", Antigravity "deploy ok")

- Ruling: applyRows caches one prepared insert per table+column set; rows are sanitized in place; the scratch in-memory DB rehearsal is removed and replaced by "pre-import backup → one transaction → delete that backup if the transaction fails" — per-row prepare grew native memory; rehearsal doubled it; real 256MB container OOM-killed at 6MB/60k rows — a crash mid-import leaves the pre-import backup (wanted)
- Ruling: one import at a time (409) — memory and lock safety — none
- Measured in a real container (256m, swap off, heap 160): 20MB/220k link_opens peak 179MB, 19MB/80k events peak 171MB, idle ~43MB; old image OOM-killed at 6MB and 20MB. 20MB upload limit kept

## Final follow-up review (Codex R5 "fix then deploy", Antigravity "deploy ok")

- Ruling: JSON import limit lowered from 20MB to 10MB (server `IMPORT_BODY_LIMIT`, nginx `client_max_body_size 10m`, UI pre-check + note) — same-container repeated imports at 20MB reach 280–291MiB server max RSS (V8 keeps the first run's garbage until the 160MiB heap fills); at 10MB, 5 runs peak at 206–211MiB — larger restores use the SQLite backups (deploy README "복원"); memory limit and heap unchanged
- Ruling: rows are validated by hand (`checkRow`) instead of `z.record` — zod copied every row — none
- Ruling: route-level `onRequest` gate before body parsing (409), released on response or abort; the inner `importing` lock stays — a second 10MB body would otherwise be parsed before rejection — none
- Ruling: statement cache key uses sorted column names; failure to delete the pre-import backup no longer masks the original 400 (Antigravity) — none
- Deferred: keep the pre-import backup on storage/SQLite system errors (Codex R5-05) to stage 2
- `scripts/import-memory-check.sh` now repeats imports in one container, fails on any of HTTP/OOM/restart/row count/peak (>224MiB)/size, uses compact JSON with distinct timestamps, and detects cgroup v1/v2

## R6 (Codex "fix then deploy", Antigravity "deploy ok")

- Ruling: JSON import limit 8MB (was 10MB) — under a verified 256MiB cgroup limit, 5 repeated 10MB imports peaked at 208–213MiB (11–15MiB under the 224MiB bar) and Codex measured 226–228MiB elsewhere; 8MB peaks at 183–190MiB — larger restores use SQLite backups
- Ruling: `checkRow` accepts only finite numbers — `1e400` parses to Infinity and was stored — none
- Ruling: the import gate is released by the handler's `finally` once the handler has started; an abort before that still releases at once — an abort during `sqliteBackup` let the next request parse its body before the inner 409 — none
- Ruling: the image build makes `/app` world-readable and not group/other-writable — a checkout with umask 077 produced 0600 migrations that UID 10001 could not read — none
- `scripts/import-memory-check.sh`: refuses to measure unless Docker Memory/MemorySwap and the in-container cgroup limit are 256MiB; compares VmHWM in KiB; unique container name and free port

## Stage 1.5 office (스펙과 달라진 점)

- 끝난 세션의 자리: 최신 비보관 업무가 running·waiting·approval·error일 때만 남는다(오류도 자리를 지킨다). 5000개 세션에서 SQL 한 번으로 거른다.
- 수동 도구 자리: 그 도구의 최근 24시간 비보관 업무 중 가장 최근 것 하나. 자리 수와 상단 요약은 수동 자리를 휴식으로 센다(summary = counts). 승인이 필요한 수동 업무는 "나를 기다리는 업무"에는 나온다.
- 상세 패널은 업무 번호·도구·시작 시각이 모두 맞아야 같은 업무로 본다. 지워진 번호가 다른 업무에 다시 쓰이면 "이 업무는 더 이상 없습니다"를 보여 준다. 같은 도구·같은 밀리초 시작만 남는 예외이며 업무 UUID는 2단계에서 다룬다.
- 오피스 갱신: SSE `board` 이벤트 + 연결이 끊기면 30초 폴링 + 탭이 보일 때 60초마다 다시 확인. 숨은 탭에서는 받지 않고 다시 보이면 즉시 받는다.
- 미리보기는 `?demo=1` 주소로 켜고 끄며, 끄고 켤 때 선택·필터를 비운다. 서버를 부르지 않는다.
- 다른 층의 충돌 상대는 정확히 짝짓지 않고 ⇄ 배지를 단다(같은 층에 충돌 자리가 2개 이상이면 연결선).
- 스프라이트는 16×16 격자를 정수 배(캐릭터 80px, 모니터 32px, 창문 64px, 소품 48px)로 표시한다.
- 글꼴: Pretendard 동적 서브셋 + Silkscreen(제목만). 픽셀 글꼴의 숫자 4·2가 한글처럼 읽혀 숫자는 Pretendard를 쓴다. 합계 2.90MiB(OFL, 저장소 안 정적 파일).
- 모바일 세션 목록은 "세션 목록" 버튼으로 여는 아래 창. "나를 기다리는 업무"는 아래에 고정되고 접을 수 있다.
- 프로젝트 삭제 후에는 `/board`로 돌아간다.
- `deploy/README.md` 변경 없음(같은 업데이트 절차).
- 2단계로 미룸: 업무 UUID, 링크·태그 일괄 조회, 첫 로드 중복 요청.

## Stage 2 Windows 자동 수집 (스펙과 달라진 점)

- `--install-hooks` 적용은 미리보기(`--dry-run`)가 남긴 `pending-install.json`이 있어야 한다. 설치 스크립트는 항상 미리보기를 먼저 돌린다.
- 미리보기에 `--json`을 더했다(도구, 이름, 경로, 상태, 추가 항목, 안내만. 설정 내용 없음). 설치 스크립트가 도구마다 물어보는 데 쓴다.
- 제거는 백업을 읽어 설치 전부터 있던 빈 `hooks`·빈 배열을 남긴다. 백업이 없으면 빈 묶음을 지우지 않는다.
- 설치 기록(`install-state.json`)은 `도구|경로`로 기록한다. `CODEX_HOME`이 바뀌어도 두 경로 모두 제거된다.
- 전송 결과에 `stoppedBy: 'lost'`(전송 중 잠금을 빼앗김)를 더했다. 이때는 후속 전송을 띄우지 않는다.
- 설치·제거 스크립트는 `& { ... }` 안에서 `return`으로 끝난다(`irm | iex`에서 `exit`는 PowerShell 창을 닫는다).
- 제거 스크립트는 hook 제거가 실패하면 파일을 지우지 않는다(남은 hook이 없는 파일을 부르지 않게).
- 설정 화면: 설치 명령은 토큰을 발급한 직후 알림에만, 제거 명령(바로 실행·확인 후 실행)은 기기 목록 아래에 항상 보인다.
- 오피스에는 기기 표시가 없어, "이벤트를 보낸 기기"는 업무 상세(`TASK_SELECT`)와 `agent_sessions.device_id`로 확인한다.
- Windows CI는 `npm ci --ignore-scripts`로 설치한다(보고 프로그램 테스트는 네이티브 모듈이 필요 없고, 러너에 컴파일 도구가 없다).
- 배포 시 마이그레이션 `005_event_device.sql`이 있으므로 업데이트 전 DB 백업을 확인한다.

## Stage 3 오늘 / 보고서 (스펙과 달라진 점·빌더 판단)

- 업무 상세·찾기에서 `asOf`가 없으면 그 업무의 모든 기록으로 상태를 계산한다(오늘 화면은 그날 기준).
- `/api/ai-activity` 응답에 이미 연결된 업무 id(`workItemIds`)를 넣었다(오늘 화면에서 연결 표시).
- 업무 찾기는 `INDEXED BY work_items_activity`로 최근 기록일 순 인덱스를 강제한다(전체 정렬 없음을 성능 테스트가 확인).
- 보고서 초안에는 같은 기간 저장본의 저장 시각(`savedAt`)을 함께 준다. 화면은 "저장 안 됨 · 저장본 있음"으로 덮어쓰기를 알린다.
- 주간 "상세히"의 같은 줄 생략은 업무별 묶음 안에서만 한다.
- 백업: 예전(version 1) 파일은 일반 확인 대신 "업무 기록이 없습니다…" 확인 하나만 묻는다. 내보내기 크기는 응답 본문 바이트로 기록해 8MiB 초과 경고에 쓴다.
- Markdown: 주간 묶음의 두 번째 이후 줄 머리는 같은 깊이 항목으로, 기록 내용의 `- ` 불릿은 떼고 한 단계 들여 쓴다.
- 태그 입력은 쉼표로 나눈다. 완료한 업무를 다시 열 때는 확인창 대신 기록 편집기를 연다.
- 보고서 화면의 주간 선택(상세히/간단히, 토·일 포함)은 주소에 넣지 않고 화면 상태로 둔다. 기간을 바꾸면 기본값(상세히, 토·일 제외)으로 저장본 또는 초안을 연다.
- 시트 붙여넣기 안내는 지금 종류의 열만 보여 준다(일일 D열, 주간 C열).
- 성능: `server/test/work-perf.test.ts`(업무 5,000·기록 30,000·태그 10,000, 5회 최댓값 200ms 미만). 메모리: `scripts/work-memory-check.sh <이미지>`(Docker 필요, 로컬 전용).
- 배포 시 마이그레이션 `006_work_log.sql`이 있으므로 업데이트 전 DB 백업을 확인한다.
