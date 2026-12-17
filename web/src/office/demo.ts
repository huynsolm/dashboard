import type { DisplayStatus, Office, OfficeTask, OfficeTool, Seat } from '../types';

// 미리보기 전용 고정 시나리오. 서버·DB를 건드리지 않는다. 이름·주소는 모두 가짜다.
const ROTATION: { status: DisplayStatus; justDone?: boolean }[] = [
  { status: 'running' },
  { status: 'approval' },
  { status: 'waiting' },
  { status: 'error' },
  { status: 'unconfirmed' },
  { status: 'running' },
  { status: 'done', justDone: true },
  { status: 'running' },
];

type Spec = { status: DisplayStatus; title: string; project: string | null; branch: string; min: number; conflict?: boolean; justDone?: boolean; device?: string };

export function demoOffice(step: number, now: Date): Office {
  const at = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
  let id = 900;
  const mk = (tool: string, toolName: string, s: Spec): OfficeTask => {
    id += 1;
    const url = `https://example.com/${s.project ?? 'misc'}/pull/${id}`;
    return {
      id,
      sessionId: id,
      projectId: null,
      tool,
      toolName,
      title: s.title,
      displayStatus: s.status,
      source: 'hook',
      deviceName: s.device ?? '집 PC',
      branch: s.branch,
      links: [{ id, kind: 'task', type: 'pr', label: 'PR', url }],
      primaryUrl: url,
      resumeCommand: `${tool} --resume demo-${id}`,
      tags: [],
      conflict: !!s.conflict,
      archived: false,
      lastEventAt: at(s.min),
      completedAt: s.status === 'done' ? at(s.min) : null,
      startedAt: at(s.min + 20),
      projectName: s.project,
    };
  };
  const seats = (tool: string, toolName: string, specs: Spec[]): Seat[] =>
    specs.map((s, i) => ({ sessionId: 900 + i, seatNo: i + 1, task: mk(tool, toolName, s), justDone: !!s.justDone }));
  const empty: Seat[] = [{ sessionId: null, seatNo: 1, task: null, justDone: false }];
  const rot = ROTATION[((step % ROTATION.length) + ROTATION.length) % ROTATION.length];

  const tools: OfficeTool[] = [
    {
      slug: 'claude-code',
      name: 'Claude Code',
      kind: 'coding',
      autoCollect: true,
      connection: 'live',
      lastActivityAt: at(1),
      seats: seats('claude-code', 'Claude Code', [
        { status: rot.status, justDone: rot.justDone, title: '대시보드 오피스 화면', project: 'demo-dashboard', branch: 'feat/office', min: 1 },
        { status: 'running', title: '로그인 화면 정리', project: 'demo-web', branch: 'feat/login', min: 2, conflict: true },
        { status: 'approval', title: '배포 스크립트 수정', project: 'demo-dashboard', branch: 'fix/deploy', min: 3 },
        { status: 'waiting', title: '랜딩 문구 검토', project: 'demo-landing', branch: 'copy/hero', min: 6, device: '회사 PC' },
        { status: 'stale', title: '테스트 정리', project: 'demo-web', branch: 'chore/tests', min: 200 },
        { status: 'running', title: '이미지 최적화', project: 'demo-landing', branch: 'perf/images', min: 4, device: '회사 PC' },
      ]),
    },
    {
      slug: 'codex',
      name: 'Codex',
      kind: 'coding',
      autoCollect: true,
      connection: 'live',
      lastActivityAt: at(2),
      seats: seats('codex', 'Codex', [{ status: 'running', title: '로그인 API 연결', project: 'demo-web', branch: 'feat/login', min: 2, conflict: true }]),
    },
    { slug: 'antigravity', name: 'Antigravity', kind: 'coding', autoCollect: true, connection: 'offline', lastActivityAt: null, seats: empty },
    {
      slug: 'gemini',
      name: 'Gemini',
      kind: 'chat',
      autoCollect: false,
      connection: 'manual',
      lastActivityAt: at(40),
      seats: seats('gemini', 'Gemini', [{ status: 'waiting', title: '경쟁 서비스 조사', project: 'demo-landing', branch: 'research', min: 40 }]).map((s) => ({ ...s, sessionId: null })),
    },
    { slug: 'chatgpt', name: 'ChatGPT', kind: 'chat', autoCollect: false, connection: 'manual', lastActivityAt: null, seats: empty },
    {
      slug: 'hermes',
      name: 'Hermes',
      kind: 'server',
      autoCollect: true,
      connection: 'live',
      lastActivityAt: at(5),
      seats: seats('hermes', 'Hermes', [{ status: 'done', justDone: true, title: '서버 백업 확인', project: null, branch: 'ops', min: 5, device: 'VPS' }]),
    },
    { slug: 'openclaw', name: 'OpenClaw', kind: 'server', autoCollect: true, connection: 'idle', lastActivityAt: at(300), seats: empty },
  ];

  const all = tools.flatMap((t) => t.seats.map((s) => ({ t, s })));
  const counts = { running: 0, waiting: 0, error: 0, attention: 0, idle: 0, offline: 0 };
  for (const { t, s } of all) {
    const d = t.autoCollect ? s.task?.displayStatus : undefined;
    if (d === 'running') counts.running++;
    else if (d === 'approval' || d === 'waiting') counts.waiting++;
    else if (d === 'error') counts.error++;
    else if (d === 'stale' || d === 'unconfirmed') counts.attention++;
    else if (t.connection === 'offline') counts.offline++;
    else counts.idle++;
  }
  const key = (x: OfficeTask) => (['approval', 'error'].includes(x.displayStatus) ? 0 : x.displayStatus === 'waiting' ? 1 : ['stale', 'unconfirmed'].includes(x.displayStatus) ? 2 : 3);
  const tasks = all.map(({ s }) => s.task).filter((x): x is OfficeTask => !!x);
  const waitingForMe = tasks
    .filter((x) => x.conflict || key(x) < 3)
    .sort((a, b) => key(a) - key(b) || b.lastEventAt.localeCompare(a.lastEventAt));

  return {
    generatedAt: now.toISOString(),
    counts,
    summary: {
      doneToday: 4 + (rot.justDone ? 1 : 0),
      running: tasks.filter((x) => x.displayStatus === 'running').length,
      attention: tasks.filter((x) => x.displayStatus === 'stale' || x.displayStatus === 'unconfirmed').length,
      todayTodos: 2,
    },
    tools,
    waitingForMe,
  };
}
