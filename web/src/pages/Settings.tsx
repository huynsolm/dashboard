import { useEffect, useState } from 'react';
import { del, get, patch, post } from '../api';
import { CopyButton } from '../components/CopyButton';
import { importSizeProblem } from '../backupLimit';
import { EVENT_KIND_LABEL, fullTime } from '../labels';
import type { Device, DeviceEvent, Settings as S, SystemStatus } from '../types';

function uptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}일 ${h}시간` : h > 0 ? `${h}시간 ${m}분` : `${m}분`;
}
const pct = (v: number | null) => (v === null ? '확인 불가' : `${v}%`);

const CHECKSUMS_URL = 'https://github.com/huynsolm/dashboard/blob/main/docs/agent-checksums.md';
const quickCmd = (file: string) => `irm ${location.origin}/agent/${file}.ps1 | iex`;
const verifyCmd = (file: string) => `irm ${location.origin}/agent/${file}.ps1 -OutFile $env:TEMP\\biny-${file}.ps1; Get-FileHash $env:TEMP\\biny-${file}.ps1`;

// 해시를 GitHub 저장소 값과 비교한 뒤 실행하는 방법. 서버만 바뀐 경우를 알아챌 수 있다.
function VerifyHint({ file, label }: { file: 'install' | 'uninstall'; label: string }) {
  return (
    <>
      <code className="cmd">{verifyCmd(file)}</code>
      <div className="row">
        <CopyButton text={verifyCmd(file)} label={label} className="btn small" />
      </div>
      <p className="muted small">
        해시가 GitHub 저장소의{' '}
        <a href={CHECKSUMS_URL} target="_blank" rel="noopener noreferrer">
          docs/agent-checksums.md
        </a>
        와 같으면 실행하세요
      </p>
      <p className="muted small">해시가 다르면 설치하지 말고 잠시 뒤 다시 확인하세요</p>
    </>
  );
}

function RecentEvents({ events }: { events: DeviceEvent[] | null }) {
  if (!events) return <p className="muted small">불러오는 중…</p>;
  if (events.length === 0) return <p className="muted small">아직 받은 이벤트가 없습니다</p>;
  return (
    <ul className="plain small">
      {events.map((e, i) => (
        <li key={i}>{`${e.toolName} · ${e.event} · ${EVENT_KIND_LABEL[e.kind] ?? e.kind} · ${fullTime(e.receivedAt)}`}</li>
      ))}
    </ul>
  );
}

function Devices() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [name, setName] = useState('');
  const [issued, setIssued] = useState<{ name: string; token: string } | null>(null);
  const [recent, setRecent] = useState<Record<number, DeviceEvent[] | null>>({});
  const toggleRecent = async (id: number) => {
    if (id in recent) return setRecent(({ [id]: _, ...rest }) => rest);
    setRecent((r) => ({ ...r, [id]: null }));
    try {
      const list = await get<DeviceEvent[]>(`/api/devices/${id}/events?limit=5`);
      setRecent((r) => (id in r ? { ...r, [id]: list } : r));
    } catch {
      setRecent(({ [id]: _, ...rest }) => rest);
    }
  };
  const load = () => get<Device[]>('/api/devices').then(setDevices);
  useEffect(() => {
    load();
  }, []);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await post<{ id: number; token: string }>('/api/devices', { name });
    setIssued({ name, token: r.token });
    setName('');
    load();
  };
  return (
    <section className="card">
      <h2>기기</h2>
      <p className="muted small">PC마다 토큰을 하나씩 발급해 설치 스크립트에 넣습니다. 토큰은 발급할 때 한 번만 보입니다.</p>
      {issued && (
        <div className="notice">
          <strong>{issued.name}</strong>
          <p className="small">설치 중에 이 토큰을 붙여 넣으세요. 이 화면을 닫으면 다시 볼 수 없습니다.</p>
          <code className="cmd">{issued.token}</code>
          <div className="row">
            <CopyButton text={issued.token} label="토큰 복사" className="btn small" />
          </div>
          <h3>이 PC의 PowerShell에 붙여 넣으세요</h3>
          <code className="cmd">{quickCmd('install')}</code>
          <div className="row">
            <CopyButton text={quickCmd('install')} label="설치 명령 복사" className="btn small" />
          </div>
          <p className="small">먼저 확인하고 설치하려면 (회사 PC 권장)</p>
          <VerifyHint file="install" label="확인 후 설치 명령 복사" />
          <div className="row">
            <button className="btn small ghost" onClick={() => setIssued(null)}>
              닫기
            </button>
          </div>
        </div>
      )}
      <ul className="plain">
        {devices.map((d) => (
          <li key={d.id}>
            <div className="row wrap">
              <strong className={d.revoked ? 'done-text' : ''}>{d.name}</strong>
              <span className="muted small">{d.revoked ? '폐기됨' : d.lastSeenAt ? `마지막 수신 ${fullTime(d.lastSeenAt)}` : '아직 수신 없음'}</span>
              {!d.revoked && (
                <>
                  <label className="check small">
                    <input type="checkbox" checked={d.allowPromptTitle} onChange={async (e) => (await patch(`/api/devices/${d.id}`, { allowPromptTitle: e.target.checked }), load())} /> 프롬프트 제목 허용
                  </label>
                  <button className="btn small" onClick={() => toggleRecent(d.id)} aria-expanded={d.id in recent}>
                    최근 이벤트
                  </button>
                  <button
                    className="btn small danger"
                    onClick={async () => {
                      if (!confirm(`'${d.name}' 기기 토큰을 폐기할까요?`)) return;
                      await del(`/api/devices/${d.id}`);
                      load();
                    }}
                  >
                    폐기
                  </button>
                </>
              )}
            </div>
            {!d.revoked && d.id in recent && <RecentEvents events={recent[d.id]} />}
          </li>
        ))}
      </ul>
      <form className="row wrap" onSubmit={add}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="기기 이름 (예: 집 PC)" required maxLength={40} aria-label="기기 이름" />
        <button className="btn small">토큰 발급</button>
      </form>
      <p className="small">{`제거: ${quickCmd('uninstall')}`}</p>
      <div className="row">
        <CopyButton text={quickCmd('uninstall')} label="제거 명령 복사" className="btn small" />
      </div>
      <VerifyHint file="uninstall" label="확인 후 제거 명령 복사" />
    </section>
  );
}

function Backup() {
  const [status, setStatus] = useState<{
    last: { at: string; ok: boolean; file?: string; error?: string } | null;
    files: { name: string; size: number }[];
    importLimitBytes?: number;
    lastExportBytes?: number | null;
  } | null>(null);
  const [msg, setMsg] = useState('');
  const load = () => get<NonNullable<typeof status>>('/api/backup/status').then(setStatus).catch(() => {});
  useEffect(() => {
    load();
    // 내보내기는 일반 다운로드라 끝난 시점을 모른다. 창으로 돌아오면 크기 경고를 다시 확인한다.
    const onFocus = () => load();
    addEventListener('focus', onFocus);
    return () => removeEventListener('focus', onFocus);
  }, []);
  const exportTooBig = status?.lastExportBytes && status.importLimitBytes && status.lastExportBytes > status.importLimitBytes ? status.lastExportBytes : null;
  const importFile = async (file: File) => {
    const tooBig = importSizeProblem(file.size, status?.importLimitBytes);
    if (tooBig) return setMsg(tooBig);
    try {
      const body = JSON.parse(await file.text());
      const old = body && typeof body === 'object' && (body as { version?: unknown }).version === 1;
      const question = old
        ? '예전 백업이라 업무 기록이 없습니다. 복원하면 지금의 업무 기록과 보고서가 모두 지워집니다. 바꾸기 전 상태는 서버에 자동 저장됩니다. 계속할까요?'
        : '지금 데이터를 백업 파일 내용으로 바꿉니다. 바꾸기 전 상태는 서버에 자동 저장됩니다. 계속할까요?';
      if (!confirm(question)) return;
      const r = await post<{ devicesRevoked: number; notice: string | null; preImportBackup: string }>('/api/backup/import', body);
      setMsg(`불러왔습니다. 이전 상태: ${r.preImportBackup}${r.notice ? ` · ${r.notice}` : ''}`);
      load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '불러오지 못했습니다');
    }
  };
  return (
    <section className="card">
      <h2>백업</h2>
      <p className="small">
        마지막 자동 백업:{' '}
        {status?.last ? (status.last.ok ? `${fullTime(status.last.at)} · ${status.last.file}` : `실패 (${fullTime(status.last.at)}) ${status.last.error ?? ''}`) : '아직 없음'}
        <span className="muted"> · 매일 03:00, 14일 보관</span>
      </p>
      <div className="row wrap">
        <a className="btn small" href="/api/backup/export" download onClick={() => setTimeout(load, 2000)}>
          JSON 내보내기
        </a>
        <label className="btn small">
          JSON 불러오기
          <input type="file" accept="application/json,.json" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ''; // 같은 파일을 다시 골라도 동작하게
              if (f) importFile(f);
            }} />
        </label>
      </div>
      <p className="muted small">
        내보내기에는 비밀번호·2단계 인증·기기 토큰이 들어가지 않습니다.
        {status?.importLimitBytes ? ` 불러오기는 ${Math.round(status.importLimitBytes / 1048576)}MB까지이며, 더 크면 서버의 SQLite 백업으로 복원합니다.` : ''}
      </p>
      {exportTooBig && (
        <p className="notice">
          마지막 백업 파일({(exportTooBig / 1048576).toFixed(1)}MB)은 웹에서 다시 불러올 수 없습니다. 서버 DB 백업으로 복구하세요(배포 안내서 '복원').
        </p>
      )}
      {msg && <p className="notice">{msg}</p>}
    </section>
  );
}

function Account() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await post('/api/account/password', { current, next });
      setCurrent('');
      setNext('');
      setMsg('비밀번호를 바꿨습니다. 다른 기기의 로그인은 끝났습니다.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '바꾸지 못했습니다');
    }
  };
  return (
    <section className="card form">
      <h2>계정</h2>
      <form className="form" onSubmit={submit}>
        <label>
          현재 비밀번호 <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </label>
        <label>
          새 비밀번호 (12자 이상) <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={12} />
        </label>
        <div>
          <button className="btn small">비밀번호 변경</button>
        </div>
        {msg && <p className="muted small">{msg}</p>}
      </form>
      <p className="muted small">2단계 인증 재설정은 서버에서 합니다: <code>cd /opt/biny-ai && docker compose exec biny-ai node server/dist/auth/cli.js setup-totp</code></p>
    </section>
  );
}

export function Settings() {
  const [s, setS] = useState<S | null>(null);
  const [sys, setSys] = useState<SystemStatus | null>(null);
  const [stale, setStale] = useState('3');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    get<S>('/api/settings').then((x) => {
      setS(x);
      setStale(String(x.staleHours));
    });
    get<SystemStatus>('/api/system').then(setSys).catch(() => {});
  }, []);
  const saveStale = async () => {
    try {
      setS(await patch<S>('/api/settings', { staleHours: Number(stale) }));
      setMsg('저장했습니다');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '저장하지 못했습니다');
    }
  };
  return (
    <div className="page">
      <h1>설정</h1>
      <section className="card">
        <h2>서버 상태</h2>
        <p className="small">
          {sys
            ? `대시보드 가동 ${uptime(sys.uptimeSec)} · 대시보드 메모리 ${sys.appMemMb}MB · 서버 메모리 ${pct(sys.memUsedPct)} · 디스크 ${pct(sys.diskUsedPct)}`
            : '확인 불가'}
        </p>
        {s && (
          <a className="btn small" href={s.hostingerUrl} target="_blank" rel="noopener noreferrer">
            Hostinger 관리 페이지
          </a>
        )}
      </section>
      <Devices />
      <section className="card">
        <h2>무소식 판정</h2>
        <div className="row wrap">
          <label>
            이벤트가 <input type="number" min={0.5} max={72} step={0.5} value={stale} onChange={(e) => setStale(e.target.value)} className="num" /> 시간 없으면 '확인 필요'
          </label>
          <button className="btn small" onClick={saveStale}>
            저장
          </button>
          {msg && <span className="muted small">{msg}</span>}
        </div>
      </section>
      <Backup />
      <Account />
    </div>
  );
}
