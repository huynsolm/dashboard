import { useCallback, useEffect, useState } from 'react';
import { ApiError, del, get, post, put } from '../api';
import { navigate, onInternalClick } from '../router';
import { useLive } from '../useLive';
import { dayLabel, kstToday } from '../work/dates';
import { EntryEditor } from '../work/EntryEditor';
import { fmtDate, fmtHours } from '../work/sheet';
import type { WorkDetailData } from '../work/types';
import { STATUS_LABEL } from './Today';
import { WorkForm } from './WorkForm';

/** 업무 상세(설계 6.4). asOf = 보고 있던 날짜(상태 기준, 완료·다시 열기를 쓰는 날짜) */
export function WorkDetail({ id, asOf }: { id: number; asOf: string }) {
  const [d, setD] = useState<WorkDetailData | null>(null);
  const [missing, setMissing] = useState(false);
  const [edit, setEdit] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // 고치는 기록 날짜
  const [msg, setMsg] = useState('');
  const [loadErr, setLoadErr] = useState('');
  // 404만 "없음"으로 본다. 그 밖의 오류는 안내만 하고, 다음 조회가 되면 지운다.
  const load = useCallback(
    () =>
      get<WorkDetailData>(`/api/work-items/${id}?asOf=${asOf}`)
        .then((r) => {
          setD(r);
          setMissing(false);
          setLoadErr('');
          return true;
        })
        .catch((e) => {
          if (e instanceof ApiError && e.status === 404) setMissing(true);
          else setLoadErr(e instanceof Error ? `불러오지 못했습니다: ${e.message}` : '불러오지 못했습니다');
          return false;
        }),
    [id, asOf],
  );
  useEffect(() => {
    load();
  }, [load]);
  useLive(load);

  if (missing) return <p className="pad">업무를 찾을 수 없습니다.</p>;
  if (!d) return loadErr ? <p className="pad error-text">{loadErr}</p> : null;
  const { item, state } = d;
  // 그날 기록을 고치는 중에는 완료·다시 열기를 막는다(입력 중인 내용이 사라지거나 예전 값으로 덮어쓰지 않게)
  const dayEditing = editing === asOf;
  const act = async (status: 'done' | 'doing') => {
    try {
      await put(`/api/work-items/${id}/entries/${asOf}`, { status });
      const ok = await load();
      if (ok && status === 'doing') setEditing(asOf); // 다시 연 기록을 받은 뒤에만 편집기를 연다
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '바꾸지 못했습니다');
    }
  };
  const duplicate = async () => {
    const r = await post<{ id: number }>(`/api/work-items/${id}/duplicate`);
    navigate(`/work/${r.id}?asOf=${asOf}`);
  };
  const remove = async () => {
    if (!confirm('이 업무와 날짜별 기록, AI 연결을 지울까요? 저장한 보고서는 그대로 남습니다.')) return;
    await del(`/api/work-items/${id}`);
    navigate(`/today?date=${asOf}`);
  };
  const unlink = async (taskId: number) => {
    await del(`/api/work-items/${id}/tasks/${taskId}`);
    load();
  };
  const entries = [...d.entries].sort((a, b) => (a.date < b.date ? 1 : -1));

  return (
    <div className="work-page">
      <p className="small">
        <a href={`/today?date=${asOf}`} onClick={onInternalClick}>
          ← {dayLabel(asOf)} 오늘 화면
        </a>
      </p>
      <section className="card">
        <div className="card-head">
          <h1 className="day-title">
            {item.tags.length > 0 && <span className="muted">{item.tags.join(', ')} </span>}
            {item.workType}
          </h1>
          <span className={`badge ${state.status === 'done' ? 'st-done' : ''}`}>
            {asOf !== kstToday() ? `${dayLabel(asOf)} 기준 ` : ''}
            {STATUS_LABEL[state.status]} {state.progress}%{state.doneDate ? ` · 완료 ${fmtDate(state.doneDate)}` : ''}
          </span>
        </div>
        {item.summary && <p>{item.summary}</p>}
        <p className="small muted">
          {[item.service, item.category, item.workClass].filter(Boolean).join(' · ')}
          {item.startDate && ` · 착수 ${fmtDate(item.startDate)}`}
          {item.dueDate && ` · 목표 ${fmtDate(item.dueDate)}`}
        </p>
        {item.url && (
          <p className="small">
            <a href={item.url} target="_blank" rel="noreferrer">
              {item.url}
            </a>
          </p>
        )}
        {item.note && <p className="small">비고: {item.note}</p>}
        {msg && <p className="notice">{msg}</p>}
        {loadErr && <p className="error-text">{loadErr}</p>}
        <div className="row wrap">
          {state.status !== 'done' ? (
            <button className="btn small primary" disabled={dayEditing} onClick={() => act('done')}>
              완료 ({dayLabel(asOf)})
            </button>
          ) : (
            <button className="btn small" disabled={dayEditing} onClick={() => act('doing')}>
              다시 열기 ({dayLabel(asOf)})
            </button>
          )}
          {dayEditing && <span className="muted small">편집 중인 기록을 저장하거나 닫은 뒤 완료·다시 열기를 쓸 수 있습니다.</span>}
          <button className="btn small" onClick={() => setEdit((v) => !v)}>
            고치기
          </button>
          <button className="btn small" onClick={duplicate}>
            복제
          </button>
          <button className="btn small danger" onClick={remove}>
            삭제
          </button>
        </div>
      </section>
      {edit && (
        <WorkForm
          date={asOf}
          initial={item}
          onSaved={() => {
            setEdit(false);
            load();
          }}
          onCancel={() => setEdit(false)}
        />
      )}
      <section className="card">
        <h2>날짜별 기록</h2>
        {entries.length === 0 && <p className="muted small">기록이 없습니다.</p>}
        <ul className="work-list">
          {entries.map((e) => (
            <li key={e.id} className={e.date > asOf ? 'st-row-stale' : ''}>
              <div className="row wrap">
                <span>{dayLabel(e.date)}</span>
                <span className={`badge ${e.status === 'done' ? 'st-done' : ''}`}>{e.status === 'done' ? '완료' : `진행 ${e.progress}%`}</span>
                <span className="spacer" />
                <span>{fmtHours(e.hours)}H</span>
                <button className="btn small ghost" aria-label="기록 고치기" onClick={() => setEditing(editing === e.date ? null : e.date)}>
                  ✎
                </button>
              </div>
              {editing === e.date ? (
                <EntryEditor
                  key={e.id}
                  itemId={id}
                  entry={e}
                  onDone={() => {
                    setEditing(null);
                    load();
                  }}
                />
              ) : (
                e.detail && <p className="small pre muted">{e.detail}</p>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>연결된 AI 작업</h2>
        {d.tasks.length === 0 && <p className="muted small">없습니다. "오늘" 화면의 AI 작업에서 연결합니다.</p>}
        <ul className="work-list">
          {d.tasks.map((t) => (
            <li key={t.id} className="row wrap">
              <a href={`/tasks/${t.id}`} onClick={onInternalClick}>
                {t.toolName} {t.title ?? t.projectName ?? ''}
              </a>
              <span className="badge">{t.status}</span>
              <button className="btn small ghost" onClick={() => unlink(t.id)}>
                연결 해제
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
