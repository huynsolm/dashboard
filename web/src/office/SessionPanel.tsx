import { useState } from 'react';
import { STATUS_ICON, STATUS_LABEL } from '../labels';
import type { Office, OfficeTool, Seat } from '../types';
import { seatName, sessionGroups } from './model';

const KEY = 'officeSessionPanel';

// 오른쪽 실시간 세션 목록. 프로젝트별로 묶고, 접힘 상태를 기억한다.
export function SessionPanel(props: { office: Office; onOpen: (seat: Seat, tool: OfficeTool) => void }) {
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== 'closed');
  const toggle = () => {
    localStorage.setItem(KEY, open ? 'closed' : 'open');
    setOpen(!open);
  };
  const s = props.office.summary;
  return (
    <aside className={`session-panel${open ? '' : ' collapsed'}`} aria-label="실시간 세션">
      <header className="panel-head">
        {open && <h2>실시간 세션</h2>}
        <button type="button" className="btn small ghost" aria-label={open ? '세션 패널 접기' : '세션 패널 펴기'} onClick={toggle}>
          {open ? '›' : '‹'}
        </button>
      </header>
      {open && (
        <>
          {sessionGroups(props.office).map((g) => (
            <div key={g.project} className="session-group">
              <h3 className="one-line" title={g.project}>
                {g.project}
              </h3>
              <ul>
                {g.items.map(({ tool, seat }) => (
                  <li key={`${tool.slug}-${seat.seatNo}`}>
                    <button type="button" className={`session-row st-${seat.task!.displayStatus}`} onClick={() => props.onOpen(seat, tool)}>
                      <span className="one-line">{seatName(tool, seat)}</span>
                      {tool.autoCollect ? (
                        <span className="dot" aria-label={STATUS_LABEL[seat.task!.displayStatus]}>
                          {STATUS_ICON[seat.task!.displayStatus]}
                        </span>
                      ) : (
                        <span className="manual-badge">수동</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="summary">
            <div>
              <span>오늘 완료</span>
              <b className="num">{s.doneToday}</b>
            </div>
            <div>
              <span>진행 중</span>
              <b className="num">{s.running}</b>
            </div>
            <div>
              <span>확인 필요</span>
              <b className="num">{s.attention}</b>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
