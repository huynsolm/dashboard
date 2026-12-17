// 서버 응답 형태 (server/src/tasks/repo.ts, board.ts 등과 맞춘다)
export type TaskStatus = 'running' | 'waiting' | 'approval' | 'error' | 'canceled' | 'done';
export type DisplayStatus = TaskStatus | 'stale' | 'unconfirmed';
export type LinkType = 'prod' | 'dev' | 'repo' | 'pr' | 'file' | 'doc' | 'design' | 'server' | 'session' | 'other';
export type Source = 'hook' | 'github' | 'server' | 'manual';

export type LinkInput = { type: LinkType; label: string; url: string };
export type LinkView = LinkInput & { id: number; kind: 'project' | 'task' };

export type TaskView = {
  id: number;
  sessionId: number | null;
  projectId: number | null;
  tool: string;
  toolName: string;
  title: string;
  displayStatus: DisplayStatus;
  source: Source;
  deviceName: string | null;
  branch: string | null;
  links: LinkView[];
  primaryUrl: string | null;
  resumeCommand: string | null;
  tags: string[];
  conflict: boolean;
  archived: boolean;
  lastEventAt: string;
  completedAt: string | null;
};

export type Todo = {
  id: number;
  projectId: number;
  title: string;
  status: 'todo' | 'doing' | 'done';
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  url: string | null;
  createdAt: string;
};
export type TodoView = Todo & { projectName: string; overdue: boolean };
export type Progress = { done: number; total: number } | null;
export type Counts = { approval: number; error: number; conflict: number };

export type BoardProject = {
  id: number;
  name: string;
  status: 'active' | 'paused' | 'done';
  pinned: boolean;
  links: LinkView[];
  todos: Todo[];
  progress: Progress;
  tasks: TaskView[];
};

export type Board = {
  today: { todos: TodoView[] };
  recentLinks: LinkView[];
  recent: TaskView[];
  projects: BoardProject[];
  unassigned: TaskView[];
  counts: Counts;
};

export type ProjectLink = LinkInput & { id: number; pinned: boolean; sort: number };
export type Project = {
  id: number;
  name: string;
  description: string;
  status: 'active' | 'paused' | 'done';
  allowPromptTitle: boolean;
  pinned: boolean;
  remotes: string[];
  links: ProjectLink[];
  progress: Progress;
  todos?: Todo[];
};

export type TaskEvent = { id: number; event: string; kind: string; at: string; detail: { from?: string | null; to?: string } | null };
export type TaskDetail = TaskView & {
  status: TaskStatus;
  notes: string;
  startedAt: string;
  completedBy: string | null;
  remote: string | null;
  events: TaskEvent[];
  session: { id: number; tool: string; externalId: string; state: 'open' | 'ended'; resumeCommand: string | null; startedAt: string; endedAt: string | null } | null;
};

export type Tool = {
  slug: string;
  name: string;
  kind: 'coding' | 'chat' | 'server' | 'api';
  autoCollect: boolean;
  role: string;
  launchUrl: string | null;
  billingUrl: string | null;
};

export type Device = { id: number; name: string; allowPromptTitle: boolean; lastSeenAt: string | null; revoked: boolean };
// 기기별 최근 이벤트 (GET /api/devices/:id/events)
export type DeviceEvent = { tool: string; toolName: string; event: string; kind: string; at: string; receivedAt: string };
export type SystemStatus = { uptimeSec: number; diskUsedPct: number | null; memUsedPct: number | null; appMemMb: number };
export type Settings = { staleHours: number; hostingerUrl: string };

// 오피스 화면 (GET /api/office)
export type OfficeTask = TaskView & { startedAt: string; projectName: string | null };
export type Seat = { sessionId: number | null; seatNo: number; task: OfficeTask | null; justDone: boolean };
export type Connection = 'live' | 'idle' | 'offline' | 'manual';
export type OfficeTool = {
  slug: string;
  name: string;
  kind: 'coding' | 'chat' | 'server' | 'api';
  autoCollect: boolean;
  connection: Connection;
  lastActivityAt: string | null;
  seats: Seat[];
};
export type Office = {
  generatedAt: string;
  counts: { running: number; waiting: number; error: number; attention: number; idle: number; offline: number };
  summary: { doneToday: number; running: number; attention: number; todayTodos: number };
  tools: OfficeTool[];
  waitingForMe: OfficeTask[];
};
