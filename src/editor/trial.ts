import { Battle } from '../core/battle'
import { FixedClock } from '../core/clock'
import { ENEMIES, TOWERS } from '../core/content'
import { type Command, HZ, type Level, type Point } from '../core/types'
import { Board, paintTerrain, type Preview } from '../rendering/board'
import { Effects } from '../rendering/effects'
import { button, byId, dropdown, element, row, sprite, waveChart } from './controls'
import type { MapView } from './map'

export function testBattle(level: Level, single?: number) {
  const copy = structuredClone(level)
  if (single !== undefined) copy.waves = [copy.waves[single]]
  const game = new Battle(copy)
  game.command({ op: 'launch' })
  return game
}

const blank = (): Preview => ({ kind: null, site: null, lighting: false })

/** 只持有试跑副本。离开或重试即丢弃局面，不接入玩家的进度和声音。 */
export class Trial {
  private game: Battle
  private board: Board
  private effects = new Effects()
  private reduced = matchMedia('(prefers-reduced-motion: reduce)')
  private cash = { x: 0, y: 0 }
  private clock = new FixedClock()
  private frame = 0
  private last = 0
  private speed = 1
  private selection = blank()
  private wave = -1
  private pauseControl = button('暂停', () => this.pause())
  private title = element('h2')
  private counter = element('span', 'counter')
  private stats = element('div', 'stats')
  private actions = element('section', 'section')
  private message = byId('status')

  constructor(
    private view: MapView,
    private source: Level,
    private single?: number,
  ) {
    this.game = testBattle(source, single)
    this.board = new Board(this.game.level, view.art)
    byId('playback').replaceChildren(
      this.title, this.counter, this.pauseControl,
      dropdown('试跑倍速', ['1×', '2×', '8×'], 0, (i) => { this.speed = [1, 2, 8][i] }),
      button('重新试跑', () => this.restart()),
    )
    byId('properties').replaceChildren(this.stats, this.actions)
    this.refresh()
    this.run()
  }

  private get finished() {
    return this.game.phase === 'won' || this.game.phase === 'lost'
  }

  private restart() {
    this.stop()
    this.game = testBattle(this.source, this.single)
    this.effects = new Effects()
    this.selection = blank()
    this.wave = -1
    this.refresh()
    this.run()
  }

  private run() {
    this.clock.reset()
    this.last = 0
    this.resize()
    this.draw()
    this.frame = requestAnimationFrame(this.advance)
  }

  stop() {
    cancelAnimationFrame(this.frame)
  }

  resize() {
    const bounds = this.stats.children[1].getBoundingClientRect()
    this.cash = this.view.point({ clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2 })
  }

  pause(onlyPause = false) {
    if (this.finished || (onlyPause && this.game.paused)) return
    this.game.command({ op: this.game.paused ? 'resume' : 'pause' })
    if (this.game.paused) this.stop()
    else this.run()
    this.refresh()
    this.draw()
  }

  private advance = (time: number) => {
    const delta = this.last ? time - this.last : 0
    this.last = time
    for (let i = 0; i < this.speed; i++) this.clock.advance(delta, 1, () => this.game.step())
    const events = this.game.drain()
    for (const event of events) this.effects.receive(event, this.game.tick * 1000 / HZ)
    if (this.finished || events.some((event) => event.type === 'clear')) this.refresh()
    this.draw()
    if (!this.finished) this.frame = requestAnimationFrame(this.advance)
  }

  private draw() {
    const { game, view, selection } = this
    const { pen, viewport, art } = view
    paintTerrain(pen, viewport, art, game.level)
    pen.save()
    pen.setLineDash([16, 16])
    pen.lineWidth = 5
    pen.strokeStyle = '#1747308c'
    for (const path of game.level.paths) {
      pen.beginPath()
      for (const p of path) pen.lineTo(p.x, p.y)
      pen.stroke()
    }
    pen.restore()
    const now = game.tick * 1000 / HZ
    this.board.draw(pen, viewport, game, selection, now, this.reduced.matches ? 0 : this.effects.hurt(now))
    this.effects.draw(pen, viewport, art, now, this.reduced.matches, this.cash)
    const wave = this.single ?? game.wave - 1
    if (this.wave !== wave) {
      this.wave = wave
      waveChart(this.source, wave, null)
    }
    const progress = game.phase === 'break' ? `休息 ${Math.ceil(game.breakLeft / HZ)} 秒` : `第 ${wave + 1} 波`
    const title = this.finished ? game.stars ? `守住了 · ${game.stars} 星` : '星灯熄灭' :
      `${this.single === undefined ? '全关' : '单波'}试跑 · ${progress}`
    const time = `${(game.tick / HZ).toFixed(1)} 秒`
    if (this.title.textContent !== title) this.title.textContent = title
    if (this.counter.textContent !== time) this.counter.textContent = time
    const values = [game.hearts, game.gold, game.sparks, game.stats.kills, game.stats.leaks, game.stats.cleared]
    values.forEach((n, i) => {
      const node = this.stats.children[i].lastElementChild
      if (node && node.textContent !== String(n)) node.textContent = String(n)
    })
  }

  private send(command: Command) {
    const result = this.game.command(command)
    if (result.ok) this.selection = blank()
    this.refresh(result.ok ? '' : result.reason)
  }

  private refresh(error = '') {
    const game = this.game
    this.pauseControl.textContent = game.paused ? '继续' : '暂停'
    this.pauseControl.disabled = this.finished
    if (!this.stats.childElementCount) {
      for (const name of ['灯火', '金币', '萤火', '拦下', '漏怪', '清障']) {
        this.stats.append(element('div', '', name, element('b')))
      }
    }
    this.actions.replaceChildren()
    this.message.classList.toggle('bad', !!error)
    this.message.textContent = error || (this.single === undefined ? '全关试跑' : '单波试跑，使用关卡初始资源')
    if (this.finished) {
      const last = game.stats.lastLeak
      this.actions.append(element('h3', '', game.stars ? '守护成功' : '守护失败'),
        last ? `最后漏怪为${ENEMIES[last].name}` : '本次没有漏怪')
      return
    }
    if (game.paused) {
      this.actions.append(element('h3', '', '试跑已暂停'))
      return
    }
    const { site } = this.selection
    const tower = game.towers.find((item) => item.site === site)
    if (tower && site !== null) {
      const spec = TOWERS[tower.kind]
      const price = spec.ranks[tower.grade]?.cost
      this.actions.append(
        element('h3', '', `${spec.name} · ${tower.grade} 级`),
        button(price ? `升级  ${price} 金` : '已满级', () => this.send({ op: 'upgrade', site }), !price),
        row(button('点灯', () => this.send({ op: 'light', site })),
          button(`出售 +${game.refund(site)}`, () => this.send({ op: 'sell', site }), false, 'danger')),
        button('取消选中', () => { this.selection = blank(); this.refresh() }),
      )
    } else {
      this.actions.append(element('h3', '', site === null ? '选塔后点木台建造' : `塔位 ${site + 1} · 选择防御塔`))
      for (const kind of game.level.available) {
        const spec = TOWERS[kind]
        const build = button('', () => {
          if (site !== null) this.send({ op: 'build', site, kind })
          else {
            this.selection.kind = this.selection.kind === kind ? null : kind
            this.refresh()
          }
        }, false, 'tower')
        build.append(sprite(kind), spec.name, element('span', '', `${spec.ranks[0].cost} 金`))
        build.setAttribute('aria-pressed', String(this.selection.kind === kind))
        this.actions.append(build)
      }
    }
    this.actions.append(element('p', 'note', '点蜜晶或敌人集火，再点一次取消。'))
  }

  hit(point: Point) {
    if (this.finished || this.game.paused) return
    const game = this.game
    let site = -1
    let nearest = Infinity
    for (const [i, spot] of game.level.sites.entries()) {
      const built = game.towers.some((t) => t.site === i)
      const crystal = game.crystals.some((c) => c.site === i)
      const d = Math.hypot(point.x - spot.x, point.y - spot.y + (built ? 29 : crystal ? 20 : 0))
      if (d < (built ? 76 : 65) && d < nearest) {
        nearest = d
        site = i
      }
    }
    const kind = this.selection.kind
    if (!kind) {
      let target: number | undefined
      for (const enemy of game.enemies) {
        const spot = this.board.position(this.view.viewport, enemy)
        const d = Math.hypot(spot.x - point.x, spot.y - point.y - 24)
        if (d < nearest && d < ENEMIES[enemy.kind].size / 2) {
          nearest = d
          target = enemy.id
        }
      }
      if (target !== undefined) return this.send({ op: 'focus', target: { type: 'enemy', id: target } })
    }
    if (game.crystals.some((c) => c.site === site)) this.send({ op: 'focus', target: { type: 'crystal', site } })
    else if (site >= 0 && kind && !game.towers.some((t) => t.site === site)) this.send({ op: 'build', site, kind })
    else {
      this.selection = { ...blank(), site: site < 0 || this.selection.site === site ? null : site }
      this.refresh()
    }
  }
}
