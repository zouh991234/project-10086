import { randomBytes, randomUUID } from 'node:crypto'
import {
  checkName,
  checkPassword,
  newCredentials,
  passwordGuard,
  sessionDigest,
  sessionSeconds,
  verifyPassword,
} from './credentials.mjs'
import { transaction } from './database.mjs'
import { RequestError } from './http.mjs'

function expired() {
  return new RequestError(401, 'login_required', '请重新登录。')
}

export function createAccounts(db) {
  const guard = passwordGuard()
  const byName = db.prepare('SELECT id, name, salt, password_hash FROM accounts WHERE name = ?')
  const byId = db.prepare('SELECT id, salt, password_hash FROM accounts WHERE id = ?')
  const bySession = db.prepare(`
    SELECT a.id, a.name FROM sessions s JOIN accounts a ON a.id = s.account_id
    WHERE s.digest = ? AND s.expires_at > ?
  `)
  const revoke = db.prepare('DELETE FROM sessions WHERE digest = ?')
  const purge = db.prepare('DELETE FROM sessions WHERE expires_at <= ?')
  let nextPurge = Date.now() + 60_000

  function purgeExpired() {
    const now = Date.now()
    if (now >= nextPurge) {
      purge.run(now)
      nextPurge = now + 60_000
    }
  }

  function current(digest) {
    return digest ? (bySession.get(digest, Date.now()) ?? null) : null
  }

  function requireUser(digest, playerId) {
    const user = current(digest)
    if (!user) throw expired()
    if (user.id !== playerId) {
      throw new RequestError(403, 'player_mismatch', '账号信息已变化，请重新同步后再操作。')
    }
    return user
  }

  function issue(user, oldDigest) {
    const token = randomBytes(32).toString('base64url')
    if (oldDigest) revoke.run(oldDigest)
    db.prepare('INSERT INTO sessions(digest, account_id, expires_at) VALUES (?, ?, ?)').run(
      sessionDigest(token),
      user.id,
      Date.now() + sessionSeconds * 1000,
    )
    return { user: { id: user.id, name: user.name }, token }
  }

  function register({ name, password }, digest) {
    checkName(name)
    checkPassword(password)
    return guard(name, async () => {
      const { salt, hash } = await newCredentials(password)
      const id = randomUUID()
      return transaction(db, () => {
        const inserted = db
          .prepare(`
          INSERT INTO accounts(id, name, salt, password_hash) VALUES (?, ?, ?, ?)
          ON CONFLICT(name) DO NOTHING
        `)
          .run(id, name, salt, hash)
        if (!inserted.changes) throw new RequestError(409, 'name_taken', '该账号名已被使用。')
        return issue({ id, name }, digest)
      })
    })
  }

  // 每次更换口令都会生成新盐。计算期间若已改密或注销，旧凭据不能再授权。
  function checkUnchanged(account) {
    if (!db.prepare('SELECT 1 FROM accounts WHERE id = ? AND salt = ?').get(account.id, account.salt)) {
      throw expired()
    }
  }

  function login({ name, password }, digest) {
    checkName(name)
    checkPassword(password)
    return guard(name, async () => {
      const account = byName.get(name)
      await verifyPassword(password, account)
      return transaction(db, () => {
        checkUnchanged(account)
        return issue(account, digest)
      })
    })
  }

  function changeAccount(action, { password, newPassword }, digest, playerId) {
    const user = requireUser(digest, playerId)
    checkPassword(password)
    if (action !== 'delete') checkPassword(newPassword)
    return guard(user.name, async () => {
      const account = byId.get(user.id)
      await verifyPassword(password, account)
      const replacement = action === 'delete' ? null : await newCredentials(newPassword)
      transaction(db, () => {
        requireUser(digest, playerId)
        checkUnchanged(account)
        if (action === 'delete') {
          db.prepare('DELETE FROM accounts WHERE id = ?').run(account.id)
        } else {
          db.prepare('UPDATE accounts SET salt = ?, password_hash = ? WHERE id = ?').run(
            replacement.salt,
            replacement.hash,
            account.id,
          )
          db.prepare('DELETE FROM sessions WHERE account_id = ? AND digest <> ?').run(account.id, digest)
        }
      })
    })
  }

  function logout(digest, playerId) {
    // 旧客户端省略玩家编号时仍可退出。已过期的会话也允许清空本机 Cookie。
    if (playerId !== undefined && current(digest)) requireUser(digest, playerId)
    if (digest) revoke.run(digest)
  }

  return { purgeExpired, current, requireUser, register, login, changeAccount, logout }
}
