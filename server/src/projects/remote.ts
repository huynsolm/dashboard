// git 원격 주소를 `호스트/소유자/저장소` 소문자로 정규화한다. 주소 안의 인증 정보는 버린다.
export function normalizeRemote(url: string): string | null {
  const s = url.trim();
  if (!s || /\s/.test(s)) return null;
  let host: string;
  let path: string;
  const scp = /^(?:[^@/]+@)?([A-Za-z0-9.-]+):(?!\/\/)([^\s]+)$/.exec(s);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      return null;
    }
    if (!['http:', 'https:', 'ssh:', 'git:'].includes(u.protocol)) return null;
    host = u.hostname;
    path = u.pathname;
  } else if (scp && !/^\d+$/.test(scp[2].split('/')[0])) {
    host = scp[1];
    path = scp[2];
  } else if (/^[A-Za-z0-9.-]+\.[A-Za-z]{2,}\//.test(s)) {
    const i = s.indexOf('/');
    host = s.slice(0, i);
    path = s.slice(i);
  } else {
    return null;
  }
  const parts = path
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .split('/')
    .filter(Boolean);
  if (!host.includes('.') || parts.length < 2) return null;
  if (parts.some((p) => !/^[A-Za-z0-9._-]+$/.test(p))) return null;
  return `${host}/${parts.join('/')}`.toLowerCase();
}
