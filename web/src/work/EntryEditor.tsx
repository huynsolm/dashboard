import { useState } from 'react';
import { del, put } from '../api';
import { EntryFieldsView, type EntryFields } from '../pages/WorkForm';
import type { WorkEntry } from './types';

/** 그날 기록 하나 고치기·지우기. 입력 중인 값은 이 컴포넌트 상태라 목록을 다시 받아도 남는다. */
export function EntryEditor({ itemId, entry, onDone }: { itemId: number; entry: WorkEntry; onDone(): void }) {
  const [v, setV] = useState<EntryFields>({ hours: String(entry.hours), status: entry.status, progress: String(entry.progress), detail: entry.detail });
  const [msg, setMsg] = useState('');
  const url = `/api/work-items/${itemId}/entries/${entry.date}`;
  const save = async () => {
    try {
      await put(url, {
        hours: v.hours === '' ? 0 : Number(v.hours),
        detail: v.detail,
        status: v.status,
        ...(v.status === 'doing' && v.progress !== '' ? { progress: Number(v.progress) } : {}),
      });
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '저장하지 못했습니다');
    }
  };
  const remove = async () => {
    if (!confirm(`${entry.date} 기록을 지울까요?`)) return;
    await del(url);
    onDone();
  };
  return (
    <div className="form entry-editor">
      <EntryFieldsView value={v} onChange={setV} />
      {msg && <p className="notice">{msg}</p>}
      <div className="row wrap">
        <button type="button" className="btn small primary" onClick={save}>
          저장
        </button>
        <button type="button" className="btn small ghost" onClick={onDone}>
          닫기
        </button>
        <button type="button" className="btn small danger" onClick={remove}>
          기록 삭제
        </button>
      </div>
    </div>
  );
}
