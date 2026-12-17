import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { demoOffice } from '../src/office/demo';
import { office, otask, otool, seat } from './fixtures';
import type { Office as OfficeData } from '../src/types';

let data: OfficeData;
vi.mock('../src/api', () => ({
  get: vi.fn(async () => data),
  post: vi.fn(),
  recordOpen: vi.fn(),
}));
import { Office } from '../src/pages/Office';

class FakeES {
  addEventListener() {}
  close() {}
}

function setMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((q: string) => ({ matches: reduce && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })),
  );
}

beforeEach(() => {
  data = demoOffice(0, new Date());
  vi.stubGlobal('EventSource', FakeES);
  setMotion(false);
  history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
});

const DEMO_TEXT = '미리보기 데이터입니다. 실제 AI 활동이 아닙니다';

test('층 제목 4개가 보인다', async () => {
  render(<Office night={false} />);
  for (const t of ['4F 개발팀', '3F 리서치팀', '2F 자동화팀', '1F 대표실']) expect(await screen.findByRole('heading', { name: t })).toBeTruthy();
});

test('캐릭터 버튼의 aria-label에 이름·상태 글자·제목이 들어간다', async () => {
  render(<Office night={false} />);
  expect(await screen.findByRole('button', { name: 'Claude Code #3, 승인 대기, 배포 스크립트 수정' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Antigravity, 미연결 · 연동 전' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^Gemini, 수동 기록/ })).toBeTruthy();
});

test('+2 배지를 누르면 6명이 보인다', async () => {
  const { container } = render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  const building = within(container.querySelector('.building') as HTMLElement);
  expect(building.getAllByRole('button', { name: /^Claude Code/ })).toHaveLength(4);
  fireEvent.click(building.getByRole('button', { name: '+2 더 보기' }));
  expect(building.getAllByRole('button', { name: /^Claude Code/ })).toHaveLength(6);
});

test('실제 데이터일 때는 미리보기 띠가 없다', async () => {
  render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  expect(screen.queryByText(DEMO_TEXT)).toBeNull();
});

test('미리보기 띠 문구가 정확히 보인다', async () => {
  history.replaceState(null, '', '/?demo=1');
  render(<Office night={false} />);
  expect((await screen.findByRole('status', { name: '미리보기 안내' })).textContent).toBe(DEMO_TEXT);
});

test('미리보기 스위치로 켜고 끈다', async () => {
  render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  fireEvent.click(screen.getByRole('switch', { name: '미리보기' }));
  expect(screen.getByText(DEMO_TEXT)).toBeTruthy();
  expect(location.search).toBe('?demo=1');
  fireEvent.click(screen.getByRole('switch', { name: '미리보기' }));
  expect(screen.queryByText(DEMO_TEXT)).toBeNull();
});

test('미리보기 중에는 링크·복사 버튼이 비활성', async () => {
  history.replaceState(null, '', '/?demo=1');
  render(<Office night={false} />);
  const bar = await screen.findByRole('region', { name: '나를 기다리는 업무' });
  fireEvent.click(within(bar).getByRole('button', { name: '전체 보기' }));
  expect(bar.querySelectorAll('a[href^="https://"]')).toHaveLength(0);
  const copies = within(bar).getAllByRole('button', { name: /복사/ });
  expect(copies.length).toBeGreaterThan(0);
  for (const b of copies) expect((b as HTMLButtonElement).disabled).toBe(true);
  for (const b of within(bar).getAllByRole('button', { name: 'PR' })) expect((b as HTMLButtonElement).disabled).toBe(true);
});

test('실제 데이터에서는 링크가 열린다', async () => {
  render(<Office night={false} />);
  const bar = await screen.findByRole('region', { name: '나를 기다리는 업무' });
  expect(bar.querySelectorAll('a[href^="https://example.com"]').length).toBeGreaterThan(0);
});

test('긴 제목은 한 줄로 줄이고 title 속성에 전체', async () => {
  const long = '아주 '.repeat(40) + '긴 제목';
  data = office({ tools: [otool({ seats: [seat({ task: otask({ title: long }) })] })] });
  render(<Office night={false} />);
  const el = await screen.findByTitle(long);
  expect(el.classList.contains('one-line')).toBe(true);
});

test("기다리는 업무가 없으면 '지금 기다리는 것 없음'", async () => {
  data = office({ tools: [otool()] });
  render(<Office night={false} />);
  expect(await screen.findByText('지금 기다리는 것 없음')).toBeTruthy();
});

test('1F 대표실에 기다리는 것 수와 오늘 마감 링크', async () => {
  data = demoOffice(0, new Date());
  render(<Office night={false} />);
  const lobby = (await screen.findByRole('heading', { name: '1F 대표실' })).closest('section')!;
  expect(lobby.textContent).toContain(`기다리는 것 ${data.waitingForMe.length}`);
  expect(within(lobby).getByRole('link', { name: /오늘 마감 2/ }).getAttribute('href')).toBe('/board');
});

test('개수 칩을 누르면 그 상태의 자리만 강조하고 다시 누르면 해제', async () => {
  const { container } = render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  fireEvent.click(screen.getByRole('button', { name: '+2 더 보기' }));
  const chip = screen.getByRole('button', { name: /^작업 / });
  fireEvent.click(chip);
  expect(chip.getAttribute('aria-pressed')).toBe('true');
  expect(container.querySelector('.building')!.classList.contains('filtering')).toBe(true);
  expect(container.querySelectorAll('.seat.hl').length).toBe(data.counts.running);
  fireEvent.click(chip);
  expect(container.querySelectorAll('.seat.hl').length).toBe(0);
});

test('동작 줄이기면 .motion-off', async () => {
  setMotion(true);
  const { container } = render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  expect(container.querySelector('.office')!.classList.contains('motion-off')).toBe(true);
});

test('탭이 숨으면 .paused', async () => {
  const { container } = render(<Office night={false} />);
  await screen.findByRole('heading', { name: '4F 개발팀' });
  expect(container.querySelector('.office')!.classList.contains('paused')).toBe(false);
  Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(container.querySelector('.office')!.classList.contains('paused')).toBe(true);
});
