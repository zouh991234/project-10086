import {
  type CloudVersion,
  type PlayerId,
  type PlayerSave,
  type Proof,
  PROOF_VERSION,
  isPlayer,
  isPlayerSave,
  object,
} from './schema'

const routes = {
  session: ['GET', 'session'],
  login: ['POST', 'login'],
  register: ['POST', 'register'],
  logout: ['POST', 'logout'],
  password: ['POST', 'password'],
  delete: ['POST', 'delete'],
  readSave: ['GET', 'save'],
  writeSave: ['PUT', 'save'],
  getPrivacy: ['GET', 'privacy'],
  sendPrivacy: ['POST', 'privacy'],
} as const

type Action = keyof typeof routes
type Reply = { status: number; data: unknown }
export type Transport = (action: Action, body: object | null, playerId: string | null) => Promise<Reply>
declare global {
  interface Window {
    yadengAccount?: { request: Transport }
  }
}

export class AccountError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export function gameTransport(): Transport | undefined {
  if (window.yadengAccount) return window.yadengAccount.request
  // 普通静态包不探测网络。仅部署时显式启用同源服务，游戏不能指定第三方地址。
  const path = document.querySelector<HTMLMetaElement>('meta[name="game-api"]')?.content
  if (path !== './api/v1/') return
  const base = new URL(path, location.href)
  return async (action, body, playerId) => {
    const [method, endpoint] = routes[action]
    const headers: Record<string, string> = {}
    if (playerId) headers['X-Player-Id'] = playerId
    if (body) headers['Content-Type'] = 'application/json'
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), action === 'session' ? 3500 : 15000)
    try {
      const response = await fetch(new URL(endpoint, base), {
        method,
        mode: 'same-origin',
        credentials: 'same-origin',
        headers,
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
        body: body ? JSON.stringify(body) : undefined,
      })
      if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        throw new AccountError('unavailable', '账号服务暂时不可用，请稍后再试')
      }
      return { status: response.status, data: await response.json() }
    } finally {
      window.clearTimeout(timeout)
    }
  }
}

export interface CloudPort {
  read(id: string): Promise<CloudVersion>
  write(id: string, revision: number, save: PlayerSave, proof?: Proof): Promise<CloudVersion>
}

function unexpected(): never {
  throw new AccountError('incompatible', '账号数据版本不兼容，请更新游戏后再试')
}

function versioned(data: unknown): CloudVersion {
  if (
    !object(data) ||
    typeof data.revision !== 'number' ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 0
  )
    unexpected()
  const proofVersion = data.proofVersion === PROOF_VERSION ? PROOF_VERSION : undefined
  if (data.revision === 0 && data.save === null) return { revision: 0, save: null, proofVersion }
  if (data.revision === 0 || !isPlayerSave(data.save)) unexpected()
  return { revision: data.revision, save: data.save, proofVersion }
}

export class Accounts implements CloudPort {
  constructor(private readonly request: Transport) {}

  private async send(action: Action, body: object | null = null, id: string | null = null) {
    let response: Reply
    try {
      response = await this.request(action, body, id)
    } catch (error) {
      if (error instanceof AccountError) throw error
      throw new AccountError('offline', '连接未完成，请联网后重试')
    }
    const { status, data } = response
    if (!object(data)) unexpected()
    if (status !== 200) {
      if (typeof data.error !== 'string' || typeof data.message !== 'string') unexpected()
      throw new AccountError(data.error, data.message)
    }
    return data
  }

  async current() {
    const { user } = await this.send('session')
    if (user !== null && !isPlayer(user)) unexpected()
    return user
  }

  async signIn(action: 'register' | 'login', name: string, password: string): Promise<PlayerId> {
    const { user } = await this.send(action, { name: name.trim(), password })
    if (!isPlayer(user)) unexpected()
    return user
  }

  async change(
    action: 'logout' | 'delete' | 'password',
    id: string,
    password?: string,
    newPassword?: string,
  ) {
    const body = action === 'logout' ? {} : action === 'delete' ? { password } : { password, newPassword }
    const reply = await this.send(action, body, id)
    if (reply.ok !== true) unexpected()
  }

  async privacy(id: string, kind?: PrivacyKind | 'cancel'): Promise<PrivacyTicket | null> {
    const { request: r } = await this.send(kind ? 'sendPrivacy' : 'getPrivacy', kind ? { kind } : null, id)
    if (r === null) return null
    if (
      !object(r) ||
      typeof r.id !== 'string' ||
      typeof r.kind !== 'string' ||
      !Object.hasOwn(requestKinds, r.kind) ||
      typeof r.createdAt !== 'number' ||
      !Number.isSafeInteger(r.createdAt) ||
      (r.status !== 'open' && r.status !== 'answered') ||
      (r.answer !== undefined && typeof r.answer !== 'string')
    )
      unexpected()
    return r as PrivacyTicket
  }

  async read(id: string) {
    return versioned(await this.send('readSave', null, id))
  }
  async write(id: string, revision: number, save: PlayerSave, proof?: Proof) {
    const response = versioned(
      await this.send('writeSave', { revision, save: proof ? { ...save, proof } : save }, id),
    )
    if (!response.save || response.revision !== revision + 1) unexpected()
    return response
  }
}

export const requestKinds = {
  access: '查阅我的信息',
  correct: '更正我的信息',
  remove: '申请删除信息',
  other: '其他隐私问题',
}
export type PrivacyKind = keyof typeof requestKinds
export type PrivacyTicket = {
  id: string
  kind: PrivacyKind
  createdAt: number
  status: 'open' | 'answered'
  answer?: string
}
