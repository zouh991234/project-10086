import { ENEMIES, TOWERS } from '../core/content'
import { lightTargets } from '../core/abilities'
import { HZ, isBoss, type Combat, type TowerKind } from '../core/types'
import { towerArt } from '../rendering/atlas'
import type { Preview } from '../rendering/board'
import type { Viewport } from '../rendering/viewport'
import { icon, pic } from './icons'
import { waveSummary } from './waves'

type Field =
  | 'life'
  | 'cash'
  | 'charge'
  | 'wave'
  | 'mini-wave'
  | 'speed'
  | 'wave-progress'
  | 'launch'
  | 'shop'
  | 'tip'
  | 'threat'
  | 'forecast'
  | 'cycle'
  | 'wings'
  | 'shop-wrap'
  | 'target-card'
const element = (name: Field) => document.getElementById(name) as HTMLElement

export function hud(levelName: string) {
  return `<div class="hud enter">
    <div class="resource-bar">
      <div class="resource life" aria-label="星灯生命">${pic('heart')}<strong id="life"></strong></div>
      <div class="resource cash" aria-label="金币">${pic('coin')}<strong id="cash"></strong></div>
    </div>
    <button class="wave-plaque wood" data-act="forecast" aria-label="查看来袭预告">
      ${pic('pennant')}<span id="wave"></span><span id="mini-wave"></span><span class="wave-track"><i id="wave-progress"></i></span>
    </button>
    <div class="controls">
      <button class="medallion" data-act="speed" aria-label="切换倍速"><strong id="speed">1×</strong></button>
      <button class="medallion" data-act="pause" aria-label="暂停">${icon('pause')}</button>
    </div>
    <button id="threat" data-act="boss" hidden>${icon('crosshair')}<span></span></button>
    <button id="target-card" data-act="unfocus" aria-label="取消集火" hidden><span></span>${icon('close')}</button>
    <div class="dock">
      <button id="wings" class="spark-action wood" data-act="spark" aria-label="使用萤火">${pic('spark')}<b id="charge"></b><span>萤火</span></button>
      <div id="shop-wrap"><div id="tip" hidden></div><div id="shop"></div></div>
      <div class="wave-actions">
        <button data-act="forecast" id="forecast" class="foe-hint"></button>
        <button class="wood" id="cycle" data-act="cycle" aria-label="切换集火目标，优先点名露珠医" title="切换集火目标（Q）" hidden>${icon('crosshair')}<span>切换目标</span></button>
        <button id="launch" class="primary" data-act="launch">${icon('play')}<span>开始战斗</span></button>
      </div>
    </div>
    <div class="location" id="location">${levelName}</div>
  </div>`
}

function setText(el: Element, value: number | string) {
  const text = String(value)
  if (el.textContent !== text) el.textContent = text
}

function offer(game: Combat, selection: Preview, sell: boolean) {
  const tower = game.towers.find((t) => t.site === selection.site)
  if (tower) {
    const spec = TOWERS[tower.kind]
    const next = spec.ranks[tower.grade]
    const rank = spec.ranks[tower.grade - 1]
    const amount = game.refund(tower.site)
    const metric = {
      bell: '减速',
      nut: '爆炸半径',
      pod: '伤害',
      quill: '穿透',
      volt: '连锁',
      wax: '每秒灼伤',
      fan: '加速',
      prism: '余光',
    }[tower.kind]
    const metricValue = (value: typeof rank) => {
      if (tower.kind === 'bell') return `${Math.round(value.slow * 100)}%`
      if (value.boost) return `${Math.round(value.boost * 100)}%`
      if (value.relay) return `${value.relay / HZ}秒`
      if (value.pierce || value.chain || value.burn) return value.pierce ?? value.chain ?? value.burn
      return tower.kind === 'nut' ? value.radius : value.damage
    }
    if (sell)
      return `<div class="sell-prompt wood">
      <span>卖出${spec.name}，收回 ${amount} 金？</span>
      <button class="mini" data-act="cancel-sell">取消</button><button class="primary" data-act="sell-now">确认出售</button>
    </div>`
    return `<div class="manage wood">
        <div class="tower-name">${pic(towerArt(tower.kind, tower.grade))}<div><b>${spec.name}</b><small>${tower.grade} 级 · ${metric} ${metricValue(rank)}${next ? ` → ${metricValue(next)}` : ''}</small></div></div>
        <button class="mini" data-act="upgrade" ${next ? '' : 'disabled'}>${icon('up')}<span>${next ? '升级' : '满级'}${next ? `<small>${pic('coin')} ${next.cost}</small>` : ''}</span></button>
        ${tower.kind === 'fan' ? '' : `<button class="mini light" data-act="light">${pic('spark')}<span>点灯<small>6 秒</small></span></button>`}
        <button class="mini" data-act="sell"><span>出售<small>${pic('coin')} ${amount}</small></span></button>
        <button class="dismiss" aria-label="取消选择" data-act="deselect">${icon('close')}</button>
    </div>`
  }
  return `<div class="build-list wood">${game.level.available
    .map((id) => {
      const spec = TOWERS[id]
      const cost = spec.ranks[0].cost
      return `<button class="build-card ${id}" data-act="tower" data-kind="${id}" aria-label="${spec.name} ${cost} 金，${spec.role}" aria-pressed="${id === selection.kind}">
      ${pic(id, 'turret')}<span class="build-desc"><b data-short="${spec.role.slice(-2)}">${selection.site === null ? spec.name : spec.role}</b><span>${pic('coin')}<span class="price">${cost}</span></span></span>
    </button>`
    })
    .join('')}</div>`
}

export function hint(game: Combat, selection: Preview, taught: boolean, sell: boolean) {
  if (sell) return ''
  const tower = game.towers.find((t) => t.site === selection.site)
  if (tower) {
    if (tower.kind === 'fan') {
      const reach = TOWERS.fan.ranks[tower.grade - 1].range
      const n = game.towers.filter(
        (t) => t.kind !== 'fan' && Math.hypot(t.x - tower.x, t.y - tower.y) <= reach,
      ).length
      return n ? `正在为 ${n} 座邻塔加速 · 同类取最高` : '圈内建攻击塔，风车才会生效'
    }
    if (game.sparks) {
      const group = lightTargets(game.towers, tower.site, game.tick)
      const relays = group.filter((t) => t.from)
      if (!relays.length) return `点灯 · ${group.length} 座塔，双倍射速`
      const timings = relays.map((r) => (r.until - game.tick) / HZ).join('、')
      return `${group.length - relays.length} 座点亮 6 秒 · 余光 ${timings} 秒`
    }
    return tower.grade === 3
      ? '已满级'
      : `升级 · 射程 ${TOWERS[tower.kind].ranks[tower.grade - 1].range} → ${TOWERS[tower.kind].ranks[tower.grade].range}`
  }
  if (selection.lighting) return '选一座塔，查看点灯范围'
  if (selection.kind) return `${TOWERS[selection.kind].role} · 再点一个加号建造`
  if (selection.site !== null) {
    if (selection.hover) {
      const spec = TOWERS[selection.hover]
      return `${spec.name} · ${spec.role} · ${spec.ranks[0].cost} 金`
    }
    if (!taught && game.level.id === 'meadow' && selection.site === 2 && !game.towers.length)
      return '选一种塔 · 先试试快速单攻'
    return '选一种塔 · 按住预览射程'
  }
  if (game.focus?.type === 'crystal')
    return game.phase === 'ready' ? '开波后开始清障' : '正在清障 · 再点一次取消'
  if (game.focus) {
    const id = game.focus.id
    // 蛾王牌已高亮，另有可取消的目标卡，避免下路再叠一层重复提示。
    return game.enemies.some((e) => e.id === id && e.kind === 'moth') ? '' : '已集火 · 再点一次取消'
  }
  if (game.phase === 'ready' && game.level.id !== 'meadow' && !game.towers.length)
    return game.level.objective
  if (game.phase === 'ready' && game.towers.length && game.towers.every((t) => t.kind === 'fan'))
    return '风车负责加速，还要建一座攻击塔'
  if (
    game.level.id === 'meadow' &&
    game.phase === 'break' &&
    game.wave === 8 &&
    !game.towers.some((t) => t.kind === 'nut' && t.grade === 3)
  )
    return '下波龟群扎堆，在弯道升满爆栗炮'
  if (taught) return ''
  if (game.phase === 'ready') {
    if (game.level.id === 'meadow' && game.towers.length === 1) {
      const first = game.towers[0]
      if (first.kind === 'pod' && first.grade === 1) return '再点豆荚连射，升到二级'
    }
    return game.towers.length ? '准备好了就开始战斗' : '点木台上的 ＋ 建塔'
  }
  if (game.sparks && !game.stats.lights && game.wave <= 3) return '选塔点灯，射速翻倍'
  if (!game.stats.cleared && game.towers.length && game.wave <= 2) return '点蜜晶，清障得金币和萤火'
  return ''
}

export class Hud {
  private menuKey = ''
  private previewKey = ''
  private targetsKey = ''
  private view?: Viewport

  constructor(private readonly targets: HTMLElement) {}

  update(game: Combat, selection: Preview, v: Viewport, speed: number, taught: boolean, sell: boolean) {
    setText(element('life'), game.hearts)
    setText(element('cash'), game.gold)
    setText(element('charge'), game.sparks)
    setText(element('speed'), `${speed}×`)
    const total = game.level.waves.length
    setText(
      element('wave'),
      game.phase === 'break'
        ? `下波 ${game.wave + 1} / ${total}`
        : `第 ${Math.max(1, game.wave)} / ${total} 波`,
    )
    element('wave-progress').style.width = `${(100 * game.wave) / game.level.waves.length}%`
    element('wings').classList.toggle('bright', game.sparks > 0)
    element('wings').classList.toggle('chosen', selection.lighting)
    const tower = game.towers.find((t) => t.site === selection.site)
    const key = [game.phase, tower?.grade, selection.site, selection.kind, sell, game.sparks].join('/')
    if (this.menuKey !== key) {
      this.menuKey = key
      element('shop').innerHTML = offer(game, selection, sell)
    }
    for (const btn of element('shop').querySelectorAll<HTMLElement>('[data-kind]')) {
      const id = btn.dataset.kind as TowerKind
      const spec = TOWERS[id]
      const cost = spec.ranks[0].cost
      const diff = cost - game.gold
      btn.classList.toggle('short', diff > 0)
      setText(btn.querySelector('.price') as HTMLElement, diff > 0 ? `差${diff}` : cost)
      const label = `${spec.name} ${cost} 金，${spec.role}${diff > 0 ? `，还差 ${diff} 金` : ''}`
      if (btn.getAttribute('aria-label') !== label) btn.setAttribute('aria-label', label)
    }
    const tip = hint(game, selection, taught, sell)
    element('tip').hidden = !tip
    setText(element('tip'), tip)

    const launch = element('launch')
    const active = game.phase === 'active'
    launch.hidden = active
    element('cycle').hidden = !active
    if (!active) {
      setText(
        launch.querySelector('span') as HTMLElement,
        game.phase === 'break' ? `开波 ${Math.ceil(game.breakLeft / HZ)}s` : '开始战斗',
      )
    }
    const index = Math.min(game.wave, game.level.waves.length - 1)
    const preview = element('forecast')
    const previewKey = index + game.phase + (game.wave === game.level.waves.length ? 'last' : '')
    if (previewKey !== this.previewKey) {
      this.previewKey = previewKey
      const { kind, mixed, count } = waveSummary(game.level.waves[index])
      const future = game.wave < game.level.waves.length
      const label = game.phase === 'ready' ? '首波' : future ? '下波' : '末波'
      const mini = element('mini-wave')
      mini.hidden = active
      mini.innerHTML = mixed ? `共 ${count} 只` : `${pic(kind)}×${count}`
      preview.innerHTML = `${pic(kind)}<span>${label} · ${mixed ? '共' : ''}${count} 只</span>${icon('arrow')}`
      preview.setAttribute('aria-label', `${label} ${count} 只，查看预告`)
      preview.classList.toggle('solo', active)
    }
    const boss = game.enemies.find((e) => isBoss(e.kind))
    const warning = element('threat')
    warning.hidden = !boss
    if (boss) {
      const chosen = game.focus?.type === 'enemy' && game.focus.id === boss.id
      const name = ENEMIES[boss.kind].name
      const tip =
        boss.kind === 'moth' ? (boss.enraged ? '已召援' : '半血召援') : boss.enraged ? '冲刺中' : '半血加速'
      setText(warning.querySelector('span') as HTMLElement, `${name} · ${tip}`)
      warning.setAttribute('aria-label', `${chosen ? '取消集火' : '集火'}${name}，${tip}`)
      warning.setAttribute('aria-pressed', String(chosen))
    }

    const targetKey = [
      game.towers.map((t) => [t.kind, t.site, t.grade].join(':')),
      game.crystals.map((t) => t.site),
    ].join('/')
    if (this.view !== v || this.targetsKey !== targetKey) {
      this.view = v
      this.targetsKey = targetKey
      this.targets.innerHTML = game.level.sites
        .map((spot, i) => {
          const p = v.project(spot)
          const built = game.towers.find((t) => t.site === i)
          const crystal = game.crystals.find((t) => t.site === i)
          const label = built
            ? `${TOWERS[built.kind].name} ${built.grade} 级`
            : crystal
              ? `蜜晶，奖励 ${crystal.gold} 金`
              : '空塔位'
          const width = Math.max(44, v.scale * 116)
          return `<button data-act="site" data-site="${i}" aria-label="${i + 1} 号${label}" style="left:${p.x}px;top:${p.y}px;width:${width}px;height:${width}px"></button>`
        })
        .join('')
    }
    const card = element('target-card')
    const caption = card.querySelector('span') as HTMLElement
    const focus = game.focus
    const enemy = focus?.type === 'enemy' && game.enemies.find((e) => e.id === focus.id)
    const crystal = focus?.type === 'crystal' && game.crystals.find((e) => e.site === focus.site)
    card.hidden = !enemy && !crystal
    if (enemy)
      setText(
        caption,
        `${ENEMIES[enemy.kind].name} ${enemy.hp}/${enemy.maxHp}${enemy.shield ? `  盾 ${enemy.shield}` : ''}`,
      )
    if (crystal) setText(caption, `蜜晶 · ${crystal.hp}/${crystal.maxHp}　+${crystal.gold} 金`)
  }
}
