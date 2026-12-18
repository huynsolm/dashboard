import type { ReportKind, ReportRow } from './types';

// 시트 붙여넣기 형식(설계 7.3)과 Markdown(7.5). 모든 칸이 같은 변환을 거친다.

export function fmtDate(iso: string | null): string {
  if (!iso) return '';
  const [, m, d] = iso.split('-');
  return `${Number(m)}/${Number(d)}`;
}

export function fmtProgress(p: number | null): string {
  return p === null || p === undefined ? '' : `${p}%`;
}

export function fmtHours(h: number | null): string {
  if (h === null || h === undefined) return '';
  return String(Math.round(h * 10) / 10);
}

// 앞쪽 공백 뒤가 = @ 이거나, +·- 바로 뒤가 공백 아닌 글자이거나, +·- 공백 뒤가 숫자 . ( 영문이면 수식으로 읽힌다
const FORMULA = /^\s*(?:[=@]|[+-](?:\S|\s+[0-9.(A-Za-z]))/;
// 칸 맨 앞의 탭·제어문자(줄바꿈 포함). 일반 공백은 남긴다.
const LEADING_CONTROL = /^[\u0000-\u001f\u007f]+/;

/** 설계 7.3 2~4단계: 줄바꿈 정리 → 맨 앞 제어문자 제거 → 수식 방지 */
export function guardFormula(s: string): string {
  const v = s.replace(/\r\n?/g, '\n').replace(LEADING_CONTROL, '');
  return FORMULA.test(v) ? `'${v}` : v;
}

/** 한 칸: 수식 방지 뒤 탭·줄바꿈·큰따옴표가 있으면 큰따옴표로 감싼다 */
export function tsvCell(s: string): string {
  const v = guardFormula(s);
  return /[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const BODY = (r: ReportRow): string[] => [
  r.service,
  r.category,
  r.workClass,
  r.workType,
  r.detail,
  fmtDate(r.startDate),
  fmtDate(r.dueDate),
  fmtProgress(r.progress),
  fmtDate(r.doneDate),
  fmtHours(r.hours),
];

/** [시트용 복사]: 본문 10칸, 머리글 없음 */
export function rowsToTsv(rows: ReportRow[]): string {
  return rows.map((r) => BODY(r).map(tsvCell).join('\t')).join('\n');
}

/** [비고 복사]: 비고 한 칸, 본문과 같은 줄 순서. 빈 비고도 자리를 지킨다. */
export function notesToTsv(rows: ReportRow[]): string {
  return rows.map((r) => tsvCell(r.note)).join('\n');
}

const HEAD = /^\[(작업 완료|진행 중)\]/;
const stripBullet = (line: string) => line.replace(/^\s*[-*•]\s+/, '');

export function reportMarkdown(kind: ReportKind, start: string, end: string, rows: ReportRow[], memo: string): string {
  const out: string[] = [kind === 'daily' ? `# 일일 업무보고 · ${start}` : `# 주간 업무정리 · ${fmtDate(start)} ~ ${fmtDate(end)}`];
  let group = '';
  let total = 0;
  for (const r of rows) {
    const title = [r.service, r.category, r.workClass].filter((x) => x.trim() !== '').join(' · ');
    if (title !== group) {
      out.push(`## ${title || '(구분 없음)'}`);
      group = title;
    }
    const [head = r.workType, ...rest] = r.detail.split('\n');
    out.push(`- ${head || r.workType}${r.hours !== null ? ` (${fmtHours(r.hours)}H)` : ''}`);
    for (const line of rest) {
      if (!line.trim()) continue;
      // 주간 묶음은 업무마다 줄 머리가 있다. 줄 머리는 같은 깊이의 항목으로 둔다.
      out.push(HEAD.test(line) ? `- ${line}` : `  - ${stripBullet(line)}`);
    }
    if (r.note.trim()) out.push(`  - 비고: ${r.note.replace(/\n/g, ' / ')}`);
    total += r.hours ?? 0;
  }
  out.push(`## 합계 ${fmtHours(total)}H`);
  if (memo.trim()) out.push(memo);
  return out.join('\n') + '\n';
}

export function jsonBytes(v: unknown): number {
  return new TextEncoder().encode(JSON.stringify(v)).length;
}
