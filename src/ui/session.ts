import { purchaseRule, tracksLevel } from '../achievements'
import type { Sound } from '../audio/sound'
import { HERO_NAMES } from '../camp/heroes'
import { Battle } from '../core/battle'
import { FixedClock } from '../core/clock'
import { coveredByTower } from '../core/combat'
import { ENEMIES, TOWERS } from '../core/content'
import {
  AWM_SNIPE,
  CHASE_TICKS,
  GUARD_ATTACKS,
  HERO_COOLDOWN,
  HERO_SKILLS,
  type HeroId,
  type HeroSkill,
  heroTarget,
  nextHeroSkill,
} from '../core/hero'
import { heroDamage, strikePower } from '../core/matchups'
import {
  type Command,
  type Enemy,
  HZ,
  isBoss,
  type Level,
  type Point,
  type TowerKind,
  WORLD,
} from '../core/types'
import type { PlayerSlot } from '../player/slot'
import { hitsHero } from '../rendering/actors'
import type { Pictures } from '../rendering/atlas'
import { Board, type Preview, paintTerrain } from '../rendering/board'
import { Effects } from '../rendering/effects'
import { nextTarget, pickTarget } from '../rendering/hit'
import { Viewport } from '../rendering/viewport'
import { FieldGuide } from './field-guide'
import { Finale } from './finale'
import { HiveLight } from './hive-light'
import { Hud, hud } from './hud'
import { lampAdvice } from './lesson'
import { SparkDrag } from './spark-drag'
import { nextSwarm, waveCue } from './waves'

const blank = (): Preview => ({ site: null, kind: null, lighting: false })
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

export function notice(text: string, bad = false, duration = 1800, accent?: HeroSkill | 'swarm') {
  const node = document.querySelector('#announcements') as HTMLElement
  node.textContent = text
  node.classList.toggle('swarm-note', accent === 'swarm')
  if (accent && accent !== 'swarm') node.dataset.skill = accent
  else delete node.dataset.skill
  node.classList.toggle('bad', bad)
  node.hidden = !text
  window.clearTimeout(clearAfter)
  if (text)
    clearAfter = window.setTimeout(() => {
      node.hidden = true
    }, duration)
}
let clearAfter = 0

export function snipeResult(
  target: Pick<Enemy, 'kind' | 'hp' | 'shield' | 'burn' | 'burnNext'>,
  { tick, damage, shield }: { tick: number; damage: number; shield: number },
  affinities = false,
) {
  const { name, armor } = ENEMIES[target.kind]
  // 同一步只有到期的灼伤先于大招。用这一枪实扣的血盾核对击倒，不能把随后普攻或塔弹的击杀算进来。
  const burn =
    target.burnNext === tick ? strikePower(target.burn ?? 0, 'magic', target.kind, affinities, true) : 0
  const down = damage + shield === target.hp + (target.shield ?? 0) - burn
  const result = `AWM ${down ? '击倒' : '命中'}${name}`
  if (shield) return `${result} · 削盾 ${shield}，扣血 ${damage}`
  if (down) return `${result} · 打掉最后 ${damage} 点血`
  const afterArmor = AWM_SNIPE.power - (armor ?? 0)
  const blocked = afterArmor - strikePower(AWM_SNIPE.power, heroDamage('king'), target.kind, affinities)
  if (blocked) return `${result} · 物抗挡 ${blocked}，扣血 ${damage}`
  if (armor) return `${result} · 护甲挡 ${armor}，扣血 ${damage}`
  return `${result} · 扣血 ${damage}`
}

function context(canvas: HTMLCanvasElement, v: Viewport) {
  const dpr = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(3200000 / (v.width * v.height)))
  canvas.width = Math.round(v.width * dpr)
  canvas.height = Math.round(v.height * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布')
  ctx.setTransform(canvas.width / v.width, 0, 0, canvas.height / v.height, 0, 0)
  ctx.imageSmoothingQuality = 'high'
  return ctx
}

export class Session {
  readonly game: Battle
  readonly board: Board
  private readonly finale?: Finale
  private readonly guide: FieldGuide
  private readonly hiveLight?: HiveLight
  private readonly drag: SparkDrag
  private readonly clock = new FixedClock()
  private readonly effects = new Effects()
  private readonly hud = new Hud(document.querySelector('#targets') as HTMLDivElement)
  private readonly world = document.querySelector('#world') as HTMLCanvasElement
  private readonly terrain = document.querySelector('#terrain') as HTMLCanvasElement
  private readonly layout = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = this.world
    if (!clientWidth || !clientHeight) return
    if (clientWidth !== this.v.width || clientHeight !== this.v.height) this.resize()
  })
  private ctx!: CanvasRenderingContext2D
  private v!: Viewport
  private last = 0
  private animation?: number
  private time = 0
  private selection = blank()
  private sell = false
  private speed: 1 | 2 = 1
  private cash = { x: 0, y: 0 }
  private lastHud = ''
  private lastSkill = ''
  private rangeTimer?: number
  private ended = false
  private savedTick = 0
  private deferredRun = false
  private lastDraw = 0
  private lastPhase = ''
  private keyboardSite: number | null = null
  private watched?: string
  private reminder?: { wave: number; handsFree: () => boolean; show: () => void }
  private waiting?: { button: HTMLButtonElement; timer: number; controller: AbortController }

  constructor(
    level: Level,
    private readonly art: Pictures,
    private readonly sound: Sound,
    private readonly slot: Pick<
      PlayerSlot,
      'progress' | 'checkpoints' | 'pendingWin' | 'saveRun' | 'warning'
    >,
    private readonly finish: () => void,
    resume?: { game: Battle; speed: 1 | 2 },
    tracking?: string,
    readonly leader: HeroId = 'guo',
    private readonly loadRanks?: (signal: AbortSignal) => Promise<void>,
  ) {
    this.game = resume?.game ?? new Battle(level, 10086, 'current', leader)
    if (tracking && tracksLevel(tracking, level)) this.watched = tracking
    // 普攻和技能都未发动的局仍允许回营地换人。所有英雄的首次选敌边界完全一致。
    const { guard, id } = this.game.hero
    if (guard && !id) guard.leader = leader
    this.syncGuard()
    this.speed = resume?.speed ?? 1
    this.savedTick = this.game.tick
    this.board = new Board(level, art, leader)
    ;(document.getElementById('ui') as HTMLElement).innerHTML = hud(
      level.name,
      level.theme === '月露菌林',
      leader,
    )
    this.guide = new FieldGuide(this.game, slot.progress.profile.taught)
    if (level.id === 'hive' && level.affinities && !this.game.stats.lights)
      this.hiveLight = new HiveLight(this.game)
    this.drag = new SparkDrag(this.game, this.world)
    if (level.id === 'sanctum') this.finale = new Finale()
    this.resize()
    // 动态地址栏或宿主面板可以在 window.resize 之后单独改变战场高度。
    this.layout.observe(this.world)
    reduced.addEventListener('change', this.invalidate)
    sound.setNight(level.theme === '月露菌林')
    sound.music(this.game.enemies.some((e) => isBoss(e.kind)) ? 'boss' : 'battle')
  }

  get tracking() {
    return this.watched
  }

  private syncGuard() {
    const guard = this.game.hero.guard
    const resting = !!this.tracking?.startsWith('prism-')
    if (guard && guard.resting !== resting) this.game.command({ op: 'guard', resting })
  }

  trackMedal(id: string) {
    if (id && !tracksLevel(id, this.game.level)) return
    this.watched = id || undefined
    this.syncGuard()
    if (this.watched) this.reminder = undefined
    this.saveRun()
    this.resize()
  }

  resize() {
    this.drag.close()
    this.guide.cancelTap()
    this.guide.endFocus()
    const controls = document.querySelector('.controls') as HTMLElement
    const dock = document.querySelector('.dock') as HTMLElement
    const ribbon = document.getElementById('medal-watch') as HTMLElement
    const header = controls.offsetTop + controls.offsetHeight + 10
    ribbon.hidden = !this.tracking
    ribbon.style.top = `${header}px`
    const top = this.tracking ? header + ribbon.offsetHeight + 5 : header
    document.getElementById('announcements')?.style.setProperty('--after-watch', `${top + 3}px`)
    const { clientWidth: width, clientHeight: height } = this.world
    const compact = width <= 550
    // 古树上路紧贴波次牌。整局沿用同一套构图，避免蛾王登场时塔位移到手指下方。
    let landscapeTop = compact ? top : this.finale || this.tracking ? Math.max(0, top - height * 0.05) : 0
    let landscapeBottom = compact ? Math.min(height * 0.36, 134) : 0
    if (!compact && height <= width * 1.1) {
      // 即使尚未集火，也给两侧的目标卡和底部操作栏留出触点。只在高度不够时收紧战场。
      const card = getComputedStyle(document.getElementById('target-card') as HTMLElement)
      const upper = parseFloat(card.top) + parseFloat(card.minHeight) + 16
      const lower = dock.offsetTop - 16
      const rows = this.game.level.sites.map((s) => s.y / WORLD.height)
      const first = Math.min(...rows)
      const last = Math.max(...rows)
      const room = Math.min(
        height - landscapeTop,
        (height - upper) / (1 - first),
        (lower - landscapeTop) / last,
        (lower - upper) / (last - first),
      )
      if (room > 0) {
        landscapeTop = Math.max(landscapeTop, upper - room * first)
        landscapeBottom = Math.max(0, height - landscapeTop - room)
      }
    }
    // 竖屏只常驻波次和开战键。管理面板临时展开时也要避开最下排塔位，整局投影保持一致。
    const bottomEdge = parseFloat(getComputedStyle(dock).bottom)
    const small = width <= 550 && height <= 620
    const actions = bottomEdge + (small ? 82 : 96)
    const panels = bottomEdge + (small ? 146 : 184)
    const lastSite = Math.max(...this.game.level.sites.map((site) => site.x / WORLD.width))
    const clearance = height - top - (height - top - panels) / lastSite
    const v = new Viewport(width, height, {
      top,
      landscapeTop,
      landscapeBottom,
      bottom: Math.min(height * 0.33, Math.max(actions, clearance)),
    })
    this.v = v
    this.ctx = context(this.world, v)
    const scale = v.vertical ? Math.max(1, Math.min(1.55, v.width / 430)) : 1
    document.getElementById('shop')?.style.setProperty('--scale', String(scale))
    const terrain = context(this.terrain, v)
    paintTerrain(terrain, v, this.art, this.game.level)
    this.refresh()
    const bounds = document.querySelector('.cash .pic')?.getBoundingClientRect()
    if (bounds) this.cash = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
    this.draw()
  }

  dispose() {
    this.cancelWait()
    this.hiveLight?.hide()
    window.clearTimeout(this.rangeTimer)
    this.hud.dispose()
    this.drag.close()
    this.guide.cancelTap()
    this.layout.disconnect()
    reduced.removeEventListener('change', this.invalidate)
    this.stopDrawing()
    this.ended = true
    this.world.width = this.terrain.width = 1
    document.getElementById('targets')?.replaceChildren()
    notice('')
  }

  private skillButton() {
    const { hero, phase, tick, enemies } = this.game
    const skill = nextHeroSkill(this.leader, hero.casts, hero.guard)
    const rest = Math.max(0, Math.ceil((hero.readyAt - tick) / HZ))
    const locked = this.tracking?.startsWith('prism-')
    const ready = !locked && !rest && phase === 'active' && enemies.length > 0
    // 接近空枪时提示当前瞄准者，依然允许玩家主动补刀。只显示真实余血，不预报下个逻辑步的伤害。
    const aim = ready && skill === 'awm' && hero.guard ? heroTarget(enemies, this.game.focus) : undefined
    const power = aim
      ? strikePower(AWM_SNIPE.power, heroDamage('king'), aim.kind, !!this.game.level.affinities)
      : 0
    const low = aim && !aim.shield && aim.hp <= power / 4 ? aim : undefined
    const badge = [skill, ready, rest, locked, this.game.hearts, low?.kind, low?.hp].join()
    if (badge === this.lastSkill) return
    this.lastSkill = badge
    const role = skill === 'awm' && hero.guard ? AWM_SNIPE : HERO_SKILLS[skill]
    const button = document.getElementById('hero-skill') as HTMLButtonElement
    const counter = document.getElementById('skill-charge') as HTMLElement
    const label = locked
      ? '休战'
      : rest
        ? `${rest}s`
        : skill === 'awm'
          ? 'AWM'
          : skill === 'm14'
            ? 'M14'
            : ready
              ? '出招'
              : '技能'
    if (counter.textContent !== label) counter.textContent = label
    if (low) button.dataset.lowTarget = String(low.hp)
    else delete button.dataset.lowTarget
    button.dataset.skill = skill
    button.dataset.ready = String(ready)
    button.dataset.locked = String(!!locked)
    button.toggleAttribute('data-cooling', !locked && rest > 0)
    if (rest) button.style.setProperty('--charged', `${100 - (100 * rest * HZ) / HERO_COOLDOWN}%`)
    const basic = hero.guard ? `${GUARD_ATTACKS[this.leader].name}自动守灯 · ` : ''
    const hint = low ? `瞄准${ENEMIES[low.kind].name}，仅剩 ${low.hp} 点血，可先点名其他小兽。` : ''
    button.title = locked ? '追踪炫彩时英雄休战' : `${hint}${basic}${role.name}（J） · ${role.description}`
    button.setAttribute(
      'aria-label',
      `${HERO_NAMES[this.leader]} · ${role.name}，${locked ? '追踪炫彩，英雄休战，普攻和大招都停用' : ready ? '可以出招' : rest ? `冷却 ${rest} 秒` : '等待小兽出现'}，${hint}星灯生命 ${this.game.hearts}`,
    )
  }

  private useSkill() {
    const { game } = this
    if (this.tracking?.startsWith('prism-')) return notice('追踪炫彩时英雄休战，普攻和大招都停用')
    const { guard, casts, readyAt } = game.hero
    const skill = nextHeroSkill(this.leader, casts, guard)
    const role = skill === 'awm' && guard ? AWM_SNIPE : HERO_SKILLS[skill]
    if (game.phase !== 'active' || !game.enemies.length || game.tick < readyAt) {
      if (guard) {
        this.deselect()
        this.selection.guard = true
        window.clearTimeout(this.rangeTimer)
        this.rangeTimer = window.setTimeout(() => {
          if (!this.selection.guard) return
          delete this.selection.guard
          this.invalidate()
        }, 2400)
        this.invalidate()
      }
      // 刚出招时，保留这次实际命中的反馈。
      if (game.tick < readyAt) return
      const intro = guard ? `${GUARD_ATTACKS[this.leader].name}自动守灯` : HERO_NAMES[this.leader]
      return notice(`${intro} · ${role.name}，等小兽出现再点`, false, 2400)
    }
    if (this.send({ op: 'hero', hero: this.leader })) {
      this.sound.hero(skill, this.speed, !!guard)
      notice(`${HERO_NAMES[this.leader]} · ${role.name}`, false, 1450, skill)
      if (!reduced.matches)
        document
          .querySelector('.skill-portrait')
          ?.animate(
            [{ scale: '1' }, { scale: '1.24', offset: 0.28, filter: 'brightness(1.35)' }, { scale: '1' }],
            { duration: 380, easing: 'ease-out' },
          )
      this.deselect()
      this.draw()
    }
  }

  private showImpact(before: number, snipe?: Enemy) {
    const last = this.game.hero.last
    if (!last?.impact) return
    // 追击落空不会产生新的伤害记录，跨过预定的追击步时解释一次，避免把首击报成两枪合计。
    const chaseAt = last.tick + 1 + CHASE_TICKS
    const missed =
      !this.game.hero.guard &&
      last.skill === 'awm' &&
      !last.followed &&
      before < chaseAt &&
      this.game.tick >= chaseAt
    if (last.impact.tick <= before && !missed) return
    // 结算可能晚于清障、波次预警或另一项操作，只更新仍在显示的这次出招。
    const active = document.getElementById('announcements') as HTMLElement
    if (active.hidden || active.dataset.skill !== last.skill) return
    const { hits, damage, shield } = last.impact
    const amount = shield
      ? damage
        ? `${damage} 伤害 + ${shield} 护盾`
        : `削盾 ${shield}`
      : `${damage} 伤害`
    let text = `${HERO_SKILLS[last.skill].name} · ${amount}`
    if (last.skill === 'fish') text = `摸鱼时间 · 减速 ${hits} 只`
    else if (last.skill === 'm14') text = `M14 · 命中 ${hits} 只 · ${amount}`
    else if (last.skill === 'awm' && this.game.hero.guard) {
      if (!snipe) return
      text = snipeResult(snipe, last.impact, !!this.game.level.affinities)
    } else if (last.skill === 'awm')
      text = last.followed
        ? `AWM 追击 · 合计 ${amount}`
        : missed
          ? `AWM ${amount} · 目标离场，未追击`
          : `AWM 首击 · ${amount}`
    notice(text, false, 2050, last.skill)
  }

  private refresh(tappedSpark = false) {
    this.skillButton()
    this.drag.refresh()
    const choice = this.drag.preview ?? this.selection
    this.hud.update(
      this.game,
      choice,
      this.v,
      this.speed,
      this.slot.progress.profile.taught,
      this.sell,
      this.tracking,
      this.leader,
      this.rushArmed,
    )
    if (this.tracking) this.hud.watch(this.game, this.tracking)
    this.guide.update(this.game, choice, this.v, this.sell, this.tracking, tappedSpark)
    this.guide.clock(this.game, true)
    this.hiveLight?.update(choice, this.effects.hurt(this.time))
    this.invalidate()
  }

  private invalidate = () => {
    this.lastDraw = 0
    if (this.animation !== undefined || this.ended || this.game.paused) return
    // 首帧重新定时，不能把静止布阵的等待计入战斗。
    this.last = 0
    this.animation = requestAnimationFrame(this.frame)
  }

  private stopDrawing() {
    if (this.animation !== undefined) cancelAnimationFrame(this.animation)
    this.animation = undefined
  }

  private draw() {
    const c = this.ctx
    c.clearRect(0, 0, this.v.width, this.v.height)
    const hurt = this.effects.hurt(this.time)
    const layout = this.board.draw(
      c,
      this.v,
      this.game,
      this.drag.preview ?? this.selection,
      reduced.matches ? 0 : this.time,
      reduced.matches ? 0 : hurt,
      this.clock.fraction,
    )
    this.effects.draw(c, this.v, this.art, this.time, reduced.matches, this.cash, layout, this.game)
    this.finale?.render(this.game, reduced.matches)
  }

  private frame = (now: number) => {
    if (this.ended || this.game.paused) return
    const delta = this.last ? Math.min(250, now - this.last) : 0
    this.last = now
    const game = this.game
    if (!document.hidden) {
      this.time += delta
      if (game.phase === 'ready') {
        // 布阵时规则静止，操作与图片到齐会主动刷新。低动态切换须先画出定格，不能停在上一帧。
        const quiet = reduced.matches
        if (!this.lastDraw || now - this.lastDraw >= 32 || (quiet && !this.effects.active)) {
          this.draw()
          this.lastDraw = now
        }
        this.animation = quiet && !this.effects.active ? undefined : requestAnimationFrame(this.frame)
        return
      }
      const before = game.tick
      // 一帧可能走多步。只在新局狙击待结算时，按出招锁定的编号保留步前状态。
      const { guard, last } = game.hero
      let snipe: Enemy | undefined
      if (guard && last?.skill === 'awm' && last.tick === before) {
        const target = game.enemies.find((enemy) => enemy.id === last.targets[0].id)
        if (target) snipe = { ...target }
      }
      // 双倍速的一帧可能跨过整个机会。逐步核对，仅在玩家主动预约且没有正在进行的操作时停住。
      const reminder = this.reminder
      const watching = reminder && !this.aiming && reminder.handsFree()
      let prompt = watching && game.canRush
      this.clock.advance(this.guide.battleTime(delta), this.speed, () => {
        if (prompt) return
        game.step()
        if (watching && game.canRush && game.wave === reminder.wave) prompt = true
      })
      if (reminder && (prompt || game.phase !== 'active' || game.wave !== reminder.wave))
        this.reminder = undefined
      this.receive()
      if (guard?.last && guard.last.tick > before) this.sound.guard(guard.leader)
      if (before !== game.tick && game.level.affinities === true) this.sound.matchups(game, before)
      if (before !== game.tick) this.showImpact(before, snipe)
      const wasLit = this.guide.running
      if (before !== game.tick) this.guide.clock(game)
      if ((game.phase === 'break' && this.lastPhase !== 'break') || game.tick - this.savedTick >= 300)
        this.saveRun()
      this.lastPhase = game.phase
      // 只有目标或其显示值变化时才更新整栏。集火持续期间，画面和准星仍逐帧绘制。
      const focus = game.focus
      const enemy = focus?.type === 'enemy' ? game.enemies.find((unit) => unit.id === focus.id) : undefined
      const crystal =
        focus?.type === 'crystal' ? game.crystals.find((unit) => unit.site === focus.site) : undefined
      const signature = [
        game.wave,
        game.phase,
        game.gold,
        game.hearts,
        game.sparks,
        game.enemies.length > 0,
        game.canRush,
        Math.max(0, Math.ceil((game.hero.readyAt - game.tick) / HZ)),
        focus?.type,
        enemy?.id ?? crystal?.site,
        enemy?.hp ?? crystal?.hp,
        enemy?.shield,
        enemy && coveredByTower(game, enemy),
        enemy && game.level.affinities && Math.floor(game.tick / HZ),
        Math.ceil(game.breakLeft / 30),
        game.enemies.find((e) => isBoss(e.kind))?.enraged,
        wasLit || this.selection.hover === 'prism'
          ? game.towers.map((t) => Number(t.litUntil > game.tick)).join('')
          : '',
      ].join()
      // 自动瞄准的目标掉血时，金币和点名条可能都没变。只更新就绪的狙击按钮。
      if (
        guard?.leader === 'king' &&
        before !== game.tick &&
        game.tick >= game.hero.readyAt &&
        signature === this.lastHud
      )
        this.skillButton()
      if (signature !== this.lastHud) {
        this.refresh()
        this.lastHud = signature
      } else if (
        before !== game.tick &&
        game.stats.lights &&
        (this.tracking === 'prism-sanctum' || this.tracking === 'prism-ruins')
      ) {
        // 秒数按刚完成的战斗步计算，不为两枚计时奖章反复重画整个操作栏。
        this.hud.watch(game, this.tracking)
      }
      // 同一战斗步重复拖到刚点亮的塔不能延长，下一步可以。手指不动也要解除“已点亮”。
      const spark = this.drag.preview?.spark
      if (before !== game.tick && spark?.state === 'blocked' && spark.targets.length) this.drag.refresh()
      this.hiveLight?.update(this.drag.preview ?? this.selection, this.effects.hurt(this.time))
      this.draw()
      if (prompt && reminder) return reminder.show()
      if (game.phase === 'won' || game.phase === 'lost') {
        this.drag.close()
        this.ended = true
        this.sound.music('silent')
        if (game.phase === 'lost' && !this.slot.pendingWin) this.slot.checkpoints.clear(this.game)
        this.finish()
        return
      }
    }
    this.animation = requestAnimationFrame(this.frame)
  }

  // 上一局已结算或存储恢复时，重试延后的断点。写入前仍要检查别页是否接替了这一局。
  saveDeferredRun() {
    if (this.ended || !this.deferredRun || this.slot.pendingWin) return false
    this.saveRun()
    return true
  }

  private saveRun() {
    if (this.game.phase !== 'active' && this.game.phase !== 'break') return
    this.deferredRun = this.slot.pendingWin
    if (this.deferredRun) return
    const before = this.slot.warning
    this.slot.saveRun(this.game, this.speed, this.tracking)
    // 待发奖励已保住，也可能只有 run 写失败。原战报到账后仍应补存这局。
    this.deferredRun = this.slot.pendingWin || !!this.slot.checkpoints.warning
    this.savedTick = this.game.tick
    const warning = this.slot.warning
    if (warning && before !== warning) notice(warning, true, 4000)
  }

  private receive() {
    for (const e of this.game.drain()) {
      this.effects.receive(e, this.time, this.game)
      this.sound.event(e)
      if (e.type === 'boss') this.sound.music('boss')
      if (e.type === 'clear') {
        this.guide.gain(e, this.v, reduced.matches)
        const status = this.game.crystals.length ? '蜜晶开了！' : '蜜晶全清 · 通关加一星'
        notice(`${status}  +${e.amount} 金   +1 萤火`)
      }
      if (e.type === 'wave' && e.amount) {
        const wave = this.game.level.waves[e.amount - 1]
        const swarm = nextSwarm(this.game)
        if (swarm) notice(`第 ${e.amount} 波　${swarm}`, false, 2700, 'swarm')
        else {
          const title = this.game.lastRush === e.amount ? `提前迎战第 ${e.amount} 波` : `第 ${e.amount} 波`
          notice(`${title}　${waveCue(this.game.level, wave, this.v.vertical)}`, false, 1600)
        }
      }
      if (e.type === 'light') {
        this.guide.light(this.game)
        this.markTaught()
      }
    }
  }

  private markTaught() {
    const { progress } = this.slot
    if (progress.profile.taught) return
    progress.profile.taught = true
    progress.save()
    this.sound.configure(progress.profile.settings)
    if (progress.warning) notice(progress.warning, true, 4200)
  }

  replayGuide() {
    this.guide.review(
      this.game.phase === 'ready' && this.game.level.id === 'meadow' ? 'begin' : 'lamp',
      this.game.wave,
    )
    this.deselect()
    if (!this.guide.teaching) notice(lampAdvice(this.game, this.tracking), false, 3200)
  }

  private send(cmd: Command) {
    const response = this.game.command(cmd)
    if (!response.ok) {
      this.sound.cue('error')
      notice(response.reason, true)
      return false
    }
    notice('')
    this.receive()
    if (cmd.op !== 'resume') this.saveRun()
    return true
  }

  pause() {
    if (this.ended || this.game.paused) return
    this.hiveLight?.hide()
    this.cancelWait()
    this.guide.cancelTap()
    this.cancelSpark()
    this.send({ op: 'pause' })
    this.stopDrawing()
    this.sound.cue('pause')
    this.sound.music('silent')
  }

  resume(pin?: number) {
    if (this.ended || !this.game.paused) return
    this.send({ op: 'resume' })
    this.clock.reset()
    this.sound.music(this.game.enemies.some((e) => isBoss(e.kind)) ? 'boss' : 'battle')
    if (pin !== undefined && !this.guide.teaching) this.hud.markSite(pin)
    this.refresh()
  }

  get canSetReminder() {
    return !this.tracking && !this.guide.teaching && this.game.allowsRush && !this.game.canRush
  }

  get rushArmed() {
    return !!this.reminder
  }

  setReminder(handsFree: () => boolean, show: () => void) {
    if (this.game.paused && this.canSetReminder) this.reminder = { wave: this.game.wave, handsFree, show }
  }

  clearReminder() {
    this.reminder = undefined
  }

  get offerRush() {
    return this.game.canRush && !this.tracking
  }

  // 只接受预告内的明确确认。先恢复冻结的同一战斗步，尚未推进世界就接入下一波。
  rush() {
    if (this.ended || !this.game.paused || !this.offerRush) return
    this.resume()
    if (this.send({ op: 'rush' })) this.refresh()
  }

  get aiming() {
    return !!this.drag.preview
  }

  get dragging() {
    return this.drag.pointerId !== undefined
  }

  beginSpark(event?: PointerEvent) {
    if (this.ended || !this.drag.begin(this.v, this.selection.site, event)) return false
    notice('')
    if (!event) this.guide.beginFocus(this.game, this.tracking)
    this.sound.cue('tap')
    this.refresh()
    return true
  }

  moveSpark(event: PointerEvent) {
    if (event.pointerId !== this.drag.pointerId) return
    const moved = this.drag.moved
    this.drag.move(event)
    if (!moved && this.drag.moved) this.guide.beginFocus(this.game, this.tracking)
  }

  cancelSpark(id?: number) {
    if (!this.aiming || (id !== undefined && this.drag.pointerId !== id)) return
    this.drag.close()
    this.guide.endFocus()
    this.refresh()
  }

  releaseSpark(event?: PointerEvent) {
    if (!this.aiming || event?.pointerId !== this.drag.pointerId) return
    if (event) this.moveSpark(event)
    else this.drag.refresh()
    const tap = !!event && !this.drag.moved
    const aim = this.drag.preview?.spark
    this.drag.close()
    this.guide.endFocus()
    if (aim?.state === 'aim' && aim.site !== null && this.send({ op: 'light', site: aim.site })) {
      this.deselect()
      this.draw()
      return
    }
    this.refresh(tap)
    if (tap && !this.guide.teaching) notice(lampAdvice(this.game, this.tracking), false, 2400)
  }

  aimKey(event: KeyboardEvent) {
    if (!this.aiming) return false
    if (event.key === 'Tab') {
      this.cancelSpark()
      return false
    }
    event.preventDefault()
    if (event.key === 'Escape') this.cancelSpark()
    else if (this.drag.keyboard && !event.repeat) {
      if (event.key.startsWith('Arrow')) this.drag.navigate(event.key)
      else if (event.key === 'Enter' || event.code === 'Space' || event.code === 'KeyL') this.releaseSpark()
    }
    return true
  }

  deselect() {
    this.cancelWait()
    this.selection = blank()
    this.sell = false
    this.refresh()
  }

  hasSelection() {
    const selection = this.selection
    return selection.site !== null || selection.kind !== null || selection.lighting || this.sell
  }

  navigate(key: string) {
    const spots = this.game.level.sites.map((p) => this.v.project(p))
    const active = document.activeElement as HTMLElement
    const current =
      active.dataset.site !== undefined
        ? Number(active.dataset.site)
        : (this.selection.site ?? this.keyboardSite)
    let next = current ?? (this.game.level.id === 'meadow' ? 2 : 0)
    if (current !== null) {
      const dx = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0
      const dy = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0
      let closest = Infinity
      for (const [i, spot] of spots.entries()) {
        const x = spot.x - spots[current].x,
          y = spot.y - spots[current].y
        const forward = x * dx + y * dy
        if (forward <= 0) continue
        const score = forward + Math.abs(x * dy - y * dx) * 2
        if (score < closest) {
          closest = score
          next = i
        }
      }
    }
    this.keyboardSite = next
    document.querySelector<HTMLButtonElement>(`[data-site="${next}"]`)?.focus({ preventScroll: true })
  }

  private build(site: number, kind: TowerKind) {
    if (this.game.gold < TOWERS[kind].ranks[0].cost) return
    const restriction = purchaseRule(this.game, this.tracking)?.(kind, 1)
    if (restriction) {
      this.deselect()
      return notice(restriction)
    }
    if (this.send({ op: 'build', site, kind })) this.deselect()
  }

  previewTower(kind?: TowerKind) {
    // 同一次选卡会依次收到悬停、按下和聚焦，只在预览切换时重绘。
    if (this.selection.hover === kind) return
    const { site } = this.selection
    if (this.game.paused || site === null || this.game.towers.some((t) => t.site === site)) return
    this.selection.hover = kind
    this.refresh()
    if (kind) this.draw()
  }

  /** 预告只打开木台，清空原来的预选塔，不能让定位变成购买或取消集火。 */
  inspectSite(site: number, kind: TowerKind) {
    if (this.game.paused || this.ended || this.aiming) return
    this.cancelWait()
    this.sell = false
    const occupied = this.game.towers.some((tower) => tower.site === site)
    this.selection = { ...blank(), site, hover: occupied ? undefined : kind }
    this.keyboardSite = site
    this.refresh()
    const target = occupied
      ? document.querySelector<HTMLElement>(`[data-act="site"][data-site="${site}"]`)
      : document.querySelector<HTMLElement>(`#build-picker .build-card[data-kind="${kind}"]`)
    if (target && !occupied) target.toggleAttribute('data-scouted', true)
    target?.focus({ preventScroll: true })
    this.draw()
  }

  site(index: number) {
    if (this.game.paused || this.ended || this.aiming) return
    this.cancelWait()
    this.sell = false
    const tower = this.game.towers.find((t) => t.site === index)
    const crystal = this.game.crystals.find((b) => b.site === index)
    if (this.selection.kind && crystal) {
      notice('先清掉蜜晶，才能在这里建塔')
      return
    }
    if (crystal) {
      if (this.send({ op: 'focus', target: { type: 'crystal', site: index } })) {
        this.sound.cue('focus')
        this.deselect()
      }
    } else if (this.selection.kind && !tower) {
      this.build(index, this.selection.kind)
    } else {
      if (!tower && !document.querySelector('#announcements.bad')) notice('')
      this.selection = { ...blank(), site: this.selection.site === index ? null : index }
      this.sound.cue('tap')
    }
    this.refresh()
  }

  private focusEnemy(id: number) {
    if (this.send({ op: 'focus', target: { type: 'enemy', id } })) {
      this.sound.cue('focus')
      this.deselect()
    }
  }

  hit(p: Point) {
    const game = this.game
    if (game.paused || this.ended || this.aiming) return
    const { site, enemy, blocked } = pickTarget(
      game,
      this.board,
      this.v,
      p,
      this.selection,
      this.clock.fraction,
    )
    if (blocked >= 0) return this.site(blocked)
    if (enemy >= 0) {
      this.focusEnemy(enemy)
    } else if (site >= 0) this.site(site)
    else {
      if (!this.hasSelection() && hitsHero(game, this.v, p)) return this.useSkill()
      this.deselect()
    }
  }

  cancelWait() {
    if (!this.waiting) return
    const { timer, button, controller } = this.waiting
    this.waiting = undefined
    window.clearTimeout(timer)
    button.removeAttribute('aria-busy')
    controller.abort()
  }

  // 只有新布阵可能先于升级图到达。等待同一个请求，改选、暂停或离场即撤销原操作。
  private async prepare(name: 'upgrade' | 'launch', load: (signal: AbortSignal) => Promise<void>) {
    const button = document.querySelector<HTMLButtonElement>(`.hud [data-act="${name}"]`)
    if (!button || this.waiting?.button === button) return
    this.cancelWait()
    const fail = () => {
      if (this.waiting !== request) return
      this.cancelWait()
      notice('炮塔插画未加载，点原按钮重试', true, 3600)
    }
    // 连接迟迟没有响应时撤销操作，迟到的插画只补图，不再自动开战或扣款。
    const controller = new AbortController()
    const request = {
      button,
      controller,
      timer: window.setTimeout(() => {
        controller.abort(new DOMException('等待炮塔插画超时', 'TimeoutError'))
        fail()
      }, 4000),
    }
    this.waiting = request
    button.setAttribute('aria-busy', 'true')
    try {
      await load(controller.signal)
    } catch {
      return fail()
    }
    if (this.waiting !== request) return
    this.cancelWait()
    if (button.isConnected) this.action(name)
  }

  action(name: string, kind?: TowerKind) {
    if (this.game.paused || this.ended || this.aiming) return
    if (this.waiting && this.waiting.button.dataset.act !== name) this.cancelWait()
    if (name === 'hero') return this.useSkill()
    if (name === 'skip-lesson') {
      this.guide.stop()
      this.markTaught()
      this.sound.cue('tap')
      this.refresh()
      if (!this.slot.progress.warning) notice('指引已跳过，可在暂停时重看', false, 2100)
      return
    }
    const site = this.selection.site
    if (name === 'tower' && kind) {
      const restriction = purchaseRule(this.game, this.tracking)?.(kind, 1)
      if (restriction || this.game.gold < TOWERS[kind].ranks[0].cost) {
        // 改选了不能建的塔，不能让上一次预选在下个木台扣款。
        if (this.selection.kind) this.deselect()
        if (restriction) notice(restriction)
        return
      }
    }
    if (name === 'upgrade') {
      const tower = this.game.towers.find((t) => t.site === site)
      if (!tower) return
      const next = TOWERS[tower.kind].ranks[tower.grade]
      if (!next || this.game.gold < next.cost) return
      const restriction = purchaseRule(this.game, this.tracking)?.(tower.kind, tower.grade + 1)
      if (restriction) return notice(restriction)
    }
    if ((name === 'upgrade' || name === 'launch') && this.loadRanks && !this.art.ranks)
      return void this.prepare(name, this.loadRanks)
    this.sound.cue('tap')
    if (name === 'locate') {
      const left = this.game.crystals.length
      if (left) {
        this.deselect()
        this.hud.revealCrystals(reduced.matches)
      }
      notice(left ? `还剩 ${left} 颗蜜晶，清光多一星` : '蜜晶已清光，通关多一星', false, 2600)
      return
    }
    if (name === 'cycle') {
      const target = nextTarget(this.game)
      if (!target) return notice('等小兽出场后就能点名')
      if (this.game.focus?.type === 'enemy' && this.game.focus.id === target.id)
        return notice('场上只有这一只，已锁定')
      this.focusEnemy(target.id)
      return
    }
    if (name === 'boss') {
      const boss = this.game.enemies.find((e) => isBoss(e.kind))
      if (boss) this.focusEnemy(boss.id)
      return
    }
    if (name === 'unfocus') {
      if (!this.game.focus) return
      if (this.send({ op: 'focus', target: null })) this.deselect()
      return
    }
    if (name === 'speed') {
      this.guide.endFocus()
      this.speed = this.speed === 1 ? 2 : 1
      this.saveRun()
    }
    if (name === 'launch') {
      if (this.send({ op: 'launch' })) this.deselect()
    }
    if (name === 'deselect') this.deselect()
    if ((name === 'spark' || name === 'light') && !this.game.sparks) {
      if (this.game.crystals.length) {
        if (!this.slot.progress.profile.taught) this.guide.review('lamp', this.game.wave)
        this.deselect()
        this.hud.revealCrystals(reduced.matches)
        notice(lampAdvice(this.game, this.tracking), false, 2700)
      } else notice('本关的萤火已用完')
      return
    }
    if (name === 'light' || name === 'spark') {
      if (name === 'light' && this.beginSpark()) return
      notice(lampAdvice(this.game, this.tracking), false, 2400)
      return
    }
    if (name === 'tower' && kind) {
      if (site !== null && !this.game.towers.some((t) => t.site === site)) this.build(site, kind)
      else {
        this.sell = false
        this.selection = { ...blank(), kind: kind === this.selection.kind ? null : kind }
      }
    }
    if (site !== null) {
      if (name === 'upgrade') this.send({ op: 'upgrade', site })
      if (name === 'sell') this.sell = true
      if (name === 'cancel-sell') this.sell = false
      if (name === 'sell-now' && this.sell && this.send({ op: 'sell', site })) this.deselect()
    }
    this.refresh()
  }
}
