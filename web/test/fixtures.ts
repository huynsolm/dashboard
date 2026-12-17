import type { Office, OfficeTask, OfficeTool, Seat, TaskView } from '../src/types';
export function task(over: Partial<TaskView> = {}): TaskView {
  return {
    id: 1,
    sessionId: 10,
    projectId: null,
    tool: 'claude-code',
    toolName: 'Claude Code',
    title: '계획서 작성',
    displayStatus: 'running',
    source: 'hook',
    deviceName: '집 PC',
    branch: 'main',
    links: [],
    primaryUrl: null,
    resumeCommand: null,
    tags: [],
    conflict: false,
    archived: false,
    lastEventAt: new Date(Date.now() - 10 * 60_000).toISOString(),
    completedAt: null,
    ...over,
  };
}


export function otask(over: Partial<OfficeTask> = {}): OfficeTask {
  return { ...task(), startedAt: new Date(Date.now() - 30 * 60_000).toISOString(), projectName: null, ...over };
}

export function seat(over: Partial<Seat> = {}): Seat {
  return { sessionId: 10, seatNo: 1, task: null, justDone: false, ...over };
}

export function otool(over: Partial<OfficeTool> = {}): OfficeTool {
  return { slug: 'claude-code', name: 'Claude Code', kind: 'coding', autoCollect: true, connection: 'live', lastActivityAt: null, seats: [seat()], ...over };
}

export function office(over: Partial<Office> = {}): Office {
  return {
    generatedAt: new Date().toISOString(),
    counts: { running: 0, waiting: 0, error: 0, attention: 0, idle: 0, offline: 0 },
    summary: { doneToday: 0, running: 0, attention: 0, todayTodos: 0 },
    tools: [],
    waitingForMe: [],
    ...over,
  };
}
