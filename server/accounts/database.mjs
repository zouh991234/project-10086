import { lstatSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

const application = 0x59444143

// 只在同步操作中持有写锁。口令计算和读取请求体均在事务外完成。
export function transaction(db, operation) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

const migrations = [
  `CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    salt BLOB NOT NULL CHECK (length(salt) = 16),
    password_hash BLOB NOT NULL CHECK (length(password_hash) = 32)
  ) STRICT;
  CREATE TABLE sessions (
    digest BLOB PRIMARY KEY CHECK (length(digest) = 32),
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_by_account ON sessions(account_id);
  CREATE INDEX sessions_by_expiry ON sessions(expires_at);
  PRAGMA application_id = ${application};
  PRAGMA user_version = 1;`,
  `CREATE TABLE saves (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    data TEXT NOT NULL CHECK (
      length(CAST(data AS BLOB)) <= 262144 AND json_valid(data) AND json_type(data) = 'object'
    )
  ) STRICT;
  PRAGMA user_version = 2;`,
  `CREATE TABLE privacy_requests (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    id TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('access', 'correct', 'remove', 'other')),
    created_at INTEGER NOT NULL CHECK (created_at > 0),
    answer TEXT CHECK (length(answer) BETWEEN 1 AND 180)
  ) STRICT;
  CREATE INDEX privacy_open ON privacy_requests(created_at) WHERE answer IS NULL;
  PRAGMA user_version = 3;`,
]

// 人工处理工单只打开现有当前版本的库，避免路径写错时创建新库或顺便执行迁移。
export function openDesk(path, readOnly) {
  if (!lstatSync(path).isFile()) throw new Error('请选择已有账号库')
  const db = new DatabaseSync(path, { readOnly, timeout: 1000 })
  try {
    if (
      db.prepare('PRAGMA application_id').get().application_id !== application ||
      db.prepare('PRAGMA user_version').get().user_version !== migrations.length
    ) {
      throw new Error('请确认账号库已由服务完成迁移')
    }
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function openDatabase(path) {
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 1000 })
  try {
    db.exec('PRAGMA secure_delete = ON')
    transaction(db, () => {
      const { user_version: version } = db.prepare('PRAGMA user_version').get()
      const { application_id: app } = db.prepare('PRAGMA application_id').get()
      if (version === 0) {
        if (app !== 0 || db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
          throw new Error('请指定空库或已有的芽灯账号库。')
        }
      } else if (app !== application || version < 0 || version > migrations.length) {
        throw new Error('账号库标识或版本不兼容。')
      }
      for (const migration of migrations.slice(version)) db.exec(migration)
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now())
    })
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
