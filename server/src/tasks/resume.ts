// 이어서 하기 명령. 셸에 그대로 붙여 넣으므로 안전한 문자로 된 ID만 허용한다.
const SAFE_ID = /^[A-Za-z0-9._-]{1,200}$/;

export function resumeCommandFor(tool: string, externalId: string): string | null {
  if (!SAFE_ID.test(externalId)) return null;
  if (tool === 'claude-code') return `claude --resume ${externalId}`;
  return null; // codex 등은 2단계에서 명령 확인 후 추가
}
