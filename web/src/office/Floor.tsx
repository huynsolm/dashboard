import { useState } from 'react';
import type { OfficeTool, Seat } from '../types';
import { Desk } from './Desk';
import { foldSeats, seatCategory, type CountKey, type FloorId } from './model';
import { furnitureSheet } from './sprites';
import { spriteStyle } from './Desk';

const DECOR: Record<FloorId, ('plant' | 'coffee' | 'shelf')[]> = {
  dev: ['shelf', 'plant'],
  research: ['plant', 'coffee'],
  automation: ['coffee', 'shelf'],
};

function ToolSeats(props: { tool: OfficeTool; now: Date; demo: boolean; filter: CountKey | null; onOpen: (s: Seat, t: OfficeTool) => void; conflictsHere: number }) {
  const { tool, filter } = props;
  const [expanded, setExpanded] = useState(false);
  const { visible, hidden } = foldSeats(tool.seats, expanded);
  return (
    <div className={`tool-group tool-${tool.connection}`}>
      {visible.map((s) => (
        <Desk
          key={`${s.sessionId ?? 'base'}-${s.seatNo}`}
          tool={tool}
          seat={s}
          now={props.now}
          demo={props.demo}
          onOpen={props.onOpen}
          highlight={filter !== null && seatCategory(tool, s) === filter}
          crossConflict={!!s.task?.conflict && props.conflictsHere < 2}
        />
      ))}
      {hidden > 0 && (
        <button type="button" className="more-seats" aria-label={`+${hidden} 더 보기`} onClick={() => setExpanded(true)}>
          +{hidden}
        </button>
      )}
      {expanded && tool.seats.length > 5 && (
        <button type="button" className="more-seats" onClick={() => setExpanded(false)}>
          접기
        </button>
      )}
    </div>
  );
}

// 층 하나. 같은 층에 충돌 자리가 둘 이상이면 충돌 선을, 하나뿐이면(상대가 다른 층) ⇄ 배지를 단다.
export function Floor(props: { id: FloorId; label: string; tools: OfficeTool[]; now: Date; demo: boolean; filter: CountKey | null; night: boolean; onOpen: (s: Seat, t: OfficeTool) => void }) {
  const conflictsHere = props.tools.flatMap((t) => t.seats).filter((s) => s.task?.conflict).length;
  return (
    <section className={`floor floor-${props.id}`} aria-labelledby={`floor-${props.id}`}>
      <header className="floor-head">
        <h2 id={`floor-${props.id}`}>
          <span className="floor-no">{props.label.split(' ')[0]}</span> <span className="floor-name">{props.label.split(' ').slice(1).join(' ')}</span>
        </h2>
        {conflictsHere >= 2 && (
          <span className="conflict-line" role="note">
            ⇄ 충돌 주의
          </span>
        )}
      </header>
      <div className="floor-room">
        <span className="window sprite" style={spriteStyle(furnitureSheet('window', props.night))} aria-hidden="true" />
        <div className="floor-seats">
          {props.tools.map((t) => (
            <ToolSeats key={t.slug} tool={t} now={props.now} demo={props.demo} filter={props.filter} onOpen={props.onOpen} conflictsHere={conflictsHere} />
          ))}
          {props.tools.length === 0 && <p className="muted">이 층에 등록된 AI가 없습니다</p>}
        </div>
        <div className="decor" aria-hidden="true">
          {DECOR[props.id].map((d) => (
            <span key={d} className={`sprite deco-${d}`} style={spriteStyle(furnitureSheet(d, d === 'coffee'))} />
          ))}
        </div>
      </div>
    </section>
  );
}
