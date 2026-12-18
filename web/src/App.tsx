import { useEffect, useState } from 'react';
import { get, post, setUnauthorizedHandler } from './api';
import { Home } from './pages/Home';
import { Office } from './pages/Office';
import { initialView, VIEW_KEY } from './office/model';
import { Login } from './pages/Login';
import { ManualTask } from './pages/ManualTask';
import { ProjectEdit } from './pages/ProjectEdit';
import { Settings } from './pages/Settings';
import { TaskDetail } from './pages/TaskDetail';
import { Tools } from './pages/Tools';
import { Today } from './pages/Today';
import { WorkDetail } from './pages/WorkDetail';
import { Reports } from './pages/Reports';
import { isDay, kstToday } from './work/dates';
import { confirmLeave, onInternalClick, replaceUrl, useLocation } from './router';

type Theme = 'light' | 'dark' | null;

export function applyTheme(t: Theme): void {
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}

function useTheme(): [Theme, boolean, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('theme') as Theme) ?? null);
  useEffect(() => {
    applyTheme(theme);
    if (theme) localStorage.setItem('theme', theme);
    else localStorage.removeItem('theme');
  }, [theme]);
  const dark = theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  return [theme, dark, () => setTheme(dark ? 'light' : 'dark')];
}

const MENU = [
  { href: '/', label: '오피스', icon: '▦' },
  { href: '/today', label: '오늘', icon: '◷' },
  { href: '/reports', label: '보고서', icon: '▤' },
  { href: '/tools', label: 'AI & 비용', icon: '◈' },
  { href: '/settings', label: '설정', icon: '⚙' },
];

/** 메뉴 강조: 업무 상세(/work)는 "오늘" 아래에 있다 */
export function MENU_ACTIVE(href: string, path: string): boolean {
  if (href === '/') return path === '/' || path === '/board' || path.startsWith('/projects') || path.startsWith('/tasks');
  if (href === '/today') return path.startsWith('/today') || path.startsWith('/work');
  return path.startsWith(href);
}

function Page({ path, dark }: { path: string; dark: boolean }) {
  let m: RegExpMatchArray | null;
  if (path === '/today') return <Today />;
  if (path === '/reports') return <Reports />;
  if ((m = path.match(/^\/work\/(\d+)$/))) {
    const asOf = new URLSearchParams(location.search).get('asOf');
    return <WorkDetail key={m[1]} id={Number(m[1])} asOf={isDay(asOf) ? asOf : kstToday()} />;
  }
  if (path === '/') return <Office night={dark} />;
  if (path === '/board') return <Home />;
  if (path === '/tools') return <Tools />;
  if (path === '/settings') return <Settings />;
  if (path === '/projects/new') return <ProjectEdit key="new" id={null} />;
  if ((m = path.match(/^\/projects\/(\d+)$/))) return <ProjectEdit key={m[1]} id={Number(m[1])} />;
  if (path === '/tasks/new') return <ManualTask />;
  if ((m = path.match(/^\/tasks\/(\d+)$/))) return <TaskDetail key={m[1]} id={Number(m[1])} />;
  return <p className="pad">페이지를 찾을 수 없습니다.</p>;
}

// 앱을 처음 열 때 / 로 들어왔고 마지막으로 고른 보기가 보드면 한 번만 /board로 바꾼다.
function restoreView(): void {
  const to = initialView(location.pathname, localStorage.getItem(VIEW_KEY), location.search);
  if (to) replaceUrl(to);
}

export function App() {
  useState(restoreView);
  const { path } = useLocation();
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [theme, dark, toggleTheme] = useTheme();
  useEffect(() => {
    setUnauthorizedHandler(() => setAuthed(false));
    get('/api/me')
      .then(() => setAuthed(true))
      .catch(() => setAuthed(false));
  }, []);
  if (authed === null) return null;
  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  const active = (href: string) => MENU_ACTIVE(href, path);
  return (
    <>
      <header className="top">
        <a href="/" onClick={onInternalClick} className="brand">
          BINY AI
        </a>
        <nav className="menu">
          {MENU.map((m) => (
            <a key={m.href} href={m.href} onClick={onInternalClick} className={active(m.href) ? 'active' : ''}>
              <span className="icon" aria-hidden="true">
                {m.icon}
              </span>
              <span>{m.label}</span>
            </a>
          ))}
        </nav>
        <div className="row">
          <button className="btn small ghost" onClick={toggleTheme} title={theme ? `${theme === 'dark' ? '어두운' : '밝은'} 화면 고정` : '시스템 설정 따름'}>
            {dark ? '라이트' : '다크'}
          </button>
          <button
            className="btn small ghost"
            onClick={async () => {
              if (!confirmLeave()) return; // 보고서를 고치는 중이면 먼저 묻는다
              await post('/api/logout');
              setAuthed(false);
            }}
          >
            로그아웃
          </button>
        </div>
      </header>
      <main className="content">
        <Page path={path} dark={dark} />
      </main>
    </>
  );
}
