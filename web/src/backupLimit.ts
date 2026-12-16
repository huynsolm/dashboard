const MB = 1024 * 1024;

/** 백업 JSON이 서버 불러오기 한도를 넘으면 안내 문구, 아니면 null. 한도를 아직 모르면 막지 않는다(서버가 413으로 막는다). */
export function importSizeProblem(bytes: number, limitBytes: number | undefined): string | null {
  if (!limitBytes || bytes <= limitBytes) return null;
  return `백업 파일(${(bytes / MB).toFixed(1)}MB)이 화면 불러오기 한도 ${Math.round(limitBytes / MB)}MB를 넘습니다. 서버의 SQLite 백업으로 복원하세요(배포 안내서 '복원').`;
}
