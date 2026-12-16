import { useEffect, useState } from 'react';
import { get, post } from '../api';
import { LinkPaste } from '../components/LinkPaste';
import { LINK_TYPE_LABEL, STATUS_LABEL } from '../labels';
import { navigate } from '../router';
import type { LinkInput, Project, TaskStatus, Tool } from '../types';

const STATUSES: TaskStatus[] = ['running', 'waiting', 'approval', 'error', 'canceled', 'done'];

export function ManualTask() {
  const [tools, setTools] = useState<Tool[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tool, setTool] = useState('chatgpt');
  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<TaskStatus>('running');
  const [notes, setNotes] = useState('');
  const [links, setLinks] = useState<LinkInput[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    get<Tool[]>('/api/tools').then(setTools);
    get<Project[]>('/api/projects').then(setProjects);
  }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await post<{ id: number }>('/api/tasks', { tool, projectId: projectId ? Number(projectId) : null, title, status, notes, links });
      navigate(`/tasks/${r.id}`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '등록하지 못했습니다');
    }
  };
  return (
    <div className="page">
      <h1>수동 작업 추가</h1>
      <p className="muted small">ChatGPT·Gemini 웹처럼 자동 수집이 안 되는 작업을 직접 기록합니다.</p>
      <form className="card form" onSubmit={submit}>
        <div className="row wrap">
          <label>
            도구{' '}
            <select value={tool} onChange={(e) => setTool(e.target.value)}>
              {tools.map((t) => (
                <option key={t.slug} value={t.slug}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            프로젝트{' '}
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">미분류</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            상태{' '}
            <select value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          제목 <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} />
        </label>
        <label>
          메모 <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
        </label>
        <fieldset>
          <legend>링크</legend>
          <ul className="plain">
            {links.map((l) => (
              <li key={l.url}>
                <span className="tag">{LINK_TYPE_LABEL[l.type]}</span> {l.label} <span className="muted small">{l.url}</span>
              </li>
            ))}
          </ul>
          <LinkPaste buttonLabel="목록에 추가" onAdd={(ls) => setLinks((cur) => [...cur, ...ls.filter((l) => !cur.some((c) => c.url === l.url))])} />
        </fieldset>
        {msg && <p className="error-text">{msg}</p>}
        <button className="btn primary">등록</button>
      </form>
    </div>
  );
}
