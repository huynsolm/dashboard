import { useEffect, useState } from 'react';

// 작은 라우터: history API만 쓴다.
// popstate 리스너는 여기 하나뿐이다. 화면(usePath·useLocation)은 구독자로 알림을 받는다.
// 그래서 이동 막기(편집 중인 보고서 등)가 먼저 판단하고, 거부하면 화면이 바뀌지 않는다.
// 기록마다 순번(history.state.idx)을 두어, 뒤로·앞으로 가기를 거부하면 history.go로 원래 자리에 돌아간다.

type State = { idx: number };
const subs = new Set<() => void>();
let guard: (() => boolean) | null = null;
let curIdx = 0;

function idxOf(state: unknown): number | null {
  const i = (state as Partial<State> | null)?.idx;
  return typeof i === 'number' ? i : null;
}

function init(): void {
  const i = idxOf(history.state);
  if (i === null) history.replaceState({ idx: 0 } satisfies State, '');
  curIdx = i ?? 0;
}
init();

const notify = () => subs.forEach((fn) => fn());

addEventListener('popstate', () => {
  const idx = idxOf(history.state);
  if (idx === null) {
    // 밖에서 들어온 기록(순번 없음): 막지 않고 순번만 붙인다
    curIdx += 1;
    history.replaceState({ idx: curIdx } satisfies State, '');
    notify();
    return;
  }
  if (idx === curIdx) return; // 거부 뒤 원래 자리로 돌아온 이동
  if (guard && !guard()) {
    history.go(curIdx - idx);
    return;
  }
  curIdx = idx;
  notify();
});

/** 이동 전에 물어볼 함수. false를 돌려주면 이동하지 않는다. 화면을 떠날 때 null로 푼다. */
export function setLeaveGuard(fn: (() => boolean) | null): void {
  guard = fn;
}

/** 화면을 떠나도 되는지 이동 막기에 묻는다(로그아웃처럼 주소 이동이 아닌 떠남에 쓴다) */
export function confirmLeave(): boolean {
  return !guard || guard();
}

/** 이동했으면 true, 이동 막기가 거부하면 false */
export function navigate(to: string, opts: { force?: boolean; replace?: boolean } = {}): boolean {
  if (location.pathname + location.search === to) return true;
  if (!opts.force && guard && !guard()) return false;
  if (opts.replace) history.replaceState({ idx: curIdx } satisfies State, '', to);
  else {
    curIdx += 1;
    history.pushState({ idx: curIdx } satisfies State, '', to);
  }
  notify();
  return true;
}

/** 지금 기록의 순번을 유지한 채 주소만 바꾼다(화면 알림 없음). */
export function replaceUrl(to: string): void {
  history.replaceState({ idx: curIdx } satisfies State, '', to);
}

function useRouterTick(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((n) => n + 1);
    subs.add(on);
    return () => {
      subs.delete(on);
    };
  }, []);
}

export function usePath(): string {
  useRouterTick();
  return location.pathname;
}

export function useLocation(): { path: string; search: URLSearchParams } {
  useRouterTick();
  return { path: location.pathname, search: new URLSearchParams(location.search) };
}

// 내부 링크 클릭을 가로채 화면 전환
export function onInternalClick(e: React.MouseEvent<HTMLAnchorElement>): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = e.currentTarget.getAttribute('href');
  if (!href || !href.startsWith('/')) return;
  e.preventDefault();
  if (navigate(href)) scrollTo(0, 0);
}
