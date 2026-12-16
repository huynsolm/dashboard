// KST 날짜 경계. 날짜를 나누는 계산은 이 두 함수만 쓴다. 프로세스 TZ와 무관.
const KST_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function kstDate(instant: Date | string): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  return KST_DATE.format(d); // en-CA → YYYY-MM-DD
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000; // 한국은 서머타임 없음

export function kstDayRange(date: string): { startUtc: string; endUtc: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`invalid KST date: ${date}`);
  const start = Date.parse(`${date}T00:00:00.000Z`) - KST_OFFSET_MS;
  return { startUtc: new Date(start).toISOString(), endUtc: new Date(start + 86_400_000).toISOString() };
}
