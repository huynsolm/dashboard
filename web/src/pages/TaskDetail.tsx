import { useEffect, useState } from 'react';
import { del, get, patch, post } from '../api';
import { CopyButton } from '../components/CopyButton';
import { ExternalLink } from '../components/LinkButtons';
import { LinkPaste } from '../components/LinkPaste';
import { StatusBadge } from '../components/StatusBadge';
import { EVENT_KIND_LABEL, fullTime, LINK_TYPE_LABEL, SOURCE_LABEL } from '../labels';
import { navigate } from '../router';
import type { Project, TaskDetail as Detail } from '../types';

export function TaskDetail({ id }: { id: number }) {
  const [t, setT] = useState<Detail | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    const x = await get<Detail>(`/api/tasks/${id}`);
    setT(x);
    setTitle(x.title);
    setNotes(x.notes);
    setTags(x.tags.join(', '));
  };
  useEffect(() => {
    load().catch((e) => setMsg(e.message));
    get<Project[]>('/api/projects').then(setProjects).catch(() => {});
  }, [id]);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setMsg('');
    try {
      await fn();
      if (done) setMsg(done);
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '처리하지 못했습니다');
    }
  };
  if (!t) return <p className="muted pad">{msg || '불러오는 중…'}</p>;

  const saveText = () =>
    act(
      () =>
        patch(`/api/tasks/${id}`, {
          ...(title.trim() && title !== t.title ? { title: title.trim() } : {}),
          notes,
          tags: [...new Set(tags.split(',').map((s) => s.trim()).filter(Boolean))],
        }),
      '저장했습니다',
    );

  return (
    <div className="page">
      <div className="row wrap">
        <StatusBadge status={t.displayStatus} />
        <span className="muted small">
          {t.toolName} · {SOURCE_LABEL[t.source]} {t.deviceName ? `· ${t.deviceName}` : ''} {t.branch ? `· ${t.branch}` : ''}
        </span>
      </div>
      <form
        className="row title-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() && title.trim() !== t.title) act(() => patch(`/api/tasks/${id}`, { title: title.trim() }), '제목을 저장했습니다');
        }}
      >
        <input className="title-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} aria-label="업무 제목" />
        {title.trim() && title.trim() !== t.title && (
          <button type="submit" className="btn small">
            제목 저장
          </button>
        )}
      </form>
      {t.conflict && <div className="conflict">⇄ 충돌 주의: 다른 AI가 같은 브랜치에서 작업 중입니다</div>}

      <div className="row wrap">
        {t.status !== 'done' && (
          <button className="btn primary" onClick={() => act(() => post(`/api/tasks/${id}/done`), '업무 완료로 표시했습니다')}>
            업무 완료
          </button>
        )}
        {t.archived ? (
          <button className="btn" onClick={() => act(() => post(`/api/tasks/${id}/unarchive`))}>
            보관 해제
          </button>
        ) : (
          <button className="btn" onClick={() => act(() => post(`/api/tasks/${id}/archive`), '보관했습니다')}>
            보관
          </button>
        )}
        {t.sessionId && (
          <button className="btn" onClick={() => act(() => post(`/api/sessions/${t.sessionId}/new-task`), '같은 세션의 다음 작업부터 새 업무로 기록합니다')}>
            다음 작업은 새 업무로
          </button>
        )}
        {t.resumeCommand && <CopyButton text={t.resumeCommand} label="명령 복사" className="btn" />}
        <button
          className="btn danger"
          onClick={async () => {
            if (!confirm('이 업무를 삭제할까요? 링크·태그도 함께 지워집니다.')) return;
            await del(`/api/tasks/${id}`);
            navigate('/');
          }}
        >
          삭제
        </button>
      </div>
      {msg && <p className="muted">{msg}</p>}
      {t.resumeCommand && <code className="cmd">{t.resumeCommand}</code>}

      <section className="card">
        <h2>링크</h2>
        {t.links.length === 0 && <p className="muted">링크가 없습니다</p>}
        <ul className="plain">
          {t.links.map((l) => (
            <li key={l.id} className="row wrap">
              <span className="tag">{LINK_TYPE_LABEL[l.type]}</span>
              <ExternalLink link={l} />
              <CopyButton text={l.url} label="복사" ariaLabel={`${l.label} 주소 복사`} />
              <button className="btn small ghost" onClick={() => act(() => del(`/api/task-links/${l.id}`))}>
                삭제
              </button>
            </li>
          ))}
        </ul>
        <LinkPaste
          onAdd={async (links) => {
            const r = await post<{ added: number; skipped: number }>(`/api/tasks/${id}/links`, links);
            setMsg(`링크 ${r.added}개 추가${r.skipped ? `, ${r.skipped}개는 이미 있음` : ''}`);
            await load();
          }}
        />
      </section>

      <section className="card form">
        <h2>메모·태그</h2>
        <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} aria-label="메모" />
        <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="태그 (쉼표로 구분, 최대 10개)" aria-label="태그" />
        <div>
          <button className="btn" onClick={saveText}>
            저장
          </button>
        </div>
      </section>

      <section className="card">
        <h2>프로젝트</h2>
        <select
          value={t.projectId ?? ''}
          onChange={(e) =>
            act(async () => {
              const r = await post<{ remoteLinked: boolean }>(`/api/tasks/${id}/project`, { projectId: e.target.value ? Number(e.target.value) : null });
              if (t.remote && !r.remoteLinked && e.target.value) setMsg('저장소가 다른 프로젝트에 연결되어 있어 이 업무만 옮겼습니다');
            })
          }
          aria-label="프로젝트"
        >
          <option value="">미분류</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <p className="muted small">같은 세션의 다른 업무도 함께 옮깁니다.</p>
      </section>

      {t.session && (
        <section className="card">
          <h2>세션</h2>
          <p className="small">
            {t.session.state === 'open' ? '열림' : '종료'} · 시작 {fullTime(t.session.startedAt)}
            {t.session.endedAt ? ` · 종료 ${fullTime(t.session.endedAt)}` : ''}
          </p>
        </section>
      )}

      <section className="card">
        <h2>상태 이력</h2>
        <ol className="timeline">
          {t.events.map((e) => (
            <li key={e.id}>
              <span className="muted small">{fullTime(e.at)}</span> {EVENT_KIND_LABEL[e.kind] ?? e.kind}
              {e.kind === 'title_changed' && e.detail && (
                <span className="muted small">
                  {' '}
                  ({e.detail.from ?? '없음'} → {e.detail.to})
                </span>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
