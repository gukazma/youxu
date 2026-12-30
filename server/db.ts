import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA_DIR = path.resolve(process.env.PM_DATA_DIR || path.join(ROOT, 'data'));
mkdirSync(path.join(DATA_DIR, 'files'), { recursive: true });
mkdirSync(path.join(DATA_DIR, 'backup'), { recursive: true });

export const DB_FILE = path.join(DATA_DIR, 'pm.db');
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');

type Param = string | number | bigint | null | undefined | boolean;
const cache = new Map<string, StatementSync>();
function stmt(sql: string): StatementSync {
  let s = cache.get(sql);
  if (!s) { s = db.prepare(sql); cache.set(sql, s); }
  return s;
}
const bind = (ps: Param[]) => ps.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));

export function all<T = any>(sql: string, ...ps: Param[]): T[] { return stmt(sql).all(...bind(ps)) as T[]; }
export function get<T = any>(sql: string, ...ps: Param[]): T | undefined { return stmt(sql).get(...bind(ps)) as T | undefined; }
export function run(sql: string, ...ps: Param[]): { id: number; changes: number } {
  const r = stmt(sql).run(...bind(ps));
  return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
}
export function insert(table: string, row: Record<string, Param>): number {
  const keys = Object.keys(row);
  return run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => row[k])).id;
}
export function update(table: string, id: number, row: Record<string, Param>): void {
  const keys = Object.keys(row).filter((k) => row[k] !== undefined);
  if (!keys.length) return;
  run(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...keys.map((k) => row[k]), id);
}

let depth = 0;
/** 嵌套调用时并入外层事务，任何一步抛错整体回滚。 */
export function tx<T>(fn: () => T): T {
  if (depth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally { depth--; }
}
export function backupTo(file: string): void { db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`); }
export function closeDb(): void { cache.clear(); db.close(); }

const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, last_login_at TEXT);
  CREATE TABLE roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '', perms TEXT NOT NULL, builtin INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE user_roles (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE, PRIMARY KEY (user_id, role_id));
  CREATE TABLE sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
  CREATE TABLE tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT);
  CREATE TABLE customers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
  CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, customer_id INTEGER REFERENCES customers(id),
    status TEXT NOT NULL DEFAULT 'active', lead_id INTEGER REFERENCES users(id), summary TEXT NOT NULL DEFAULT '',
    due_date TEXT, archive_note TEXT, created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL, archived_at TEXT);
  CREATE TABLE requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, raw TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'feature', source TEXT NOT NULL DEFAULT 'customer', customer_id INTEGER REFERENCES customers(id),
    project_id INTEGER REFERENCES projects(id), submitter_id INTEGER NOT NULL REFERENCES users(id),
    urgency TEXT NOT NULL DEFAULT 'normal', urgency_reason TEXT NOT NULL DEFAULT '', expected_date TEXT,
    status TEXT NOT NULL DEFAULT 'new', priority INTEGER, acceptance TEXT NOT NULL DEFAULT '[]',
    questions TEXT NOT NULL DEFAULT '[]', decision_note TEXT NOT NULL DEFAULT '', decided_by INTEGER REFERENCES users(id),
    decided_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, closed_at TEXT);
  CREATE INDEX requests_status ON requests(status);
  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', acceptance TEXT NOT NULL DEFAULT '[]',
    project_id INTEGER REFERENCES projects(id), request_id INTEGER REFERENCES requests(id),
    assignee_id INTEGER REFERENCES users(id), status TEXT NOT NULL DEFAULT 'queued', rank REAL NOT NULL DEFAULT 0,
    priority INTEGER NOT NULL DEFAULT 2, estimate_days REAL, spent_days REAL NOT NULL DEFAULT 0, due_date TEXT,
    blocked_reason TEXT, result_note TEXT NOT NULL DEFAULT '', inserted INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    active_since TEXT, started_at TEXT, submitted_at TEXT, done_at TEXT);
  CREATE INDEX tasks_queue ON tasks(assignee_id, status, rank);
  CREATE INDEX tasks_request ON tasks(request_id);
  CREATE INDEX tasks_project ON tasks(project_id);
  CREATE TABLE interrupts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id), reason TEXT NOT NULL,
    requested_by INTEGER NOT NULL REFERENCES users(id), status TEXT NOT NULL DEFAULT 'pending', mode TEXT,
    displaced_task_id INTEGER REFERENCES tasks(id), delayed INTEGER NOT NULL DEFAULT 0, decided_by INTEGER REFERENCES users(id),
    decision_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, decided_at TEXT);
  CREATE TABLE docs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'note', body TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]', project_id INTEGER REFERENCES projects(id), task_id INTEGER REFERENCES tasks(id),
    author_id INTEGER REFERENCES users(id), updated_by INTEGER REFERENCES users(id), version INTEGER NOT NULL DEFAULT 1,
    hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE doc_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL REFERENCES docs(id), version INTEGER NOT NULL,
    title TEXT NOT NULL, body TEXT NOT NULL, editor_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL);
  CREATE TABLE assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'repo', location TEXT NOT NULL,
    version_ref TEXT NOT NULL DEFAULT '', build_notes TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]', project_id INTEGER REFERENCES projects(id), owner_id INTEGER REFERENCES users(id),
    check_status TEXT NOT NULL DEFAULT 'unknown', check_message TEXT NOT NULL DEFAULT '', checked_at TEXT,
    hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL, via TEXT NOT NULL DEFAULT 'web', created_at TEXT NOT NULL);
  CREATE INDEX comments_entity ON comments(entity, entity_id);
  CREATE TABLE files (
    id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL,
    mime TEXT NOT NULL, stored TEXT NOT NULL, uploader_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL);
  CREATE INDEX files_entity ON files(entity, entity_id);
  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, user_id INTEGER REFERENCES users(id),
    action TEXT NOT NULL, summary TEXT NOT NULL, via TEXT NOT NULL DEFAULT 'web', created_at TEXT NOT NULL);
  CREATE INDEX events_entity ON events(entity, entity_id);
  CREATE INDEX events_time ON events(created_at);
  CREATE TABLE notices (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL,
    link TEXT NOT NULL DEFAULT '', read_at TEXT, created_at TEXT NOT NULL);
  CREATE INDEX notices_user ON notices(user_id, read_at);
  `,
  `
  ALTER TABLE files ADD COLUMN thumb TEXT;
  ALTER TABLE files ADD COLUMN caption TEXT NOT NULL DEFAULT '';
  ALTER TABLE files ADD COLUMN inline INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE files ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE projects ADD COLUMN cover_file_id INTEGER REFERENCES files(id);
  `,
  `
  ALTER TABLE tasks ADD COLUMN reported INTEGER;
  ALTER TABLE tasks ADD COLUMN reported_at TEXT;
  ALTER TABLE comments ADD COLUMN progress INTEGER;
  `,
  // 团队没有“研发负责人”，“客户对接技术”就叫“技术”。改过名字的不动；还有人在用的旧角色留着，由管理员决定。
  `
  UPDATE roles SET name='技术', description='对接客户，提需求并跟进，参与验收' WHERE key='support' AND name='客户对接技术';
  UPDATE roles SET builtin=0 WHERE key='rd_lead';
  DELETE FROM roles WHERE key='rd_lead' AND id NOT IN (SELECT role_id FROM user_roles);
  `,
  // 软件版本存档、群机器人和待发的群消息
  `
  CREATE TABLE releases (
    id INTEGER PRIMARY KEY AUTOINCREMENT, brand TEXT NOT NULL, family TEXT NOT NULL, build TEXT NOT NULL, name TEXT NOT NULL,
    editions TEXT NOT NULL DEFAULT '[]', stages TEXT NOT NULL DEFAULT '[]', first_seen_at TEXT NOT NULL, UNIQUE (brand, family, build));
  CREATE TABLE robots (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL, hint TEXT NOT NULL, brands TEXT NOT NULL,
    created_at TEXT NOT NULL, last_at TEXT, last_error TEXT NOT NULL DEFAULT '');
  CREATE TABLE pushes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, robot_id INTEGER NOT NULL REFERENCES robots(id) ON DELETE CASCADE, body TEXT NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, sent_at TEXT);
  `,
  // 经验库
  `
  CREATE TABLE lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL DEFAULT 'bug', title TEXT NOT NULL, symptom TEXT NOT NULL DEFAULT '',
    cause TEXT NOT NULL DEFAULT '', fix TEXT NOT NULL DEFAULT '', signals TEXT NOT NULL DEFAULT '[]', fixed_version TEXT NOT NULL DEFAULT '',
    tech_note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'ready', task_id INTEGER REFERENCES tasks(id), request_id INTEGER REFERENCES requests(id),
    owner_id INTEGER REFERENCES users(id), seed TEXT UNIQUE, hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE lesson_uses (
    id INTEGER PRIMARY KEY AUTOINCREMENT, lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, ok INTEGER NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX lesson_uses_lesson ON lesson_uses(lesson_id);
  `,
  // 公司文档归档、聊天
  `
  CREATE TABLE archives (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other', note TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]',
    customer_id INTEGER REFERENCES customers(id), project_id INTEGER REFERENCES projects(id), doc_date TEXT, scope TEXT NOT NULL DEFAULT 'all', scope_ids TEXT NOT NULL DEFAULT '[]',
    owner_id INTEGER NOT NULL REFERENCES users(id), hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE archive_texts (file_id INTEGER PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE, archive_id INTEGER NOT NULL REFERENCES archives(id) ON DELETE CASCADE, hash TEXT NOT NULL, text TEXT NOT NULL);
  CREATE INDEX archive_texts_archive ON archive_texts(archive_id);
  CREATE INDEX archive_texts_hash ON archive_texts(hash);
  CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', direct_key TEXT UNIQUE, created_by INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL);
  CREATE TABLE chat_members (
    chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read INTEGER NOT NULL DEFAULT 0, muted INTEGER NOT NULL DEFAULT 0, joined_at TEXT NOT NULL, PRIMARY KEY (chat_id, user_id));
  CREATE INDEX chat_members_user ON chat_members(user_id);
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id), body TEXT NOT NULL DEFAULT '',
    file_ids TEXT NOT NULL DEFAULT '[]', reply_to INTEGER, recalled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE INDEX messages_chat ON messages(chat_id, id);
  CREATE TABLE lan_devices (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, pub TEXT NOT NULL, seen_at TEXT NOT NULL);
  `,
  // 同一个人平时就是几件一起推进：上限放宽到 5 件，不再强制按顺序开始。工期写上依据。
  `
  ALTER TABLE tasks ADD COLUMN estimate_note TEXT NOT NULL DEFAULT '';
  UPDATE settings SET value='5' WHERE key='wip_limit' AND CAST(value AS INTEGER)<5;
  UPDATE settings SET value='false' WHERE key='strict_order';
  UPDATE roles SET description='承接任务，沉淀源码和文档' WHERE key='dev' AND description='按顺序完成任务，沉淀源码和文档';
  `,
  // 探索：新方向和往里发的内容
  `
  CREATE TABLE explorations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT 'trying', tags TEXT NOT NULL DEFAULT '[]',
    owner_id INTEGER NOT NULL REFERENCES users(id), hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE explore_members (
    explore_id INTEGER NOT NULL REFERENCES explorations(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, joined_at TEXT NOT NULL, PRIMARY KEY (explore_id, user_id));
  CREATE TABLE explore_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, explore_id INTEGER NOT NULL REFERENCES explorations(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL DEFAULT 'progress',
    title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, via TEXT NOT NULL DEFAULT 'web', hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE INDEX explore_posts_explore ON explore_posts(explore_id, id);
  CREATE TABLE explore_likes (
    post_id INTEGER NOT NULL REFERENCES explore_posts(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (post_id, user_id));
  `,
  // 待发版：预计随哪个产品的哪一版发，实际随哪一版发了
  `
  ALTER TABLE tasks ADD COLUMN ready_at TEXT;
  ALTER TABLE tasks ADD COLUMN release_product TEXT;
  ALTER TABLE tasks ADD COLUMN release_to TEXT NOT NULL DEFAULT '';
  ALTER TABLE tasks ADD COLUMN released_in TEXT NOT NULL DEFAULT '';
  `,
  // 可见范围：研发和技术不再默认看到所有人的，另外可以指定谁能看
  `
  CREATE TABLE viewers (
    entity TEXT NOT NULL, entity_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, added_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, PRIMARY KEY (entity, entity_id, user_id));
  CREATE INDEX viewers_user ON viewers(user_id, entity);
  UPDATE roles SET perms=(SELECT json_group_array(j.value) FROM json_each(roles.perms) j WHERE j.value<>'request.view_all') WHERE key IN ('dev','support');
  `,
];

db.exec('CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)');
const current = get<{ v: number }>('SELECT v FROM schema_version')?.v ?? 0;
for (let i = current; i < MIGRATIONS.length; i++) {
  tx(() => {
    db.exec(MIGRATIONS[i]);
    db.exec('DELETE FROM schema_version');
    run('INSERT INTO schema_version (v) VALUES (?)', i + 1);
  });
}

export function setting<T>(key: string, fallback: T): T {
  const r = get<{ value: string }>('SELECT value FROM settings WHERE key=?', key);
  return r ? (JSON.parse(r.value) as T) : fallback;
}
export function setSetting(key: string, value: unknown): void {
  run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value));
}
