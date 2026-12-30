import type { StoragePort } from '../storage/profile'

export const NOTICES_KEY = 'project10086.notices'

// 每天一条可保留十年以上。即便每个标识都占满 80 个字符，整份记录仍能读回。
const maxNotices = 4096

function validId(id: unknown): id is string {
  // 首期活动沿用小队档的 noticeRead，不在两份档案间同步。
  return typeof id === 'string' && id !== 'star-crown' && /^[a-z0-9._-]{1,80}$/.test(id)
}

function decode(raw: string | null): Set<string> {
  if (raw === null) return new Set()
  if (raw.length > 512 * 1024) throw new Error('公告记录过长')
  const data: unknown = JSON.parse(raw)
  if (
    typeof data !== 'object' ||
    data === null ||
    Object.keys(data).length !== 2 ||
    !('version' in data) ||
    data.version !== 1 ||
    !('read' in data) ||
    !Array.isArray(data.read) ||
    data.read.length > maxNotices ||
    !data.read.every(validId)
  )
    throw new Error('公告记录格式无效')
  const ids = new Set<string>(data.read)
  if (ids.size !== data.read.length) throw new Error('公告记录重复')
  return ids
}

export class NoticeBook {
  private read = new Set<string>()
  private last: string | null = null
  private closed = false

  constructor(private readonly port?: StoragePort) {
    this.refresh()
  }

  has(id: string): boolean {
    return this.read.has(id)
  }

  private reload(): boolean {
    if (this.closed) return false
    if (!this.port) return true
    try {
      const raw = this.port.getItem(NOTICES_KEY)
      if (raw !== this.last) {
        this.read = decode(raw)
        this.last = raw
      }
      return true
    } catch {
      // 保留上次读到的有效记录，不能用它覆盖当前无法读取的原档。
      return false
    }
  }

  refresh(): void {
    this.reload()
  }

  /** 由宿主在 writeCamp 内调用。另一页已读同一条也算成功，无需再写。 */
  mark(id: string): boolean {
    if (!validId(id) || !this.reload()) return false
    if (this.read.has(id)) return true
    if (this.read.size >= maxNotices) return false
    if (this.port) {
      const raw = JSON.stringify({ version: 1, read: [...this.read, id] })
      try {
        this.port.setItem(NOTICES_KEY, raw)
      } catch {
        return false
      }
      this.last = raw
    }
    this.read.add(id)
    return true
  }

  close(): void {
    this.closed = true
    this.read.clear()
    this.last = null
  }
}
