import type { Database } from 'better-sqlite3';
import type { Device } from '../devices/repo.js';
import { touchDevice } from '../devices/repo.js';
import { normalizeRemote } from '../projects/remote.js';
import { findProjectByRemote } from '../projects/repo.js';
import { resumeCommandFor } from '../tasks/resume.js';
import { mapEvent, type EventKind } from './mapping.js';
import type { EventInput } from './schema.js';

export type IngestResult = { duplicate: boolean; sessionId: number | null; taskId: number | null };
export type IngestHooks = { afterIngest?(r: IngestResult): void };

const DEFAULT_BRANCHES = new Set(['main', 'master']);
const isFeatureBranch = (b: string | null | undefined): b is string => !!b && !DEFAULT_BRANCHES.has(b);

type SessionRow = {
  id: number;
  remote: string | null;
  branch: string | null;
  force_new_task: number;
  last_event_at: string;
};
type TaskRow = { id: number; remote: string | null; branch: string | null; title: string | null; project_id: number | null; status: string };

export function cleanTitle(raw: string | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const t = [...first.trim()].slice(0, 80).join('');
  return t || null;
}

export function ingestEvent(db: Database, device: Device, input: EventInput, now: Date, hooks: IngestHooks = {}): IngestResult {
  const result = db.transaction((): IngestResult => {
    const nowIso = now.toISOString();
    // 1. 중복
    if (db.prepare('select 1 from agent_events where event_uid = ?').get(input.eventId)) {
      touchDevice(db, device.id, now);
      return { duplicate: true, sessionId: null, taskId: null };
    }
    // 2. 시각 (없거나 미래면 now)
    const parsed = input.at ? new Date(input.at) : now;
    const at = parsed.getTime() > now.getTime() ? nowIso : parsed.toISOString();
    const kind: EventKind = mapEvent(input.tool, input.event, input);
    const remote = input.remote ? normalizeRemote(input.remote) : null;
    const branch = input.branch?.trim() || null;

    // 3. 세션 찾기/만들기
    let session = db.prepare('select id, remote, branch, force_new_task, last_event_at from agent_sessions where tool = ? and external_id = ?').get(input.tool, input.sessionId) as
      | SessionRow
      | undefined;
    let outOfOrder = false;
    if (!session) {
      const info = db
        .prepare('insert into agent_sessions(tool, external_id, device_id, remote, branch, resume_command, started_at, last_event_at) values(?, ?, ?, ?, ?, ?, ?, ?)')
        .run(input.tool, input.sessionId, device.id, remote, branch, resumeCommandFor(input.tool, input.sessionId), at, at);
      session = { id: Number(info.lastInsertRowid), remote, branch, force_new_task: 0, last_event_at: at };
    } else if (at < session.last_event_at) {
      outOfOrder = true;
    } else {
      // 다른 저장소로 옮기면 이전 저장소의 브랜치는 버린다(새 브랜치를 모르면 null)
      const repoChanged = !!remote && !!session.remote && remote !== session.remote;
      const nextBranch = branch ?? (repoChanged ? null : session.branch);
      // 세션의 기기는 가장 최근에 이벤트를 보낸 기기(같은 세션을 다른 PC에서 이어 씀)
      db.prepare('update agent_sessions set remote = coalesce(?, remote), branch = ?, last_event_at = ?, device_id = ? where id = ?').run(remote, nextBranch, at, device.id, session.id);
      session = { ...session, remote: remote ?? session.remote, branch: nextBranch, last_event_at: at };
    }

    const latestTask = () =>
      db.prepare('select id, remote, branch, title, project_id, status from tasks where session_id = ? order by id desc limit 1').get(session!.id) as TaskRow | undefined;
    // 현재 업무 = 세션의 가장 최근 업무(완료 전일 때만). 그보다 오래된 미완료 업무는 되살리지 않는다.
    const currentTask = () => {
      const t = latestTask();
      return t && t.status !== 'done' ? t : undefined;
    };

    let taskId: number | null = null;

    // 4. 늦게 도착한 이벤트는 기록만
    if (outOfOrder) {
      taskId = latestTask()?.id ?? null;
    } else {
      // 5. 종류별 처리
      const setStatus = (id: number, status: string) => db.prepare('update tasks set status = ?, last_event_at = ? where id = ?').run(status, at, id);
      const evBranch = branch ?? session.branch;
      const evRemote = remote ?? session.remote;
      // 끝난 세션에 SessionStart 없이 작업이 이어지면 세션을 다시 연다
      const reopen = () => db.prepare("update agent_sessions set state = 'open', ended_at = null where id = ? and state = 'ended'").run(session!.id);
      // 기본 브랜치(또는 모름)에서 시작한 업무가 턴 도중 기능 브랜치로 옮겨 가면 업무 브랜치를 올려 준다
      const promote = (task: TaskRow) => {
        if (!isFeatureBranch(evBranch) || isFeatureBranch(task.branch)) return;
        if (task.remote && evRemote && task.remote !== evRemote) return;
        const projectId = task.project_id ?? (evRemote ? findProjectByRemote(db, evRemote) : null);
        db.prepare('update tasks set branch = ?, remote = coalesce(remote, ?), project_id = ? where id = ?').run(evBranch, evRemote, projectId, task.id);
      };
      switch (kind) {
        case 'session_start':
          db.prepare("update agent_sessions set state = 'open', ended_at = null where id = ?").run(session.id);
          break;
        case 'work_start': {
          reopen();
          let task = currentTask();
          const split =
            !task ||
            session.force_new_task === 1 ||
            (isFeatureBranch(evBranch) && isFeatureBranch(task.branch) && evBranch !== task.branch) ||
            (!!evRemote && !!task.remote && evRemote !== task.remote); // 다른 저장소로 옮김
          if (split) {
            const source = (db.prepare('select kind from tools where slug = ?').get(input.tool) as { kind: string }).kind === 'server' ? 'server' : 'hook';
            const projectId = session.remote ? findProjectByRemote(db, session.remote) : null;
            const info = db
              .prepare("insert into tasks(session_id, tool, project_id, remote, branch, status, source, started_at, last_event_at) values(?, ?, ?, ?, ?, 'running', ?, ?, ?)")
              .run(session.id, input.tool, projectId, session.remote, evBranch, source, at, at);
            db.prepare('update agent_sessions set force_new_task = 0 where id = ?').run(session.id);
            task = { id: Number(info.lastInsertRowid), remote: session.remote, branch: evBranch, title: null, project_id: projectId, status: 'running' };
          } else {
            // 기본 브랜치에서 시작한 업무가 기능 브랜치로 옮겨 가면 같은 업무로 보고 브랜치만 갱신
            const newBranch = isFeatureBranch(evBranch) && !isFeatureBranch(task!.branch) ? evBranch : task!.branch;
            let projectId = task!.project_id;
            if (projectId === null && session.remote) projectId = findProjectByRemote(db, session.remote);
            db.prepare("update tasks set status = 'running', archived = 0, branch = ?, remote = coalesce(remote, ?), project_id = ?, last_event_at = ? where id = ?").run(
              newBranch,
              session.remote,
              projectId,
              at,
              task!.id,
            );
            task = { ...task!, branch: newBranch, project_id: projectId };
          }
          taskId = task.id;
          // 6. 제목: 기기와 프로젝트가 모두 허용할 때만, 이미 있으면 유지
          const title = cleanTitle(input.title);
          if (title && !task.title && device.allowPromptTitle && task.project_id !== null) {
            const p = db.prepare('select allow_prompt_title from projects where id = ?').get(task.project_id) as { allow_prompt_title: number } | undefined;
            if (p?.allow_prompt_title) db.prepare('update tasks set title = ? where id = ?').run(title, task.id);
          }
          break;
        }
        case 'waiting':
        case 'approval':
        case 'error':
        case 'canceled': {
          if (kind === 'waiting' || kind === 'approval') reopen();
          const task = currentTask();
          if (task) {
            promote(task);
            setStatus(task.id, kind);
            taskId = task.id;
          }
          break;
        }
        case 'work_done': {
          const task = currentTask();
          if (task) {
            promote(task);
            db.prepare("update tasks set status = 'done', completed_at = ?, completed_by = 'agent', last_event_at = ? where id = ?").run(at, at, task.id);
            taskId = task.id;
          }
          break;
        }
        case 'session_end':
          db.prepare("update agent_sessions set state = 'ended', ended_at = ? where id = ?").run(at, session.id);
          taskId = currentTask()?.id ?? null;
          break;
        case 'other': {
          taskId = currentTask()?.id ?? null;
          break;
        }
      }
    }

    // 7. 이벤트 기록, 기기 갱신
    db.prepare('insert into agent_events(event_uid, session_id, task_id, event, kind, at, received_at, device_id) values(?, ?, ?, ?, ?, ?, ?, ?)').run(
      input.eventId,
      session.id,
      taskId,
      input.event,
      kind,
      at,
      nowIso,
      device.id,
    );
    touchDevice(db, device.id, now);
    return { duplicate: false, sessionId: session.id, taskId };
  })();
  hooks.afterIngest?.(result);
  return result;
}
