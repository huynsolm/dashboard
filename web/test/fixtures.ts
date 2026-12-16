import type { TaskView } from '../src/types';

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
