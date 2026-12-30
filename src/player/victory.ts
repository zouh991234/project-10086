import type { HeroId } from '../core/hero'
import type { Battle } from '../core/battle'
import { writeCamp } from '../platform/camp-write'
import type { PlayerSlot } from './slot'

export type Payout = { message: string; dew: number }

/** 星级、奖章与小队分开存。写失败时不重发成功的奖励，也不丢掉最后一份战斗断点。 */
export class Victory {
  private pendingReward = true
  private readonly wonAt = Date.now()
  private saving = false
  readonly awards
  reward?: Payout
  warning = ''

  constructor(
    private readonly slot: PlayerSlot,
    private readonly game: Battle,
    private readonly hero: HeroId,
  ) {
    slot.progress.award(game.level.id, game.stars)
    this.awards = slot.album.award(slot.progress.profile.stars, game, this.wonAt)
  }

  get canRetry() {
    return !this.slot.isClosed && !this.saving && (this.slot.canRetryWin || !!this.warning)
  }

  async save(retry = false) {
    if (this.slot.isClosed || this.saving) return
    const { camp } = this.slot
    if (retry) this.slot.retryWin()
    if (this.pendingReward) {
      this.saving = true
      try {
        await writeCamp(() => {
          // 排队时可能已经换号。保留原玩家的断点，等他续玩后再结算。
          if (this.slot.isClosed) return
          const result = camp.apply(
            { type: 'win', hero: this.hero, levelId: this.game.level.id },
            this.wonAt,
          )
          this.warning = camp.warning
          if (result.ok) this.reward = { message: result.message, dew: result.dew }
          this.pendingReward = !!this.warning
        })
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
    if (this.slot.isClosed || this.slot.pendingWin || this.pendingReward) return
    this.slot.checkpoints.clear(this.game)
  }
}
