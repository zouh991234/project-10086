import type { HeroId } from '../core/hero'
import type { Battle } from '../core/battle'
import { writeCamp } from '../platform/camp-write'
import type { PlayerSlot } from './slot'

export type Payout = { message: string; dew: number }

/** 星级和小队分开存。另一份写失败时不重发成功的奖励，也不丢掉最后一份战斗断点。 */
export class Victory {
  private pendingReward = true
  private readonly wonAt = Date.now()
  private saving = false
  reward?: Payout
  warning = ''

  constructor(
    private readonly slot: PlayerSlot,
    private readonly game: Battle,
    private readonly hero: HeroId,
  ) {
    slot.progress.award(game.level.id, game.stars)
  }

  get canRetry() {
    return !this.saving && (this.slot.progress.canRetryWin || !!this.warning)
  }

  async save(retry = false) {
    if (this.saving) return
    const { progress, camp, checkpoints } = this.slot
    if (retry && progress.canRetryWin) progress.save()
    if (this.pendingReward) {
      this.saving = true
      try {
        await writeCamp(() => {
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
    if (!progress.pendingWin && !this.pendingReward) checkpoints.clear(this.game)
  }
}
