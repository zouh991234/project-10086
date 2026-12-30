import meadow from '../../../data/levels/01-meadow.json'
import { Battle } from '../../core/battle'
import { FixedClock } from '../../core/clock'
import { coveredByTower } from '../../core/combat'
import { ENEMIES, TOWERS } from '../../core/content'
import { type Command, type EnemyKind, HZ, isBoss, type Level, LIGHT, type Point } from '../../core/types'
import type { Pictures } from '../../rendering/atlas'
import { Board, type Preview, paintTerrain } from '../../rendering/board'
import { pickerLayout } from '../../rendering/build-positions'
import { Effects } from '../../rendering/effects'
import { pickTarget } from '../../rendering/hit'
import { aimSpark } from '../../rendering/spark-aim'
import { Progress } from '../../storage/profile'
import { listenForTouches, loadArt, measure, supportPaths, type WeChat } from './host'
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
const towerNames = level.available.map((kind) => TOWERS[kind].name).join(' · ')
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
let buildSlots: ReturnType<typeof pickerLayout> | undefined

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

function select(site: number | null = null) {
  selection.site = site
  selection.lighting = false
  selection.spark = undefined
  buildSlots = undefined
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

function issue(command: Command) {
  const result = game.command(command)
  if (!result.ok) {
    tell(result.reason)
    return false
  }
  if (command.op === 'pause' || command.op === 'resume' || command.op === 'launch') resetClock()
  if (command.op === 'upgrade') notice = ''
  return true
}

function mapTap(point: Point) {
  if (!board) return
  const p = { x: point.x, y: point.y - layout.mapY }
  const { site, enemy } = pickTarget(game, board, layout.view, p, selection, clock.fraction)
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
  } else {
    select(selection.site === site ? null : site)
  }
}

function battleHint() {
  if (selection.lighting) {
    const aim = selection.spark
    if (!aim) return '拖到塔上点灯，拖回红区取消'
    if (aim.state !== 'aim') return '这里不能点灯，松手取消'
    const count = aim.targets.filter((link) => !link.from).length
    return `松手点亮 ${count} 座塔 · 加速 ${LIGHT.ticks / HZ} 秒`
  }
  const focus = game.focus
  if (focus?.type === 'enemy') {
    const enemy = game.enemies.find((item) => item.id === focus.id)
    if (enemy) {
      const name = ENEMIES[enemy.kind].name
      const hp = `${enemy.hp}/${enemy.maxHp}`
      return coveredByTower(game, enemy) ? `集火${name} · ${hp}` : `${name} ${hp} · 等入射程`
    }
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

function controls(sites: Point[]) {
  const { center, span, deck, slot, margin } = panel
  const { site } = selection
  const tower = game.towers.find((item) => item.site === site)
  panel.resources(art, game.hearts, game.gold, game.sparks, selection.lighting)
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
    const half = slot * 1.5
    panel.button(
      'upgrade',
      margin,
      deck,
      half - 6,
      next ? '升级' : '已满级',
      next && game.gold >= next.cost ? () => issue({ op: 'upgrade', site: id }) : null,
      next ? `${next.cost} 金` : '三级',
      true,
    )
    panel.button(
      'sell',
      margin + half,
      deck,
      half - 6,
      '出售',
      () => {
        selling = true
      },
      `+${refund}`,
    )
  } else if (site !== null) {
    // 换木台和转屏时才重新排布。横屏的投影已扣除上下操作栏。
    if (!buildSlots) {
      const { view, mapY } = layout
      const occupied = view.vertical
        ? [
            { left: margin, top: 0, width: span, height: 44 },
            { left: margin, top: deck, width: span, height: 68 },
          ]
        : []
      buildSlots = pickerLayout(view, sites, site, level.available.length, occupied).map((box) => ({
        ...box,
        top: box.top + mapY,
      }))
    }
    panel.buildMenu(art, buildSlots, level.available, game.gold, (kind) => {
      if (issue({ op: 'build', site, kind })) select()
    })
    hint = towerNames
  } else {
    hint = battleHint()
  }
  const x = margin + slot * 3
  if (game.phase === 'active') {
    slab(c, x, deck, slot - 6, 60, '#412718')
    label(c, `第 ${game.wave} 波`, x + slot / 2 - 3, deck + 19, 15, '#FFD65A')
    label(c, `共 ${level.waves.length} 波`, x + slot / 2 - 3, deck + 41, 14)
  } else {
    const ready = game.phase === 'ready'
    panel.button(
      'launch',
      x,
      deck,
      slot - 6,
      ready ? '开波' : '提前开波',
      () => {
        if (issue({ op: 'launch' })) select()
      },
      ready ? '第 1 波' : `${Math.ceil(game.breakLeft / HZ)} 秒`,
      true,
    )
  }
  panel.hint(!selection.lighting && notice && Date.now() < noticeUntil ? notice : hint, !tower)
}

function overlay() {
  const { width, height } = layout
  const x = width / 2,
    y = height / 2
  c.fillStyle = 'rgba(21,38,23,.63)'
  c.fillRect(-layout.left, -layout.top, layout.windowWidth, layout.windowHeight)
  const best = `最佳 ${progress.profile.stars[level.id] ?? 0} 星`
  if (game.paused) {
    panel.banner(y, '已暂停', `${level.name} · ${best}`, progress.warning || '点蜜晶集火，拖萤火到塔上点灯')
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

function sparkAt(point: Point) {
  if (point.x < 0 || point.x >= layout.width || point.y < 44 || point.y >= panel.deck) return
  return aimSpark(game, layout.view, { x: point.x, y: point.y - layout.mapY })
}

const touch = listenForTouches(
  wx,
  (p) => {
    if (hidden) return null
    const point = local(p)
    const button = panel.hit(point)
    if (button?.id === 'spark') return game.sparks && game.towers.length ? 'spark' : 'spark-help'
    if (button) return button.tap ? button.id : null
    if (!board || blocked() || point.y < 44 || point.y >= panel.deck) return null
    return 'map'
  },
  (id, p) => {
    if (id === 'spark') {
      // 松手点可能和最后一个移动事件不同，不能照着上一帧的塔位扣费。
      const aim = selection.spark && sparkAt(local(p))
      select()
      if (aim?.state === 'aim' && aim.site !== null && issue({ op: 'light', site: aim.site }))
        tell(`已点亮 · 加速 ${LIGHT.ticks / HZ} 秒`)
    } else if (id === 'spark-help') {
      tell(
        game.sparks ? '先建一座攻击塔' : game.crystals.length ? '打碎蜜晶可获得萤火' : '本关的萤火已用完',
      )
    } else if (id === 'map') mapTap(local(p))
    else panel.hit(local(p))?.tap?.()
    draw()
  },
  () => {
    if (!board || blocked()) draw()
  },
  (p) => {
    if (!p) {
      select()
      draw()
      return true
    }
    const point = local(p)
    if (point.x < 0 || point.x >= layout.width || point.y < 0 || point.y >= layout.height) return false
    if (!selection.lighting) {
      select()
      selection.lighting = true
    }
    selection.spark = sparkAt(point)
    draw()
    return true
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
    else controls(layout.sites)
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
  if (blocked()) touch.cancel()
  // 同一步内不能重复消耗。手指停在塔上时，预览随实际可延长时间更新。
  else if (selection.spark?.state === 'blocked')
    selection.spark = aimSpark(game, layout.view, selection.spark.point)
  draw()
}

wx.onWindowResize(() => {
  touch.cancel()
  layout = measure(wx, canvas)
  buildSlots = undefined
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
