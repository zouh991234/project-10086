import { DatabaseSync } from 'node:sqlite'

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
  PRAGMA application_id = 0x59444143;
  PRAGMA user_version = 1;`,
  `CREATE TABLE saves (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    data TEXT NOT NULL CHECK (
      length(CAST(data AS BLOB)) <= 262144 AND json_valid(data) AND json_type(data) = 'object'
    )
  ) STRICT;
  PRAGMA user_version = 2;`,
]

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
      } else if (app !== 0x59444143 || version < 0 || version > migrations.length) {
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
