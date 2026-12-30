import { pickerLayout } from '../../src/rendering/build-positions'
import { Viewport } from '../../src/rendering/viewport'
import { icon, paintIcons } from './art'
import { focusStatus, preview, sellPrice } from './combat'
import { type Battle, ENEMIES, type Point, SITES, TOWERS, type Tower, type TowerKind, WAVES } from './rules'
import {
  adviceFor,
  enemyType,
  incoming,
  modeName,
  role,
  towerKinds,
  towerType,
  warning,
  waveNames,
} from './tactics'

export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`缺少控件 ${id}`)
  return node as T
}

export interface Selection {
  site: number | null
  preview: TowerKind | null
  selling: boolean
}

function text(id: string, value: string | number) {
  const node = element(id)
  if (node.textContent !== String(value)) node.textContent = String(value)
}

const content = new WeakMap<HTMLElement, string>()

function replace(root: HTMLElement, html: string) {
  if (content.get(root) === html) return
  root.innerHTML = html
  content.set(root, html)
  paintIcons(root)
}

function stalePrice(button: HTMLButtonElement, price: number, gold: number) {
  button.setAttribute('aria-disabled', String(price > gold))
  button.classList.toggle('expensive', price > gold)
}

export function arrangePicker(position: (site: number) => Point, site: number) {
  const picker = element('picker')
  const view = new Viewport(innerWidth, innerHeight)
  const controls = ['hud', 'dock'].map((id) => element(id).getBoundingClientRect())
  const slots = pickerLayout(
    view,
    SITES.map((_, i) => position(i)),
    site,
    towerKinds.length,
    controls,
  )
  const buttons = picker.querySelectorAll<HTMLButtonElement>('button')
  for (const [index, button] of buttons.entries()) {
    const box = slots[index]
    if (!box) continue
    button.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`
    button.classList.toggle('tiny', box.width < 62)
  }
}

export function showPicker(game: Battle, position: (site: number) => Point, site: number) {
  const picker = element('picker')
  picker.hidden = false
  picker.innerHTML = towerKinds
    .map((kind) => {
      const spec = TOWERS[kind]
      const price = spec.ranks[0].cost
      return `<button class="seal" data-build="${kind}" aria-label="${spec.name}，${towerType(game.mode, kind)}，${price} 金">
      ${icon(kind)}<span>${spec.name}</span><b>${icon('coin')}${price}</b></button>`
    })
    .join('')
  paintIcons(picker)
  arrangePicker(position, site)
}

function manageTower(game: Battle, tower: Tower, selling: boolean) {
  const { kind, site, grade } = tower
  const spec = TOWERS[kind]
  const price = sellPrice(game, site)
  const rank = spec.ranks[grade - 1]
  const next = spec.ranks[1]
  const label = `${site + 1} 号 · ${spec.name} ${grade} 级`
  const type = towerType(game.mode, kind)
  const stats = `${type}　射程 ${rank.range}`
  const controls = element('manage')
  replace(
    controls,
    selling
      ? `<span><strong>卖出${spec.name}？</strong><small>收回 ${price} 金</small></span>
       <button class="green" data-do="keep">取消</button><button class="gold" data-do="sell">确认卖出</button>`
      : `<span><strong>${label}</strong><small>${stats}</small></span>
       ${grade === 1 ? `<button class="gold" data-do="upgrade" aria-label="升级，${next.cost} 金，伤害 ${rank.damage} 升至 ${next.damage}，射程 ${next.range}">升级 ${next.cost}</button>` : ''}
       <button class="green" data-do="ask-sell">卖 ${price}</button>`,
  )
  const upgrade = controls.querySelector<HTMLButtonElement>('[data-do="upgrade"]')
  if (upgrade) stalePrice(upgrade, next.cost, game.gold)
}

function combatHint(game: Battle) {
  const hit = game.effects.at(-1)
  if (hit && hit.kind !== 'leak') {
    const label = hit.kind === 'hero' ? '唐王郭' : TOWERS[hit.kind].name
    const cause = hit.resistance ? `抗 ${hit.resistance}%` : hit.damage < hit.base ? '尾击' : ''
    return `${label}打${ENEMIES[hit.enemy].name}　${cause} 实扣 ${hit.damage}`
  }
  return '点小兽提前点名，进圈就打'
}

export function refreshHud(game: Battle, selection: Selection, speed: number) {
  const running = game.phase === 'running'
  const ended = game.phase === 'won' || game.phase === 'lost'
  const wave = game.phase === 'ready' ? game.wave + 1 : game.wave
  const target = game.enemies.find((enemy) => enemy.id === game.focusId)
  const tower = game.towers.find((item) => item.site === selection.site)
  const choosing = selection.site !== null && !tower
  const picker = element('picker')
  const manage = element('manage')
  const advice = element('advice')
  const mark = element('mark')
  const action = element<HTMLButtonElement>('action')
  text('hearts', game.hearts)
  text('gold', game.gold)
  text('speed', `${speed}×`)
  text('mode-label', modeName[game.mode])
  text('team-label', game.hero ? '唐王郭助阵' : '纯塔 · 换阵')
  text('wave-label', `第 ${wave} / ${WAVES.length} 波`)
  text(
    'wave-caption',
    ended
      ? '试炼结束'
      : running
        ? `待拦 ${WAVES[wave - 1].length - game.spawned + game.enemies.length} 只`
        : `${waveNames[wave - 1]} · 预告`,
  )
  element('wave').setAttribute('aria-label', `第 ${wave} 波，来袭预告`)
  replace(
    element('incoming'),
    incoming(wave)
      .map(({ kind }) => icon(kind))
      .join(''),
  )
  action.hidden = ended
  text('action', running ? (target ? '切换目标' : '点名小兽') : `开第 ${wave} 波`)
  action.classList.toggle('aim', running)
  action.disabled = running && !game.enemies.length
  picker.hidden = !choosing
  manage.hidden = !tower
  mark.hidden = !target || selection.site !== null
  advice.hidden = ended || !mark.hidden || !!tower
  element('dock').classList.toggle('managing', !!tower)
  if (ended) return
  if (tower) {
    manageTower(game, tower, selection.selling)
    return
  }
  if (choosing) {
    for (const button of picker.querySelectorAll<HTMLButtonElement>('[data-build]')) {
      const kind = button.dataset.build as TowerKind
      stalePrice(button, TOWERS[kind].ranks[0].cost, game.gold)
      button.classList.toggle('viewing', kind === selection.preview)
    }
  }
  if (!mark.hidden && target) {
    const status = focusStatus(game)
    const state = { none: '', active: '集火', waiting: '圈外点名', blocked: '无塔能打' }[status]
    const last = game.effects
      .slice()
      .reverse()
      .find((hit) => hit.id === target.id)
    const detail = last ? `实扣 ${last.damage}` : enemyType(game.mode, target.kind)
    mark.dataset.state = status
    mark.setAttribute('aria-label', `${state}，${ENEMIES[target.kind].name}，取消点名`)
    replace(
      mark,
      `${icon(target.kind)}<span><strong>${state} · ${ENEMIES[target.kind].name} ${target.hp}</strong><small>${detail}</small></span><b>×</b>`,
    )
    return
  }

  let line: string
  let urgent = false
  if (choosing) {
    const kind = selection.preview
    if (kind) {
      const spec = TOWERS[kind]
      const rank = spec.ranks[0]
      const vs = target && preview(game.mode, kind, target.kind)
      const hit = vs ? (vs.canHit ? `点名首击 ${vs.damage}` : '打不到目标') : `伤害 ${rank.damage}`
      line = `${spec.name} · ${towerType(game.mode, kind)} · ${role[kind]} · ${hit}`
    } else line = `${Number(selection.site) + 1} 号木台 · 轻点建塔，按住看射程`
  } else if (running) line = combatHint(game)
  else if (!game.towers.length) line = '点木台的加号，布塔守星灯'
  else {
    const risk = warning(game, wave)
    urgent = !!risk
    line = risk
      ? adviceFor(game, risk.kind)
      : game.wave
        ? '守住了！可用金币升级或换塔'
        : '点塔升级或重摆，开波前全额返还'
  }
  advice.classList.toggle('warning', urgent)
  text('advice', line)
}
