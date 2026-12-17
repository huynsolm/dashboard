import type { Office, OfficeTask, OfficeTool, Seat, Tool } from '../types';

export type FloorId = 'dev' | 'research' | 'automation';
export const FLOORS: { id: FloorId; label: string; kinds: Tool['kind'][] }[] = [
  { id: 'dev', label: '4F 개발팀', kinds: ['coding'] },
  { id: 'research', label: '3F 리서치팀', kinds: ['chat'] },
  { id: 'automation', label: '2F 자동화팀', kinds: ['server', 'api'] },
];

export function floorsOf(office: Office): { id: FloorId; label: string; tools: OfficeTool[] }[] {
  return FLOORS.map((f) => ({ id: f.id, label: f.label, tools: office.tools.filter((t) => f.kinds.includes(t.kind)) }));
}

export type Pose = 'type' | 'raise' | 'look' | 'alert' | 'doze' | 'done' | 'sleep' | 'empty';

const WAITS = new Set(['approval', 'error', 'waiting', 'stale', 'unconfirmed']);

// 스펙 7절 표. 수동 도구는 무엇이 와도 휴식이다(가짜 활동 금지).
export function seatLook(tool: OfficeTool, seat: Seat): { pose: Pose; text: string; waitsForMe: boolean } {
  if (!tool.autoCollect) return { pose: 'sleep', text: '수동 기록', waitsForMe: false };
  if (tool.connection === 'offline') return { pose: 'empty', text: '미연결 · 연동 전', waitsForMe: false };
  const t = seat.task;
  const waitsForMe = !!t && (WAITS.has(t.displayStatus) || t.conflict);
  if (seat.justDone) return { pose: 'done', text: '방금 완료', waitsForMe };
  switch (t?.displayStatus) {
    case 'running':
      return { pose: 'type', text: '작업 중', waitsForMe };
    case 'approval':
      return { pose: 'raise', text: '승인 대기', waitsForMe };
    case 'waiting':
      return { pose: 'look', text: '응답 대기', waitsForMe };
    case 'error':
      return { pose: 'alert', text: '오류', waitsForMe };
    case 'stale':
      return { pose: 'doze', text: '무소식(확인 필요)', waitsForMe };
    case 'unconfirmed':
      return { pose: 'doze', text: '완료 확인 필요', waitsForMe };
    default:
      return { pose: 'sleep', text: '쉬는 중', waitsForMe };
  }
}

export function foldSeats(seats: Seat[], expanded: boolean): { visible: Seat[]; hidden: number } {
  if (expanded || seats.length <= 5) return { visible: seats, hidden: 0 };
  return { visible: seats.slice(0, 4), hidden: seats.length - 4 };
}

export function seatName(tool: OfficeTool, seat: Seat): string {
  return seat.seatNo > 1 ? `${tool.name} #${seat.seatNo}` : tool.name;
}

function span(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}분`;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

export function agoText(iso: string, now: Date): string {
  const min = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (min < 1) return '방금';
  if (min >= 24 * 60) return `${Math.floor(min / 1440)}일 전`;
  if (min >= 60) return `${Math.floor(min / 60)}시간 전`;
  return `${min}분 전`;
}

export function elapsedText(task: OfficeTask, now: Date): string {
  if (task.displayStatus === 'running') {
    const min = Math.floor((now.getTime() - Date.parse(task.startedAt)) / 60_000);
    return min < 1 ? '방금 시작' : `${span(min)}째`;
  }
  return agoText(task.lastEventAt, now);
}

const NO_PROJECT = '프로젝트 없음';

export function sessionGroups(office: Office): { project: string; items: { tool: OfficeTool; seat: Seat }[] }[] {
  const groups = new Map<string, { tool: OfficeTool; seat: Seat }[]>();
  for (const tool of office.tools)
    for (const seat of tool.seats) {
      if (!seat.task) continue;
      const key = seat.task.projectName ?? NO_PROJECT;
      groups.set(key, [...(groups.get(key) ?? []), { tool, seat }]);
    }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === NO_PROJECT ? 1 : b === NO_PROJECT ? -1 : a.localeCompare(b, 'ko')))
    .map(([project, items]) => ({ project, items }));
}

export const VIEW_KEY = 'officeView';

// 첫 화면(/)에서만, 마지막으로 고른 보기가 보드면 /board로 보낸다. 미리보기 주소(?demo=1)는 그대로 둔다.
export function initialView(path: string, stored: string | null, search = ''): string | null {
  if (new URLSearchParams(search).get('demo') === '1') return null;
  return path === '/' && stored === 'board' ? '/board' : null;
}

export type CountKey = keyof Office['counts'];

// 위쪽 개수 칩과 같은 기준(서버 counts와 같다). 수동 도구는 늘 휴식이다.
export function seatCategory(tool: OfficeTool, seat: Seat): CountKey {
  const d = tool.autoCollect ? seat.task?.displayStatus : undefined;
  if (d === 'running') return 'running';
  if (d === 'approval' || d === 'waiting') return 'waiting';
  if (d === 'error') return 'error';
  if (d === 'stale' || d === 'unconfirmed') return 'attention';
  return tool.connection === 'offline' ? 'offline' : 'idle';
}
