import { useState } from 'react';
import { post } from '../api';

export function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/api/login', { password, code });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : '로그인하지 못했습니다');
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="login">
      <form className="card" onSubmit={submit}>
        <h1>BINY AI Command Center</h1>
        <label>
          비밀번호
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <label>
          인증 코드 (6자리) 또는 복구 코드
          <input inputMode="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={20} />
        </label>
        {error && <p className="error-text">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? '확인 중…' : '로그인'}
        </button>
      </form>
    </main>
  );
}
