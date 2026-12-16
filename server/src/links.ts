import { z } from 'zod';

export const LINK_TYPES = ['prod', 'dev', 'repo', 'pr', 'file', 'doc', 'design', 'server', 'session', 'other'] as const;
export type LinkType = (typeof LINK_TYPES)[number];

export const HttpUrlSchema = z
  .string()
  .max(2000)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'http(s) 주소만 쓸 수 있습니다');

export const LinkInputSchema = z.object({
  type: z.enum(LINK_TYPES),
  label: z.string().trim().min(1).max(60),
  url: HttpUrlSchema,
});
export type LinkInput = z.infer<typeof LinkInputSchema>;

const has = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

// URL만 보고 유형과 이름을 짐작한다. 서버는 그 주소에 접속하지 않는다.
export function guessLink(raw: string): LinkInput | null {
  const url = raw.trim();
  if (!HttpUrlSchema.safeParse(url).success) return null;
  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const parts = u.pathname.split('/').filter(Boolean);
  const fallback = `${host}${u.pathname === '/' ? '' : u.pathname}`.slice(0, host.length + 30).slice(0, 60);
  const mk = (type: LinkType, label?: string): LinkInput => ({ type, label: (label ?? fallback).slice(0, 60), url });

  if (host === 'github.com' && parts.length >= 4 && parts[2] === 'pull' && /^\d+$/.test(parts[3])) return mk('pr', `PR #${parts[3]}`);
  if (host === 'github.com' && parts.length >= 2) return mk('repo', `${parts[0]}/${parts[1]}`);
  if (has(host, 'figma.com')) return mk('design', 'Figma');
  if (has(host, 'notion.so') || has(host, 'notion.site') || host === 'docs.google.com' || host === 'drive.google.com') return mk('doc');
  if (host === 'claude.ai' || host === 'chatgpt.com' || host === 'gemini.google.com') return mk('session');
  if (host.endsWith('.vercel.app') || host.endsWith('.netlify.app') || host === 'localhost' || host === '127.0.0.1') return mk('dev');
  if (host === 'hpanel.hostinger.com') return mk('server');
  return mk('other');
}

export function parseLinks(text: string): LinkInput[] {
  const seen = new Set<string>();
  const out: LinkInput[] = [];
  for (const piece of text.split(/\s+/)) {
    const g = guessLink(piece);
    if (!g || seen.has(g.url)) continue;
    seen.add(g.url);
    out.push(g);
    if (out.length >= 20) break;
  }
  return out;
}
