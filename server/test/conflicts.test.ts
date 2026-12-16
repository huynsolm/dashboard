import { test, expect } from 'vitest';
import { conflictingTaskIds, takeNewConflicts } from '../src/tasks/conflicts.js';
import { memDb, mkTask } from './helpers.js';

const NOW = new Date('2026-12-16T01:00:00Z');

test('conflict is computed on read and clears when one side goes stale or done', () => {
  const db = memDb();
  const a = mkTask(db, { tool: 'claude-code', remote: 'github.com/a/b', branch: 'feat', lastEventAt: '2026-12-16T00:50:00Z' }).taskId;
  const b = mkTask(db, { tool: 'codex', remote: 'github.com/a/b', branch: 'feat', status: 'waiting', lastEventAt: '2026-12-16T00:55:00Z' }).taskId;
  mkTask(db, { remote: 'github.com/a/b', branch: 'other' });
  mkTask(db, { remote: null, branch: 'feat' });
  expect([...conflictingTaskIds(db, NOW, 3)].sort()).toEqual([a, b]);
  db.prepare("update tasks set status = 'done' where id = ?").run(b);
  expect(conflictingTaskIds(db, NOW, 3).size).toBe(0);
  db.prepare("update tasks set status = 'waiting' where id = ?").run(b);
  expect(conflictingTaskIds(db, new Date('2026-12-16T03:52:00Z'), 3).size).toBe(0); // a는 3시간 넘어 stale
});

test('two tasks in the same session are not a conflict', () => {
  const db = memDb();
  const { sessionId } = mkTask(db, { remote: 'github.com/a/b', branch: 'feat' });
  mkTask(db, { session: sessionId, remote: 'github.com/a/b', branch: 'feat' });
  expect(conflictingTaskIds(db, NOW, 3).size).toBe(0);
});

test('takeNewConflicts reports once and resets when cleared', () => {
  const db = memDb();
  const a = mkTask(db, { remote: 'github.com/a/b', branch: 'feat' }).taskId;
  const b = mkTask(db, { tool: 'codex', remote: 'github.com/a/b', branch: 'feat' }).taskId;
  expect(takeNewConflicts(db, NOW, 3).sort()).toEqual([a, b]);
  expect(takeNewConflicts(db, NOW, 3)).toEqual([]);
  db.prepare("update tasks set status = 'done' where id = ?").run(b);
  expect(takeNewConflicts(db, NOW, 3)).toEqual([]);
  expect(db.prepare('select conflict_notified_at c from tasks where id = ?').get(a)).toEqual({ c: null });
  db.prepare("update tasks set status = 'running' where id = ?").run(b);
  expect(takeNewConflicts(db, NOW, 3).sort()).toEqual([a, b]);
});

test('브랜치를 모르는 업무는 충돌로 세지 않는다', () => {
  const db = memDb();
  mkTask(db, { remote: 'github.com/a/b', branch: null });
  mkTask(db, { tool: 'codex', remote: 'github.com/a/b', branch: null });
  expect(conflictingTaskIds(db, NOW, 3).size).toBe(0);
});
