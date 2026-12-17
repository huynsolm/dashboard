// 도구별 이벤트 → 종류 대응표. 이 파일 한 곳에서만 관리한다 (docs/integrations.md 기준).
export type EventKind = 'session_start' | 'work_start' | 'waiting' | 'approval' | 'error' | 'canceled' | 'work_done' | 'session_end' | 'other';
export type TaskStatus = 'running' | 'waiting' | 'approval' | 'error' | 'canceled' | 'done';

const SERVER_AGENT: Record<string, EventKind> = {
  'session.started': 'session_start',
  'work.started': 'work_start',
  'work.waiting': 'waiting',
  'work.failed': 'error',
  'work.completed': 'work_done',
  'session.ended': 'session_end',
};

const TABLE: Record<string, Record<string, EventKind>> = {
  'claude-code': {
    SessionStart: 'session_start',
    UserPromptSubmit: 'work_start',
    Notification: 'approval',
    Stop: 'waiting',
    StopFailure: 'error',
    Interrupt: 'canceled',
    SessionEnd: 'session_end',
  },
  codex: {
    SessionStart: 'session_start',
    UserPromptSubmit: 'work_start',
    PermissionRequest: 'approval',
    Stop: 'waiting',
    SessionEnd: 'session_end',
  },
  antigravity: {
    SessionStart: 'session_start',
    PreInvocation: 'work_start',
    Stop: 'waiting', // terminationReason으로 아래에서 다시 나눔
  },
  gemini: {
    SessionStart: 'session_start',
    BeforeAgent: 'work_start',
    AfterAgent: 'waiting',
    SessionEnd: 'session_end',
  },
  hermes: SERVER_AGENT,
  openclaw: SERVER_AGENT,
};

export function mapEvent(tool: string, event: string, fields: { terminationReason?: string }): EventKind {
  const byTool = Object.hasOwn(TABLE, tool) ? TABLE[tool] : undefined;
  if (!byTool || !Object.hasOwn(byTool, event)) return 'other';
  if (tool === 'antigravity' && event === 'Stop') {
    const r = (fields.terminationReason ?? '').toUpperCase();
    if (r === 'ERROR') return 'error';
    if (r === 'USER_CANCELED' || r === 'USER_CANCELLED') return 'canceled';
    return 'waiting';
  }
  return byTool[event];
}
