import { readFile, statfs } from 'node:fs/promises';

export type SystemStatus = { uptimeSec: number; diskUsedPct: number | null; memUsedPct: number | null; appMemMb: number };

// 서버 상태 한 줄. 컨테이너에서 읽을 수 있는 값만, 못 읽으면 null.
export async function systemStatus(o: { dataDir: string; meminfoPath: string }): Promise<SystemStatus> {
  let diskUsedPct: number | null = null;
  try {
    const s = await statfs(o.dataDir);
    diskUsedPct = s.blocks > 0 ? Math.round(((s.blocks - s.bavail) / s.blocks) * 100) : null;
  } catch {
    diskUsedPct = null;
  }
  let memUsedPct: number | null = null;
  try {
    const text = await readFile(o.meminfoPath, 'utf8');
    const kb = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(text)?.[1]);
    const total = kb('MemTotal');
    const avail = kb('MemAvailable');
    if (total > 0 && Number.isFinite(avail)) memUsedPct = Math.round(((total - avail) / total) * 100);
  } catch {
    memUsedPct = null;
  }
  return { uptimeSec: Math.round(process.uptime()), diskUsedPct, memUsedPct, appMemMb: Math.round(process.memoryUsage().rss / 1048576) };
}
