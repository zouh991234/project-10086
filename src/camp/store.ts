import type { StoragePort } from '../storage/profile'
import {
  applyCollection,
  type CollectionAction,
  type CollectionResult,
  createCollection,
  decodeCollection,
} from './collection'

export const CAMP_KEY = 'project10086.camp'

/** 玩家空间由 PlayerSlot 选择。出战、首礼、星露和领取记录共用一次写入。 */
export class CampStore {
  state = createCollection()
  warning = ''
  private closed = false
  private last: string | null = null

  constructor(private readonly port: StoragePort) {
    this.refresh()
  }

  refresh(): void {
    if (this.closed) return
    let raw: string | null
    try {
      raw = this.port.getItem(CAMP_KEY)
    } catch {
      this.warning = '无法读取小队存档，请检查本机存储后重试'
      return
    }
    if (raw !== this.last) {
      try {
        this.state = decodeCollection(raw)
      } catch {
        this.warning = '小队存档损坏或版本不兼容，原档已保留'
        return
      }
      this.last = raw
    }
    this.warning = ''
  }

  apply(action: CollectionAction, nowMs = Date.now()): CollectionResult {
    const fail = (message: string): CollectionResult => ({ ok: false, state: this.state, dew: 0, message })
    if (this.closed) return fail('小队档案已关闭')

    // 别页可能已领取、换人或确认模拟充值。按最新档案判定，不把旧余额加回去。
    this.refresh()
    if (this.warning) return fail(this.warning)
    const result = applyCollection(this.state, action, nowMs)
    if (!result.ok) return result
    const raw = JSON.stringify(result.state)
    try {
      this.port.setItem(CAMP_KEY, raw)
    } catch {
      this.warning = '小队进度未保存，请检查当前账号和本机存储后重试'
      return fail(this.warning)
    }
    this.state = result.state
    this.last = raw
    return result
  }

  close(): void {
    this.closed = true
  }
}
