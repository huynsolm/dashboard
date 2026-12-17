import { useCallback, useEffect, useRef, useState } from 'react';
import { Desk } from '../office/Desk';
import { DetailPanel } from '../office/DetailPanel';
import { SessionList, SessionPanel } from '../office/SessionPanel';
import { Floor } from '../office/Floor';
import { floorsOf, VIEW_KEY, type CountKey } from '../office/model';
import { TopBar } from '../office/TopBar';
import { WaitingBar } from '../office/WaitingBar';
import { navigate, onInternalClick } from '../router';
import type { OfficeTask, OfficeTool, Seat } from '../types';
import { useOffice } from '../useOffice';
import '../office/office.css';

const DEMO_TEXT = '미리보기 데이터입니다. 실제 AI 활동이 아닙니다';
const mq = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null);

function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(() => !!mq('(prefers-reduced-motion: reduce)')?.matches);
  useEffect(() => {
    const m = mq('(prefers-reduced-motion: reduce)');
    if (!m?.addEventListener) return;
    const on = () => setReduce(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduce;
}

function useHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const on = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return hidden;
}

// 30초마다 경과 시간 글자를 갱신한다
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const ME: OfficeTool = { slug: 'biny', name: 'BINY', kind: 'api', autoCollect: true, connection: 'live', lastActivityAt: null, seats: [] };

// night: 앱의 다크/라이트 상태. 테마 버튼을 누르면 바로 밤/낮 사무실로 바뀐다.
export function Office({ night }: { night: boolean }) {
  const [demo, setDemo] = useState(() => new URLSearchParams(location.search).get('demo') === '1');
  const { office, error, live } = useOffice({ demo });
  const [filter, setFilter] = useState<CountKey | null>(null);
  // 고른 자리. 실시간 갱신이 오면 같은 업무를 현재 데이터에서 다시 찾는다(없으면 마지막 모습 유지).
  const [picked, setPicked] = useState<{ seat: Seat; tool: OfficeTool } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  // 좁은 화면의 '세션 목록' 아래 창
  // 열리면 닫기 버튼으로 포커스를 옮기고 배경을 inert로 막는다. 닫으면 '세션 목록' 버튼으로 돌려준다
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const sessionsBtn = useRef<HTMLButtonElement>(null);
  const sheetClose = useRef<HTMLButtonElement>(null);
  const fromSheet = useRef(false); // 상세 창을 아래 창에서 열었는지(닫으면 '세션 목록' 버튼으로 돌아감)
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!sessionsOpen) {
      if (wasOpen.current && !picked) sessionsBtn.current?.focus();
      wasOpen.current = false;
      return;
    }
    wasOpen.current = true;
    sheetClose.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSessionsOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // picked는 닫는 순간의 값만 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsOpen]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else setRefreshKey((k) => k + 1);
  }, [office]);
  const reduce = useReducedMotion();
  const hidden = useHidden();
  const now = useNow();

  // 미리보기와 실제 데이터가 섞이지 않게, 전환할 때 고른 자리와 강조를 지운다
  const toggleDemo = (on: boolean) => {
    setPicked(null);
    setFilter(null);
    setDemo(on);
    history.replaceState(null, '', on ? '/?demo=1' : '/');
  };
  const toBoard = () => {
    localStorage.setItem(VIEW_KEY, 'board');
    navigate('/board');
  };
  const open = (seat: Seat, tool: OfficeTool) => seat.task && setPicked({ seat, tool });
  const detail = (t: OfficeTask) => {
    const found = office?.tools.flatMap((tool) => tool.seats.filter((s) => s.task?.id === t.id).map((seat) => ({ seat, tool })))[0];
    const tool = office?.tools.find((x) => x.slug === t.tool) ?? { ...ME, slug: t.tool, name: t.toolName };
    setPicked(found ?? { seat: { sessionId: t.sessionId, seatNo: 1, task: t, justDone: false }, tool });
  };
  const close = useCallback(() => setPicked(null), []);
  useEffect(() => {
    if (!picked) fromSheet.current = false;
  }, [picked]);
  // 같은 업무인지는 번호·도구·시작 시각을 모두 맞춰 본다(지운 번호가 다시 쓰여도 다른 업무로 바뀌지 않게)
  const same = (a: OfficeTask | null, b: OfficeTask | null) => !!a && !!b && a.id === b.id && a.tool === b.tool && a.startedAt === b.startedAt;
  const current = picked && office?.tools.flatMap((tool) => tool.seats.filter((s) => same(s.task, picked.seat.task)).map((seat) => ({ seat, tool })))[0];
  const shown = current ?? picked;

  // 고정된 위쪽 메뉴·아래 메뉴·기다리는 업무 바의 실제 높이를 CSS 변수로 넘긴다.
  // 미리보기 띠는 위쪽 메뉴 바로 아래에 붙고, 좁은 화면의 본문은 기다리는 업무 바만큼 아래 여백을 둔다.
  const root = useRef<HTMLDivElement>(null);
  const loaded = !!office;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const targets: [string, Element | null][] = [
      ['--top-h', document.querySelector('.top')],
      ['--menu-h', document.querySelector('.menu')],
      ['--wait-h', el.querySelector('.waiting-bar')],
    ];
    const measure = () => {
      for (const [name, t] of targets) if (t) el.style.setProperty(name, `${Math.ceil(t.getBoundingClientRect().height)}px`);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      for (const [, t] of targets) if (t) ro.observe(t);
      return () => ro.disconnect();
    }
    // ResizeObserver가 없는 브라우저: 화면 크기가 바뀌거나 무언가를 누른 뒤(전체 보기·접기) 다시 잰다
    const later = () => requestAnimationFrame(measure);
    window.addEventListener('resize', later);
    el.addEventListener('click', later);
    return () => {
      window.removeEventListener('resize', later);
      el.removeEventListener('click', later);
    };
  }, [loaded]);

  // 아래 창이나 상세 창이 열린 동안은 모달: 오피스 배경과 앱 위쪽 메뉴를 inert로 막는다
  const modal = sessionsOpen || !!shown;
  useEffect(() => {
    if (!modal) return;
    const top = document.querySelector('header.top');
    top?.setAttribute('inert', '');
    return () => top?.removeAttribute('inert');
  }, [modal]);

  const cls = ['office', reduce ? 'motion-off' : '', hidden ? 'paused' : '', night ? 'night' : 'day', demo ? 'is-demo' : ''].filter(Boolean).join(' ');
  return (
    <div className={cls} ref={root}>
      {/* 아래 창이 열린 동안 배경은 키보드·마우스로 닿지 않는다(display: contents라 배치는 그대로) */}
      <div className="office-main" inert={modal}>
      {demo && (
        <div className="demo-banner" role="status" aria-label="미리보기 안내">
          {DEMO_TEXT}
        </div>
      )}
      <TopBar office={office} live={live} demo={demo} filter={filter} onFilter={setFilter} onDemo={toggleDemo} onBoard={toBoard} />
      {office && (
        <button type="button" ref={sessionsBtn} className="btn sessions-btn" aria-haspopup="dialog" aria-expanded={sessionsOpen} onClick={() => setSessionsOpen(true)}>
          세션 목록
        </button>
      )}
      {error && <p className="error">{error}</p>}
      {office && (
        <>
          <div className="office-body">
            <div className={`building${filter ? ' filtering' : ''}`}>
              {floorsOf(office).map((f) => (
                <Floor key={f.id} id={f.id} label={f.label} tools={f.tools} now={now} demo={demo} filter={filter} night={night} onOpen={open} />
              ))}
              <section className="floor floor-lobby" aria-labelledby="floor-lobby">
                <header className="floor-head">
                  <h2 id="floor-lobby">
                    <span className="floor-no">1F</span> <span className="floor-name">대표실</span>
                  </h2>
                </header>
                <div className="floor-room lobby-room">
                  <Desk tool={ME} seat={{ sessionId: null, seatNo: 1, task: null, justDone: false }} now={now} demo={demo} onOpen={() => {}} highlight={false} />
                  <div className="lobby-stats">
                    <span className="lobby-stat">
                      기다리는 것 <b className="num">{office.waitingForMe.length}</b>
                    </span>
                    <a className="lobby-stat" href="/board" onClick={onInternalClick}>
                      오늘 마감 <b className="num">{office.summary.todayTodos}</b>
                    </a>
                  </div>
                </div>
              </section>
            </div>
            <SessionPanel office={office} onOpen={open} />
          </div>
          <WaitingBar tasks={office.waitingForMe} now={now} demo={demo} onDetail={detail} />
        </>
      )}
      </div>
      {sessionsOpen && office && (
        <>
          <div className="panel-backdrop" onMouseDown={() => setSessionsOpen(false)} />
          <div className="detail-panel sheet session-sheet" role="dialog" aria-modal="true" aria-label="세션 목록">
            <header className="panel-head">
              <h2>세션 목록</h2>
              <button type="button" ref={sheetClose} className="btn small ghost" aria-label="닫기" onClick={() => setSessionsOpen(false)}>
                ✕
              </button>
            </header>
            <SessionList
              office={office}
              onOpen={(s, t) => {
                fromSheet.current = true;
                setSessionsOpen(false);
                open(s, t);
              }}
            />
          </div>
        </>
      )}
      {shown && <DetailPanel key={`${demo ? 'demo' : 'real'}-${picked!.tool.slug}-${picked!.seat.task?.id ?? 'none'}-${picked!.seat.task?.startedAt ?? ''}`} taskId={shown.seat.task?.id ?? null} seat={shown.seat} tool={shown.tool} demo={demo} refreshKey={refreshKey} onClose={close} returnTo={fromSheet.current ? sessionsBtn.current : null} />}
    </div>
  );
}
