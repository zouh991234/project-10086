import { Battle } from '../core/battle'
import { FixedClock } from '../core/clock'
import { ENEMIES, TOWERS } from '../core/content'
import { type Command, HZ, type Level, type Point } from '../core/types'
import { Board, paintTerrain, type Preview } from '../rendering/board'
import { Effects } from '../rendering/effects'
import { pickTarget } from '../rendering/hit'
import { Viewport } from '../rendering/viewport'
import { icon } from '../ui/icons'
import { SparkDrag } from '../ui/spark-drag'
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
  private wings = element('button')
  private tip = element('div')
  private drag: SparkDrag
  private dragView!: Viewport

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
    this.setupStats()
    this.drag = new SparkDrag(this.game, view.canvas)
    this.sparkInput()
    this.refresh()
    this.run()
  }

  private get finished() {
    return this.game.phase === 'won' || this.game.phase === 'lost'
  }

  private restart() {
    this.stop()
    this.game = testBattle(this.source, this.single)
    this.drag = new SparkDrag(this.game, this.view.canvas)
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
    this.cancelSpark()
    cancelAnimationFrame(this.frame)
  }

  resize() {
    this.cancelSpark()
    const bounds = this.stats.children[1].getBoundingClientRect()
    this.cash = this.view.point({ clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2 })
  }

  private setupStats() {
    const label = element('span', '', element('b'), element('small'))
    label.setAttribute('role', 'status')
    label.setAttribute('aria-atomic', 'true')
    this.tip.id = 'spark-drag'
    this.tip.hidden = true
    const boosts = element('div', 'spark-boosts')
    boosts.setAttribute('aria-hidden', 'true')
    this.tip.append(boosts, element('div', 'spark-tag', label), element('i', '', sprite('spark')))
    const cancel = element('span', '', element('span', '', '取消'))
    cancel.id = 'spark-cancel'
    cancel.hidden = true
    cancel.setAttribute('aria-hidden', 'true')
    cancel.insertAdjacentHTML('afterbegin', icon('close'))
    const count = element('b')
    count.id = 'charge'
    const wings = this.wings
    wings.id = 'wings'
    wings.title = '拖到攻击塔上点灯，拖回红圈取消。键盘按回车开始，方向键选塔，回车点灯。'
    wings.setAttribute('aria-pressed', 'false')
    wings.append(sprite('spark'), '萤火', cancel, count)
    for (const name of ['灯火', '金币', '萤火', '拦下', '漏怪', '清障']) {
      this.stats.append(name === '萤火' ? wings : element('div', '', name, element('b')))
    }
    this.stats.append(this.tip)
  }

  private sparkInput() {
    const wings = this.wings
    const begin = (event?: PointerEvent) => {
      if (wings.disabled) return
      const { width, height, left, top } = this.view.canvas.getBoundingClientRect()
      this.dragView = new Viewport(width, height)
      if (!this.drag.begin(this.dragView, this.selection.site, event)) return
      this.tip.style.setProperty('--map-left', `${left}px`)
      this.tip.style.setProperty('--map-top', `${top}px`)
      wings.setAttribute('aria-pressed', 'true')
      this.actions.inert = true
    }
    const release = () => {
      this.drag.refresh()
      const aim = this.drag.preview?.spark
      this.cancelSpark()
      if (aim?.state === 'aim' && aim.site !== null) this.send({ op: 'light', site: aim.site })
      this.draw()
    }
    wings.onpointerdown = (event) => {
      if (event.button !== 0 || !event.isPrimary || this.drag.preview) return
      event.preventDefault()
      begin(event)
    }
    wings.onpointermove = (event) => this.drag.move(event)
    wings.onpointerup = (event) => {
      if (event.pointerId !== this.drag.pointerId) return
      this.drag.move(event)
      release()
    }
    wings.onpointercancel = wings.onlostpointercapture = (event) => {
      if (event.pointerId === this.drag.pointerId) this.cancelSpark()
    }
    wings.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (event.repeat || this.drag.pointerId !== undefined) return
        if (this.drag.keyboard) release()
        else begin()
      } else if (this.drag.keyboard && event.key.startsWith('Arrow')) {
        event.preventDefault()
        this.drag.navigate(event.key)
      }
    }
    wings.onblur = () => this.cancelSpark()
  }

  cancelSpark() {
    if (!this.drag.preview) return false
    this.drag.close()
    this.wings.setAttribute('aria-pressed', 'false')
    this.actions.inert = false
    return true
  }

  private preview(): Preview {
    if (!this.drag.preview) return this.selection
    this.drag.refresh()
    const { spark } = this.drag.preview
    if (!spark) return this.drag.preview
    // 试跑按显示尺寸命中，画布按原图尺寸绘制。空地上的预览圈也要跟随指尖。
    const point = this.view.viewport.project(this.dragView.unproject(spark.point))
    return { ...this.drag.preview, spark: { ...spark, point } }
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
    const { game, view } = this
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
    const layout = this.board.draw(pen, viewport, game, this.preview(), now, this.reduced.matches ? 0 : this.effects.hurt(now))
    this.effects.draw(pen, viewport, art, now, this.reduced.matches, this.cash, layout)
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
    if (this.finished || game.paused) this.cancelSpark()
    this.wings.disabled = this.finished || game.paused || !game.sparks || !game.towers.some((t) => t.kind !== 'fan')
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
        row(button(price ? `升级  ${price} 金` : '已满级', () => this.send({ op: 'upgrade', site }), !price),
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
    this.actions.append(element('p', 'note', '点蜜晶或敌人集火，再点取消。拖萤火到攻击塔点灯。'))
  }

  hit(point: Point) {
    if (this.finished || this.game.paused) return
    const game = this.game
    // 工坊直接绘制当前逻辑步，和 Board.draw 默认的插值进度一致。
    const { site, enemy, blocked } = pickTarget(game, this.board, this.view.viewport, point, this.selection, 1)
    if (blocked >= 0) {
      const crystal = game.crystals.some((item) => item.site === blocked)
      this.refresh(crystal ? '先打碎这里的蜜晶，或另选空木台' : '这里已有防御塔，请另选空木台')
      return
    }
    if (enemy >= 0) return this.send({ op: 'focus', target: { type: 'enemy', id: enemy } })
    const kind = this.selection.kind
    if (site >= 0 && kind) this.send({ op: 'build', site, kind })
    else if (game.crystals.some((c) => c.site === site)) this.send({ op: 'focus', target: { type: 'crystal', site } })
    else {
      this.selection = { ...blank(), site: site < 0 || this.selection.site === site ? null : site }
      this.refresh()
    }
  }
}
