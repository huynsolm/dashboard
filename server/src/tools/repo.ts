import type { Database } from 'better-sqlite3';

export type Tool = {
  slug: string;
  name: string;
  kind: 'coding' | 'chat' | 'server' | 'api';
  autoCollect: boolean;
  role: string;
  launchUrl: string | null;
  billingUrl: string | null;
};

type Row = { slug: string; name: string; kind: Tool['kind']; auto_collect: number; role: string; launch_url: string | null; billing_url: string | null };

const toTool = (r: Row): Tool => ({
  slug: r.slug,
  name: r.name,
  kind: r.kind,
  autoCollect: !!r.auto_collect,
  role: r.role,
  launchUrl: r.launch_url,
  billingUrl: r.billing_url,
});

export function listTools(db: Database): Tool[] {
  return (db.prepare('select * from tools order by rowid').all() as Row[]).map(toTool);
}

export function getTool(db: Database, slug: string): Tool | null {
  const r = db.prepare('select * from tools where slug = ?').get(slug) as Row | undefined;
  return r ? toTool(r) : null;
}
