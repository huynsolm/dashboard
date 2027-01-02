'use strict';
// 공개 금지 값 검사(설계 5.5). 값 자체는 돌려주지 않고, 줄 번호와 종류만 돌려준다.
const net = require('net');

const USER_FOLDER = '<사용자폴더>';
const NAME = String.raw`[^\\/\s"'\x60<>|:*?()\[\]{}]+`;
const SEP = String.raw`(?:\\\\|\\|/)`;
// 드라이브 형태(\, /, \\)와 /c/Users, /mnt/c/Users 형태
// 이름에 공백이 있으면 다음 경로 구분자, 닫는 따옴표·괄호, 줄 끝 가운데 먼저 오는 곳까지를 이름으로 본다.
// 끝을 알 수 없으면(공백 뒤에 다른 기호가 오면) 줄 끝까지 가린다. 덜 가리는 것보다 넓게 가리는 쪽이 안전하다.
const SPACED = String.raw`${NAME}(?: +${NAME})*(?=${SEP}|["'\x60)\]}>]|[\r\n]|$)|${NAME}(?= )[^\r\n]*|${NAME}`;
const GENERIC_USER_RE = new RegExp(
  String.raw`(?<![A-Za-z0-9])[A-Za-z]:${SEP}Users${SEP}(?:${SPACED})|(?<![A-Za-z0-9_/])(?:/mnt)?/[A-Za-z]/Users/(?:${SPACED})`,
  'gim',
);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function homedirForms(homedir) {
  if (!homedir || homedir.length < 3) return [];
  const fwd = homedir.replace(/\\/g, '/');
  const forms = new Set([homedir, fwd, fwd.replace(/\//g, '\\'), fwd.replace(/\//g, '\\\\')]);
  const drive = /^([A-Za-z]):\/(.*)$/.exec(fwd);
  if (drive) {
    forms.add(`/${drive[1].toLowerCase()}/${drive[2]}`);
    forms.add(`/mnt/${drive[1].toLowerCase()}/${drive[2]}`);
  }
  return [...forms].sort((a, b) => b.length - a.length);
}

function replaceUserFolders(text, homedir) {
  let out = String(text);
  for (const f of homedirForms(homedir)) out = out.replace(new RegExp(escapeRe(f), 'gi'), USER_FOLDER);
  return out.replace(GENERIC_USER_RE, USER_FOLDER);
}

// ---- 주소 판정 ----
function parseV4(s) {
  const p = s.split('.');
  if (p.length !== 4 || !p.every((x) => /^\d{1,3}$/.test(x) && Number(x) <= 255)) return null;
  return p.map(Number);
}
function isAllowedV4(o) {
  const s = o.join('.');
  if (s === '127.0.0.1' || s === '0.0.0.0') return true;
  const [a, b, c] = o;
  return (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
}
function expandV6(s) {
  const [head, tail] = s.includes('::') ? s.split('::') : [s, null];
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const fill = tail === null ? [] : new Array(8 - h.length - t.length).fill('0');
  return [...h, ...fill, ...t].map((x) => parseInt(x || '0', 16));
}
function isAllowedV6(s) {
  const g = expandV6(s.toLowerCase());
  if (g.length !== 8) return false;
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true;
  return g[0] === 0x2001 && g[1] === 0x0db8;
}
const endsWithDomain = (host, d) => host === d || host.endsWith(`.${d}`);

function isAllowedHost(rawHost, publicHosts = []) {
  const host = String(rawHost).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost') return true;
  const ipKind = net.isIP(host);
  if (ipKind === 4) return isAllowedV4(parseV4(host));
  if (ipKind === 6) return isAllowedV6(host);
  if (['example.com', 'example.org', 'invalid', 'github.com'].some((d) => endsWithDomain(host, d))) return true;
  return publicHosts.some((p) => endsWithDomain(host, p.toLowerCase()));
}

// ---- 줄 검사 ----
const SHARE_LINK_RE = /(?<![A-Za-z0-9.-])(?:[A-Za-z0-9-]+\.)*(?:docs\.google\.com|drive\.google\.com|notion\.so|notion\.site)(?![A-Za-z0-9-]|\.[A-Za-z0-9])/gi;
const SHARE_HOSTS = ['docs.google.com', 'drive.google.com', 'notion.so', 'notion.site'];
const V4_RE = /(?<![\w.])\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}(?![\w]|\.\d)/g;
const V6_RE = /(?<![0-9A-Za-z_:.])(?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4}(?![0-9A-Za-z_:])/g;
const URL_RE = /(?<![A-Za-z0-9+.-])(?:https?|ssh|wss?):\/\/([^\s/?#<>"'`]+)/gi;
const URL_CRED_RE = /(?<![A-Za-z0-9+.-])[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]*@/g;
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;
const TOKEN_RE = /(?<![A-Za-z0-9_-])(?:github_pat_|biny_|ghp_|gho_|ghu_|ghs_|ghr_|sk-|AIza|xoxb-|xoxp-|xoxa-)[A-Za-z0-9_-]{16,}/g;
const TELEGRAM_RE = /(?:(?<![A-Za-z0-9_-])|(?<=\/bot))\d{8,12}:[A-Za-z0-9_-]{35,}(?![A-Za-z0-9_-])/g;
const JWT_RE = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{7,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
const AUTH_RE = /(?:\bAuthorization["']?\s*:\s*["']?(?:(?:Bearer|Basic|Token)\s+)?|\bBearer\s+)([^\s,;"']*)/gi;
const SID_RE = /\bbiny_sid=[A-Za-z0-9_-]{16,}/g;
const PRIVATE_KEY_RE = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/g;

function hostPattern(host) {
  return new RegExp(String.raw`(?<![A-Za-z0-9.-])(?:[A-Za-z0-9-]+\.)*${escapeRe(host)}(?![A-Za-z0-9-]|\.[A-Za-z0-9])`, 'gi');
}

function isPlaceholder(v) {
  const s = v.replace(/^[`'"(]+|[`'")\].,:;]+$/g, '');
  if (!s) return true;
  if (/^<[^>]*>$/.test(s) || /^[.…]+$/.test(s) || /^x+$/i.test(s)) return true;
  if (/^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/.test(s)) return true;
  // Ruling: ASCII 영문·숫자가 하나도 없는 값(설명 문장의 한글 단어 등)은 토큰으로 보지 않는다.
  return !/[A-Za-z0-9]/.test(s);
}

function compile(opts) {
  return {
    allowed: new Set(opts.allowedValues || []),
    terms: (opts.forbiddenTerms || []).map((t) => t.toLowerCase()).filter(Boolean),
    hostRes: (opts.forbiddenHosts || []).map(hostPattern),
    linkRes: (opts.forbiddenLinkHosts || []).map(hostPattern),
    forbiddenHosts: (opts.forbiddenHosts || []).map((h) => h.toLowerCase()),
    linkHosts: [...SHARE_HOSTS, ...(opts.forbiddenLinkHosts || []).map((h) => h.toLowerCase())],
    publicHosts: opts.publicHosts || [],
    homeForms: homedirForms(opts.homedir).map((f) => f.toLowerCase()),
  };
}

function scanLine(line, c) {
  const hits = [];
  const add = (kind, index, value) => {
    if (value !== undefined && c.allowed.has(value)) return;
    hits.push({ kind, index });
  };
  const each = (re, fn) => {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) fn(m);
  };

  each(V4_RE, (m) => { const o = parseV4(m[0]); if (o && !isAllowedV4(o)) add('ipv4', m.index, m[0]); });
  each(V6_RE, (m) => {
    if (!/[0-9A-Fa-f]/.test(m[0]) || net.isIP(m[0]) !== 6) return;
    if (!isAllowedV6(m[0])) add('ipv6', m.index, m[0]);
  });
  for (const re of c.hostRes) each(re, (m) => add('host', m.index, m[0]));
  each(URL_RE, (m) => {
    let auth = m[1];
    const at = auth.lastIndexOf('@');
    if (at >= 0) auth = auth.slice(at + 1);
    let host = auth.startsWith('[') ? auth.slice(0, auth.indexOf(']') + 1 || undefined) : auth.split(':')[0];
    host = host.replace(/[)\].,;:!]+$/, '').toLowerCase();
    const bare = host.replace(/^\[|\]$/g, '');
    if (!bare || net.isIP(bare)) return; // IP는 위의 IP 규칙이 판정한다
    if (c.forbiddenHosts.some((h) => endsWithDomain(bare, h))) return; // 이미 host로 걸림
    if (c.linkHosts.some((h) => endsWithDomain(bare, h))) return; // 공유 링크 규칙이 판정한다
    if (!isAllowedHost(bare, c.publicHosts)) add('host', m.index, bare);
  });
  each(URL_CRED_RE, (m) => add('url_credentials', m.index));
  if (c.terms.length) {
    const low = line.toLowerCase();
    for (const t of c.terms) {
      for (let i = low.indexOf(t); i >= 0; i = low.indexOf(t, i + t.length)) add('term', i, line.slice(i, i + t.length));
    }
  }
  each(EMAIL_RE, (m) => {
    const d = m[1].toLowerCase();
    if (!['example.com', 'example.org', 'invalid'].some((x) => endsWithDomain(d, x))) add('email', m.index, m[0]);
  });
  each(SHARE_LINK_RE, (m) => add('share_link', m.index, m[0]));
  for (const re of c.linkRes) each(re, (m) => add('share_link', m.index, m[0]));
  each(TOKEN_RE, (m) => add('token', m.index, m[0]));
  each(TELEGRAM_RE, (m) => add('telegram', m.index, m[0]));
  each(JWT_RE, (m) => add('jwt', m.index, m[0]));
  each(AUTH_RE, (m) => { if (!isPlaceholder(m[1])) add('auth_header', m.index, m[1]); });
  each(SID_RE, (m) => add('auth_header', m.index, m[0]));
  each(PRIVATE_KEY_RE, (m) => add('private_key', m.index));
  const folderAt = new Set();
  each(GENERIC_USER_RE, (m) => { folderAt.add(m.index); add('user_folder', m.index, m[0]); });
  if (c.homeForms.length) {
    const low = line.toLowerCase();
    for (const f of c.homeForms) {
      for (let i = low.indexOf(f); i >= 0; i = low.indexOf(f, i + f.length)) {
        if (!folderAt.has(i)) { folderAt.add(i); add('user_folder', i); }
      }
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

function scanText(text, opts) {
  const c = compile(opts);
  const out = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    for (const h of scanLine(line, c)) out.push({ line: i + 1, kind: h.kind });
  });
  return out;
}

function scanFiles(files, opts) {
  const out = [];
  for (const f of files) for (const h of scanText(f.text, opts)) out.push({ name: f.name, line: h.line, kind: h.kind });
  return out;
}

module.exports = { replaceUserFolders, scanText, scanFiles, isAllowedHost, USER_FOLDER };
