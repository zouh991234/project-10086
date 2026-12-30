import type { Battle } from '../core/battle'
import type { HeroId } from '../core/hero'
import type { PendingWin } from './pending-rewards'
import type { PlayerSlot } from './slot'

export type Payout = { message: string; dew: number }

/** 星级、奖章和星露分别补存。先留存本局英雄和获胜时刻，再等待小队写锁。 */
export class Victory {
  private win?: PendingWin
  private saving = false
  readonly awards
  reward?: Payout
  warning = ''

  constructor(
    private readonly slot: PlayerSlot,
    private readonly game: Battle,
    hero: HeroId,
  ) {
    this.win = { hero, levelId: game.level.id, wonAt: Date.now() }
    slot.progress.award(game.level.id, game.stars)
    this.awards = slot.album.award(slot.progress.profile.stars, game, this.win.wonAt)
    slot.rewards.track(this.win)
  }

  get canRetry() {
    return !this.slot.isClosed && !this.saving && (this.slot.canRetryWin || !!this.warning)
  }

  async save(retry = false) {
    if (this.slot.isClosed || this.saving) return
    if (retry) this.slot.retryWin()
    const win = this.win
    if (win) {
      this.saving = true
      try {
        const result = await this.slot.rewards.settle(win)
        if (!result || this.slot.isClosed) return
        const { dew, message, warning } = result
        this.warning = warning
        if (warning) return
        if (dew) this.reward = { message, dew }
        this.win = undefined
      } catch {
        this.warning = '暂时无法保存小队奖励，请重试'
      } finally {
        this.saving = false
      }
    }
    this.clearIfSaved()
  }

  // 战报停留期间，佩戴奖章或收到同步回包也可能把上次没写成的奖章一并保存。
  clearIfSaved() {
    if (this.slot.isClosed || this.slot.pendingWin || this.win) return
    this.slot.checkpoints.clear(this.game)
  }
}
