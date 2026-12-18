import { useEffect, useRef, useState } from 'react';
import { ApiError, get, put } from '../api';
import { CopyButton } from '../components/CopyButton';
import { navigate, setLeaveGuard, useLocation } from '../router';
import { aiLine, appendLine } from '../work/aiLine';
import { addDays, isDay, kstToday, mondayOf } from '../work/dates';
import { fmtDate, jsonBytes, notesToTsv, reportMarkdown, rowsToTsv } from '../work/sheet';
import { REPORT_LIMITS, type AiTask, type ReportData, type ReportKind, type ReportOptions, type ReportRow, type WeeklyOptions } from '../work/types';

// 보고서 화면(설계 6.6). 초안은 저장 전까지 DB에 쓰지 않는다. 고친 내용이 있으면 떠나기 전에 묻는다.

const LEAVE = '고친 내용이 저장되지 않았습니다. 버리고 이동할까요?';
const TEXT_KEYS = ['service', 'category', 'workClass', 'workType', 'note'] as const;
const DEFAULT_WEEKLY: WeeklyOptions = { detail: 'full', weekend: false };

const KST_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function savedLabel(iso: string): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '(저장 시각 확인 불가)';
  const p = Object.fromEntries(KST_TIME.formatToParts(t).map((x) => [x.type, x.value]));
  return `${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

const emptyRow = (): ReportRow => ({
  service: '',
  category: '',
  workClass: '',
  workType: '',
  detail: '',
  startDate: null,
  dueDate: null,
  progress: null,
  doneDate: null,
  hours: null,
  note: '',
  source: { workItemIds: [], entryIds: [] },
});

/** 한도를 넘거나 형식이 틀린 칸 이름들(설계 10.1) */
function overCells(r: ReportRow, kind: ReportKind): Set<string> {
  const bad = new Set<string>();
  for (const k of TEXT_KEYS) if (r[k].length > REPORT_LIMITS.text) bad.add(k);
  if (r.detail.length > REPORT_LIMITS.detail) bad.add('detail');
  const maxH = kind === 'daily' ? 24 : 168;
  if (r.hours !== null && (r.hours < 0 || r.hours > maxH || Math.abs(r.hours * 10 - Math.round(r.hours * 10)) > 1e-9)) bad.add('hours');
  if (r.progress !== null && (!Number.isInteger(r.progress) || r.progress < 0 || r.progress > 100)) bad.add('progress');
  return bad;
}

/** 응답의 주간 선택을 늘 두 값이 있는 모양으로 */
const normWeekly = (o: Partial<WeeklyOptions> | undefined): WeeklyOptions => ({ detail: o?.detail === 'brief' ? 'brief' : 'full', weekend: o?.weekend === true });

/** 편집용 줄: 줄 이동·삭제에도 따라가는 화면 안 번호(key) */
type Item = { key: number; r: ReportRow };
let keySeq = 0;
const toItems = (rows: ReportRow[]): Item[] => rows.map((r) => ({ key: ++keySeq, r }));

function query(kind: ReportKind, start: string, options: ReportOptions, draft: boolean): string {
  let q = `/api/reports/${kind}?start=${start}`;
  if (kind === 'weekly') {
    const o = options as WeeklyOptions;
    q += `&detail=${o.detail}&weekend=${o.weekend}`;
  }
  return draft ? `${q}&draft=1` : q;
}

export function Reports() {
  const { search } = useLocation();
  const kind: ReportKind = search.get('kind') === 'weekly' ? 'weekly' : 'daily';
  const raw = kind === 'weekly' ? search.get('week') : search.get('date');
  const day = isDay(raw) ? raw : kstToday();
  const start = kind === 'weekly' ? mondayOf(day) : day;

  const [report, setReport] = useState<ReportData | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [memo, setMemo] = useState('');
  const [options, setOptions] = useState<ReportOptions>(kind === 'weekly' ? DEFAULT_WEEKLY : {});
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showAi, setShowAi] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const reqId = useRef(0);
  const editRev = useRef(0); // 고칠 때마다 1씩: 저장 중 더 고쳤는지 확인
  const period = `${kind}|${start}`;
  const periodRef = useRef(period);
  periodRef.current = period;
  const rows = items.map((x) => x.r);

  // 다른 메뉴·뒤로 가기·창 닫기 전에 확인
  useEffect(() => {
    setLeaveGuard(() => !dirtyRef.current || confirm(LEAVE));
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    addEventListener('beforeunload', onUnload);
    return () => {
      setLeaveGuard(null);
      removeEventListener('beforeunload', onUnload);
    };
  }, []);

  const load = (opts: ReportOptions, draft: boolean) => {
    // 받는 동안은 고치기·저장·복사를 막는다. 선택과 줄은 응답이 오면 함께 바꾼다.
    const id = ++reqId.current;
    setError('');
    setMsg('');
    setLoading(true);
    get<ReportData>(query(kind, start, opts, draft))
      .then((r) => {
        if (id !== reqId.current) return;
        setReport(r);
        setItems(toItems(r.rows));
        setMemo(r.memo);
        setOptions(kind === 'weekly' ? normWeekly(r.options as Partial<WeeklyOptions>) : {});
        setDirty(false);
      })
      .catch((e) => {
        if (id !== reqId.current) return;
        setReport(null);
        setItems([]);
        setMemo('');
        setDirty(false);
        setError(e instanceof ApiError || e instanceof Error ? e.message : '불러오지 못했습니다');
      })
      .finally(() => id === reqId.current && setLoading(false));
  };

  // 기간·종류가 바뀌면 저장본(없으면 초안)을 연다
  useEffect(() => {
    const opts = kind === 'weekly' ? DEFAULT_WEEKLY : {};
    setOptions(opts);
    setReport(null);
    setItems([]);
    setMemo('');
    setShowAi(false);
    load(opts, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, start]);

  const ok = () => !dirty || confirm(LEAVE);
  const go = (k: ReportKind, d: string) => {
    if (!ok()) return;
    setDirty(false);
    dirtyRef.current = false;
    navigate(k === 'weekly' ? `/reports?kind=weekly&week=${mondayOf(d)}` : `/reports?kind=daily&date=${d}`, { force: true });
  };
  const regenerate = () => {
    if (!ok()) return;
    load(options, true);
  };
  const changeOptions = (o: WeeklyOptions) => {
    if (!ok()) return;
    load(o, true);
  };

  const touch = () => {
    editRev.current += 1;
    setDirty(true);
  };
  const edit = (fn: (xs: Item[]) => Item[]) => {
    setItems(fn);
    touch();
  };
  const setCell = <K extends keyof ReportRow>(key: number, k: K, v: ReportRow[K]) => edit((xs) => xs.map((x) => (x.key === key ? { key, r: { ...x.r, [k]: v } } : x)));
  const move = (i: number, d: -1 | 1) =>
    edit((rs) => {
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      const next = rs.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const end = report?.end ?? (kind === 'weekly' ? addDays(start, (options as WeeklyOptions).weekend ? 6 : 4) : start);
  const bytes = jsonBytes({ options, rows, memo });
  const overs = rows.map((r) => overCells(r, kind));
  const overAny = overs.some((s) => s.size > 0) || rows.length > REPORT_LIMITS.rows || memo.length > REPORT_LIMITS.memo || bytes > REPORT_LIMITS.bodyBytes;
  const busy = loading || saving;
  const canSave = !!report && !error && !overAny && !busy;

  const save = async () => {
    // 보낸 내용과 기간을 기억해, 응답이 왔을 때 그대로일 때만 "저장됨"으로 한다
    const sentRev = editRev.current;
    const sentPeriod = period;
    const sentLoad = reqId.current; // 같은 기간에 다시 들어와 새로 받은 화면과 구분
    const body = { options, rows, memo };
    setSaving(true);
    setMsg('');
    try {
      const r = await put<{ savedAt: string }>(`/api/reports/${kind}?start=${start}`, body);
      if (periodRef.current !== sentPeriod) return;
      if (reqId.current !== sentLoad) {
        // 떠났다가 돌아온 화면: 저장 응답을 덮어쓰지 않고, 고친 내용이 없으면 저장본을 다시 받는다
        if (!dirtyRef.current) load(options, false);
        return;
      }
      setReport((p) => (p ? { ...p, saved: true, savedAt: r.savedAt, ...body } : p));
      if (editRev.current === sentRev) setDirty(false);
    } catch (e) {
      if (periodRef.current === sentPeriod && reqId.current === sentLoad) setMsg(e instanceof Error ? e.message : '저장하지 못했습니다');
    } finally {
      setSaving(false);
    }
  };

  const markdown = () => reportMarkdown(kind, start, end, rows, memo);
  const download = () => {
    const url = URL.createObjectURL(new Blob([markdown()], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `report-${kind}-${start}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const status = dirty
    ? '● 고친 내용 있음(저장 안 됨)'
    : report?.saved && report.savedAt
      ? `${savedLabel(report.savedAt)} 저장됨`
      : report?.savedAt
        ? `저장 안 됨 · 저장본 ${savedLabel(report.savedAt)} 있음`
        : '저장 안 됨';
  const weekly = kind === 'weekly' ? normWeekly(options as Partial<WeeklyOptions>) : null;

  return (
    <div className="reports work-page">
      <section className="card">
        <div className="card-head">
          <button className={`btn small${kind === 'daily' ? ' primary' : ''}`} onClick={() => kind !== 'daily' && go('daily', kstToday())}>
            일일
          </button>
          <button className={`btn small${kind === 'weekly' ? ' primary' : ''}`} onClick={() => kind !== 'weekly' && go('weekly', kstToday())}>
            주간
          </button>
          <button className="btn small" aria-label="이전 기간" onClick={() => go(kind, addDays(start, kind === 'weekly' ? -7 : -1))}>
            ◀
          </button>
          <h1 className="day-title">{kind === 'weekly' ? `${fmtDate(start)} ~ ${fmtDate(end)}` : start}</h1>
          <button className="btn small" aria-label="다음 기간" onClick={() => go(kind, addDays(start, kind === 'weekly' ? 7 : 1))}>
            ▶
          </button>
          {weekly && (
            <span className="report-options">
              <label>
                <input type="radio" name="detail" disabled={busy} checked={weekly.detail === 'full'} onChange={() => changeOptions({ ...weekly, detail: 'full' })} /> 상세히
              </label>
              <label>
                <input type="radio" name="detail" disabled={busy} checked={weekly.detail === 'brief'} onChange={() => changeOptions({ ...weekly, detail: 'brief' })} /> 간단히
              </label>
              <label>
                <input type="checkbox" disabled={busy} checked={weekly.weekend} onChange={(e) => changeOptions({ ...weekly, weekend: e.target.checked })} /> 토·일 포함
              </label>
            </span>
          )}
        </div>
        <p className="muted">상태: {status}</p>
        {error && <p className="error-text">{error}</p>}
        {report?.weekendExcluded && report.weekendExcluded.count > 0 && (
          <p className="notice">
            {report.saved
              ? `지금 업무 기록 기준으로 주말 ${report.weekendExcluded.count}건(${report.weekendExcluded.hours}H)이 주간 집계에서 빠져 있습니다. 저장한 보고서 내용은 바뀌지 않았습니다.`
              : `주말 기록 ${report.weekendExcluded.count}건(${report.weekendExcluded.hours}H)은 주간 집계에서 빠져 있습니다.`}
          </p>
        )}
        {weekly && <p className="muted">진척도는 묶음 안 업무 중 가장 낮은 값입니다.</p>}
        {overAny && (
          <p className="notice error-text">
            한도를 넘는 칸이 있어 저장할 수 없습니다({REPORT_LIMITS.rows}줄, 상세 {REPORT_LIMITS.detail.toLocaleString()}자, 그 밖의 칸 {REPORT_LIMITS.text}자, 메모{' '}
            {REPORT_LIMITS.memo.toLocaleString()}자). {weekly ? '"간단히"로 바꾸거나 ' : ''}직접 줄여 주세요. 복사는 전체를 합니다.
          </p>
        )}
      </section>

      <section className="card report-table-wrap">
        {loading && <p className="muted">불러오는 중…</p>}
        <fieldset className="bare" disabled={busy}>
        <table className="report-table">
          <thead>
            <tr>
              <th>서비스 구분</th>
              <th>분류</th>
              <th>업무구분</th>
              <th>주요 업무</th>
              <th>상세 진행 내용</th>
              <th>착수일</th>
              <th>목표일</th>
              <th>진척도</th>
              <th>실제완료일</th>
              <th>{kind === 'weekly' ? '주간' : '오늘'} 시간</th>
              <th>비고</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map(({ key, r }, i) => {
              const bad = overs[i];
              const cls = (k: string) => (bad.has(k) ? 'over' : undefined);
              const text = (k: (typeof TEXT_KEYS)[number], label: string) => (
                <td>
                  <input aria-label={label} className={cls(k)} value={r[k]} onChange={(e) => setCell(key, k, e.target.value)} />
                </td>
              );
              const date = (k: 'startDate' | 'dueDate' | 'doneDate', label: string) => (
                <td>
                  <input type="date" aria-label={label} value={r[k] ?? ''} onChange={(e) => setCell(key, k, isDay(e.target.value) ? e.target.value : null)} />
                </td>
              );
              return (
                <tr key={key}>
                  {text('service', '서비스 구분')}
                  {text('category', '분류')}
                  {text('workClass', '업무구분')}
                  {text('workType', '주요 업무')}
                  <td>
                    <textarea aria-label="상세 진행 내용" className={cls('detail')} rows={3} value={r.detail} onChange={(e) => setCell(key, 'detail', e.target.value)} />
                  </td>
                  {date('startDate', '착수일')}
                  {date('dueDate', '목표일')}
                  <td>
                    <input
                      type="number"
                      aria-label="진척도"
                      className={cls('progress')}
                      min={0}
                      max={100}
                      step={1}
                      value={r.progress ?? ''}
                      onChange={(e) => setCell(key, 'progress', e.target.value === '' ? null : Math.round(Number(e.target.value)))}
                    />
                  </td>
                  {date('doneDate', '실제완료일')}
                  <td>
                    <input
                      type="number"
                      aria-label="시간"
                      className={cls('hours')}
                      min={0}
                      max={kind === 'weekly' ? 168 : 24}
                      step={0.1}
                      value={r.hours ?? ''}
                      onChange={(e) => setCell(key, 'hours', e.target.value === '' ? null : Math.round(Number(e.target.value) * 10) / 10)}
                    />
                  </td>
                  {text('note', '비고')}
                  <td className="row-actions">
                    <button className="btn small ghost" aria-label="위로" disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button className="btn small ghost" aria-label="아래로" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button className="btn small ghost" aria-label="줄 삭제" onClick={() => edit((xs) => xs.filter((x) => x.key !== key))}>
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && !error && report && <p className="muted">이 기간에 기록이 없습니다.</p>}
        <div>
          <button className="btn small" onClick={() => edit((xs) => [...xs, { key: ++keySeq, r: emptyRow() }])}>
            + 줄 추가
          </button>
        </div>
        </fieldset>
      </section>

      <section className="card">
        <fieldset className="bare" disabled={busy}>
        <label className="field">
          메모
          <textarea
            aria-label="메모"
            className={memo.length > REPORT_LIMITS.memo ? 'over' : undefined}
            rows={3}
            value={memo}
            onChange={(e) => {
              setMemo(e.target.value);
              touch();
            }}
          />
        </label>
        </fieldset>
        <p className="muted">
          크기 {(bytes / 1024).toFixed(1)}KB / {REPORT_LIMITS.bodyBytes / 1024}KB · {rows.length}/{REPORT_LIMITS.rows}줄
        </p>
        <div className="report-actions">
          <button className="btn small" onClick={regenerate} disabled={busy}>
            다시 만들기
          </button>
          {kind === 'daily' && (
            <button className="btn small" onClick={() => setShowAi((v) => !v)} disabled={busy || rows.length === 0}>
              AI 작업 불러오기
            </button>
          )}
          <button className="btn small primary" onClick={save} disabled={!canSave}>
            저장
          </button>
          <CopyButton text={rowsToTsv(rows)} label="시트용 복사" disabled={busy} />
          <CopyButton text={notesToTsv(rows)} label="비고 복사" disabled={busy} />
          <CopyButton text={markdown()} label="Markdown 복사" disabled={busy} />
          <button className="btn small" onClick={download} disabled={busy}>
            Markdown 내려받기
          </button>
        </div>
        {msg && <p className="error-text">{msg}</p>}
        <p className="muted">붙여 넣을 때 시트의 "서비스 구분" 칸을 선택하세요({kind === 'daily' ? '일일 D열' : '주간 C열'}).</p>
        {showAi && kind === 'daily' && (
          <AiPicker
            date={start}
            items={items}
            disabled={busy}
            onAdd={(key, line) => {
              const it = items.find((x) => x.key === key);
              if (it) setCell(key, 'detail', appendLine(it.r.detail, line));
            }}
          />
        )}
      </section>
    </div>
  );
}

/** 그날 AI 작업을 골라 고른 줄의 상세 끝에 한 줄 보탠다(설계 6.2와 같은 문구) */
function AiPicker({ date, items, disabled, onAdd }: { date: string; items: Item[]; disabled: boolean; onAdd(key: number, line: string): void }) {
  const [tasks, setTasks] = useState<AiTask[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [pick, setPick] = useState<Record<number, number>>({});
  const [msg, setMsg] = useState('');
  useEffect(() => {
    get<{ tasks: AiTask[]; next: string | null }>(`/api/ai-activity?date=${date}`)
      .then((r) => {
        setTasks(r.tasks);
        setNext(r.next);
      })
      .catch((e) => setMsg(e instanceof Error ? e.message : '불러오지 못했습니다'));
  }, [date]);
  const more = async () => {
    if (!next) return;
    try {
      const r = await get<{ tasks: AiTask[]; next: string | null }>(`/api/ai-activity?date=${date}&cursor=${encodeURIComponent(next)}`);
      setTasks((t) => [...t, ...r.tasks]);
      setNext(r.next);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '불러오지 못했습니다');
    }
  };
  // 고른 줄이 지워졌으면 고르지 않은 것으로 본다(첫 줄로 옮기지 않는다)
  const target = (taskId: number): number | null => {
    const k = pick[taskId] ?? items[0]?.key;
    return k !== undefined && items.some((x) => x.key === k) ? k : null;
  };
  return (
    <div className="ai-picker">
      {msg && <p className="error-text">{msg}</p>}
      {tasks.length === 0 && !msg && <p className="muted">이날 AI 작업이 없습니다.</p>}
      <ul className="work-list">
        {tasks.map((t) => (
          <li key={t.id}>
            <span>{aiLine(t)}</span>{' '}
            <select aria-label="줄 고르기" value={target(t.id) ?? ''} onChange={(e) => setPick((p) => ({ ...p, [t.id]: Number(e.target.value) }))}>
              {target(t.id) === null && <option value="">줄 고르기</option>}
              {items.map((x, i) => (
                <option key={x.key} value={x.key}>
                  {i + 1}. {x.r.workType || '(빈 줄)'}
                </option>
              ))}
            </select>{' '}
            <button
              className="btn small"
              disabled={disabled || target(t.id) === null}
              onClick={() => {
                const k = target(t.id);
                if (k !== null) onAdd(k, aiLine(t));
              }}
            >
              보태기
            </button>
          </li>
        ))}
      </ul>
      {next && (
        <button className="btn small" onClick={more}>
          더 보기
        </button>
      )}
    </div>
  );
}
