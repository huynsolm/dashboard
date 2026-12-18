/** 기록에 보태는 AI 작업 한 줄(설계 6.2). 제목도 프로젝트도 없으면 도구 이름만. */
export function aiLine(t: { toolName: string; title: string | null; projectName: string | null }): string {
  const what = t.title?.trim() || t.projectName?.trim();
  return what ? `AI: ${t.toolName} - ${what}` : `AI: ${t.toolName}`;
}

/** 기존 내용 끝에 한 줄 붙이기 */
export function appendLine(detail: string, line: string): string {
  return detail.trim() ? `${detail.replace(/\n+$/, '')}\n${line}` : line;
}
