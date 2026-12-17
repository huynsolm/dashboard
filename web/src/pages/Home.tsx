import { useState } from 'react';
import { post } from '../api';
import { LinkButtons } from '../components/LinkButtons';
import { ProjectCard } from '../components/ProjectCard';
import { RecentTasks } from '../components/RecentTasks';
import { TaskRow } from '../components/TaskRow';
import { shortDate } from '../labels';
import { navigate, onInternalClick } from '../router';
import { VIEW_KEY } from '../office/model';
import { useBoard } from '../useBoard';

export function Home() {
  const [all, setAll] = useState(false);
  const { board, error, live, reload } = useBoard(all);
  if (!board) return <p className="muted pad">{error || '불러오는 중…'}</p>;
  const names = Object.fromEntries(board.projects.map((p) => [p.id, p.name]));
  const assign = async (taskId: number, projectId: string) => {
    if (!projectId) return;
    await post(`/api/tasks/${taskId}/project`, { projectId: Number(projectId) });
    reload();
  };
  return (
    <div className="home">
      <div className="view-toggle" role="group" aria-label="보기">
        <button
          type="button"
          className="btn small ghost"
          aria-pressed="false"
          onClick={() => {
            localStorage.setItem(VIEW_KEY, 'office');
            navigate('/');
          }}
        >
          오피스
        </button>
        <button type="button" className="btn small" aria-pressed="true">
          보드
        </button>
      </div>
      <div className="toolbar">
        <div className="counts">
          {board.counts.approval > 0 && <span className="pill warn">승인 대기 {board.counts.approval}</span>}
          {board.counts.error > 0 && <span className="pill danger">오류 {board.counts.error}</span>}
          {board.counts.conflict > 0 && <span className="pill warn">충돌 {board.counts.conflict}</span>}
          <span className={`live ${live ? 'on' : ''}`} title={live ? '실시간 연결됨' : '연결 끊김 · 30초마다 새로고침'}>
            {live ? '● 실시간' : '○ 재연결 중'}
          </span>
        </div>
        <div className="row">
          <a className="btn small" href="/tasks/new" onClick={onInternalClick}>
            + 수동 작업
          </a>
          <a className="btn small" href="/projects/new" onClick={onInternalClick}>
            + 프로젝트
          </a>
        </div>
      </div>

      {board.today.todos.length > 0 && (
        <section className="card">
          <h2>오늘</h2>
          <ul className="todos">
            {board.today.todos.map((t) => (
              <li key={t.id}>
                {t.overdue && <span className="pill danger">지남</span>} {t.title} <span className="muted small">· {t.projectName} · 마감 {shortDate(t.dueDate!)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <RecentTasks tasks={board.recent} projectNames={names} />

      {board.recentLinks.length > 0 && (
        <section className="card">
          <h2>최근 열어본 링크</h2>
          <LinkButtons links={board.recentLinks} />
        </section>
      )}

      <div className="grid">
        {board.projects.map((p) => (
          <ProjectCard key={p.id} project={p} onChanged={reload} />
        ))}
        {board.unassigned.length > 0 && (
          <section className="card">
            <h2>미분류</h2>
            {board.unassigned.map((t) => (
              <div key={t.id}>
                <TaskRow task={t} />
                {board.projects.length > 0 && (
                  <select className="assign" defaultValue="" onChange={(e) => assign(t.id, e.target.value)} aria-label={`${t.title} 프로젝트 지정`}>
                    <option value="">프로젝트 지정…</option>
                    {board.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
      {board.projects.length === 0 && board.unassigned.length === 0 && (
        <p className="muted pad">
          아직 프로젝트가 없습니다. <a href="/projects/new" onClick={onInternalClick}>프로젝트를 추가</a>하거나 설정에서 기기를 등록하세요.
        </p>
      )}
      <label className="muted small pad">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> 보관·오래된 완료 작업도 보기
      </label>
    </div>
  );
}
