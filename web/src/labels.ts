import type { Counts, DisplayStatus, LinkType, Progress, Source, Tool } from './types';

export const STATUS_LABEL: Record<DisplayStatus, string> = {
  running: '실행 중',
  waiting: '응답 대기',
  approval: '승인 대기',
  error: '오류',
  canceled: '중단',
  done: '업무 완료',
  stale: '확인 필요',
  unconfirmed: '완료 확인 필요',
};

export const STATUS_ICON: Record<DisplayStatus, string> = {
  running: '●',
  waiting: '◐',
  approval: '⚠',
  error: '✕',
  canceled: '■',
  done: '✓',
  stale: '?',
  unconfirmed: '◇',
};

export const SOURCE_LABEL: Record<Source, string> = {
  hook: '자동',
  github: '자동(GitHub)',
  server: '자동(서버)',
  manual: '수동',
};

export const LINK_TYPE_LABEL: Record<LinkType, string> = {
  prod: '운영',
  dev: '개발·미리보기',
  repo: 'GitHub',
  pr: 'PR',
  file: '결과물',
  doc: '문서',
  design: '디자인',
  server: '서버 관리',
  session: '대화·세션',
  other: '기타',
};

export const TOOL_KIND_LABEL: Record<Tool['kind'], string> = {
  coding: '코딩 에이전트',
  chat: '채팅',
  server: '서버 에이전트',
  api: 'API',
};

export const PROJECT_STATUS_LABEL = { active: '진행', paused: '보류', done: '완료' } as const;
export const TODO_STATUS_LABEL = { todo: '할 일', doing: '하는 중', done: '완료' } as const;

export const EVENT_KIND_LABEL: Record<string, string> = {
  session_start: '세션 시작',
  work_start: '작업 시작',
  waiting: '응답 끝 · 입력 대기',
  approval: '승인 요청',
  error: '오류',
  canceled: '중단',
  work_done: '업무 완료(에이전트)',
  session_end: '세션 종료',
  other: '기타 이벤트',
  title_changed: '제목 변경',
  user_done: '업무 완료(직접)',
  user_archive: '보관',
  user_new_task: '다음 작업은 새 업무로',
};

export function tabTitle(counts: Counts): string {
  return counts.approval > 0 ? `(${counts.approval}) 승인 대기 · BINY AI` : 'BINY AI Command Center';
}

export function progressLabel(p: Progress): string | null {
  return p ? `진행률 ${p.done}/${p.total}` : null;
}

const KST_MD = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' });
const KST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' });
const KST_FULL = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function relTime(iso: string, now: Date = new Date()): string {
  const diff = now.getTime() - Date.parse(iso);
  if (diff < 60_000) return '방금';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}분 전`;
  const today = KST_DAY.format(now);
  const day = KST_DAY.format(new Date(iso));
  if (day === today) return `${Math.floor(diff / 3600_000)}시간 전`;
  const yesterday = KST_DAY.format(new Date(now.getTime() - 86_400_000));
  if (day === yesterday) return '어제';
  const parts = Object.fromEntries(KST_MD.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.month}/${parts.day}`;
}

export function fullTime(iso: string): string {
  const p = Object.fromEntries(KST_FULL.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

export function shortDate(ymd: string): string {
  const [, m, d] = ymd.split('-');
  return `${Number(m)}/${Number(d)}`;
}
