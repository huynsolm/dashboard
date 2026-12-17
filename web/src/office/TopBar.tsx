import type { Office } from '../types';
import type { CountKey } from './model';

const CHIPS: { key: CountKey; label: string; icon: string }[] = [
  { key: 'running', label: '작업', icon: '●' },
  { key: 'waiting', label: '대기', icon: '◐' },
  { key: 'error', label: '오류', icon: '✕' },
  { key: 'attention', label: '확인 필요', icon: '?' },
  { key: 'idle', label: '휴식', icon: 'z' },
  { key: 'offline', label: '미연결', icon: '○' },
];

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });

export function TopBar(props: {
  office: Office | null;
  live: boolean;
  demo: boolean;
  filter: CountKey | null;
  onFilter: (k: CountKey | null) => void;
  onDemo: (on: boolean) => void;
  onBoard: () => void;
}) {
  const { office, filter } = props;
  return (
    <div className="office-top">
      <div className="office-title-row">
        <h1 className="office-title">BINY AI OFFICE</h1>
        <div className="view-toggle" role="group" aria-label="보기">
          <button type="button" className="btn small" aria-pressed="true">
            오피스
          </button>
          <button type="button" className="btn small ghost" aria-pressed="false" onClick={props.onBoard}>
            보드
          </button>
        </div>
        <div className="office-meta">
          <label className="demo-switch">
            <input type="checkbox" role="switch" aria-label="미리보기" checked={props.demo} onChange={(e) => props.onDemo(e.target.checked)} />
            <span>미리보기</span>
          </label>
          {props.demo ? (
            <span className="live demo">● 미리보기</span>
          ) : props.live ? (
            <span className="live on">● LIVE</span>
          ) : (
            <span className="live off">○ 재연결 중</span>
          )}
          {office && <span className="num updated">{hhmm(office.generatedAt)}</span>}
        </div>
      </div>
      <div className="count-chips">
        {CHIPS.map((c) => (
          <button
            key={c.key}
            type="button"
            className={`count-chip chip-${c.key}`}
            aria-pressed={filter === c.key}
            onClick={() => props.onFilter(filter === c.key ? null : c.key)}
          >
            <span aria-hidden="true">{c.icon} </span>
            {c.label} <span className="num">{office?.counts[c.key] ?? 0}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
