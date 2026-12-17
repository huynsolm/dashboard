import { test, expect, describe } from 'vitest';
import { readdirSync, readFileSync, writeFileSync, existsSync, utimesSync, mkdirSync, unlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { agent, CONFIG, tempDir } from './helpers.js';
import { normalizeRemote as serverNormalize } from '../../src/projects/remote.js';

const { flush, enqueue, normalizeRemote, acquireLock, releaseLock, status } = agent;
const BASE = Date.parse('2026-12-17T03:00:00.000Z');

let counter = 0;
function put(dir: string, over: Record<string, unknown> = {}) {
  counter++;
  const id = `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
  return enqueue(dir, {
    eventId: id,
    tool: 'claude-code',
    event: 'Stop',
    sessionId: 's1',
    at: new Date(BASE + counter).toISOString(),
    seq: String(counter).padStart(20, '0'),
    target: { server: CONFIG.server, deviceId: CONFIG.deviceId },
    cwd: 'C:/w',
    ...over,
  });
}
const queued = (dir: string) => (existsSync(join(dir, 'queue')) ? readdirSync(join(dir, 'queue')).filter((f) => f.endsWith('.json')).sort() : []);
const readQ = (dir: string, f: string) => JSON.parse(readFileSync(join(dir, 'queue', f), 'utf8'));

type Req = { url: string; headers: Record<string, string>; body: any };
function deps(opts: { codes?: (number | 'throw')[]; onFetch?: (n: number) => void; git?: (cwd: string, args: string[]) => string | null; clock?: { t: number }; pidAlive?: boolean; owner?: string; hooks?: any; fs?: any; alive?: (pid: number) => boolean } = {}) {
  const reqs: Req[] = [];
  const clock = opts.clock ?? { t: BASE };
  const followUps: number[] = [];
  const gitCalls: string[][] = [];
  const d = {
    fetch: async (url: string, init: any) => {
      reqs.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      opts.onFetch?.(reqs.length);
      const code = opts.codes ? (opts.codes[reqs.length - 1] ?? opts.codes[opts.codes.length - 1]) : 202;
      if (code === 'throw') throw new Error('network down');
      return { status: code };
    },
    git: (cwd: string, args: string[]) => {
      gitCalls.push([cwd, ...args]);
      return opts.git ? opts.git(cwd, args) : null;
    },
    now: () => clock.t,
    pidAlive: (pid: number) => (opts.alive ? opts.alive(pid) : (opts.pidAlive ?? false)),
    ownerId: () => opts.owner ?? 'me',
    spawnFollowUp: () => followUps.push(1),
    hooks: opts.hooks ?? {},
    ...(opts.fs ? { fs: opts.fs } : {}),
  };
  return { d, reqs, followUps, gitCalls, clock };
}
function writeLock(dir: string, content: string, ageMs: number) {
  const p = join(dir, 'flush.lock');
  writeFileSync(p, content);
  const sec = (BASE - ageMs) / 1000;
  utimesSync(p, sec, sec);
}

describe('what is sent', () => {
  test('sends in name order with the device token and deletes on 202', async () => {
    const dir = tempDir();
    put(dir);
    put(dir, { event: 'SessionEnd' });
    const { d, reqs } = deps();
    expect(await flush(dir, CONFIG, d)).toEqual({ sent: 2, dropped: 0, orphaned: 0, stoppedBy: null });
    expect(queued(dir)).toEqual([]);
    expect(reqs.map((r) => r.body.event)).toEqual(['Stop', 'SessionEnd']);
    expect(reqs[0].url).toBe(`${CONFIG.server}/api/events`);
    expect(reqs[0].headers).toMatchObject({ authorization: `Bearer ${CONFIG.token}`, 'content-type': 'application/json' });
    for (const r of reqs) {
      for (const k of Object.keys(r.body)) expect(['eventId', 'tool', 'event', 'sessionId', 'at', 'remote', 'branch', 'terminationReason']).toContain(k);
    }
  });
});

describe('git info', () => {
  test('fills 20 at a time right before sending', async () => {
    const dir = tempDir();
    for (let i = 0; i < 25; i++) put(dir, { cwd: `C:/w${i}` });
    let snapshot: any[] = [];
    const { d } = deps({
      onFetch: (n) => {
        if (n === 1) snapshot = queued(dir).map((f) => readQ(dir, f));
      },
    });
    await flush(dir, CONFIG, d);
    expect(snapshot).toHaveLength(25);
    for (const it of snapshot.slice(0, 20)) {
      expect(it.gitDone).toBe(true);
      expect(it).not.toHaveProperty('cwd');
    }
    for (const it of snapshot.slice(20)) expect(it.cwd).toBeDefined();
  });

  test('the same folder runs git only twice', async () => {
    const dir = tempDir();
    for (let i = 0; i < 25; i++) put(dir);
    const { d, gitCalls } = deps({ git: () => 'x' });
    await flush(dir, CONFIG, d);
    expect(gitCalls).toHaveLength(2);
  });

  test('filled values are kept for retries', async () => {
    const dir = tempDir();
    put(dir);
    const gitA = (_: string, a: string[]) => (a[0] === 'remote' ? 'https://github.com/a/b.git' : 'feat/x');
    expect((await flush(dir, CONFIG, deps({ codes: [429], git: gitA }).d)).stoppedBy).toBe('retry');
    const second = deps({ git: () => 'other' });
    await flush(dir, CONFIG, second.d);
    expect(second.reqs[0].body).toMatchObject({ remote: 'github.com/a/b', branch: 'feat/x' });
    expect(second.gitCalls).toHaveLength(0);
  });

  test('detached HEAD and failing git omit the fields but still send', async () => {
    const dir = tempDir();
    put(dir, { cwd: 'C:/detached' });
    put(dir, { cwd: 'C:/broken' });
    put(dir, { cwd: 'C:/none' });
    const { d, reqs } = deps({
      git: (cwd, a) => {
        if (cwd === 'C:/broken') throw new Error('timeout');
        if (cwd === 'C:/none') return null;
        return a[0] === 'remote' ? 'git@github.com:a/b.git' : 'HEAD';
      },
    });
    expect((await flush(dir, CONFIG, d)).sent).toBe(3);
    expect(reqs[0].body).toMatchObject({ remote: 'github.com/a/b' });
    expect(reqs[0].body).not.toHaveProperty('branch');
    for (const r of reqs.slice(1)) {
      expect(r.body).not.toHaveProperty('remote');
      expect(r.body).not.toHaveProperty('branch');
    }
  });
});

test('원격 주소는 정규화한 값만 보낸다', () => {
  const cases: [string, string | null][] = [
    ['https://u:t@github.com/A/b.git', 'github.com/a/b'],
    ['https://git.example.com/a/b.git?token=x#f', 'git.example.com/a/b'],
    ['ssh://user@internal.example.com/team/repo', 'internal.example.com/team/repo'],
    ['git@github.com:a/b.git', 'github.com/a/b'],
    ['file:///C:/Users/n/p', null],
    ['C:\\company\\repo', null],
    ['\\\\fileserver\\team\\repo', null],
    ['/home/u/repo.git', null],
  ];
  for (const [input, want] of cases) {
    expect(normalizeRemote(input)).toBe(want);
    expect(normalizeRemote(input)).toBe(serverNormalize(input));
  }
});

describe('response codes', () => {
  test('400 drops that file and continues', async () => {
    const dir = tempDir();
    put(dir);
    put(dir);
    expect(await flush(dir, CONFIG, deps({ codes: [400, 202] }).d)).toEqual({ sent: 1, dropped: 1, orphaned: 0, stoppedBy: null });
    expect(queued(dir)).toEqual([]);
  });

  test('401이면 멈추고 남기며 로그에 토큰 문제를 적는다', async () => {
    const dir = tempDir();
    put(dir);
    put(dir);
    const r = await flush(dir, CONFIG, deps({ codes: [401] }).d);
    expect(r.stoppedBy).toBe(401);
    expect(queued(dir)).toHaveLength(2);
    expect(readFileSync(join(dir, 'agent.log'), 'utf8')).toMatch(/토큰/);
  });

  for (const code of [429, 503, 'throw'] as const) {
    test(`${code} stops and resends the same id later`, async () => {
      const dir = tempDir();
      put(dir);
      put(dir);
      const first = deps({ codes: [code] });
      expect((await flush(dir, CONFIG, first.d)).stoppedBy).toBe('retry');
      expect(queued(dir)).toHaveLength(2);
      const second = deps();
      await flush(dir, CONFIG, second.d);
      expect(second.reqs[0].body.eventId).toBe(first.reqs[0].body.eventId);
      expect(first.followUps).toHaveLength(0);
    });
  }
});

describe('queue management', () => {
  test('keeps at most 500 and runs no git on dropped files', async () => {
    const dir = tempDir();
    put(dir, { cwd: 'C:/oldest' });
    for (let i = 0; i < 500; i++) put(dir, { cwd: 'C:/w' });
    const { d, gitCalls } = deps();
    const r = await flush(dir, CONFIG, d);
    expect(r).toMatchObject({ sent: 500, dropped: 1 });
    expect(gitCalls.some((c) => c[0] === 'C:/oldest')).toBe(false);
    expect(readFileSync(join(dir, 'agent.log'), 'utf8')).toMatch(/1건/);
  });

  test('events for another device or server are moved aside', async () => {
    const dir = tempDir();
    put(dir, { target: { server: CONFIG.server, deviceId: 99 } });
    put(dir);
    const { d, reqs } = deps();
    expect(await flush(dir, CONFIG, d)).toMatchObject({ sent: 1, orphaned: 1 });
    expect(reqs).toHaveLength(1);
    expect(readdirSync(join(dir, 'queue-orphaned'))).toHaveLength(1);
  });

  test('전송 중에 들어온 Stop도 다음 hook 없이 보낸다', async () => {
    const dir = tempDir();
    put(dir, { event: 'UserPromptSubmit' });
    const { d, reqs, followUps } = deps({ onFetch: (n) => n === 1 && put(dir, { event: 'Stop' }) });
    await flush(dir, CONFIG, d);
    expect(reqs.map((r) => r.body.event)).toEqual(['UserPromptSubmit', 'Stop']);
    expect(queued(dir)).toEqual([]);
    expect(followUps).toHaveLength(0);
  });

  test('stops after an error without looping', async () => {
    const dir = tempDir();
    put(dir);
    const { d, reqs, followUps } = deps({ codes: [503] });
    await flush(dir, CONFIG, d);
    expect(reqs).toHaveLength(1);
    expect(followUps).toHaveLength(0);
  });

  test('after 10 rounds the rest goes to one follow-up process', async () => {
    const dir = tempDir();
    put(dir);
    const { d, reqs, followUps } = deps({ onFetch: () => put(dir) });
    const r = await flush(dir, CONFIG, d);
    expect(r.stoppedBy).toBeNull();
    expect(reqs).toHaveLength(10);
    expect(followUps).toHaveLength(1);
    expect(existsSync(join(dir, 'flush.lock'))).toBe(false);
  });

  test('a file arriving while the lock is released triggers a follow-up', async () => {
    const dir = tempDir();
    put(dir);
    const { d, followUps } = deps({ hooks: { afterRelease: () => put(dir) } });
    await flush(dir, CONFIG, d);
    expect(followUps).toHaveLength(1);
  });

  test('status counts queue and orphaned files', () => {
    const dir = tempDir();
    put(dir);
    put(dir);
    put(dir);
    mkdirSync(join(dir, 'queue-orphaned'));
    writeFileSync(join(dir, 'queue-orphaned', 'x.json'), '{}');
    expect(status(dir)).toEqual({ queued: 3, orphaned: 1 });
  });
});

describe('잠금', () => {
  test('a lock refreshed 10s ago blocks', async () => {
    const dir = tempDir();
    put(dir);
    writeLock(dir, JSON.stringify({ pid: 1, owner: 'other' }), 10_000);
    const { d, reqs } = deps();
    expect((await flush(dir, CONFIG, d)).stoppedBy).toBe('locked');
    expect(reqs).toHaveLength(0);
  });

  test('long sends keep refreshing the lock', async () => {
    const dir = tempDir();
    put(dir);
    put(dir);
    put(dir);
    const clock = { t: BASE };
    const blocked: (string | null)[] = [];
    const { d } = deps({
      clock,
      onFetch: () => {
        clock.t += 30_000;
        blocked.push(acquireLock(dir, deps({ clock, owner: 'other' }).d));
      },
    });
    await flush(dir, CONFIG, d);
    expect(blocked).toEqual([null, null, null]);
  });

  test('a dead lock older than 60s is reclaimed, a live one is not', async () => {
    const dir = tempDir();
    put(dir);
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'other' }), 61_000);
    expect((await flush(dir, CONFIG, deps({ pidAlive: true }).d)).stoppedBy).toBe('locked');
    expect((await flush(dir, CONFIG, deps({ pidAlive: false }).d)).sent).toBe(1);
  });

  for (const [name, content] of [
    ['empty', ''],
    ['truncated', '{"pid":12'],
  ] as const) {
    test(`${name} lock: fresh is left alone, old is reclaimed`, async () => {
      const dir = tempDir();
      put(dir);
      writeLock(dir, content, 10_000);
      expect((await flush(dir, CONFIG, deps().d)).stoppedBy).toBe('locked');
      writeLock(dir, content, 61_000);
      expect((await flush(dir, CONFIG, deps().d)).sent).toBe(1);
    });
  }

  test('two reclaimers end with one owner', () => {
    const dir = tempDir();
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 61_000);
    let second: string | null = 'unset';
    const first = acquireLock(
      dir,
      deps({
        owner: 'A',
        hooks: { afterReclaimRename: () => (second = acquireLock(dir, deps({ owner: 'B' }).d)) },
      }).d,
    );
    expect([first, second].filter(Boolean)).toHaveLength(1);
    const holder = JSON.parse(readFileSync(join(dir, 'flush.lock'), 'utf8')).owner;
    expect(holder).toBe(first ?? second);
    expect(readdirSync(dir).filter((f) => f.includes('stale') || f.endsWith('.tmp'))).toEqual([]);
  });

  test('losing the lock stops sending and leaves the other lock', async () => {
    const dir = tempDir();
    put(dir);
    put(dir);
    const { d, reqs } = deps({
      onFetch: (n) => n === 1 && writeFileSync(join(dir, 'flush.lock'), JSON.stringify({ pid: 1, owner: 'other' })),
    });
    expect((await flush(dir, CONFIG, d)).stoppedBy).toBe('lost');
    expect(reqs).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(dir, 'flush.lock'), 'utf8')).owner).toBe('other');
  });

  test('release only removes my own lock', () => {
    const dir = tempDir();
    const owner = acquireLock(dir, deps({ owner: 'mine' }).d);
    expect(owner).toBe('mine');
    releaseLock(dir, 'someone-else');
    expect(existsSync(join(dir, 'flush.lock'))).toBe(true);
    releaseLock(dir, 'mine');
    expect(existsSync(join(dir, 'flush.lock'))).toBe(false);
  });
});

const errno = (code: string) => Object.assign(new Error(code), { code });

describe('review fixes', () => {
  test('a reclaimer that lost the race leaves the new lock alone', () => {
    const dir = tempDir();
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 61_000);
    let b: string | null = 'unset';
    let c: string | null = 'unset';
    const a = acquireLock(
      dir,
      deps({
        owner: 'A',
        hooks: {
          // A가 오래된 잠금이라고 판단한 직후 B가 먼저 회수하고, A가 옮기는 틈에 C가 노린다
          beforeReclaim: () => b === 'unset' && (b = acquireLock(dir, deps({ owner: 'B' }).d)),
          afterReclaimRename: () => c === 'unset' && (c = acquireLock(dir, deps({ owner: 'C' }).d)),
        },
      }).d,
    );
    expect(b).toBe('B');
    expect(a).toBeNull();
    expect(c).toBe('unset');
    expect(JSON.parse(readFileSync(join(dir, 'flush.lock'), 'utf8')).owner).toBe('B');
  });

  test('a busy lock file during reclaim is contention, not a crash', () => {
    const dir = tempDir();
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 61_000);
    const fsx = { renameSync: () => { throw errno('EPERM'); } };
    expect(acquireLock(dir, deps({ owner: 'A', fs: fsx }).d)).toBeNull();
  });

  test('a sent file that cannot be deleted stops the run without resending or a follow-up', async () => {
    const dir = tempDir();
    const f = put(dir);
    const fsx = { unlinkSync: (p: string) => { if (p.includes(join('queue', ''))) throw errno('EBUSY'); } };
    const { d, reqs, followUps } = deps({ fs: fsx });
    const r = await flush(dir, CONFIG, d);
    expect(r).toMatchObject({ sent: 1, stoppedBy: 'retry' });
    expect(reqs).toHaveLength(1);
    expect(followUps).toEqual([]);
    expect(queued(dir)).toEqual([basename(f)]);
  });

  test('a queue file that cannot be read now is kept, not dropped', async () => {
    const dir = tempDir();
    const f = put(dir);
    const fsx = { readFileSync: (p: string, enc: any) => { if (String(p).includes(join('queue', ''))) throw errno('EBUSY'); return readFileSync(p, enc); } };
    const { d, reqs } = deps({ fs: fsx });
    const r = await flush(dir, CONFIG, d);
    expect(r).toMatchObject({ dropped: 0, stoppedBy: 'retry' });
    expect(reqs).toHaveLength(0);
    expect(queued(dir)).toEqual([basename(f)]);
  });

  test('broken JSON in the queue is still dropped', async () => {
    const dir = tempDir();
    mkdirSync(join(dir, 'queue'), { recursive: true });
    writeFileSync(join(dir, 'queue', '0000000000001-00000000000000000001-x.json'), '{"eventId":');
    const r = await flush(dir, CONFIG, deps().d);
    expect(r.dropped).toBe(1);
    expect(queued(dir)).toEqual([]);
  });

  test('a branch switch between rounds reaches the next event', async () => {
    const dir = tempDir();
    put(dir);
    let branch = 'feat/a';
    const { d, reqs } = deps({
      git: (_cwd, args) => (args[0] === 'rev-parse' ? branch : null),
      onFetch: (n) => {
        if (n !== 1) return;
        branch = 'feat/b';
        put(dir);
      },
    });
    await flush(dir, CONFIG, d);
    expect(reqs.map((r) => r.body.branch)).toEqual(['feat/a', 'feat/b']);
  });

  test('a relative path that looks like a host is not sent as a remote', async () => {
    const dir = tempDir();
    put(dir);
    const { d, reqs } = deps({ git: (_cwd, args) => (args[0] === 'remote' ? 'folder.local/team/repository' : 'main') });
    await flush(dir, CONFIG, d);
    expect(reqs[0].body).not.toHaveProperty('remote');
    const ok = deps({ git: (_cwd, args) => (args[0] === 'remote' ? 'git@github.com:a/b.git' : 'main') });
    put(dir);
    await flush(dir, CONFIG, ok.d);
    expect(ok.reqs[0].body.remote).toBe('github.com/a/b');
  });
});

describe('review fixes 2', () => {
  const guardPath = (dir: string) => join(dir, 'flush.lock.reclaim');
  const writeGuard = (dir: string, content: string, ageMs: number) => {
    writeFileSync(guardPath(dir), content);
    const sec = (BASE - ageMs) / 1000;
    utimesSync(guardPath(dir), sec, sec);
  };

  test('an abandoned reclaim guard and lock left by a crash do not hold back the last Stop', async () => {
    const dir = tempDir();
    put(dir);
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 61_000);
    writeGuard(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 11_000);
    const { d, reqs } = deps({ pidAlive: false });
    expect((await flush(dir, CONFIG, d)).sent).toBe(1);
    expect(reqs).toHaveLength(1);
    expect(existsSync(guardPath(dir))).toBe(false);
  });

  test('an old reclaim guard whose owner is alive is left alone', async () => {
    const dir = tempDir();
    put(dir);
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 61_000);
    writeGuard(dir, JSON.stringify({ pid: 999, owner: 'busy' }), 11_000);
    const { d } = deps({ alive: (pid) => pid === 999 });
    expect((await flush(dir, CONFIG, d)).stoppedBy).toBe('locked');
    expect(JSON.parse(readFileSync(guardPath(dir), 'utf8')).owner).toBe('busy');
  });

  test('a reclaimer never removes a guard that is not its own', () => {
    const dir = tempDir();
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 61_000);
    const owner = acquireLock(
      dir,
      deps({
        owner: 'A',
        // A가 배타 잠금을 쥔 사이 누군가 그 파일을 바꿔 놓았다
        hooks: { afterReclaimRename: () => writeFileSync(guardPath(dir), JSON.stringify({ pid: 1, owner: 'other' })) },
      }).d,
    );
    expect(owner).toBe('A');
    expect(JSON.parse(readFileSync(guardPath(dir), 'utf8')).owner).toBe('other');
  });

  test('an event for another device that cannot be moved stops the run without a follow-up', async () => {
    const dir = tempDir();
    const f = put(dir, { target: { server: CONFIG.server, deviceId: 99 } });
    const fsx = { renameSync: (from: string, to: string) => { if (to.includes('queue-orphaned')) throw errno('EBUSY'); } };
    const { d, followUps } = deps({ fs: fsx });
    const r = await flush(dir, CONFIG, d);
    expect(r).toMatchObject({ orphaned: 0, stoppedBy: 'retry' });
    expect(followUps).toEqual([]);
    expect(queued(dir)).toEqual([basename(f)]);
  });

  test('over-limit files that cannot be deleted stop the run', async () => {
    const dir = tempDir();
    for (let i = 0; i < 502; i++) put(dir);
    const fsx = { unlinkSync: () => { throw errno('EPERM'); } };
    const { d, reqs, followUps } = deps({ fs: fsx });
    const r = await flush(dir, CONFIG, d);
    expect(r.stoppedBy).toBe('retry');
    expect(reqs).toHaveLength(0);
    expect(followUps).toEqual([]);
  });
});

describe('review fixes 3', () => {
  const guardPath = (dir: string) => join(dir, 'flush.lock.reclaim');

  test('clearing a dead guard never removes a guard another process just took', () => {
    const dir = tempDir();
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 61_000);
    writeFileSync(guardPath(dir), JSON.stringify({ pid: 12345, owner: 'dead' }));
    const sec = (BASE - 11_000) / 1000;
    utimesSync(guardPath(dir), sec, sec);
    let c: string | null = 'unset';
    const a = acquireLock(
      dir,
      deps({
        owner: 'A',
        hooks: {
          // A가 죽은 배타 잠금을 읽은 직후: B가 먼저 치우고 자기 것을 걸었다. 그 뒤 C도 시도한다.
          afterGuardSeen: () => {
            if (c !== 'unset') return;
            writeFileSync(guardPath(dir), JSON.stringify({ pid: 2, owner: 'B' }));
            c = acquireLock(dir, deps({ owner: 'C', alive: (pid) => pid === 2 }).d);
          },
        },
      }).d,
    );
    expect(a).toBeNull();
    expect(c).toBeNull();
    expect(JSON.parse(readFileSync(guardPath(dir), 'utf8')).owner).toBe('B');
  });

  test('two processes clearing the same dead guard: only one may remove it', () => {
    const dir = tempDir();
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 61_000);
    writeFileSync(guardPath(dir), JSON.stringify({ pid: 12345, owner: 'dead' }));
    const sec = (BASE - 11_000) / 1000;
    utimesSync(guardPath(dir), sec, sec);
    let b: string | null = 'unset';
    const a = acquireLock(dir, deps({ owner: 'A', hooks: { afterGuardSeen: () => b === 'unset' && (b = acquireLock(dir, deps({ owner: 'B' }).d)) } }).d);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(dir, 'flush.lock'), 'utf8')).owner).toBe(a ?? b);
  });
});

describe('review fixes 4', () => {
  const guardPath = (dir: string) => join(dir, 'flush.lock.reclaim');
  function deadBoth(dir: string) {
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 61_000);
    writeFileSync(guardPath(dir), JSON.stringify({ pid: 12345, owner: 'dead' }));
    const sec = (BASE - 11_000) / 1000;
    utimesSync(guardPath(dir), sec, sec);
  }
  const leftovers = (dir: string) => readdirSync(dir).filter((f) => f.includes('.clear-'));

  test('a busy guard right after taking the marker clears my marker and the next run sends', async () => {
    const dir = tempDir();
    put(dir);
    deadBoth(dir);
    let once = true;
    const fsx = {
      unlinkSync: (p: string) => {
        if (once && p === guardPath(dir)) {
          once = false;
          throw errno('EBUSY');
        }
        return unlinkSync(p);
      },
    };
    expect((await flush(dir, CONFIG, deps({ fs: fsx }).d)).stoppedBy).toBe('locked');
    expect(leftovers(dir)).toEqual([]);
    const { d, reqs } = deps();
    expect((await flush(dir, CONFIG, d)).sent).toBe(1);
    expect(reqs).toHaveLength(1);
  });

  test('a process that died holding the marker is taken over once the marker is old', async () => {
    const dir = tempDir();
    put(dir);
    deadBoth(dir);
    const crash = () => {
      throw new Error('killed');
    };
    await expect(flush(dir, CONFIG, deps({ hooks: { afterMarker: crash } }).d)).rejects.toThrow('killed');
    expect(leftovers(dir)).toHaveLength(1);
    utimesSync(join(dir, leftovers(dir)[0]), BASE / 1000, BASE / 1000); // 테스트 시계 기준으로 표식을 만든 시각
    // 표식이 아직 새것이면 물러난다
    expect((await flush(dir, CONFIG, deps({ alive: () => false }).d)).stoppedBy).toBe('locked');
    // 10초가 지나고 표식 주인이 죽었으면 다음 단계 표식으로 넘겨받아 보낸다
    const clock = { t: BASE + 11_000 };
    const later = deps({ clock, alive: () => false });
    expect((await flush(dir, CONFIG, later.d)).sent).toBe(1);
    expect(later.reqs).toHaveLength(1);
  });

  test('a marker held by a live process is not taken over', async () => {
    const dir = tempDir();
    put(dir);
    deadBoth(dir);
    const crash = () => {
      throw new Error('stalled');
    };
    await expect(flush(dir, CONFIG, deps({ hooks: { afterMarker: crash } }).d)).rejects.toThrow('stalled');
    utimesSync(join(dir, leftovers(dir)[0]), BASE / 1000, BASE / 1000);
    const clock = { t: BASE + 11_000 };
    // 표식 주인(이 테스트 프로세스)이 살아 있으면 넘겨받지 않는다
    expect((await flush(dir, CONFIG, deps({ clock, alive: (pid) => pid === process.pid }).d)).stoppedBy).toBe('locked');
  });
});

describe('review fixes 5', () => {
  const guardPath = (dir: string) => join(dir, 'flush.lock.reclaim');
  function deadBoth(dir: string) {
    writeLock(dir, JSON.stringify({ pid: 12345, owner: 'dead' }), 61_000);
    writeFileSync(guardPath(dir), JSON.stringify({ pid: 12345, owner: 'dead' }));
    const sec = (BASE - 11_000) / 1000;
    utimesSync(guardPath(dir), sec, sec);
  }
  const markers = (dir: string) => readdirSync(dir).filter((f) => f.includes('.clear-'));
  async function leaveMarker(dir: string) {
    const stop = () => {
      throw new Error('paused');
    };
    await expect(flush(dir, CONFIG, deps({ hooks: { afterMarker: stop } }).d)).rejects.toThrow('paused');
    const m = join(dir, markers(dir)[0]);
    utimesSync(m, BASE / 1000, BASE / 1000);
    return m;
  }

  test('a live owner keeps its marker however old it is', async () => {
    const dir = tempDir();
    put(dir);
    deadBoth(dir);
    await leaveMarker(dir);
    const clock = { t: BASE + 601_000 };
    const r = await flush(dir, CONFIG, deps({ clock, alive: (pid) => pid === process.pid }).d);
    expect(r.stoppedBy).toBe('locked');
    expect(markers(dir)).toHaveLength(1);
  });

  test('an unreadable marker is taken over only after 10 minutes', async () => {
    const dir = tempDir();
    put(dir);
    deadBoth(dir);
    const m = await leaveMarker(dir);
    writeFileSync(m, '');
    utimesSync(m, BASE / 1000, BASE / 1000);
    expect((await flush(dir, CONFIG, deps({ clock: { t: BASE + 11_000 } }).d)).stoppedBy).toBe('locked');
    expect((await flush(dir, CONFIG, deps({ clock: { t: BASE + 601_000 } }).d)).sent).toBe(1);
  });
});
