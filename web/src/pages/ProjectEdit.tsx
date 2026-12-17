import { useEffect, useState } from 'react';
import { del, get, patch, post } from '../api';
import { LinkPaste, LinkTypeSelect } from '../components/LinkPaste';
import { PROJECT_STATUS_LABEL, TODO_STATUS_LABEL } from '../labels';
import { navigate } from '../router';
import type { LinkInput, Project, Todo } from '../types';

// id: 저장된 링크(서버가 같은 자리에서 고친다). key: 화면 목록용 고유 키
type EditLink = LinkInput & { pinned: boolean; id?: number; key: string };
let keySeq = 0;
const newKey = () => `n${++keySeq}`;

export function ProjectEdit({ id }: { id: number | null }) {
  const [p, setP] = useState<Project | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<Project['status']>('active');
  const [pinned, setPinned] = useState(false);
  const [allowPromptTitle, setAllow] = useState(false);
  const [remotes, setRemotes] = useState('');
  const [links, setLinks] = useState<EditLink[]>([]);
  const [msg, setMsg] = useState('');
  const [todoTitle, setTodoTitle] = useState('');
  const [todoStart, setTodoStart] = useState('');
  const [todoDue, setTodoDue] = useState('');

  const load = async () => {
    if (id === null) return;
    const x = await get<Project>(`/api/projects/${id}`);
    setP(x);
    setName(x.name);
    setDescription(x.description);
    setStatus(x.status);
    setPinned(x.pinned);
    setAllow(x.allowPromptTitle);
    setRemotes(x.remotes.join('\n'));
    setLinks(x.links.map(({ id: lid, type, label, url, pinned }) => ({ id: lid, key: `id${lid}`, type, label, url, pinned })));
  };
  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, [id]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    const body = {
      name,
      description,
      status,
      pinned,
      allowPromptTitle,
      remotes: remotes.split(/\s+/).filter(Boolean),
      links: links.map(({ key: _k, ...l }) => l),
    };
    try {
      if (id === null) {
        const created = await post<Project>('/api/projects', body);
        navigate(`/projects/${created.id}`);
      } else {
        await patch(`/api/projects/${id}`, body);
        setMsg('저장했습니다');
        load();
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '저장하지 못했습니다');
    }
  };
  const remove = async () => {
    if (!confirm(`'${name}' 프로젝트를 삭제할까요? 작업은 미분류로 남습니다.`)) return;
    await del(`/api/projects/${id}`);
    navigate('/board');
  };
  const move = (i: number, d: number) =>
    setLinks((ls) => {
      const j = i + d;
      if (j < 0 || j >= ls.length) return ls;
      const c = [...ls];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
  const setLink = (i: number, l: Partial<EditLink>) => setLinks((ls) => ls.map((x, j) => (j === i ? { ...x, ...l } : x)));

  const addTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await post(`/api/projects/${id}/todos`, { title: todoTitle, startDate: todoStart || null, dueDate: todoDue || null });
      setTodoTitle('');
      setTodoStart('');
      setTodoDue('');
      load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '추가하지 못했습니다');
    }
  };
  const updateTodo = async (t: Todo, change: Partial<Todo>) => {
    try {
      await patch(`/api/todos/${t.id}`, change);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '저장하지 못했습니다');
    }
    load();
  };

  if (id !== null && !p) return <p className="muted pad">{msg || '불러오는 중…'}</p>;
  return (
    <div className="page">
      <h1>{id === null ? '새 프로젝트' : '프로젝트 편집'}</h1>
      <form className="card form" onSubmit={save}>
        <label>
          이름 <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        </label>
        <label>
          설명 <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} />
        </label>
        <div className="row wrap">
          <label>
            상태{' '}
            <select value={status} onChange={(e) => setStatus(e.target.value as Project['status'])}>
              {Object.entries(PROJECT_STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> 홈에 고정
          </label>
          <label className="check">
            <input type="checkbox" checked={allowPromptTitle} onChange={(e) => setAllow(e.target.checked)} /> 프롬프트 첫 줄을 작업 제목으로 (기기도 허용해야 함)
          </label>
        </div>
        <label>
          git 원격 주소 (한 줄에 하나)
          <textarea value={remotes} onChange={(e) => setRemotes(e.target.value)} rows={2} placeholder="https://github.com/huynsolm/dashboard" />
        </label>
        <fieldset>
          <legend>링크</legend>
          {links.map((l, i) => (
            <div className="row wrap link-edit" key={l.key}>
              <LinkTypeSelect value={l.type} onChange={(type) => setLink(i, { type })} />
              <input value={l.label} onChange={(e) => setLink(i, { label: e.target.value })} maxLength={60} aria-label="링크 이름" required />
              <input value={l.url} onChange={(e) => setLink(i, { url: e.target.value })} aria-label="링크 주소" required className="grow" />
              <label className="check">
                <input type="checkbox" checked={l.pinned} onChange={(e) => setLink(i, { pinned: e.target.checked })} /> 고정
              </label>
              <button type="button" className="btn small ghost" onClick={() => move(i, -1)} aria-label="위로">
                ↑
              </button>
              <button type="button" className="btn small ghost" onClick={() => move(i, 1)} aria-label="아래로">
                ↓
              </button>
              <button type="button" className="btn small ghost" onClick={() => setLinks((ls) => ls.filter((_, j) => j !== i))}>
                삭제
              </button>
            </div>
          ))}
          <LinkPaste buttonLabel="목록에 추가" onAdd={(ls) => setLinks((cur) => [...cur, ...ls.map((l) => ({ ...l, pinned: false, key: newKey() }))])} />
        </fieldset>
        {msg && <p className="muted">{msg}</p>}
        <div className="row">
          <button className="btn primary">저장</button>
          {id !== null && (
            <button type="button" className="btn danger" onClick={remove}>
              프로젝트 삭제
            </button>
          )}
        </div>
      </form>

      {id !== null && p && (
        <section className="card">
          <h2>할 일</h2>
          <form className="row wrap" onSubmit={addTodo}>
            <input value={todoTitle} onChange={(e) => setTodoTitle(e.target.value)} placeholder="할 일" required className="grow" maxLength={200} />
            <label className="small">
              시작 <input type="date" value={todoStart} onChange={(e) => setTodoStart(e.target.value)} />
            </label>
            <label className="small">
              마감 <input type="date" value={todoDue} onChange={(e) => setTodoDue(e.target.value)} />
            </label>
            <button className="btn small">추가</button>
          </form>
          <ul className="todos">
            {(p.todos ?? []).map((t) => (
              <li key={t.id} className="row wrap">
                <select value={t.status} onChange={(e) => updateTodo(t, { status: e.target.value as Todo['status'] })} aria-label="할 일 상태">
                  {Object.entries(TODO_STATUS_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <span className={t.status === 'done' ? 'done-text grow' : 'grow'}>{t.title}</span>
                <input type="date" value={t.startDate ?? ''} onChange={(e) => updateTodo(t, { startDate: e.target.value || null })} aria-label="시작일" />
                <input type="date" value={t.dueDate ?? ''} onChange={(e) => updateTodo(t, { dueDate: e.target.value || null })} aria-label="마감일" />
                <button type="button" className="btn small ghost" onClick={async () => (await del(`/api/todos/${t.id}`), load())}>
                  삭제
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
