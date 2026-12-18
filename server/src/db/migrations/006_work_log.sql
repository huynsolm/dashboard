-- 3단계: 업무와 날짜별 기록, 보고서 저장본
CREATE TABLE work_presets (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('service','category','work_class','work_type')),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND (CASE kind WHEN 'work_type' THEN 100 ELSE 50 END)),
  sort INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
  default_service TEXT, default_category TEXT, default_work_class TEXT,
  UNIQUE (kind, label)
);
CREATE TABLE work_items (
  id INTEGER PRIMARY KEY,
  work_type TEXT NOT NULL CHECK (length(work_type) BETWEEN 1 AND 100),
  summary TEXT NOT NULL DEFAULT '',
  service TEXT NOT NULL CHECK (length(service) BETWEEN 1 AND 50),
  category TEXT NOT NULL DEFAULT '',
  work_class TEXT NOT NULL DEFAULT '',
  start_date TEXT CHECK (start_date IS NULL OR date(start_date) IS start_date),
  due_date TEXT CHECK (due_date IS NULL OR date(due_date) IS due_date),
  planned INTEGER NOT NULL DEFAULT 0 CHECK (planned IN (0,1)),
  url TEXT, note TEXT NOT NULL DEFAULT '',
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  activity_date TEXT NOT NULL CHECK (date(activity_date) IS activity_date), -- 가장 늦은 기록일, 없으면 등록일(KST). 찾기 정렬용
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  CHECK (start_date IS NULL OR due_date IS NULL OR due_date >= start_date)
);
CREATE TABLE work_item_tags (
  work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
  tag TEXT NOT NULL CHECK (length(tag) BETWEEN 1 AND 50),
  position INTEGER NOT NULL,
  PRIMARY KEY (work_item_id, tag)
);
CREATE TABLE work_entries (
  id INTEGER PRIMARY KEY,
  work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
  date TEXT NOT NULL CHECK (date(date) IS date),
  hours REAL NOT NULL CHECK (hours >= 0 AND hours <= 24 AND abs(hours * 10 - round(hours * 10)) < 1e-9),
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('doing','done')),
  progress INTEGER NOT NULL CHECK (typeof(progress) = 'integer' AND ((status = 'done' AND progress = 100) OR (status = 'doing' AND progress BETWEEN 0 AND 99))),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE (work_item_id, date)
);
CREATE TABLE work_item_tasks (
  work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (work_item_id, task_id)
);
CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('daily','weekly')),
  period_start TEXT NOT NULL CHECK (date(period_start) IS period_start),
  period_end TEXT NOT NULL CHECK (date(period_end) IS period_end),
  options_json TEXT NOT NULL, rows_json TEXT NOT NULL,
  memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 5000),
  saved_at TEXT NOT NULL,
  UNIQUE (kind, period_start),
  CHECK ((kind = 'daily' AND period_end = period_start)
      OR (kind = 'weekly' AND strftime('%w', period_start) = '1' AND period_end IN (date(period_start, '+4 days'), date(period_start, '+6 days'))))
);
CREATE INDEX work_entries_date ON work_entries(date);
CREATE INDEX work_item_tags_tag ON work_item_tags(tag);
CREATE INDEX work_items_activity ON work_items(activity_date DESC, id DESC);
