import { useState } from 'react';
import { post } from '../api';
import { LINK_TYPE_LABEL } from '../labels';
import type { LinkInput, LinkType } from '../types';

const TYPES = Object.keys(LINK_TYPE_LABEL) as LinkType[];

export function LinkTypeSelect({ value, onChange }: { value: LinkType; onChange: (t: LinkType) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as LinkType)} aria-label="링크 유형">
      {TYPES.map((t) => (
        <option key={t} value={t}>
          {LINK_TYPE_LABEL[t]}
        </option>
      ))}
    </select>
  );
}

// 여러 줄 붙여 넣기 → 미리보기(유형·이름 수정) → 등록
export function LinkPaste({ onAdd, buttonLabel = '링크 등록' }: { onAdd: (links: LinkInput[]) => Promise<void> | void; buttonLabel?: string }) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<LinkInput[] | null>(null);
  const [error, setError] = useState('');

  const parse = async () => {
    setError('');
    const links = await post<LinkInput[]>('/api/links/parse', { text });
    if (!links.length) setError('http(s) 주소를 찾지 못했습니다');
    setPreview(links);
  };
  const update = (i: number, l: Partial<LinkInput>) => setPreview((p) => p!.map((x, j) => (j === i ? { ...x, ...l } : x)));
  const submit = async () => {
    try {
      await onAdd(preview!.filter((l) => l.label.trim()));
      setText('');
      setPreview(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '등록하지 못했습니다');
    }
  };

  return (
    <div className="link-paste">
      <textarea rows={2} placeholder="URL을 붙여 넣으세요 (여러 줄 가능)" value={text} onChange={(e) => setText(e.target.value)} aria-label="링크 주소 붙여 넣기" />
      <div className="row">
        <button type="button" className="btn small" onClick={parse} disabled={!text.trim()}>
          미리보기
        </button>
        {error && <span className="error-text">{error}</span>}
      </div>
      {preview && preview.length > 0 && (
        <div className="preview">
          {preview.map((l, i) => (
            <div className="row wrap" key={l.url}>
              <LinkTypeSelect value={l.type} onChange={(type) => update(i, { type })} />
              <input value={l.label} maxLength={60} onChange={(e) => update(i, { label: e.target.value })} aria-label="링크 이름" />
              <span className="muted url">{l.url}</span>
              <button type="button" className="btn small ghost" onClick={() => setPreview((p) => p!.filter((_, j) => j !== i))}>
                빼기
              </button>
            </div>
          ))}
          <button type="button" className="btn primary small" onClick={submit}>
            {buttonLabel} ({preview.length})
          </button>
        </div>
      )}
    </div>
  );
}
