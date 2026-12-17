import { test, expect } from 'vitest';
import { elapsedText, floorsOf, foldSeats, initialView, seatLook, seatName, sessionGroups } from '../src/office/model';
import { office, otask, otool, seat } from './fixtures';
import type { DisplayStatus } from '../src/types';

const NOW = new Date('2026-12-16T03:00:00.000Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

test('kind로 층을 나눈다', () => {
  const o = office({
    tools: [otool({ slug: 'h', kind: 'server' }), otool({ slug: 'g', kind: 'chat' }), otool({ slug: 'c', kind: 'coding' }), otool({ slug: 'a', kind: 'api' })],
  });
  const f = floorsOf(o);
  expect(f.map((x) => [x.id, x.label, x.tools.map((t) => t.slug)])).toEqual([
    ['dev', '4F 개발팀', ['c']],
    ['research', '3F 리서치팀', ['g']],
    ['automation', '2F 자동화팀', ['h', 'a']],
  ]);
});

test.each<[DisplayStatus, string, string, boolean]>([
  ['running', 'type', '작업 중', false],
  ['approval', 'raise', '승인 대기', true],
  ['waiting', 'look', '응답 대기', true],
  ['error', 'alert', '오류', true],
  ['stale', 'doze', '무소식(확인 필요)', true],
  ['unconfirmed', 'doze', '완료 확인 필요', true],
  ['done', 'sleep', '쉬는 중', false],
  ['canceled', 'sleep', '쉬는 중', false],
])('상태별 포즈와 글자: %s', (status, pose, text, waits) => {
  expect(seatLook(otool(), seat({ task: otask({ displayStatus: status }) }))).toEqual({ pose, text, waitsForMe: waits });
});

test('방금 완료는 done 포즈', () => {
  expect(seatLook(otool(), seat({ task: otask({ displayStatus: 'done' }), justDone: true }))).toEqual({ pose: 'done', text: '방금 완료', waitsForMe: false });
});

test('세션은 있지만 업무가 없으면 쉬는 중', () => {
  expect(seatLook(otool(), seat())).toEqual({ pose: 'sleep', text: '쉬는 중', waitsForMe: false });
});

test('충돌이면 running이어도 나를 기다린다', () => {
  expect(seatLook(otool(), seat({ task: otask({ conflict: true }) })).waitsForMe).toBe(true);
});

test('수동 도구는 업무가 running이어도 sleep', () => {
  const t = otool({ autoCollect: false, connection: 'manual', kind: 'chat' });
  expect(seatLook(t, seat({ sessionId: null, task: otask({ displayStatus: 'running' }) }))).toEqual({ pose: 'sleep', text: '수동 기록', waitsForMe: false });
});

test("미연결은 empty와 '미연결 · 연동 전'", () => {
  expect(seatLook(otool({ connection: 'offline' }), seat({ sessionId: null }))).toEqual({ pose: 'empty', text: '미연결 · 연동 전', waitsForMe: false });
});

test('5개 이하는 접지 않고, 6개면 4개와 hidden 2, 펼치면 6개', () => {
  const mk = (n: number) => Array.from({ length: n }, (_, i) => seat({ seatNo: i + 1 }));
  expect(foldSeats(mk(5), false)).toEqual({ visible: mk(5), hidden: 0 });
  const six = foldSeats(mk(6), false);
  expect(six.visible.map((s) => s.seatNo)).toEqual([1, 2, 3, 4]);
  expect(six.hidden).toBe(2);
  expect(foldSeats(mk(6), true)).toEqual({ visible: mk(6), hidden: 0 });
});

test('seatName의 #2', () => {
  expect(seatName(otool(), seat({ seatNo: 1 }))).toBe('Claude Code');
  expect(seatName(otool(), seat({ seatNo: 2 }))).toBe('Claude Code #2');
});

test('elapsedText', () => {
  expect(elapsedText(otask({ displayStatus: 'running', startedAt: ago(23) }), NOW)).toBe('23분째');
  expect(elapsedText(otask({ displayStatus: 'running', startedAt: ago(125) }), NOW)).toBe('2시간 5분째');
  expect(elapsedText(otask({ displayStatus: 'running', startedAt: ago(0.2) }), NOW)).toBe('방금 시작');
  expect(elapsedText(otask({ displayStatus: 'waiting', lastEventAt: ago(10) }), NOW)).toBe('10분 전');
  expect(elapsedText(otask({ displayStatus: 'waiting', lastEventAt: ago(0.5) }), NOW)).toBe('방금');
  expect(elapsedText(otask({ displayStatus: 'waiting', lastEventAt: ago(190) }), NOW)).toBe('3시간 전');
});

test('sessionGroups: 프로젝트 가나다순, 프로젝트 없음은 맨 끝, 업무 없는 자리는 제외', () => {
  const o = office({
    tools: [
      otool({ seats: [seat({ task: otask({ id: 1, projectName: null }) }), seat({ seatNo: 2, task: otask({ id: 2, projectName: '하늘' }) }), seat({ seatNo: 3 })] }),
      otool({ slug: 'codex', name: 'Codex', seats: [seat({ task: otask({ id: 3, projectName: '가람' }) }), seat({ seatNo: 2, task: otask({ id: 4, projectName: '하늘' }) })] }),
    ],
  });
  const g = sessionGroups(o);
  expect(g.map((x) => [x.project, x.items.map((i) => i.seat.task!.id)])).toEqual([
    ['가람', [3]],
    ['하늘', [2, 4]],
    ['프로젝트 없음', [1]],
  ]);
});

test('initialView', () => {
  expect(initialView('/', 'board')).toBe('/board');
  expect(initialView('/', 'office')).toBeNull();
  expect(initialView('/', null)).toBeNull();
  expect(initialView('/tools', 'board')).toBeNull();
});

test('seatCategory는 위쪽 개수와 같은 기준', async () => {
  const { seatCategory } = await import('../src/office/model');
  expect(seatCategory(otool(), seat({ task: otask({ displayStatus: 'running' }) }))).toBe('running');
  expect(seatCategory(otool(), seat({ task: otask({ displayStatus: 'approval' }) }))).toBe('waiting');
  expect(seatCategory(otool(), seat({ task: otask({ displayStatus: 'waiting' }) }))).toBe('waiting');
  expect(seatCategory(otool(), seat({ task: otask({ displayStatus: 'error' }) }))).toBe('error');
  expect(seatCategory(otool(), seat({ task: otask({ displayStatus: 'stale' }) }))).toBe('attention');
  expect(seatCategory(otool(), seat())).toBe('idle');
  expect(seatCategory(otool({ connection: 'offline' }), seat())).toBe('offline');
  expect(seatCategory(otool({ autoCollect: false, connection: 'manual' }), seat({ task: otask({ displayStatus: 'waiting' }) }))).toBe('idle');
});

test('미리보기 주소는 저장된 보드 보기보다 우선', () => {
  expect(initialView('/', 'board', '?demo=1')).toBeNull();
  expect(initialView('/', 'board', '?x=1')).toBe('/board');
});
