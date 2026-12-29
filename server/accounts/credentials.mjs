import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { RequestError } from './http.mjs'

export function checkName(name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_]{4,20}$/.test(name)) {
    throw new RequestError(400, 'invalid_name', '账号名须为 4 至 20 位英文字母、数字或下划线。')
  }
}

export function checkPassword(password) {
  if (typeof password === 'string' && password.isWellFormed()) {
    const length = [...password].length
    if (length >= 10 && length <= 128) return
  }
  throw new RequestError(400, 'invalid_password', '口令须为 10 至 128 个字符，可包含中文和空格。')
}

// 只运行一项口令计算，最多再等候两项。所有回环请求共享总额，不信任转发头里的地址。
export function passwordGuard() {
  const attempts = new Map()
  const waiting = []
  let resetAt = 0
  let total = 0
  let active = false
  return async (name, operation) => {
    const now = Date.now()
    if (now >= resetAt) {
      resetAt = now + 60_000
      total = 0
      attempts.clear()
    }
    const key = name.toLowerCase()
    const count = attempts.get(key) ?? 0
    if (count >= 12 || total >= 60) {
      throw new RequestError(429, 'rate_limited', '操作过于频繁，请稍后再试。')
    }
    if (waiting.length >= 2) {
      throw new RequestError(503, 'account_busy', '账号服务繁忙，请稍后再试。')
    }
    attempts.set(key, count + 1)
    total++
    if (active) await new Promise((resolve) => waiting.push(resolve))
    active = true
    try {
      return await operation()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else active = false
    }
  }
}

// 第 1 版口令参数固定。更换参数时需保留旧格式的验证路径。
function derive(password, salt) {
  return new Promise((resolve, reject) => {
    const options = { N: 2 ** 14, r: 8, p: 5, maxmem: 32 * 1024 * 1024 }
    scrypt(password, salt, 32, options, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export async function newCredentials(password) {
  const salt = randomBytes(16)
  return { salt, hash: await derive(password, salt) }
}

export async function verifyPassword(password, account) {
  // 账号不存在时也做一次相同成本的口令计算，并使用同一失败提示。
  const key = await derive(password, account?.salt ?? randomBytes(16))
  if (!timingSafeEqual(key, account?.password_hash ?? Buffer.alloc(32)) || !account) {
    throw new RequestError(401, 'invalid_credentials', '账号名或口令不正确。')
  }
}

export const sessionSeconds = 7 * 24 * 60 * 60

export function sessionDigest(token) {
  return createHash('sha256').update(token).digest()
}

export function sessionCookie(secure) {
  const prefix = secure ? '__Host-yadeng_session=' : 'yadeng_session='
  return {
    read(header = '') {
      const matches = header
        .split(';')
        .map((part) => part.trim())
        .filter((part) => part.startsWith(prefix))
      if (matches.length !== 1) return null
      const token = matches[0].slice(prefix.length)
      return /^[A-Za-z0-9_-]{43}$/.test(token) ? sessionDigest(token) : null
    },
    set(res, token = '') {
      const age = token ? sessionSeconds : 0
      const flags = `Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`
      res.setHeader('Set-Cookie', `${prefix}${token}; ${flags}`)
    },
  }
}
