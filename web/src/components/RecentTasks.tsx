import type { TaskView } from '../types';
import { TaskRow } from './TaskRow';

export function RecentTasks({ tasks, projectNames = {} }: { tasks: TaskView[]; projectNames?: Record<number, string> }) {
  return (
    <section className="card">
      <h2>최근 작업 이어서 하기</h2>
      {tasks.length === 0 ? (
        <p className="muted">진행 중인 작업이 없습니다</p>
      ) : (
        tasks.map((t) => <TaskRow key={t.id} task={t} showResume showProject={t.projectId ? projectNames[t.projectId] : null} />)
      )}
    </section>
  );
}
