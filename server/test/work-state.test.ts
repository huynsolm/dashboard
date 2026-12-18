import { test, expect } from 'vitest';
import { stateAt, reopenProgress, type EntryLite, type EntryStatus } from '../src/work/state.js';

const e = (date: string, status: EntryStatus, progress: number): EntryLite => ({ date, status, progress });

test.each([
  ['no entries, planned', [], true, undefined, { status: 'planned', progress: 0, doneDate: null }],
  ['no entries, not planned', [], false, undefined, { status: 'doing', progress: 0, doneDate: null }],
  ['latest doing wins over older edits', [e('2026-12-14', 'doing', 40), e('2026-12-15', 'doing', 70)], false, undefined, { status: 'doing', progress: 70, doneDate: null }],
  ['done after doing', [e('2026-12-14', 'doing', 30), e('2026-12-15', 'done', 100)], false, undefined, { status: 'done', progress: 100, doneDate: '2026-12-15' }],
  ['earlier entry added after done keeps done', [e('2026-12-15', 'done', 100), e('2026-12-13', 'doing', 10)], false, undefined, { status: 'done', progress: 100, doneDate: '2026-12-15' }],
  ['more done entries do not push done date', [e('2026-12-15', 'done', 100), e('2026-12-16', 'done', 100)], false, undefined, { status: 'done', progress: 100, doneDate: '2026-12-15' }],
  ['done with no doing uses first done', [e('2026-12-15', 'done', 100)], true, undefined, { status: 'done', progress: 100, doneDate: '2026-12-15' }],
  ['reopened later', [e('2026-12-15', 'done', 100), e('2026-12-17', 'doing', 80)], false, undefined, { status: 'doing', progress: 80, doneDate: null }],
  ['re-done after reopen', [e('2026-12-15', 'done', 100), e('2026-12-17', 'doing', 80), e('2026-12-18', 'done', 100)], false, undefined, { status: 'done', progress: 100, doneDate: '2026-12-18' }],
  ['asOf sees the past', [e('2026-12-15', 'done', 100), e('2026-12-17', 'doing', 80)], false, '2026-12-16', { status: 'done', progress: 100, doneDate: '2026-12-15' }],
  ['asOf before any entry falls back', [e('2026-12-15', 'doing', 20)], true, '2026-12-14', { status: 'planned', progress: 0, doneDate: null }],
])('%s', (_n, entries, planned, asOf, want) => expect(stateAt(entries as EntryLite[], planned as boolean, asOf as string | undefined)).toEqual(want));

test('reopenProgress uses the last doing before the date', () => {
  expect(reopenProgress([e('2026-12-14', 'doing', 60), e('2026-12-15', 'done', 100)], '2026-12-15')).toBe(60);
  expect(reopenProgress([e('2026-12-15', 'done', 100)], '2026-12-15')).toBe(0);
  expect(reopenProgress([e('2026-12-14', 'doing', 40), e('2026-12-15', 'done', 100), e('2026-12-17', 'doing', 80)], '2026-12-15')).toBe(40);
});
