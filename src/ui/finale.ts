import type { Combat } from '../core/types'
import { pic } from './icons'

/** 章末首领的战斗牌。沿用 Hud 的按钮、第一段文字、准星和点击状态。 */
export class Finale {
  private button?: HTMLElement
  private percent?: HTMLElement
  private seenField = false
  private quiet = false
  private life = -1
  private summoned = false

  render(game: Combat, reduced: boolean) {
    const moth = game.wave === game.level.waves.length && game.enemies.find((e) => e.kind === 'moth')
    if (!moth) {
      this.seenField = true
      return
    }

    if (!this.button) {
      const button = document.getElementById('threat')
      if (!button) return
      this.button = button
      button.classList.add('finale')
      // 追加在原有 span 之后，Hud 更新名称和阶段时不会替换头像。
      button.insertAdjacentHTML(
        'beforeend',
        `${pic('moth', 'finale-cameo')}<span class="finale-cue" aria-hidden="true"></span>
         <b class="finale-percent" aria-hidden="true"></b>
         <span class="finale-meter" aria-hidden="true"><i></i></span>`,
      )
      this.percent = button.querySelector<HTMLElement>('.finale-percent') ?? undefined
      // 续玩时首帧可能已在半血之后。只呈现当前阶段，不补播先前的登场或召援。
      if (this.seenField && !reduced) button.classList.add('finale-arrival')
      this.summoned = moth.enraged
    }

    const button = this.button
    if (reduced && !this.quiet) button.classList.remove('finale-arrival', 'finale-call')
    this.quiet = reduced
    if (this.life === moth.hp && this.summoned === moth.enraged) return
    if (this.summoned !== moth.enraged && !reduced) button.classList.add('finale-call')
    this.summoned = moth.enraged
    this.life = moth.hp
    const ratio = moth.hp / moth.maxHp
    const phase = this.summoned ? 'summoned' : 'approach'
    if (button.dataset.phase !== phase) button.dataset.phase = phase
    button.style.setProperty('--moth-life', String(ratio))
    // 只要还活着就不能显示 0%，半血以上也不能提前显示 50%。
    const label = `${Math.ceil((moth.hp * 100) / moth.maxHp)}%`
    if (this.percent && this.percent.textContent !== label) this.percent.textContent = label
    button.setAttribute(
      'aria-description',
      `首领生命 ${moth.hp} / ${moth.maxHp}，${this.summoned ? '已召来四只绒芽菇' : '半血将召来四只绒芽菇'}`,
    )
  }
}
