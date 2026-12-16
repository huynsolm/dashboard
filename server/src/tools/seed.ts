import type { Database } from 'better-sqlite3';

// 이벤트 대응표가 있는 기본 도구. 사용자가 추가한 도구는 수동 등록 전용.
export const TOOL_SLUGS = ['claude-code', 'codex', 'antigravity', 'gemini', 'chatgpt', 'hermes', 'openclaw'] as const;
export type ToolSlug = (typeof TOOL_SLUGS)[number];

type Seed = { slug: ToolSlug; name: string; kind: 'coding' | 'chat' | 'server'; autoCollect: 0 | 1; role: string; launchUrl: string | null };

const DEFAULT_TOOLS: Seed[] = [
  { slug: 'claude-code', name: 'Claude Code', kind: 'coding', autoCollect: 1, role: '기획·설계·문서', launchUrl: 'https://claude.ai/code' },
  { slug: 'codex', name: 'Codex', kind: 'coding', autoCollect: 1, role: '개발·테스트·코드 리뷰', launchUrl: 'https://chatgpt.com/codex' },
  { slug: 'antigravity', name: 'Antigravity', kind: 'coding', autoCollect: 1, role: 'UI/UX·프론트엔드', launchUrl: null },
  // gemini: 웹 앱 사용으로 확인되어 수동 등록 전용
  { slug: 'gemini', name: 'Gemini', kind: 'chat', autoCollect: 0, role: '자료 조사·정보 분석', launchUrl: 'https://gemini.google.com' },
  { slug: 'chatgpt', name: 'ChatGPT', kind: 'chat', autoCollect: 0, role: '아이디어·업무 지원', launchUrl: 'https://chatgpt.com' },
  { slug: 'hermes', name: 'Hermes', kind: 'server', autoCollect: 1, role: '자율 업무·반복 작업', launchUrl: null },
  { slug: 'openclaw', name: 'OpenClaw', kind: 'server', autoCollect: 1, role: '업무 자동화·메신저 연동', launchUrl: null },
];

export function seedTools(db: Database): void {
  const ins = db.prepare('insert or ignore into tools(slug, name, kind, auto_collect, role, launch_url) values(?, ?, ?, ?, ?, ?)');
  db.transaction(() => {
    for (const t of DEFAULT_TOOLS) ins.run(t.slug, t.name, t.kind, t.autoCollect, t.role, t.launchUrl);
  })();
}
