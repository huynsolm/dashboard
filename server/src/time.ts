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

const KST_STAMP = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

// 파일 이름용 KST 시각 `YYYYMMDD-HHmmss`
export function kstStamp(instant: Date): string {
  const p = Object.fromEntries(KST_STAMP.formatToParts(instant).map((x) => [x.type, x.value]));
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}`;
}

// kstStamp의 역변환 (UTC 밀리초). 예전 형식 `YYYYMMDD-HHmm`도 읽는다.
export function parseKstStamp(stamp: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})?$/.exec(stamp);
  if (!m) return null;
  return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}+09:00`);
}
