import { useCallback, useEffect, useRef, useState } from 'react';
import { get, put } from '../api';
import { CopyButton } from '../components/CopyButton';
import { navigate, onInternalClick, useLocation } from '../router';
import { useLive } from '../useLive';
import { aiLine, appendLine } from '../work/aiLine';
import { addDays, dayLabel, isDay, kstToday } from '../work/dates';
import { EntryEditor } from '../work/EntryEditor';
import { fmtDate, fmtHours, notesToTsv, rowsToTsv } from '../work/sheet';
import type { AiTask, PendingItem, ReportData, TodayData, WorkItem, WorkState } from '../work/types';
import { WorkForm } from './WorkForm';

export const STATUS_LABEL: Record<WorkState['status'], string> = { planned: '예정', doing: '진행', done: '완료' };

function ItemTitle({ item }: { item: WorkItem }) {
  return (
    <>
      {item.tags.length > 0 && <span className="muted">{item.tags.join(', ')} </span>}
      <strong>{item.workType}</strong>
      {item.summary && <span className="muted"> {item.summary}</span>}
    </>
  );
}

export function Today() {
  const { search } = useLocation();
  const q = search.get('date');
  const date = isDay(q) ? q : kstToday();
  const [data, setData] = useState<TodayData | null>(null);
  const [morePending, setMorePending] = useState<PendingItem[]>([]);
  const [pendingNext, setPendingNext] = useState<string | null>(null);
  const [ai, setAi] = useState<AiTask[]>([]);
  const [aiNext, setAiNext] = useState<string | null>(null);
  const [report, setReport] = useState<ReportData | null>(null);
  const [editing, setEditing] = useState<Set<number>>(new Set()); // 기록 고치기가 열린 업무 id
  const [showForm, setShowForm] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [msg, setMsg] = useState('');
  const dateRef = useRef(date);
  dateRef.current = date;

  const load = useCallback(() => {
    const d = dateRef.current;
    get<TodayData>(`/api/today?date=${d}`)
      .then((t) => {
        if (t.date !== dateRef.current) return;
        setData(t);
        setPendingNext(t.pendingNext);
        setMorePending([]);
      })
      .catch((e) => d === dateRef.current && setMsg(e instanceof Error ? e.message : '불러오지 못했습니다'));
    get<{ tasks: AiTask[]; next: string | null }>(`/api/ai-activity?date=${d}`)
      .then((r) => {
        if (d !== dateRef.current) return;
        setAi(r.tasks);
        setAiNext(r.next);
      })
      .catch(() => {});
    get<ReportData>(`/api/reports/daily?start=${d}`)
      .then((r) => d === dateRef.current && setReport(r))
      .catch(() => d === dateRef.current && setReport(null));
  }, []);

  useEffect(() => {
    // 날짜가 바뀌면 지난 날짜의 보고서·목록을 바로 비운다(늦게 온 응답이 새 날짜에 섞이지 않게)
    setData(null);
    setReport(null);
    setAi([]);
    setAiNext(null);
    setMorePending([]);
    setPendingNext(null);
    setEditing(new Set());
    setMsg('');
    load();
  }, [date, load]);
  useLive(load);

  const go = (d: string) => navigate(`/today?date=${d}`);
  const open = (itemId: number) => setEditing((s) => new Set(s).add(itemId));
  const close = (itemId: number) => {
    setEditing((s) => {
      const n = new Set(s);
      n.delete(itemId);
      return n;
    });
    load();
  };

  const addRecord = async (itemId: number) => {
    try {
      await put(`/api/work-items/${itemId}/entries/${date}`, { status: 'doing' });
      open(itemId);
      load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '기록을 만들지 못했습니다');
    }
  };

  const fail = (e: unknown, fallback: string) => setMsg(e instanceof Error ? e.message : fallback);
  const loadMorePending = async () => {
    if (!pendingNext) return;
    const d = date;
    try {
      const t = await get<TodayData>(`/api/today?date=${d}&pendingCursor=${encodeURIComponent(pendingNext)}`);
      if (d !== dateRef.current) return;
      setMorePending((x) => [...x, ...t.pending]);
      setPendingNext(t.pendingNext);
    } catch (e) {
      if (d === dateRef.current) fail(e, '더 불러오지 못했습니다');
    }
  };
  const loadMoreAi = async () => {
    if (!aiNext) return;
    const d = date;
    try {
      const r = await get<{ tasks: AiTask[]; next: string | null }>(`/api/ai-activity?date=${d}&cursor=${encodeURIComponent(aiNext)}`);
      if (d !== dateRef.current) return;
      setAi((x) => [...x, ...r.tasks]);
      setAiNext(r.next);
    } catch (e) {
      if (d === dateRef.current) fail(e, '더 불러오지 못했습니다');
    }
  };

  const entries = data?.entries ?? [];
  const pending = [...(data?.pending ?? []), ...morePending];
  const choices: WorkItem[] = [...entries.map((e) => e.item), ...pending.map((p) => p.item)].filter((it, i, all) => all.findIndex((x) => x.id === it.id) === i);

  const addAi = async (t: AiTask, itemId: number) => {
    const cur = entries.find((e) => e.item.id === itemId)?.entry;
    try {
      await put(`/api/work-items/${itemId}/entries/${date}`, { status: cur?.status ?? 'doing', detail: appendLine(cur?.detail ?? '', aiLine(t)) });
      load();
    } catch (e) {
      fail(e, '기록에 보태지 못했습니다');
    }
  };
  const linkAi = async (t: AiTask, itemId: number) => {
    try {
      await put(`/api/work-items/${itemId}/tasks/${t.id}`, {});
      load();
    } catch (e) {
      fail(e, '연결하지 못했습니다');
    }
  };

  const total = data?.totalHours ?? 0;
  const target = data?.targetHours ?? 8;
  // 지금 날짜의 보고서일 때만 복사한다
  const dayReport = report && report.start === date ? report : null;
  const rows = dayReport?.rows ?? [];
  const doneCount = entries.filter((e) => e.entry.status === 'done').length;

  return (
    <div className="today work-page">
      <div className="card-head">
        <div className="row">
          <button className="btn small" aria-label="이전 날" onClick={() => go(addDays(date, -1))}>
            ◀
          </button>
          <h1 className="day-title">{dayLabel(date)}</h1>
          <button className="btn small" aria-label="다음 날" onClick={() => go(addDays(date, 1))}>
            ▶
          </button>
          <button className="btn small ghost" onClick={() => go(kstToday())}>
            오늘
          </button>
        </div>
        <div className="row">
          <button className="btn small" onClick={() => setShowSearch((v) => !v)}>
            업무 찾기
          </button>
          <button className="btn small primary" onClick={() => setShowForm(true)}>
            + 업무 등록
          </button>
        </div>
      </div>

      {showSearch && <WorkSearch date={date} />}
      {showForm && (
        <WorkForm
          date={date}
          onSaved={(_id, again) => {
            if (!again) setShowForm(false);
            load();
          }}
          onCancel={() => setShowForm(false)}
        />
      )}
      {msg && <p className="notice">{msg}</p>}

      <section className="card">
        <p className="row wrap">
          투입 <span className={`total ${total > target ? 'over' : ''}`}>{`${fmtHours(total)} / ${fmtHours(target)} H`}</span>
          <meter min={0} max={Math.max(target, total)} value={total} aria-label="투입 시간" />
          <span className="muted small">
            기록 {entries.length}건 · 완료 {doneCount}건
          </span>
        </p>
        {data?.overDay && <p className="notice">하루 합계가 24시간을 넘습니다. 입력을 확인하세요.</p>}
        <h2>이날 기록</h2>
        {entries.length === 0 && <p className="muted small">아직 기록이 없습니다.</p>}
        <ul className="work-list">
          {entries.map(({ entry, item }) => (
            <li key={entry.id}>
              <div className="row wrap">
                <span className={`badge ${entry.status === 'done' ? 'st-done' : ''}`}>{entry.status === 'done' ? '완료' : '진행'}</span>
                <a href={`/work/${item.id}?asOf=${date}`} onClick={onInternalClick}>
                  <ItemTitle item={item} />
                </a>
                <span className="muted small">{entry.status === 'doing' ? `${entry.progress}%` : ''}</span>
                <span className="spacer" />
                <span>{fmtHours(entry.hours)}H</span>
                <button className="btn small ghost" aria-label="기록 고치기" onClick={() => (editing.has(item.id) ? close(item.id) : open(item.id))}>
                  ✎
                </button>
              </div>
              {entry.detail && !editing.has(item.id) && <p className="small pre muted">{entry.detail}</p>}
              {editing.has(item.id) && <EntryEditor key={`${item.id}-${entry.date}`} itemId={item.id} entry={entry} onDone={() => close(item.id)} />}
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>이어서 할 업무</h2>
        <p className="muted small">이날 기준 예정·진행 중이고 이날 기록이 없는 업무</p>
        {pending.length === 0 && <p className="muted small">없습니다.</p>}
        <ul className="work-list">
          {pending.map(({ item, state, late }) => (
            <li key={item.id}>
              <div className="row wrap">
                <span className={`badge ${late ? 'st-error' : ''}`}>{late ? '지연' : STATUS_LABEL[state.status]}</span>
                <a href={`/work/${item.id}?asOf=${date}`} onClick={onInternalClick}>
                  <ItemTitle item={item} />
                </a>
                {item.dueDate && <span className="muted small">목표 {fmtDate(item.dueDate)}</span>}
                <span className="spacer" />
                <button className="btn small" onClick={() => addRecord(item.id)}>
                  기록 추가
                </button>
              </div>
            </li>
          ))}
        </ul>
        {pendingNext && (
          <button className="btn small" onClick={loadMorePending}>
            더 보기
          </button>
        )}
      </section>

      <section className="card">
        <h2>이날 AI 작업</h2>
        {ai.length === 0 && <p className="muted small">없습니다.</p>}
        <ul className="work-list">
          {ai.map((t) => (
            <AiRow key={t.id} task={t} choices={choices} onAdd={addAi} onLink={linkAi} />
          ))}
        </ul>
        {aiNext && (
          <button className="btn small" onClick={loadMoreAi}>
            더 보기
          </button>
        )}
      </section>

      <div className="row wrap">
        <CopyButton text={rowsToTsv(rows)} label={`일일 시트용 복사 (${rows.length}줄)`} disabled={!dayReport} />
        <CopyButton text={notesToTsv(rows)} label="비고 복사" disabled={!dayReport} />
        <a className="btn small" href={`/reports?kind=daily&date=${date}`} onClick={onInternalClick}>
          보고서로 열기
        </a>
      </div>
      <p className="muted small">붙여 넣을 때 시트의 "서비스 구분" 칸(D열)을 선택하세요.{dayReport?.saved ? ' 저장한 보고서 기준입니다.' : ''}</p>
    </div>
  );
}

function AiRow({ task: t, choices, onAdd, onLink }: { task: AiTask; choices: WorkItem[]; onAdd(t: AiTask, id: number): void; onLink(t: AiTask, id: number): void }) {
  // 연결된 업무가 오늘 목록에 있을 때만 미리 고른다(보이지 않는 업무를 고치지 않게)
  // 사용자가 고르기 전에는 지금 목록에 있는 연결 업무를 기본으로 쓴다(목록이 나중에 와도). 직접 고르거나 비우면 그 값을 지킨다.
  const [picked, setPicked] = useState<string | null>(null);
  const setPick = (v: string) => setPicked(v);
  const linked = t.workItemIds.find((x) => choices.some((c) => c.id === x));
  const want = picked ?? (linked ? String(linked) : '');
  const pick = choices.some((c) => String(c.id) === want) ? want : '';
  return (
    <li>
      <div className="row wrap">
        <span>{t.toolName}</span>
        {t.projectName && <span className="muted">{t.projectName}</span>}
        <span className="badge">{t.status}</span>
        {t.title && <span className="small">{t.title}</span>}
        {t.workItemIds.length > 0 && <span className="muted small">연결됨</span>}
      </div>
      <div className="row wrap">
        <select aria-label="업무 고르기" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">업무 고르기</option>
          {choices.map((it) => (
            <option key={it.id} value={it.id}>
              {[it.tags.join(', '), it.workType, it.summary].filter(Boolean).join(' · ')}
            </option>
          ))}
        </select>
        <button className="btn small" disabled={!pick} onClick={() => onLink(t, Number(pick))}>
          업무에 연결
        </button>
        <button className="btn small" disabled={!pick} onClick={() => onAdd(t, Number(pick))}>
          기록에 보태기
        </button>
      </div>
    </li>
  );
}

function WorkSearch({ date }: { date: string }) {
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [items, setItems] = useState<{ item: WorkItem; state: WorkState }[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const query = (cursor?: string) => {
    const p = new URLSearchParams();
    if (q.trim()) p.set('q', q.trim());
    if (tag.trim()) p.set('tag', tag.trim());
    if (status) p.set('status', status);
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    if (cursor) p.set('cursor', cursor);
    const s = p.toString();
    return `/api/work-items${s ? `?${s}` : ''}`;
  };
  const [err, setErr] = useState('');
  const run = async () => {
    setErr('');
    try {
      const r = await get<{ items: { item: WorkItem; state: WorkState }[]; next: string | null }>(query());
      setItems(r.items);
      setNext(r.next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '찾지 못했습니다');
    }
  };
  const more = async () => {
    if (!next) return;
    setErr('');
    try {
      const r = await get<{ items: { item: WorkItem; state: WorkState }[]; next: string | null }>(query(next));
      setItems((x) => [...(x ?? []), ...r.items]);
      setNext(r.next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '더 불러오지 못했습니다');
    }
  };
  return (
    <section className="card">
      {err && <p className="error-text">{err}</p>}
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input aria-label="검색어" placeholder="작업 종류·설명·기록 내용" value={q} onChange={(e) => setQ(e.target.value)} />
        <input aria-label="고객 태그로 거르기" placeholder="고객 태그" value={tag} onChange={(e) => setTag(e.target.value)} style={{ width: '8rem' }} />
        <select aria-label="상태로 거르기" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">모든 상태</option>
          <option value="planned">예정</option>
          <option value="doing">진행 중</option>
          <option value="done">완료</option>
        </select>
        <input type="date" aria-label="기록 시작일" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" aria-label="기록 끝날" value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn small primary" type="submit">
          찾기
        </button>
      </form>
      {items && items.length === 0 && <p className="muted small">찾은 업무가 없습니다.</p>}
      {items && (
        <ul className="work-list">
          {items.map(({ item, state }) => (
            <li key={item.id} className="row wrap">
              <span className="badge">{STATUS_LABEL[state.status]}</span>
              <a href={`/work/${item.id}?asOf=${date}`} onClick={onInternalClick}>
                <ItemTitle item={item} />
              </a>
              <span className="muted small">{item.service}</span>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button className="btn small" onClick={more}>
          더 보기
        </button>
      )}
    </section>
  );
}
