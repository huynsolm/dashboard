import { useEffect, useRef, useState } from 'react';
import { ApiError, get } from '../api';
import { CopyButton } from '../components/CopyButton';
import { LinkButtons } from '../components/LinkButtons';
import { EVENT_KIND_LABEL, STATUS_LABEL } from '../labels';
import { onInternalClick } from '../router';
import type { OfficeTool, Seat, TaskDetail } from '../types';
import { seatName } from './model';

const at = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });

const isNarrow = () => typeof matchMedia === 'function' && matchMedia('(max-width: 719px)').matches;

// 캐릭터를 눌렀을 때 여는 창. 데스크톱은 오른쪽, 좁은 화면은 아래에서 올라온다.
export function DetailPanel(props: { taskId: number | null; seat: Seat; tool: OfficeTool; demo: boolean; refreshKey: number; onClose: () => void; returnTo?: HTMLElement | null }) {
  const { taskId, seat, tool, demo, refreshKey, onClose } = props;
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [problem, setProblem] = useState('');
  // 404를 한 번 보면 닫을 때까지 다시 묻지 않는다(지운 번호가 다른 업무에 다시 쓰여도 엉뚱한 업무를 보이지 않게)
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (demo || taskId === null || gone) return;
    let alive = true;
    get<TaskDetail>(`/api/tasks/${taskId}`)
      .then((d) => {
        if (!alive) return;
        // 같은 번호라도 도구나 시작 시각이 다르면 다른 업무다(지운 번호가 다시 쓰인 경우). 지워진 것으로 본다.
        const picked = seat.task;
        if (picked && (d.tool !== picked.tool || d.startedAt !== picked.startedAt)) {
          setGone(true);
          setDetail(null);
          setProblem('이 업무는 더 이상 없습니다');
          return;
        }
        setDetail(d);
        setProblem('');
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 404) {
          setGone(true);
          setDetail(null);
          setProblem('이 업무는 더 이상 없습니다');
        } else setProblem(e instanceof Error ? e.message : '불러오지 못했습니다');
      });
    return () => {
      alive = false;
    };
  // seat는 실시간 갱신마다 새 값이 오므로 의존성에서 뺀다(고른 업무의 번호·도구·시작 시각은 key로 고정됨)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, demo, refreshKey, gone]);

  // 모달: 열리면 닫기 버튼으로 포커스, 닫히면 열기 전 요소(캐릭터 등)로 돌려준다.
  // 그 요소가 사라졌으면(세션 목록 아래 창에서 연 경우) returnTo로 돌려준다
  const returnTo = useRef(props.returnTo);
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    return () => {
      if (before && before !== document.body && before.isConnected) before.focus();
      else returnTo.current?.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const task = (!demo && detail) || seat.task;
  const title = task?.title ?? seatName(tool, seat);
  const device = tool.kind === 'server' ? 'VPS' : (task?.deviceName ?? '—');
  return (
    <>
      <div
        className="panel-backdrop"
        onMouseDown={(e) => {
          e.preventDefault(); // 배경막을 누를 때 포커스가 body로 가지 않게
          onClose();
        }}
      />
      <aside className={`detail-panel${isNarrow() ? ' sheet' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="panel-head">
          <h2 className="one-line" title={title}>
            {title}
          </h2>
          <button type="button" ref={closeBtn} className="btn small ghost" aria-label="닫기" onClick={onClose}>
            ✕
          </button>
        </header>
        {problem ? (
          <p className="muted">{problem}</p>
        ) : (
          task && (
            <>
              {detail?.notes && !demo && <p className="notes">{detail.notes}</p>}
              <dl className="facts">
                <dt>AI</dt>
                <dd>{seatName(tool, seat)}</dd>
                <dt>상태</dt>
                <dd>{STATUS_LABEL[task.displayStatus]}</dd>
                <dt>기기</dt>
                <dd>{device}</dd>
                <dt>프로젝트</dt>
                <dd>{seat.task?.projectName ?? '프로젝트 없음'}</dd>
                <dt>브랜치</dt>
                <dd>{task.branch ?? '—'}</dd>
                {detail?.remote && !demo && (
                  <>
                    <dt>저장소</dt>
                    <dd className="one-line">{detail.remote}</dd>
                  </>
                )}
              </dl>
              <div className="panel-actions">
                <LinkButtons links={task.links} disabled={demo} />
                {task.resumeCommand && <CopyButton text={task.resumeCommand} label="명령 복사" disabled={demo} />}
              </div>
              <h3 className="panel-sub">최근 기록</h3>
              {demo ? (
                <p className="muted">미리보기에는 기록이 없습니다</p>
              ) : detail ? (
                <ol className="events">
                  {detail.events.slice(0, 10).map((e) => (
                    <li key={e.id}>
                      <span className="num">{at(e.at)}</span> {EVENT_KIND_LABEL[e.kind] ?? e.kind}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted">불러오는 중…</p>
              )}
              {!demo && (
                <a className="btn small" href={`/tasks/${task.id}`} onClick={onInternalClick}>
                  상세 페이지
                </a>
              )}
            </>
          )
        )}
      </aside>
    </>
  );
}
