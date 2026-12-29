import meadow from '../../../data/levels/01-meadow.json'
import { Battle } from '../../core/battle'
import { FixedClock } from '../../core/clock'
import { ENEMIES, TOWERS } from '../../core/content'
import {
  type Command,
  type EnemyKind,
  HZ,
  isBoss,
  type Level,
  LIGHT,
  type Point,
  type TowerKind,
} from '../../core/types'
import type { Pictures } from '../../rendering/atlas'
import { Board, paintTerrain, type Preview } from '../../rendering/board'
import { Effects } from '../../rendering/effects'
import { pickTarget } from '../../rendering/hit'
import { Progress } from '../../storage/profile'
import { listenForTaps, loadArt, measure, supportPaths, type WeChat } from './host'
import { label, Panel, slab } from './panel'

declare const wx: WeChat

// 小游戏第一次创建的是上屏画布，资源和存档均在这一步之后访问。
const canvas = wx.createCanvas()
let layout = measure(wx, canvas)
const c = canvas.getContext('2d')
supportPaths(c)
const progress = new Progress({
  getItem(key) {
    const value = wx.getStorageSync(key)
    if (value === '') return null
    if (typeof value !== 'string') throw new Error('存档格式无法识别')
    return value
  },
  setItem: (key, value) => wx.setStorageSync(key, value),
})

// 让构建只保留首关数据，避免把其他地图、路线和波次带进实验包。
const level = meadow as Level
const forecasts = level.waves.map(({ groups }) => {
  const counts = new Map<EnemyKind, number>()
  for (const { kind, count } of groups) counts.set(kind, (counts.get(kind) ?? 0) + count)
  return Array.from(counts, ([kind, count]) => `${ENEMIES[kind].name}×${count}`).join(' ')
})
const clock = new FixedClock()
let game = new Battle(level)
let art: Pictures
let board: Board | undefined
let panel: Panel
let loadError = ''
let hidden = false
let framePending = false
let speed: 1 | 2 = 1
let last = Date.now()
let time = 0
let effects = new Effects()
let notice = ''
let noticeUntil = 0
let selling = false
const selection: Preview = { site: null, kind: null, lighting: false }

async function load() {
  loadError = ''
  try {
    art = await loadArt(wx, level.map)
    board = new Board(level, art)
    if (progress.warning) tell(progress.warning)
    resetClock()
  } catch (error) {
    loadError = error instanceof Error ? error.message : '插画加载失败'
  }
  draw()
}

function resetClock() {
  clock.reset()
  last = Date.now()
}

function select(site: number | null = null, kind: TowerKind | null = null) {
  selection.site = site
  selection.kind = kind
  selling = false
  notice = ''
}

function restart() {
  game = new Battle(level)
  speed = 1
  time = 0
  effects = new Effects()
  select()
  resetClock()
}

function tell(text: string) {
  notice = text
  noticeUntil = Date.now() + 2200
}

function issue(command: Command, cost = 0) {
  const result = game.command(command)
  if (!result.ok) {
    tell(cost > game.gold ? `还差 ${cost - game.gold} 金币` : result.reason)
    return false
  }
  if (command.op === 'pause' || command.op === 'resume' || command.op === 'launch') resetClock()
  if (command.op === 'upgrade') notice = ''
  return true
}

function build(site: number, kind: TowerKind) {
  if (issue({ op: 'build', site, kind }, TOWERS[kind].ranks[0].cost)) select()
}

function choose(kind: TowerKind) {
  if (selection.site !== null) return build(selection.site, kind)
  select(null, selection.kind === kind ? null : kind)
}

function mapTap(point: Point) {
  if (!board) return
  const p = { x: point.x, y: point.y - layout.mapY }
  const { site, enemy, blocked } = pickTarget(game, board, layout.view, p, selection, clock.fraction)
  if (blocked >= 0) {
    return tell(
      game.crystals.some((item) => item.site === blocked) ? '先打碎这里的蜜晶' : '请在空木台上建塔',
    )
  }
  if (enemy >= 0) {
    select()
    if (issue({ op: 'focus', target: { type: 'enemy', id: enemy } }) && !game.focus) tell('已取消集火')
  } else if (site < 0) {
    select()
  } else if (game.crystals.some((item) => item.site === site)) {
    select()
    if (issue({ op: 'focus', target: { type: 'crystal', site } })) {
      tell(game.focus ? '集火蜜晶 · 击碎可得萤火' : '已取消集火')
    }
  } else if (selection.kind && !game.towers.some((item) => item.site === site)) {
    build(site, selection.kind)
  } else {
    select(selection.site === site ? null : site)
  }
}

function battleHint() {
  const focus = game.focus
  if (focus?.type === 'enemy') {
    const enemy = game.enemies.find((item) => item.id === focus.id)
    if (enemy) return `集火${ENEMIES[enemy.kind].name} · ${enemy.hp}/${enemy.maxHp}`
  } else if (focus?.type === 'crystal') {
    const crystal = game.crystals.find((item) => item.site === focus.site)
    if (crystal) return `蜜晶 ${crystal.hp}/${crystal.maxHp} · +${crystal.gold} 金币`
  }
  if (game.phase === 'ready') {
    return `首波 ${forecasts[0]} · ${game.towers.length ? '点蜜晶集火' : '点木桩，再选塔'}`
  }
  const boss = game.enemies.find((enemy) => isBoss(enemy.kind))
  if (boss) return `${ENEMIES[boss.kind].name} · ${boss.enraged ? '正在冲刺！' : ENEMIES[boss.kind].trait}`
  return game.wave < forecasts.length ? `下波 ${forecasts[game.wave]}` : ''
}

function controls() {
  const { center, span, deck, slot, margin } = panel
  const { site, kind } = selection
  const tower = game.towers.find((item) => item.site === site)
  panel.resources(art, game.hearts, game.gold, game.sparks)
  panel.button('speed', center + span / 2 - 100, 0, 48, `${speed}×`, () => {
    speed = speed === 1 ? 2 : 1
  })
  panel.button('pause', center + span / 2 - 46, 0, 46, '暂停', () => issue({ op: 'pause' }))

  let hint = ''
  if (tower) {
    const id = tower.site
    const spec = TOWERS[tower.kind]
    const next = spec.ranks[tower.grade]
    const rank = spec.ranks[tower.grade - 1]
    hint = `${spec.name} ${tower.grade}级 · 伤害 ${rank.damage}${next ? ` → ${next.damage}` : ''}`
    const refund = game.refund(id)
    if (selling) {
      hint = `确认出售${spec.name}？`
      panel.button('cancel', margin, deck + 6, slot * 2 - 6, '取消', () => {
        selling = false
      })
      panel.button(
        'confirm',
        center + 3,
        deck + 6,
        slot * 2 - 6,
        `卖出 +${refund}`,
        () => {
          if (issue({ op: 'sell', site: id })) select()
        },
        '',
        true,
      )
      panel.hint(hint)
      return
    }
    panel.card(
      0,
      'upgrade',
      next ? '升级' : '已满级',
      next ? `${next.cost} 金` : '三级',
      () => {
        issue({ op: 'upgrade', site: id }, next?.cost)
      },
      !!next && game.gold >= next.cost,
    )
    panel.card(
      1,
      'light',
      '点灯',
      game.sparks ? `${game.links(id).length} 座塔` : '需 1 萤火',
      () => {
        if (issue({ op: 'light', site: id })) tell(`已点亮 · 加速 ${LIGHT.ticks / HZ} 秒`)
      },
      game.sparks > 0,
    )
    panel.card(2, 'sell', '出售', `+${refund}`, () => {
      selling = true
    })
  } else {
    for (const [i, type] of level.available.entries()) {
      const spec = TOWERS[type]
      panel.card(i, type, spec.name, String(spec.ranks[0].cost), () => choose(type), type === kind, {
        art,
        name: type,
      })
    }
    if (kind) hint = `${TOWERS[kind].name} · ${TOWERS[kind].role} · 点木桩建造`
    else if (site !== null) hint = '选下方的塔建在这里'
    else hint = battleHint()
  }
  if (game.phase === 'active') {
    const x = margin + slot * 3
    slab(c, x, deck, slot - 6, 60, '#412718')
    label(c, `第 ${game.wave} 波`, x + slot / 2 - 3, deck + 19, 15, '#FFD65A')
    label(c, `共 ${level.waves.length} 波`, x + slot / 2 - 3, deck + 41, 14)
  } else {
    const ready = game.phase === 'ready'
    panel.card(
      3,
      'launch',
      ready ? '开波' : '提前开波',
      ready ? '第 1 波' : `${Math.ceil(game.breakLeft / HZ)} 秒`,
      () => {
        if (issue({ op: 'launch' })) select()
      },
      true,
    )
  }
  panel.hint(notice && Date.now() < noticeUntil ? notice : hint)
}

function overlay() {
  const { width, height } = layout
  const x = width / 2,
    y = height / 2
  c.fillStyle = 'rgba(21,38,23,.63)'
  c.fillRect(-layout.left, -layout.top, layout.windowWidth, layout.windowHeight)
  const best = `最佳 ${progress.profile.stars[level.id] ?? 0} 星`
  if (game.paused) {
    panel.banner(
      y,
      '已暂停',
      `${level.name} · ${best}`,
      progress.warning || '点蜜晶集火，点防御塔升级或点灯',
    )
    panel.button('restart', x - 128, y + 30, 116, '重开', restart)
    panel.button('resume', x + 12, y + 30, 116, '继续', () => issue({ op: 'resume' }), '', true)
  } else {
    const won = game.phase === 'won'
    const leak = game.stats.lastLeak
    const detail = won
      ? `获得 ${game.stars} 星 · ${best}`
      : `第 ${game.wave} 波 · ${leak ? ENEMIES[leak].name : '小兽'}冲过了防线`
    const line = won
      ? `剩余灯火 ${game.hearts} · 击碎 ${game.stats.cleared} 处蜜晶`
      : !game.towers.length
        ? '先在弯道建塔，再开波'
        : game.sparks
          ? '敌人靠近时，点亮弯道上的塔'
          : '在终点前补一座塔，拦住漏网的小兽'
    panel.banner(y, won ? '守住了星灯' : '星灯熄灭了', detail, progress.warning || line)
    panel.button('restart', x - 72, y + 30, 144, '再来一局', restart, '', true)
  }
}

function blocked() {
  return game.paused || game.phase === 'won' || game.phase === 'lost'
}

const local = (p: Point) => ({ x: p.x - layout.left, y: p.y - layout.top })
const touch = listenForTaps(
  wx,
  (p) => {
    if (hidden) return null
    const point = local(p)
    const button = panel.hit(point)
    if (button) return button.id
    if (!board || blocked() || point.y < 44 || point.y >= panel.deck) return null
    return 'map'
  },
  (id, p) => {
    if (id === 'map') mapTap(local(p))
    else panel.hit(local(p))?.tap()
    draw()
  },
  () => {
    if (!board || blocked()) draw()
  },
)

function draw() {
  if (hidden) return
  const { windowWidth, windowHeight, left, top, height, mapY, view, dpr } = layout
  c.save()
  c.scale(dpr, dpr)
  c.fillStyle = '#194E38'
  c.fillRect(0, 0, windowWidth, windowHeight)
  c.translate(left, top)
  panel = new Panel(c, layout, touch.pressed())
  if (!board) {
    panel.loading(height / 2, loadError, load)
  } else {
    c.save()
    c.translate(0, mapY)
    paintTerrain(c, view, art, level)
    const layout = board.draw(c, view, game, selection, time, effects.hurt(time), clock.fraction)
    effects.draw(c, view, art, time, false, { x: panel.coinX, y: 22 - mapY }, layout)
    c.restore()
    if (blocked()) overlay()
    else controls()
  }
  c.restore()
  // 加载、暂停和结算画面只在触摸或窗口变化时重绘。未消费的帧回调最多保留一个。
  if (board && !blocked() && !framePending) {
    framePending = true
    requestAnimationFrame(frame)
  }
}

function frame() {
  framePending = false
  if (hidden || blocked()) return
  const now = Date.now()
  const elapsed = Math.max(0, Math.min(250, now - last))
  last = now
  time += elapsed * speed
  if (game.phase !== 'ready') clock.advance(elapsed, speed, () => game.step())
  for (const event of game.drain()) {
    if (event.type === 'won') progress.award(level.id, game.stars)
    effects.receive(event, time)
    if (event.type === 'clear') tell(`蜜晶 +${event.amount} 金币 · 萤火 +1`)
  }
  draw()
}

wx.onWindowResize(() => {
  touch.cancel()
  layout = measure(wx, canvas)
  draw()
})
wx.onHide(() => {
  hidden = true
  touch.cancel()
  if (board && !blocked()) issue({ op: 'pause' })
})
wx.onShow(() => {
  hidden = false
  resetClock()
  draw()
})
draw()
void load()
