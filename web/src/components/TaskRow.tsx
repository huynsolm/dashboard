import { relTime, SOURCE_LABEL } from '../labels';
import { onInternalClick } from '../router';
import type { TaskView } from '../types';
import { CopyButton } from './CopyButton';
import { LinkButtons } from './LinkButtons';
import { StatusBadge } from './StatusBadge';

export function TaskRow({ task, showResume = false, showProject }: { task: TaskView; showResume?: boolean; showProject?: string | null }) {
  const title = task.primaryUrl ? (
    <a href={task.primaryUrl} target="_blank" rel="noopener noreferrer" className="task-title">
      {task.title}
    </a>
  ) : (
    <a href={`/tasks/${task.id}`} onClick={onInternalClick} className="task-title">
      {task.title}
    </a>
  );
  const meta = [task.toolName, showProject, relTime(task.lastEventAt), SOURCE_LABEL[task.source], task.deviceName].filter(Boolean).join(' · ');
  return (
    <div className={`task-row st-row-${task.displayStatus}`}>
      <div className="task-main">
        <StatusBadge status={task.displayStatus} />
        {title}
        {task.primaryUrl && (
          <a href={`/tasks/${task.id}`} onClick={onInternalClick} className="detail-link" aria-label={`${task.title} 상세`}>
            상세
          </a>
        )}
      </div>
      <div className="task-meta">{meta}</div>
      {task.conflict && <div className="conflict">⇄ 충돌 주의: 다른 AI가 같은 브랜치({task.branch ?? '?'})에서 작업 중</div>}
      <div className="task-actions">
        <LinkButtons links={task.links} copy={false} />
        {showResume && task.resumeCommand && <CopyButton text={task.resumeCommand} label="명령 복사" />}
      </div>
    </div>
  );
}
