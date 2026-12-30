import { inRange } from '../core/combat'
import { type Combat, HZ } from '../core/types'
import type { Preview } from '../rendering/board'

type Pair = { site: number; count: number }

/** 首次邀请后不追着玩家提示。没点灯的玩家在末波还有一次机会。 */
export class HiveLightWindow {
  private next = 0
  private invited = 0
  private watching?: { site: number; wave: number; since: number; together: number }
  private visible?: Pair & { until: number; together: number }

  hide() {
    this.watching = undefined
    this.visible = undefined
  }

  update(game: Combat, busy = false): Pair | undefined {
    const { tick, wave, towers, enemies } = game
    const last = wave === game.level.waves.length
    if (
      busy ||
      game.level.id !== 'hive' ||
      game.phase !== 'active' ||
      game.paused ||
      game.focus ||
      game.stats.lights ||
      !game.sparks ||
      !enemies.length ||
      towers.length < 2 ||
      (this.visible && (wave !== this.invited || tick >= this.visible.until))
    ) {
      this.hide()
      return
    }
    if (!this.visible && this.invited && (!last || this.invited === wave)) return
    if (tick < this.next) return this.visible
    this.next = tick + HZ / 5
    if (towers.some((tower) => tower.litUntil > tick)) {
      this.hide()
      return
    }

    // 合波时上一队可能还在内圈。只看新一队真正进入射程的小兽，不用全场数量猜时机。
    const passing = enemies.filter((enemy) => enemy.hp > 0 && enemy.born > game.launchedAt)
    const hits: number[] = []
    for (const tower of towers)
      hits[tower.site] = passing.filter((enemy) => inRange(tower, enemy, game.level.affinities)).length

    const shown = this.visible
    if (shown) {
      // 拖动前不换落点。两只小兽之间的短空隙不让金圈闪烁。
      const links = game.links(shown.site)
      if (hits[shown.site] && links.some((site) => site !== shown.site && hits[site])) shown.together = tick
      if (
        links.length !== shown.count ||
        !links.some((site) => hits[site]) ||
        tick - shown.together >= HZ
      ) {
        this.hide()
        return
      }
      return shown
    }

    // 等至少四只聚到一座塔前，从敌群最密的塔起灯。超过连亮上限的近塔不能算。
    let pair: Pair | undefined
    for (const { site } of towers) {
      if (hits[site] < 4 || (pair && hits[site] <= hits[pair.site])) continue
      const links = game.links(site)
      if (links.some((other) => other !== site && hits[other])) pair = { site, count: links.length }
    }
    if (!pair) return
    // 小兽交替进出射程允许漏一拍。末波多看一会，避免只扫过一只飞耳狐就用掉提醒。
    if (
      this.watching?.site !== pair.site ||
      this.watching.wave !== wave ||
      tick - this.watching.together > HZ / 2
    )
      this.watching = { site: pair.site, wave, since: tick, together: tick }
    this.watching.together = tick
    if (tick - this.watching.since < (last ? 2 * HZ : HZ / 2)) return
    this.invited = wave
    this.visible = { ...pair, until: tick + 4 * HZ, together: tick }
    return this.visible
  }
}

export class HiveLight {
  private readonly timing = new HiveLightWindow()
  private readonly wings = document.getElementById('wings') as HTMLElement
  private readonly tip = document.getElementById('tip') as HTMLElement
  private readonly notice = document.getElementById('announcements') as HTMLElement
  private readonly lesson = document.getElementById('lesson') as HTMLElement
  private target?: HTMLElement
  private text = ''

  constructor(private readonly game: Combat) {}

  update(choice: Preview, hurt: number) {
    const busy =
      choice.site !== null ||
      !!choice.kind ||
      choice.lighting ||
      !!choice.guard ||
      hurt > 0 ||
      !this.lesson.hidden ||
      (!this.notice.hidden && !!this.notice.textContent) ||
      (!this.tip.hidden && this.tip.textContent !== this.text)
    const cue = this.timing.update(this.game, busy)
    if (!cue) {
      if (this.target) this.hide()
      return
    }
    // 金币到账和转屏都会重建木台。只在节点换过时重新量取两个触点的中心。
    if (!this.target?.isConnected) {
      const target = document.querySelector<HTMLElement>(`#targets [data-site="${cue.site}"]`)
      if (!target) return
      this.target = target
      const from = this.wings.getBoundingClientRect()
      const to = target.getBoundingClientRect()
      this.wings.style.setProperty('--hive-x', `${to.x - from.x + (to.width - from.width) / 2}px`)
      this.wings.style.setProperty('--hive-y', `${to.y - from.y + (to.height - from.height) / 2}px`)
      this.wings.setAttribute('aria-description', `拖到 ${cue.site + 1} 号塔，${cue.count} 座塔射速翻倍`)
      this.wings.dataset.hiveLight = target.dataset.hiveLight = this.tip.dataset.hiveLight = ''
      this.text = `拖萤火到金圈 · ${cue.count} 塔射速翻倍`
    }
    if (this.tip.hidden) {
      this.tip.textContent = this.text
      this.tip.hidden = false
    }
  }

  hide() {
    this.timing.hide()
    if (!this.target) return
    delete this.target.dataset.hiveLight
    delete this.wings.dataset.hiveLight
    delete this.tip.dataset.hiveLight
    this.wings.style.removeProperty('--hive-x')
    this.wings.style.removeProperty('--hive-y')
    this.wings.removeAttribute('aria-description')
    if (this.tip.textContent === this.text) {
      this.tip.hidden = true
      this.tip.textContent = ''
    }
    this.target = undefined
    this.text = ''
  }
}
