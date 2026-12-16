CREATE TABLE users (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  password_hash TEXT NOT NULL,
  totp_secret TEXT,
  recovery_hashes TEXT NOT NULL DEFAULT '[]'
);

-- 대시보드 로그인 세션 (AI 세션과 다름)
CREATE TABLE login_sessions (
  id_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL
);

CREATE TABLE login_attempts (
  ip TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX login_attempts_ip_at ON login_attempts(ip, at);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','done')),
  allow_prompt_title INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE project_remotes (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  remote TEXT NOT NULL UNIQUE
);

CREATE TABLE project_links (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE todos (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done')),
  start_date TEXT,
  due_date TEXT,
  completed_at TEXT,
  url TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE tools (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('coding','chat','server','api')),
  auto_collect INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT '',
  launch_url TEXT,
  billing_url TEXT
);

CREATE TABLE devices (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  allow_prompt_title INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT,
  revoked_at TEXT
);

CREATE TABLE agent_sessions (
  id INTEGER PRIMARY KEY,
  tool TEXT NOT NULL REFERENCES tools(slug),
  external_id TEXT NOT NULL,
  device_id INTEGER REFERENCES devices(id),
  remote TEXT,
  branch TEXT,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','ended')),
  resume_command TEXT,
  force_new_task INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  last_event_at TEXT NOT NULL,
  ended_at TEXT,
  UNIQUE (tool, external_id)
);

-- 세션 1개 : 업무 N개. 수동 업무는 session_id NULL
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY,
  session_id INTEGER REFERENCES agent_sessions(id) ON DELETE SET NULL,
  tool TEXT NOT NULL REFERENCES tools(slug),
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  remote TEXT,
  branch TEXT,
  title TEXT,
  status TEXT NOT NULL CHECK (status IN ('running','waiting','approval','error','canceled','done')),
  source TEXT NOT NULL CHECK (source IN ('hook','github','server','manual')),
  notes TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  conflict_notified_at TEXT,
  started_at TEXT NOT NULL,
  last_event_at TEXT NOT NULL,
  completed_at TEXT,
  completed_by TEXT CHECK (completed_by IN ('user','github','agent'))
);

CREATE TABLE agent_events (
  id INTEGER PRIMARY KEY,
  event_uid TEXT NOT NULL UNIQUE,
  session_id INTEGER REFERENCES agent_sessions(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  event TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('session_start','work_start','waiting','approval','error','canceled','work_done','session_end','other','title_changed','user_done','user_archive','user_new_task')),
  at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  detail TEXT
);

CREATE TABLE task_links (
  id INTEGER PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (task_id, url)
);

CREATE TABLE task_tags (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (task_id, tag)
);

CREATE TABLE link_opens (
  id INTEGER PRIMARY KEY,
  link_kind TEXT NOT NULL CHECK (link_kind IN ('project','task')),
  link_id INTEGER NOT NULL,
  opened_at TEXT NOT NULL
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 12절 업무 지시 확장용 자리 (1단계에서는 쓰지 않음)
CREATE TABLE commands (
  id INTEGER PRIMARY KEY,
  target_tool TEXT,
  project_id INTEGER,
  instruction TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  result_task_id INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX tasks_last_event_at ON tasks(last_event_at);
CREATE INDEX tasks_project_id ON tasks(project_id);
CREATE INDEX tasks_session_id ON tasks(session_id);
CREATE INDEX tasks_remote_branch ON tasks(remote, branch);
CREATE INDEX agent_events_at ON agent_events(at);
CREATE INDEX agent_events_task_id ON agent_events(task_id);
CREATE INDEX todos_due_date ON todos(due_date);
CREATE INDEX link_opens_opened_at ON link_opens(opened_at);
