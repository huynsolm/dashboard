import { useEffect, useRef, useState } from 'react';
import { get, patch, post } from '../api';
import type { EntryStatus, Preset, WorkItem } from '../work/types';

type Fields = {
  workType: string;
  tags: string;
  summary: string;
  service: string;
  category: string;
  workClass: string;
  startDate: string;
  dueDate: string;
  planned: boolean;
  url: string;
  note: string;
};
type EntryFields = { hours: string; status: EntryStatus; progress: string; detail: string };
type DefaultKey = 'service' | 'category' | 'workClass';

const blankEntry: EntryFields = { hours: '', status: 'doing', progress: '', detail: '' };

function fromItem(it: WorkItem | undefined, date: string): Fields {
  return {
    workType: it?.workType ?? '',
    tags: it?.tags.join(', ') ?? '',
    summary: it?.summary ?? '',
    service: it?.service ?? '',
    category: it?.category ?? '',
    workClass: it?.workClass ?? '',
    startDate: it ? (it.startDate ?? '') : date,
    dueDate: it?.dueDate ?? '',
    planned: it?.planned ?? false,
    url: it?.url ?? '',
    note: it?.note ?? '',
  };
}

const splitTags = (s: string) => [...new Set(s.split(',').map((t) => t.trim()).filter(Boolean))];

/**
 * 업무 등록·편집(설계 6.3). initial이 있으면 편집(업무 칸만), 없으면 등록(그날 기록 함께).
 * 기본값: ① 작업 종류 프리셋 → ② 첫 고객 태그로 최근 저장한 업무. 사용자가 고른 칸은 바꾸지 않는다.
 */
export function WorkForm({ date, initial, onSaved, onCancel }: { date: string; initial?: WorkItem; onSaved(id: number, again: boolean): void; onCancel(): void }) {
  const [f, setF] = useState<Fields>(() => fromItem(initial, date));
  const [e, setE] = useState<EntryFields>(blankEntry);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const touched = useRef(new Set<DefaultKey>(initial ? ['service', 'category', 'workClass'] : []));
  const fromPreset = useRef(new Set<DefaultKey>());
  const lastTag = useRef(splitTags(f.tags)[0] ?? '');

  useEffect(() => {
    get<Preset[]>('/api/work-presets')
      .then(setPresets)
      .catch(() => {});
  }, []);

  const set = (k: keyof Fields, v: string | boolean) => {
    setF((x) => ({ ...x, [k]: v }));
    if (k === 'service' || k === 'category' || k === 'workClass') touched.current.add(k);
  };

  /** 비어 있고 사용자가 고르지 않은 칸만 채운다. 프리셋으로 채운 칸은 태그 기본값이 덮지 않는다. */
  const fill = (vals: Partial<Record<DefaultKey, string | null>>, source: 'preset' | 'tag') => {
    setF((x) => {
      const next = { ...x };
      for (const k of ['service', 'category', 'workClass'] as DefaultKey[]) {
        const v = vals[k];
        if (!v || touched.current.has(k)) continue;
        if (source === 'tag' && fromPreset.current.has(k)) continue;
        next[k] = v;
        if (source === 'preset') fromPreset.current.add(k);
      }
      return next;
    });
  };

  const onWorkType = (v: string) => {
    set('workType', v);
    const p = presets.find((x) => x.kind === 'work_type' && x.label === v.trim());
    if (p) fill(p.defaults, 'preset');
  };

  const onTagsDone = () => {
    const first = splitTags(f.tags)[0] ?? '';
    if (!first || first === lastTag.current) return;
    lastTag.current = first;
    get<{ service: string; category: string; workClass: string } | null>(`/api/work-defaults?tag=${encodeURIComponent(first)}`)
      .then((d) => d && fill(d, 'tag'))
      .catch(() => {});
  };

  const options = (kind: Preset['kind']) => presets.filter((p) => p.kind === kind && !p.archived).map((p) => <option key={p.id} value={p.label} />);

  const entryFilled = e.hours !== '' || e.progress !== '' || e.detail.trim() !== '' || e.status === 'done';

  const save = async (again: boolean) => {
    setMsg('');
    setBusy(true);
    const body = {
      workType: f.workType,
      tags: splitTags(f.tags),
      summary: f.summary,
      service: f.service,
      category: f.category,
      workClass: f.workClass,
      startDate: f.startDate || null,
      dueDate: f.dueDate || null,
      planned: f.planned,
      url: f.url.trim() || null,
      note: f.note,
    };
    try {
      if (initial) {
        await patch(`/api/work-items/${initial.id}`, body);
        onSaved(initial.id, false);
        return;
      }
      const entry = entryFilled
        ? { date, hours: e.hours === '' ? 0 : Number(e.hours), detail: e.detail, status: e.status, progress: e.status === 'done' ? 100 : e.progress === '' ? 0 : Number(e.progress) }
        : undefined;
      const r = await post<{ id: number }>('/api/work-items', { ...body, ...(entry ? { entry } : {}) });
      if (again) {
        // 서비스 구분·분류·업무구분·고객 태그만 남긴다
        setF((x) => ({ ...fromItem(undefined, date), service: x.service, category: x.category, workClass: x.workClass, tags: x.tags }));
        setE(blankEntry);
        fromPreset.current.clear();
      }
      onSaved(r.id, again);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '저장하지 못했습니다');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="form card"
      onSubmit={(ev) => {
        ev.preventDefault();
        save(false);
      }}
    >
      <datalist id="wf-work-type">{options('work_type')}</datalist>
      <datalist id="wf-service">{options('service')}</datalist>
      <datalist id="wf-category">{options('category')}</datalist>
      <datalist id="wf-work-class">{options('work_class')}</datalist>
      <label>
        작업 종류
        <input list="wf-work-type" value={f.workType} maxLength={100} required onChange={(ev) => onWorkType(ev.target.value)} />
      </label>
      <label>
        고객 태그
        <input value={f.tags} placeholder="쉼표로 구분" onChange={(ev) => set('tags', ev.target.value)} onBlur={onTagsDone} />
      </label>
      <label>
        한 줄 설명
        <input value={f.summary} maxLength={200} onChange={(ev) => set('summary', ev.target.value)} />
      </label>
      <div className="row wrap">
        <label>
          서비스 구분
          <input list="wf-service" value={f.service} maxLength={50} required onChange={(ev) => set('service', ev.target.value)} />
        </label>
        <label>
          분류
          <input list="wf-category" value={f.category} maxLength={50} onChange={(ev) => set('category', ev.target.value)} />
        </label>
        <label>
          업무구분
          <input list="wf-work-class" value={f.workClass} maxLength={50} onChange={(ev) => set('workClass', ev.target.value)} />
        </label>
      </div>
      <div className="row wrap">
        <label>
          착수일
          <input type="date" value={f.startDate} onChange={(ev) => set('startDate', ev.target.value)} />
        </label>
        <label>
          목표일
          <input type="date" value={f.dueDate} min={f.startDate || undefined} onChange={(ev) => set('dueDate', ev.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={f.planned} onChange={(ev) => set('planned', ev.target.checked)} /> 아직 시작 전(예정)
        </label>
      </div>
      <label>
        관련 주소
        <input type="url" value={f.url} maxLength={2000} onChange={(ev) => set('url', ev.target.value)} />
      </label>
      <label>
        비고
        <input value={f.note} maxLength={500} onChange={(ev) => set('note', ev.target.value)} />
      </label>
      {!initial && (
        <fieldset>
          <legend className="small">{date} 기록 (비우면 업무만 등록)</legend>
          <EntryFieldsView value={e} onChange={setE} />
        </fieldset>
      )}
      {msg && <p className="notice">{msg}</p>}
      <div className="row wrap">
        <button className="btn primary" type="submit" disabled={busy}>
          저장
        </button>
        {!initial && (
          <button className="btn" type="button" disabled={busy} onClick={() => save(true)}>
            저장 후 다음 등록
          </button>
        )}
        <button className="btn ghost" type="button" onClick={onCancel}>
          닫기
        </button>
      </div>
    </form>
  );
}

/** 시간·상태·진척도·내용 칸. 완료면 진척도 100 고정. */
export function EntryFieldsView({ value: e, onChange }: { value: EntryFields; onChange(v: EntryFields): void }) {
  const up = (patch: Partial<EntryFields>) => onChange({ ...e, ...patch });
  const bump = (d: number) => up({ hours: String(Math.min(24, Math.round(((Number(e.hours) || 0) + d) * 10) / 10)) });
  return (
    <>
      <div className="row wrap">
        <label>
          시간
          <input type="number" inputMode="decimal" min={0} max={24} step={0.1} value={e.hours} style={{ width: '5rem' }} onChange={(ev) => up({ hours: ev.target.value })} />
        </label>
        <button type="button" className="btn small" onClick={() => bump(0.5)}>
          +0.5
        </button>
        <button type="button" className="btn small" onClick={() => bump(1)}>
          +1
        </button>
        <label>
          상태
          <select value={e.status} onChange={(ev) => up({ status: ev.target.value as EntryStatus })}>
            <option value="doing">진행 중</option>
            <option value="done">완료</option>
          </select>
        </label>
        <label>
          진척도
          <input
            type="number"
            min={0}
            max={99}
            step={1}
            style={{ width: '4.5rem' }}
            value={e.status === 'done' ? '100' : e.progress}
            disabled={e.status === 'done'}
            onChange={(ev) => up({ progress: ev.target.value })}
          />
        </label>
      </div>
      <label>
        내용
        <textarea rows={3} maxLength={2000} value={e.detail} onChange={(ev) => up({ detail: ev.target.value })} />
      </label>
    </>
  );
}

export type { EntryFields };
