import { useState } from 'react';
import { STATUS_ICON, STATUS_LABEL } from '../labels';
import type { Office, OfficeTool, Seat } from '../types';
import { seatName, sessionGroups } from './model';

const KEY = 'officeSessionPanel';

// 프로젝트별 세션 목록과 요약. 오른쪽 패널과 모바일 아래 창이 같이 쓴다.
export function SessionList(props: { office: Office; onOpen: (seat: Seat, tool: OfficeTool) => void }) {
  const s = props.office.summary;
  const groups = sessionGroups(props.office);
  return (
    <>
      {groups.length === 0 && <p className="muted small-note">진행 중인 세션이 없습니다</p>}
      {groups.map((g) => (
        <div key={g.project} className="session-group">
          <h3 className="one-line" title={g.project}>
            {g.project}
          </h3>
          <ul>
            {g.items.map(({ tool, seat }) => (
              <li key={`${tool.slug}-${seat.seatNo}`}>
                <button type="button" className={`session-row st-${tool.autoCollect ? seat.task!.displayStatus : 'manual'}`} onClick={() => props.onOpen(seat, tool)}>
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
  );
}

// 오른쪽 실시간 세션 패널. 접힘 상태를 기억한다.
export function SessionPanel(props: { office: Office; onOpen: (seat: Seat, tool: OfficeTool) => void }) {
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== 'closed');
  const toggle = () => {
    localStorage.setItem(KEY, open ? 'closed' : 'open');
    setOpen(!open);
  };
  return (
    <aside className={`session-panel${open ? '' : ' collapsed'}`} aria-label="실시간 세션">
      <header className="panel-head">
        {open && <h2>실시간 세션</h2>}
        <button type="button" className="btn small ghost" aria-label={open ? '세션 패널 접기' : '세션 패널 펴기'} aria-expanded={open} onClick={toggle}>
          {open ? '›' : '‹'}
        </button>
      </header>
      {open && <SessionList office={props.office} onOpen={props.onOpen} />}
    </aside>
  );
}
