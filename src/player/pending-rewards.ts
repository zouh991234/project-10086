import { type Collection, campDay, hasHero } from '../camp/collection'
import { LEVELS } from '../core/content'
import { type HeroId, isHeroId } from '../core/hero'
import { writeCamp } from '../platform/camp-write'
import { object } from './schema'
import type { LocalPort, PlayerSlot } from './slot'

export const PENDING_REWARDS_PREFIX = 'project10086.pendingRewards.'
export type PendingWin = { hero: HeroId; levelId: string; wonAt: number }

const maxWins = 64
const maxChars = 8 * 1024
const cleanupWarning = '星露已到账，待发记录未能清理，下次回营会再试'

function keyOf(win: PendingWin) {
  return `${PENDING_REWARDS_PREFIX}${win.wonAt}.${win.hero}.${win.levelId}`
}

function validWin(value: unknown): value is PendingWin {
  return (
    object(value) &&
    value.version === 1 &&
    Object.keys(value).length === 4 &&
    isHeroId(value.hero) &&
    LEVELS.some((level) => level.id === value.levelId) &&
    typeof value.wonAt === 'number' &&
    Number.isSafeInteger(value.wonAt) &&
    value.wonAt > 0 &&
    value.wonAt <= Date.now()
  )
}

function paid(state: Collection, win: PendingWin) {
  return (
    state.wins[win.hero].includes(win.levelId) &&
    state.lastWin !== null &&
    state.lastWin >= campDay(win.wonAt)
  )
}

/** 胜利后先按局保存发奖依据，再等小队写锁。另一页随时可以接替战斗断点。 */
export class PendingRewards {
  private readonly waiting = new Map<string, PendingWin>()
  warning = ''

  constructor(
    private readonly port: LocalPort,
    private readonly slot: PlayerSlot,
  ) {}

  get blocked() {
    return this.waiting.size > 0
  }

  private keys() {
    const keys: string[] = []
    for (const key of this.port.keys()) {
      if (!key.startsWith(PENDING_REWARDS_PREFIX)) continue
      if (keys.length >= maxWins) {
        this.warning = '待发星露记录过多，已保留原档'
        return
      }
      keys.push(key)
    }
    return keys
  }

  // null 表示已清理。坏记录可跳过，存储读取异常则由调用方暂停本次结算。
  private read(key: string): PendingWin | null | undefined {
    const raw = this.port.getItem(key)
    if (raw === null) return null
    try {
      const value: unknown = raw.length <= maxChars && JSON.parse(raw)
      if (validWin(value) && keyOf(value) === key) return value
    } catch {
      this.warning = '待发星露记录损坏，已保留原档'
      return
    }
    this.warning = '待发星露记录损坏或版本不兼容，已保留原档'
  }

  track(win: PendingWin) {
    if (this.slot.isClosed) return
    this.waiting.set(keyOf(win), win)
    this.protect()
  }

  // 只有既没到账又没存下发奖依据的胜局才阻止本页换局。暂停重试时再补这几笔。
  protect() {
    const { camp } = this.slot
    camp.refresh()
    for (const [key, win] of this.waiting) {
      if (!camp.warning && paid(camp.state, win)) {
        this.waiting.delete(key)
        continue
      }
      try {
        const previous = this.read(key)
        if (previous === undefined) continue
        if (!previous) {
          const keys = this.keys()
          if (!keys || keys.length >= maxWins) {
            this.warning ||= '待发星露记录已满，请先回营补领'
            continue
          }
          this.port.setItem(key, JSON.stringify({ version: 1, ...win }))
        }
        this.waiting.delete(key)
      } catch {
        this.warning = '星露尚未到账，已保留原战斗进度，请重试保存'
      }
    }
    if (!this.blocked) this.warning = ''
  }

  private complete(win: PendingWin) {
    const key = keyOf(win)
    if (this.waiting.delete(key) && !this.blocked) this.warning = ''
    if (this.slot.isClosed) return
    try {
      if (this.read(key)) this.port.removeItem(key)
    } catch {
      this.warning = cleanupWarning
    }
  }

  // 枚举时不读其他存档正文。已到账的记录只需清理，不必再排锁。
  private outstanding() {
    const wins: PendingWin[] = []
    const { camp } = this.slot
    try {
      const keys = this.keys()
      if (!keys?.length) return wins
      camp.refresh()
      for (const key of keys) {
        const win = this.read(key)
        if (!win) continue
        if (!camp.warning && paid(camp.state, win)) this.complete(win)
        else wins.push(win)
      }
    } catch {
      this.warning = '无法读取待发星露记录，请检查本机存储后重试'
      return
    }
    return wins.sort((a, b) => a.wonAt - b.wonAt)
  }

  // 只在 writeCamp 持锁期间调用。按小队的实际首胜日和亲守记录判重。
  private pay(win: PendingWin) {
    const { camp } = this.slot
    const { hero, levelId, wonAt } = win
    const result = camp.apply({ type: 'win', hero, levelId }, wonAt)
    const warning = camp.warning || (paid(result.state, win) ? '' : result.message)
    if (!warning) this.complete(win)
    return { dew: result.dew, message: result.message, warning }
  }

  private credit(queued: PendingWin[]) {
    const payout = { dew: 0, unpaid: false }
    const { camp, progress } = this.slot
    progress.refreshScores()
    for (const win of queued) {
      // 主档或小队暂时不可用时，不能让新一天的首胜越过尚未支付的旧胜局。
      if (camp.warning || progress.warning) {
        this.warning = camp.warning || progress.warning
        payout.unpaid = !!camp.warning || !paid(camp.state, win)
        if (payout.unpaid) break
        continue
      }
      if (!hasHero(camp.state, win.hero) || !progress.profile.stars[win.levelId]) {
        this.warning = '待发星露与本机通关记录不符，已保留原档'
        continue
      }
      const result = this.pay(win)
      if (result.warning) {
        this.warning = result.warning
        payout.unpaid = true
        break
      }
      payout.dew += result.dew
    }
    return payout
  }

  async settle(win: PendingWin) {
    if (!this.blocked) this.warning = ''
    // 同日用原英雄续完同一关时，这次战报仍显示本次实际获得的奖励。
    const replay = (other: PendingWin) =>
      other.hero === win.hero &&
      other.levelId === win.levelId &&
      campDay(other.wonAt) === campDay(win.wonAt)
    let result: ReturnType<PendingRewards['pay']> | undefined
    await writeCamp(() => {
      if (this.slot.isClosed) return
      // 别页可能在等锁期间补写了前日胜局。拿到锁后再找，读不全时不能推进首胜日期。
      const earlier = this.outstanding()?.filter((other) => other.wonAt < win.wonAt)
      const previous = earlier?.filter((other) => !replay(other)) ?? []
      if (!earlier || (previous.length && this.credit(previous).unpaid)) {
        result = { dew: 0, message: '', warning: this.warning }
        return
      }
      result = this.pay(win)
      if (!result.warning) {
        for (const other of earlier) if (replay(other)) this.complete(other)
      }
    })
    return result
  }

  async recover(): Promise<number> {
    if (this.slot.isClosed) return 0
    if (!this.blocked) this.warning = ''
    // 保留进入时的补领截止时间，等锁期间补上的更早胜局也要先发。
    const through = this.outstanding()?.at(-1)?.wonAt
    if (through === undefined) return 0
    let dew = 0
    try {
      await writeCamp(() => {
        if (this.slot.isClosed) return
        const queued = this.outstanding()?.filter((win) => win.wonAt <= through)
        if (queued?.length) dew = this.credit(queued).dew
      })
    } catch {
      if (!this.slot.isClosed) this.warning = '暂时无法补发星露，请稍后重试'
    }
    return dew
  }

  close() {
    this.waiting.clear()
    this.warning = ''
  }
}
