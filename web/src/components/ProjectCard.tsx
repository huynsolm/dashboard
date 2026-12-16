import { patch } from '../api';
import { PROJECT_STATUS_LABEL, progressLabel, shortDate } from '../labels';
import { onInternalClick } from '../router';
import type { BoardProject } from '../types';
import { LinkButtons } from './LinkButtons';
import { TaskRow } from './TaskRow';

export function ProjectCard({ project, onChanged }: { project: BoardProject; onChanged: () => void }) {
  const open = project.todos.filter((t) => t.status !== 'done');
  const progress = progressLabel(project.progress);
  const toggle = async (id: number, done: boolean) => {
    await patch(`/api/todos/${id}`, { status: done ? 'done' : 'todo' });
    onChanged();
  };
  return (
    <section className="card project">
      <header className="card-head">
        <h2>
          {project.pinned && <span title="고정">📌 </span>}
          <a href={`/projects/${project.id}`} onClick={onInternalClick}>
            {project.name}
          </a>
        </h2>
        <div className="muted small">
          {project.status !== 'active' && <span className="tag">{PROJECT_STATUS_LABEL[project.status]}</span>} {progress}
        </div>
      </header>
      <LinkButtons links={project.links} />
      {project.tasks.length === 0 && open.length === 0 && <p className="muted">아직 작업이 없습니다</p>}
      {project.tasks.map((t) => (
        <TaskRow key={t.id} task={t} />
      ))}
      {open.length > 0 && (
        <ul className="todos">
          {open.map((t) => (
            <li key={t.id}>
              <label>
                <input type="checkbox" onChange={(e) => toggle(t.id, e.target.checked)} /> {t.title}
              </label>
              {t.dueDate && <span className="muted small"> · 마감 {shortDate(t.dueDate)}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
