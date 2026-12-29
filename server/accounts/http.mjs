import { Server } from 'node:http'

export class RequestError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

// http.Server.listen 省略 host 会绑定通配地址。只开放回环 TCP 端口。
export class LoopbackServer extends Server {
  listen(port = 0, host, callback) {
    if (typeof host === 'function') {
      callback = host
      host = undefined
    }
    if (typeof port === 'object' && port !== null) {
      host = port.host
      port = port.port
    }
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new TypeError('监听端口无效。')
    if (host === undefined || host === 'localhost') host = '127.0.0.1'
    if (host !== '127.0.0.1' && host !== '::1') throw new TypeError('账号服务只允许监听回环地址。')
    return super.listen(port, host, callback)
  }
}

export function publicOrigin(value) {
  const url = new URL(value)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new TypeError('请指定游戏的 HTTPS 来源，本机回环调试可使用 HTTP。')
  }
  return url.origin
}

export function checkOrigin(req, origin) {
  // 浏览器同源 GET 可以省略 Origin。所有变更都必须带上预先配置的游戏来源。
  const source = req.headers.origin
  const site = req.headers['sec-fetch-site']
  if (
    ((req.method !== 'GET' || source !== undefined) && source !== origin) ||
    (site !== undefined && site !== 'same-origin')
  ) {
    throw new RequestError(403, 'invalid_origin', '请从游戏所在的页面发起请求。')
  }
}

const jsonType = /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i

export async function readBody(req, fields, limit) {
  if (
    req.headersDistinct['content-type']?.length !== 1 ||
    !jsonType.test(req.headers['content-type']) ||
    req.headers['content-encoding'] !== undefined
  ) {
    throw new RequestError(415, 'json_required', '请发送 UTF-8 编码的 JSON 数据。')
  }
  const capacity = Number(req.headers['content-length'] ?? limit)
  if (capacity > limit) throw new RequestError(413, 'body_too_large', '请求内容过大。')
  const bytes = Buffer.alloc(capacity)
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    if (length + chunk.length > capacity) {
      throw new RequestError(413, 'body_too_large', '请求内容过大。')
    }
    chunk.copy(bytes, length)
    length += chunk.length
  }

  let data
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length))
    data = JSON.parse(text)
  } catch {
    throw new RequestError(400, 'invalid_json', '无法读取请求中的 JSON 数据。')
  }
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).length !== fields.length ||
    fields.some((key) => !Object.hasOwn(data, key))
  ) {
    throw new RequestError(400, 'invalid_fields', '请检查请求字段。')
  }
  return data
}

export function respond(res, status, result) {
  const payload = JSON.stringify(result)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  })
  res.end(payload)
}

export function respondError(req, res, error) {
  if (res.destroyed) return
  if (!req.complete) {
    res.setHeader('Connection', 'close')
    req.resume()
  }
  if (error instanceof RequestError) {
    if (error.status === 429) res.setHeader('Retry-After', '60')
    if (error.status === 503) res.setHeader('Retry-After', '2')
    respond(res, error.status, { error: error.code, message: error.message })
  } else {
    respond(res, 500, { error: 'internal_error', message: '账号服务暂时不可用，请稍后重试。' })
  }
}
