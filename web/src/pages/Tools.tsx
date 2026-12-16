import { useEffect, useState } from 'react';
import { get, patch, post } from '../api';
import { TOOL_KIND_LABEL } from '../labels';
import type { Tool } from '../types';

function ToolCard({ tool, onSaved }: { tool: Tool; onSaved: () => void }) {
  const [role, setRole] = useState(tool.role);
  const [launchUrl, setLaunch] = useState(tool.launchUrl ?? '');
  const [billingUrl, setBilling] = useState(tool.billingUrl ?? '');
  const [msg, setMsg] = useState('');
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await patch(`/api/tools/${tool.slug}`, { role, launchUrl: launchUrl || null, billingUrl: billingUrl || null });
      setMsg('저장했습니다');
      onSaved();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '저장하지 못했습니다');
    }
  };
  return (
    <form className="card form" onSubmit={save}>
      <header className="card-head">
        <h2>{tool.name}</h2>
        <span className="muted small">
          {TOOL_KIND_LABEL[tool.kind]} · {tool.autoCollect ? <span className="pill ok">자동 수집</span> : <span className="pill">수동 등록</span>}
        </span>
      </header>
      <label>
        역할 <input value={role} onChange={(e) => setRole(e.target.value)} maxLength={80} />
      </label>
      <label>
        실행 바로가기 <input value={launchUrl} onChange={(e) => setLaunch(e.target.value)} placeholder="https://" />
      </label>
      <label>
        결제·해지 페이지 <input value={billingUrl} onChange={(e) => setBilling(e.target.value)} placeholder="https://" />
      </label>
      <div className="row wrap">
        <button className="btn small">저장</button>
        {tool.launchUrl && (
          <a className="btn small" href={tool.launchUrl} target="_blank" rel="noopener noreferrer">
            열기
          </a>
        )}
        {tool.billingUrl && (
          <a className="btn small" href={tool.billingUrl} target="_blank" rel="noopener noreferrer">
            결제 페이지
          </a>
        )}
        {msg && <span className="muted small">{msg}</span>}
      </div>
    </form>
  );
}

export function Tools() {
  const [tools, setTools] = useState<Tool[]>([]);
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Tool['kind']>('chat');
  const [msg, setMsg] = useState('');
  const load = () => get<Tool[]>('/api/tools').then(setTools);
  useEffect(() => {
    load();
  }, []);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await post('/api/tools', { slug, name, kind });
      setSlug('');
      setName('');
      setMsg('');
      load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '추가하지 못했습니다');
    }
  };
  return (
    <div className="page">
      <h1>AI & 비용</h1>
      <p className="muted small">구독·결제 관리는 6단계에서 추가됩니다.</p>
      <div className="grid">
        {tools.map((t) => (
          <ToolCard key={t.slug} tool={t} onSaved={load} />
        ))}
      </div>
      <form className="card form" onSubmit={add}>
        <h2>도구 추가 (수동 등록 전용)</h2>
        <div className="row wrap">
          <input value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} placeholder="영문 id (예: perplexity)" pattern="[a-z0-9-]{2,30}" required aria-label="도구 id" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" required maxLength={40} aria-label="도구 이름" />
          <select value={kind} onChange={(e) => setKind(e.target.value as Tool['kind'])} aria-label="종류">
            {Object.entries(TOOL_KIND_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button className="btn small">추가</button>
        </div>
        {msg && <p className="error-text">{msg}</p>}
      </form>
    </div>
  );
}
