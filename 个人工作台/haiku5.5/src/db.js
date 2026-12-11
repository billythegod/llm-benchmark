import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Version of the SQLite schema, stored in PRAGMA user_version.
export const SCHEMA_VERSION = 1;

const SCHEMA_V1 = `
CREATE TABLE tasks (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
  priority     TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('high', 'medium', 'low', 'none')),
  project      TEXT NOT NULL DEFAULT '',
  tags         TEXT NOT NULL DEFAULT '[]',
  due_date     TEXT,
  position     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX idx_tasks_status ON tasks (status, position);

CREATE TABLE task_items (
  id         TEXT PRIMARY KEY,
  task_id    TEXT NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  text       TEXT NOT NULL,
  done       INTEGER NOT NULL DEFAULT 0,
  position   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_task_items_task ON task_items (task_id, position);

CREATE TABLE todos (
  id           TEXT PRIMARY KEY,
  text         TEXT NOT NULL,
  day          TEXT NOT NULL,
  done         INTEGER NOT NULL DEFAULT 0,
  position     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX idx_todos_day ON todos (day, position);

CREATE TABLE notes (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL DEFAULT '',
  project    TEXT NOT NULL DEFAULT '',
  tags       TEXT NOT NULL DEFAULT '[]',
  pinned     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_notes_order ON notes (pinned, updated_at);
`;

function migrate(db) {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  if (current > SCHEMA_VERSION) {
    throw new Error(`数据库版本 ${current} 高于当前程序支持的版本 ${SCHEMA_VERSION}，请先升级工作台。`);
  }
  if (current === SCHEMA_VERSION) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    if (current < 1) db.exec(SCHEMA_V1);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Opens (or creates) the workbench database inside dataDir and applies migrations. */
export function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'workbench.db');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  migrate(db);
  return { db, file };
}

/** Writes a consistent copy of the live database to backupDir/fileName. */
export function writeBackup(db, backupDir, fileName) {
  fs.mkdirSync(backupDir, { recursive: true });
  const target = path.join(backupDir, fileName);
  if (fs.existsSync(target)) throw new Error(`备份文件已存在：${fileName}`);
  db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  return target;
}

/** Keeps the newest `keep` backups whose file name starts with prefix. */
export function pruneBackups(backupDir, prefix, keep) {
  if (!fs.existsSync(backupDir)) return;
  const files = fs
    .readdirSync(backupDir)
    .filter((name) => name.startsWith(prefix) && name.endsWith('.db'))
    .sort();
  for (const name of files.slice(0, Math.max(0, files.length - keep))) {
    fs.rmSync(path.join(backupDir, name), { force: true });
  }
}
