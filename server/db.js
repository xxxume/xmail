// SQLite 数据库初始化（better-sqlite3 同步 API）
import Database from 'better-sqlite3';
import path from 'node:path';
import { DATA_DIR } from './config.js';

export const db = new Database(path.join(DATA_DIR, 'xmail.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user',      -- admin | user
  disabled      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  json       TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  imap_host     TEXT NOT NULL,
  imap_port     INTEGER NOT NULL DEFAULT 993,
  imap_secure   INTEGER NOT NULL DEFAULT 1,
  smtp_host     TEXT NOT NULL,
  smtp_port     INTEGER NOT NULL DEFAULT 465,
  smtp_secure   INTEGER NOT NULL DEFAULT 1,
  username      TEXT NOT NULL,
  password_enc  TEXT NOT NULL,
  color         TEXT NOT NULL DEFAULT 'blue',
  created_at    INTEGER NOT NULL,
  last_sync_at  INTEGER,
  sync_error    TEXT
);
CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id);

CREATE TABLE IF NOT EXISTS messages (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id      INTEGER NOT NULL,
  folder          TEXT NOT NULL,                   -- inbox | sent | drafts | trash
  prev_folder     TEXT,                            -- 软删除前所在文件夹
  uid             INTEGER,                         -- IMAP UID，本地草稿为 NULL
  message_id      TEXT,
  subject         TEXT NOT NULL DEFAULT '',
  from_name       TEXT NOT NULL DEFAULT '',
  from_addr       TEXT NOT NULL DEFAULT '',
  to_addrs        TEXT NOT NULL DEFAULT '',
  cc_addrs        TEXT NOT NULL DEFAULT '',
  bcc_addrs       TEXT NOT NULL DEFAULT '',
  date            INTEGER NOT NULL,
  snippet         TEXT NOT NULL DEFAULT '',
  body_text       TEXT NOT NULL DEFAULT '',
  body_html       TEXT NOT NULL DEFAULT '',
  seen            INTEGER NOT NULL DEFAULT 0,
  size            INTEGER NOT NULL DEFAULT 0,
  has_attachments INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_user_folder ON messages(user_id, folder, date DESC);
CREATE INDEX IF NOT EXISTS idx_messages_account ON messages(account_id, folder);
CREATE UNIQUE INDEX IF NOT EXISTS uq_messages_uid
  ON messages(account_id, folder, uid) WHERE uid IS NOT NULL;

CREATE TABLE IF NOT EXISTS attachments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id   INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  filename     TEXT NOT NULL DEFAULT 'attachment',
  mime         TEXT NOT NULL DEFAULT 'application/octet-stream',
  size         INTEGER NOT NULL DEFAULT 0,
  storage_path TEXT NOT NULL DEFAULT '',           -- 相对于数据目录的路径，邮件附件的二进制内容
  content_id   TEXT
);
CREATE INDEX IF NOT EXISTS idx_attachments_message ON attachments(message_id);

CREATE TABLE IF NOT EXISTS sync_state (
  account_id  INTEGER NOT NULL,
  folder      TEXT NOT NULL,
  uidvalidity TEXT,
  last_uid    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, folder)
);
`);

// 删除过期的登录会话，服务启动时执行一次
db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
