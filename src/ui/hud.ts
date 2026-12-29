import { ENEMIES, TOWERS } from '../core/content'
import { HZ, isBoss, type Combat, type TowerKind } from '../core/types'
import { towerArt } from '../rendering/atlas'
import type { Preview } from '../rendering/board'
import type { Viewport } from '../rendering/viewport'
import { icon, pic } from './icons'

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
    <div id="threat" hidden></div>
    <div id="target-card" hidden></div>
    <div class="dock">
      <button id="wings" class="spark-action wood" data-act="spark" aria-label="使用萤火">${pic('spark')}<b id="charge"></b><span>萤火</span></button>
      <div id="shop-wrap"><div id="tip" hidden></div><div id="shop"></div></div>
      <div class="wave-actions">
        <button data-act="forecast" id="forecast" class="foe-hint"></button>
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
      ${pic(id, 'turret')}<span class="build-desc"><b>${selection.site === null ? spec.name : spec.role}</b><span>${pic('coin')} ${cost}</span></span>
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
    if (game.sparks && tower.kind === 'prism')
      return `点亮 ${game.links(tower.site).length} 座 · 余光传给远塔`
    if (game.sparks) return `点灯 · ${game.links(tower.site).length} 座塔，双倍射速`
    return tower.grade === 3
      ? '已满级'
      : `升级 · 射程 ${TOWERS[tower.kind].ranks[tower.grade - 1].range} → ${TOWERS[tower.kind].ranks[tower.grade].range}`
  }
  if (selection.lighting) return '选一座塔，查看点灯范围'
  if (selection.kind) return `${TOWERS[selection.kind].role} · 再点一个加号建造`
  if (selection.site !== null) return '选一种塔，放在这里'
  if (game.focus?.type === 'crystal')
    return game.phase === 'ready' ? '开波后开始清障' : '正在清障 · 再点一次取消'
  if (game.focus) return '已集火 · 再点一次取消'
  if (game.phase === 'ready' && game.level.id !== 'meadow' && !game.towers.length)
    return game.level.objective
  if (game.phase === 'ready' && game.towers.length && game.towers.every((t) => t.kind === 'fan'))
    return '风车负责加速，还要建一座攻击塔'
  if (taught) return ''
  if (game.phase === 'ready') return game.towers.length ? '准备好了就开始战斗' : '点木台上的 ＋ 建塔'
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
    setText(element('wave'), `第 ${Math.max(1, game.wave)} / ${game.level.waves.length} 波`)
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
      btn.classList.toggle('short', game.gold < TOWERS[id].ranks[0].cost)
    }
    const tip = hint(game, selection, taught, sell)
    element('tip').hidden = !tip
    setText(element('tip'), tip)

    const launch = element('launch')
    const active = game.phase === 'active'
    launch.hidden = active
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
      const groups = game.level.waves[index].groups
      const first = groups.find((g) => isBoss(g.kind)) ?? groups[0]
      const future = game.wave < game.level.waves.length
      const label = game.phase === 'ready' ? '首波' : future ? '下波' : '末波'
      const count = groups.reduce((sum, g) => sum + g.count, 0)
      const mini = element('mini-wave')
      mini.hidden = active
      mini.innerHTML = `${pic(first.kind)}×${count}`
      preview.innerHTML = `${pic(first.kind)}<span>${label} · ${count} 只</span>${icon('arrow')}`
      preview.setAttribute('aria-label', `${label} ${count} 只，查看预告`)
      preview.classList.toggle('solo', active)
    }
    const boss = game.enemies.find((e) => isBoss(e.kind))
    const warning = element('threat')
    warning.hidden = !boss
    if (boss)
      setText(
        warning,
        boss.kind === 'moth'
          ? boss.enraged
            ? '蛾王召来了四只幼菇！'
            : '月冠蛾王 · 半血召援'
          : boss.enraged
            ? '暮冠兽正在冲刺！'
            : '暮冠兽 · 半血后加速',
      )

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
    const focus = game.focus
    const enemy = focus?.type === 'enemy' && game.enemies.find((e) => e.id === focus.id)
    const crystal = focus?.type === 'crystal' && game.crystals.find((e) => e.site === focus.site)
    card.hidden = !enemy && !crystal
    if (enemy)
      setText(
        card,
        `${ENEMIES[enemy.kind].name} · ${enemy.hp}/${enemy.maxHp}${enemy.shield ? `  盾 ${enemy.shield}` : ''}`,
      )
    if (crystal) setText(card, `蜜晶 · ${crystal.hp}/${crystal.maxHp}　+${crystal.gold} 金`)
  }
}
