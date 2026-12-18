import { test, expect } from 'vitest';
import { fmtDate, fmtProgress, fmtHours, guardFormula, tsvCell, rowsToTsv, notesToTsv, reportMarkdown, jsonBytes } from '../src/work/sheet';
import type { ReportRow } from '../src/work/types';

const row = (over: Partial<ReportRow> = {}): ReportRow => ({
  service: '서비스1',
  category: '',
  workClass: '',
  workType: '팝업 교체',
  detail: '',
  startDate: null,
  dueDate: null,
  progress: null,
  doneDate: null,
  hours: null,
  note: '',
  source: { workItemIds: [], entryIds: [] },
  ...over,
});

test.each([
  ['=1+1', "'=1+1"], ['@x', "'@x"], ['-3', "'-3"], ['+A1', "'+A1"], ['- 1+1', "'- 1+1"], ['+ 100', "'+ 100"],
  ['- SUM(A1)', "'- SUM(A1)"], ['  =1+1', "'  =1+1"], ['\t=1', "'=1"], ['- .5', "'- .5"], ['- (1)', "'- (1)"],
  ['- 항목', '- 항목'], ['+ 항목', '+ 항목'], ['[작업 완료] 고객A - 팝업', '[작업 완료] 고객A - 팝업'], ['', ''], ['일반 업무', '일반 업무'],
])('guardFormula(%j)', (input, want) => expect(guardFormula(input)).toBe(want));

test('guardFormula strips leading newlines and control characters', () => {
  expect(guardFormula('\n\u0007abc')).toBe('abc');
  expect(guardFormula('\r\n=1')).toBe("'=1");
});

test('tsvCell quotes tabs, newlines and quotes and normalizes CRLF', () => {
  expect(tsvCell('a\r\nb')).toBe('"a\nb"');
  expect(tsvCell('a\rb')).toBe('"a\nb"');
  expect(tsvCell('say "hi"')).toBe('"say ""hi"""');
  expect(tsvCell('a\tb')).toBe('"a\tb"');
  expect(tsvCell('- 1\n- 2')).toBe(`"'- 1\n- 2"`);
});

test('rowsToTsv writes 10 cells per row with formats and empty cells', () => {
  const out = rowsToTsv([
    row({ category: '운영 관리', workClass: '운영', detail: '[진행 중] 팝업 교체', startDate: '2026-12-07', dueDate: '2027-01-02', progress: 50, hours: 1.5 }),
    row({ dueDate: '2026-12-07' }),
  ]);
  const lines = out.split('\n');
  expect(lines).toHaveLength(2);
  expect(lines[0]).toBe('서비스1\t운영 관리\t운영\t팝업 교체\t[진행 중] 팝업 교체\t12/7\t1/2\t50%\t\t1.5');
  expect(lines[1].split('\t')).toHaveLength(10);
  expect(lines[1]).toBe('서비스1\t\t\t팝업 교체\t\t\t12/7\t\t\t');
});

test('rowsToTsv keeps multi-line details in one quoted cell', () => {
  expect(rowsToTsv([row({ detail: 'a\nb', doneDate: '2026-12-18', progress: 100, hours: 2 })])).toBe('서비스1\t\t\t팝업 교체\t"a\nb"\t\t\t100%\t12/18\t2');
});

test('notesToTsv keeps empty first, middle and last notes in place', () => {
  expect(notesToTsv([row(), row({ note: 'b' }), row()])).toBe('\nb\n');
  expect(notesToTsv([row({ note: '=x' }), row({ note: 'a\nb' })])).toBe(`'=x\n"a\nb"`);
});

test('formats', () => {
  expect(fmtDate('2026-12-07')).toBe('12/7');
  expect(fmtDate('2027-01-02')).toBe('1/2');
  expect(fmtDate(null)).toBe('');
  expect(fmtProgress(100)).toBe('100%');
  expect(fmtProgress(0)).toBe('0%');
  expect(fmtProgress(null)).toBe('');
  expect(fmtHours(1.5)).toBe('1.5');
  expect(fmtHours(2)).toBe('2');
  expect(fmtHours(0.30000000000000004)).toBe('0.3');
  expect(fmtHours(null)).toBe('');
});

test('reportMarkdown groups by service, category and class and omits empty parts', () => {
  const md = reportMarkdown(
    'daily',
    '2026-12-18',
    '2026-12-18',
    [
      row({ category: '운영 관리', workClass: '운영', detail: '[작업 완료] 고객A - 팝업 교체 : 12월 팝업 게시\n- PC\n모바일', hours: 1.5, note: '비고1' }),
      row({ category: '운영 관리', workClass: '운영', detail: '[진행 중] 배너', hours: 5 }),
      row({ service: '서비스2', detail: '[진행 중] 내부 업무', hours: null }),
    ],
    '메모 줄',
  );
  expect(md).toBe(
    [
      '# 일일 업무보고 · 2026-12-18',
      '## 서비스1 · 운영 관리 · 운영',
      '- [작업 완료] 고객A - 팝업 교체 : 12월 팝업 게시 (1.5H)',
      '  - PC',
      '  - 모바일',
      '  - 비고: 비고1',
      '- [진행 중] 배너 (5H)',
      '## 서비스2',
      '- [진행 중] 내부 업무',
      '## 합계 6.5H',
      '메모 줄',
      '',
    ].join('\n'),
  );
  expect(reportMarkdown('weekly', '2026-12-14', '2026-12-18', [], '').split('\n')[0]).toBe('# 주간 업무정리 · 12/14 ~ 12/18');
});

test('weekly markdown keeps each item head line at the top level', () => {
  const md = reportMarkdown('weekly', '2026-12-14', '2026-12-18', [row({ detail: '[진행 중] A\n- PC\n[작업 완료] B', hours: 3 })], '');
  expect(md.split('\n').slice(2, 5)).toEqual(['- [진행 중] A (3H)', '  - PC', '- [작업 완료] B']);
});

test('jsonBytes counts UTF-8', () => expect(jsonBytes('가')).toBe(5));
