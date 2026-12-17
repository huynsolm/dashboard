import { useEffect, useState } from 'react';
import { Desk } from '../office/Desk';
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

const isNight = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : !!mq('(prefers-color-scheme: dark)')?.matches;
};

const ME: OfficeTool = { slug: 'biny', name: 'BINY', kind: 'api', autoCollect: true, connection: 'live', lastActivityAt: null, seats: [] };

export function Office() {
  const [demo, setDemo] = useState(() => new URLSearchParams(location.search).get('demo') === '1');
  const { office, error, live } = useOffice({ demo });
  const [filter, setFilter] = useState<CountKey | null>(null);
  const [, setSelected] = useState<number | null>(null);
  const reduce = useReducedMotion();
  const hidden = useHidden();
  const now = useNow();
  const night = isNight();

  const toggleDemo = (on: boolean) => {
    setDemo(on);
    history.replaceState(null, '', on ? '/?demo=1' : '/');
  };
  const toBoard = () => {
    localStorage.setItem(VIEW_KEY, 'board');
    navigate('/board');
  };
  const open = (s: Seat) => s.task && setSelected(s.task.id);
  const detail = (t: OfficeTask) => setSelected(t.id);

  const cls = ['office', reduce ? 'motion-off' : '', hidden ? 'paused' : '', night ? 'night' : 'day', demo ? 'is-demo' : ''].filter(Boolean).join(' ');
  return (
    <div className={cls}>
      {demo && (
        <div className="demo-banner" role="status" aria-label="미리보기 안내">
          {DEMO_TEXT}
        </div>
      )}
      <TopBar office={office} live={live} demo={demo} filter={filter} onFilter={setFilter} onDemo={toggleDemo} onBoard={toBoard} />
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
                  <h2 id="floor-lobby">1F 대표실</h2>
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
          </div>
          <WaitingBar tasks={office.waitingForMe} now={now} demo={demo} onDetail={detail} />
        </>
      )}
    </div>
  );
}
