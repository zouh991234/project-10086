import { transaction } from './database.mjs'
import { RequestError } from './http.mjs'

export const saveLimit = 256 * 1024

function invalidSave() {
  return new RequestError(400, 'invalid_save', '存档内容无效，请检查后重试。')
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

// 限制结构深度，并在序列化前拦住非有限数值和会被 JSON 静默丢弃的字段。
function checkJson(value, depth) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) {
    return
  }
  if (depth >= 64 || (!Array.isArray(value) && !isPlainObject(value))) throw invalidSave()
  for (const child of Array.isArray(value) ? value : Object.values(value)) checkJson(child, depth + 1)
}

function encode(save) {
  if (!isPlainObject(save)) throw invalidSave()
  checkJson(save, 0)
  const encoded = JSON.stringify(save)
  if (Buffer.byteLength(encoded) > saveLimit) {
    throw new RequestError(413, 'save_too_large', '存档不能超过 256 KiB。')
  }
  return encoded
}

function canonicalSave(save, previous, validateSave) {
  const encoded = encode(save)
  if (!validateSave) return encoded
  try {
    const normalized = validateSave(save, previous)
    if (normalized instanceof Promise) {
      // 异步返回违反校验契约。拒绝整次写入，也不把稍后的拒绝原因交给进程日志。
      normalized.catch(() => {})
      throw invalidSave()
    }
    return encode(normalized)
  } catch {
    throw invalidSave()
  }
}

function conflict() {
  return new RequestError(409, 'revision_conflict', '存档已在其他页面或设备更新，请重新同步。')
}

export function createSaves(db, accounts, validateSave) {
  const select = db.prepare('SELECT revision, data FROM saves WHERE account_id = ?')
  const insert = db.prepare(`
    INSERT INTO saves(account_id, revision, data) VALUES (?, 1, ?)
    ON CONFLICT(account_id) DO NOTHING
  `)
  const update = db.prepare(`
    UPDATE saves SET revision = revision + 1, data = ? WHERE account_id = ? AND revision = ?
  `)

  function read(digest, playerId) {
    const user = accounts.requireUser(digest, playerId)
    const row = select.get(user.id)
    return row ? { revision: row.revision, save: JSON.parse(row.data) } : { revision: 0, save: null }
  }

  function write(digest, playerId, { revision, save }) {
    const previous = read(digest, playerId)
    if (!Number.isSafeInteger(revision) || revision < 0 || revision === Number.MAX_SAFE_INTEGER) {
      throw new RequestError(400, 'invalid_revision', '存档版本号无效。')
    }
    if (previous.revision !== revision) throw conflict()
    const encoded = canonicalSave(save, previous.save, validateSave)

    // 校验时不持有写锁。提交时复核身份，并由同一条 SQL 比较旧版本和写入新版本。
    transaction(db, () => {
      const user = accounts.requireUser(digest, playerId)
      const result = revision === 0 ? insert.run(user.id, encoded) : update.run(encoded, user.id, revision)
      if (!result.changes) throw conflict()
    })
    return { revision: revision + 1, save: JSON.parse(encoded) }
  }

  return { read, write }
}
