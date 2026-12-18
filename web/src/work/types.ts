// 서버 /api/today, /api/work-*, /api/reports 응답 모양(server/src/work/*와 같게)
export type EntryStatus = 'doing' | 'done';
export type WorkStatus = 'planned' | 'doing' | 'done';
export type WorkState = { status: WorkStatus; progress: number; doneDate: string | null };

export type WorkItem = {
  id: number;
  workType: string;
  summary: string;
  service: string;
  category: string;
  workClass: string;
  startDate: string | null;
  dueDate: string | null;
  planned: boolean;
  url: string | null;
  note: string;
  projectId: number | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};
export type WorkEntry = { id: number; workItemId: number; date: string; hours: number; detail: string; status: EntryStatus; progress: number; createdAt: string };

export type PendingItem = { item: WorkItem; state: WorkState; late: boolean };
export type TodayData = {
  date: string;
  targetHours: number;
  totalHours: number;
  overDay: boolean;
  entries: { entry: WorkEntry; item: WorkItem }[];
  pending: PendingItem[];
  pendingNext: string | null;
};

export type AiTask = { id: number; tool: string; toolName: string; projectName: string | null; status: string; title: string | null; lastAt: string; workItemIds: number[] };
export type LinkedTask = { id: number; tool: string; toolName: string; projectName: string | null; title: string | null; status: string };
export type WorkDetailData = { item: WorkItem; asOf: string | null; state: WorkState; entries: WorkEntry[]; tasks: LinkedTask[] };

export type PresetKind = 'service' | 'category' | 'work_class' | 'work_type';
export type Preset = {
  id: number;
  kind: PresetKind;
  label: string;
  sort: number;
  archived: boolean;
  defaults: { service: string | null; category: string | null; workClass: string | null };
};

export type ReportRow = {
  service: string;
  category: string;
  workClass: string;
  workType: string;
  detail: string;
  startDate: string | null;
  dueDate: string | null;
  progress: number | null;
  doneDate: string | null;
  hours: number | null;
  note: string;
  source: { workItemIds: number[]; entryIds: number[] };
};
export type ReportKind = 'daily' | 'weekly';
export type WeeklyOptions = { detail: 'full' | 'brief'; weekend: boolean };
export type ReportOptions = Record<string, never> | WeeklyOptions;
export type ReportData = {
  kind: ReportKind;
  start: string;
  end: string;
  saved: boolean;
  savedAt: string | null;
  options: ReportOptions;
  rows: ReportRow[];
  memo: string;
  weekendExcluded: { count: number; hours: number } | null;
};

// 서버 REPORT_LIMITS와 같은 값(설계 10.1)
export const REPORT_LIMITS = { rows: 200, detail: 20_000, text: 500, memo: 5_000, bodyBytes: 1024 * 1024 } as const;
