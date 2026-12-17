import { useState } from 'react';
import { CopyButton } from '../components/CopyButton';
import { LinkButtons } from '../components/LinkButtons';
import { STATUS_ICON, STATUS_LABEL } from '../labels';
import type { OfficeTask } from '../types';
import { elapsedText } from './model';

export function WaitingBar(props: { tasks: OfficeTask[]; now: Date; demo: boolean; onDetail: (t: OfficeTask) => void }) {
  const { tasks } = props;
  const [all, setAll] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const shown = all ? tasks : tasks.slice(0, 1);
  return (
    <section className={`waiting-bar${expanded ? '' : ' collapsed'}${tasks.length ? ' has-items' : ''}`} aria-label="나를 기다리는 업무">
      <h2 className="waiting-head">
        <button type="button" className="waiting-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <span aria-hidden="true">🔔 </span>나를 기다리는 업무 <span className="num count">{tasks.length}</span>
          <span className="chev" aria-hidden="true">
            {expanded ? '▾' : '▴'}
          </span>
        </button>
      </h2>
      {!expanded ? null : tasks.length === 0 ? (
        <p className="muted">지금 기다리는 것 없음</p>
      ) : (
        <ul className="waiting-list">
          {shown.map((t) => (
            <li key={t.id} className={`waiting-row st-${t.displayStatus}`}>
              <span className="waiting-what one-line" title={t.title}>
                <span aria-hidden="true">{STATUS_ICON[t.displayStatus]} </span>
                {t.toolName} · {t.projectName ?? '프로젝트 없음'} · {t.title} · {STATUS_LABEL[t.displayStatus]}
                {t.conflict ? ' · 충돌 주의' : ''} · {elapsedText(t, props.now)}
              </span>
              <span className="waiting-actions">
                <LinkButtons links={t.links} copy={false} disabled={props.demo} />
                {t.resumeCommand && <CopyButton text={t.resumeCommand} label="명령 복사" disabled={props.demo} />}
                <button type="button" className="btn small" onClick={() => props.onDetail(t)}>
                  상세
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {expanded && tasks.length > 1 && (
        <button type="button" className="btn small ghost" onClick={() => setAll(!all)}>
          {all ? '접기' : '전체 보기'}
        </button>
      )}
    </section>
  );
}
