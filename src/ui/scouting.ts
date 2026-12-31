import { medalStatus, purchaseRule } from '../achievements'
import { ENEMIES, TOWERS } from '../core/content'
import { canHit, enemyProfile, resistance, towerProfile } from '../core/matchups'
import { coverage } from '../core/path'
import {
  type Combat,
  type EnemyKind,
  type Group,
  HZ,
  isBoss,
  type Level,
  type Point,
  type TowerKind,
  type Wave,
  WORLD,
} from '../core/types'
import { artUrl } from '../platform/images'
import { pic } from './icons'
import { counterTowers, damageName, resistanceText, sigil } from './matchup-ui'
import { buildingSite, roadAhead } from './route-coverage'
import { gateNames, meadowAdvice, waveBatches, waveRoster, waveSummary } from './waves'

function airborne(kind: EnemyKind) {
  return enemyProfile(kind).layer === 'air'
}

type Threat = {
  index: number
  group: Pick<Group, 'kind' | 'path'>
  guards: Combat['towers']
  air: boolean
  road: Point[]
  selected: boolean
}

function routes(game: Combat, first: number) {
  const threats: Threat[] = []
  const focus = game.focus
  const merged = game.phase === 'active' && game.lastRush === game.wave
  const active = merged ? game.enemies.filter((unit) => unit.born > game.launchedAt) : game.enemies
  const add = (index: number, group: Threat['group'], road: Point[], selected = false) => {
    const guards = game.towers.filter(
      (tower) =>
        canHit(tower.kind, group.kind) &&
        coverage(road, tower, TOWERS[tower.kind].ranks[tower.grade - 1].range) > 0,
    )
    threats.push({ index, group, guards, air: airborne(group.kind), road, selected })
  }
  // 提前迎战只换了待出场的编队。上一队和临时分裂、召援的小兽仍能被点名。
  for (const enemy of game.enemies) {
    const selected = focus?.type === 'enemy' && enemy.id === focus.id
    const previous = merged && enemy.born <= game.launchedAt
    if (selected || (previous && airborne(enemy.kind))) {
      add(game.wave - (previous ? 2 : 1), enemy, roadAhead(game.level.paths[enemy.path], enemy), selected)
    }
  }
  for (let index = first; index < game.level.waves.length; index++) {
    for (const [, groups] of waveBatches(game.level.waves[index])) {
      for (const group of groups) {
        const { kind, path, count, at, gap } = group
        const air = airborne(kind)
        if (index > first + 1 && !air) continue
        let road = game.level.paths[path]
        if (game.phase === 'active' && index === game.wave - 1) {
          // 队首按时入场，后续小兽可能晚一步。已经离场的队伍仍列编队，不再催玩家补防。
          const elapsed = game.tick - game.launchedAt - 1
          const last = at + (count - 1) * gap + Number(count > 1)
          const live = active.filter((e) => e.kind === kind && e.path === path)
          const front = live.sort((a, b) => a.remaining - b.remaining)[0]
          if (!front && elapsed >= last) continue
          if (front) road = roadAhead(road, front)
        }
        add(index, group, road)
      }
    }
  }
  return threats
}

// 优先看打不到的空中小兽。若已备好对空塔，就只检查眼前两波，避免后面的队伍抢走提示。
function watch(game: Combat, first: number) {
  const threats = routes(game, first)
  const nearby = threats.filter(({ index }) => index <= first + 1)
  const marked = nearby.find(({ selected }) => selected)
  if (marked) return marked
  if (game.level.id === 'meadow' && game.wave === 8) {
    return nearby.find(({ group, index }) => index === game.wave && group.kind === 'turtle')
  }
  return (
    nearby.find(({ air, guards }) => air && !guards.length) ??
    nearby.find(({ group }) => isBoss(group.kind)) ??
    nearby.find(({ air }) => air) ??
    threats.find(({ air, guards }) => air && !guards.length) ??
    nearby.find(({ guards }) => !guards.length) ??
    nearby.find(({ group: { kind } }) => resistanceText(kind)) ??
    nearby[0]
  )
}

function tactic(kind: EnemyKind) {
  switch (kind) {
    case 'moth':
      return '点名蛾王，半血时留意它召来的小菇'
    case 'medic':
      return '抢在治疗前，点名露珠医'
    case 'crown':
      return '半血后会加速，提前点名暮冠兽'
    case 'spore':
      return '在前段拦截，给分裂的小菇留出距离'
    case 'turtle':
      return '先集火领头的岩甲龟'
    case 'snail':
      return '硬壳挡轻击，先打领头的铆钉螺'
    case 'fox':
    case 'mole':
      return '留一段火力拦住冲到前排的快脚客'
    case 'crab':
      return '先点名领头的玻璃螯破盾'
    default:
      return '留意前排，点名快到终点的小兽'
  }
}

type Defence = {
  headline: string
  tip: string
  kind?: TowerKind
  site?: number
  build?: boolean
}

function defence(game: Combat, threat: Threat, tracking?: string): Defence {
  const { level, towers } = game
  const {
    group: { kind: enemy },
    air,
    road,
    guards,
    selected,
  } = threat
  const penalty = (kind: TowerKind) => resistance(towerProfile(kind).damage, enemy)
  const counters = counterTowers(level, enemy)
  const best = guards.slice().sort((a, b) => penalty(a.kind) - penalty(b.kind))[0]
  const goal = tracking && medalStatus(game, tracking)?.state === 'tracking' ? tracking : undefined
  const limit = purchaseRule(game, goal)
  const allowed = (kind: TowerKind) =>
    !limit?.(kind, 1) &&
    !(goal === 'one-variety' && towers.some((t) => t.kind !== kind)) &&
    !(goal === 'prism-falls' && kind !== 'nut')

  if (!selected && level.id === 'meadow' && game.wave === 8) {
    return { headline: '下波龟群压阵', tip: meadowAdvice(game, tracking) }
  }
  // 与首关手套保持一致，避免首次布阵时同时指向两座木台。
  if (level.id === 'meadow' && !game.wave && !towers.length) {
    return {
      headline: '先守住回弯',
      kind: 'pod',
      site: 2,
      build: true,
      tip: '3 号木台建豆荚连射',
    }
  }
  const gap = air
    ? towers.some((t) => canHit(t.kind, enemy))
      ? '前方缺对空火力'
      : '还没建对空塔'
    : '这条路还缺火力'
  for (const kind of counters) {
    if (best && penalty(kind) >= penalty(best.kind)) break
    if (!allowed(kind)) continue
    const site = buildingSite(game, road, kind)
    if (site === undefined) continue
    return {
      kind,
      site,
      build: true,
      headline: best ? `可补${damageName(towerProfile(kind).damage)}火力` : gap,
      tip: `${site + 1} 号木台建${TOWERS[kind].name}`,
    }
  }
  if (best) {
    return {
      kind: best.kind,
      site: best.site,
      headline: `${TOWERS[best.kind].name}${air ? '可对空' : '能打到这条路'}`,
      tip: selected ? '已点名，保持集火' : tactic(enemy),
    }
  }
  const candidate = counters[0]
  const blocked = candidate && !counters.some(allowed)
  const reason = blocked ? limit?.(candidate, 1) || '挑战限制了塔种' : '这条路旁没有合适的空台'
  return { headline: gap, tip: candidate ? `${TOWERS[candidate].name}可拦，${reason}` : '留意这条来路' }
}

// 战场顺时针转为竖屏，只旋转地形和路线。金圈标出建议新建的位置，勾标出已建塔。
function sketch(level: Level, route: Point[], vertical: boolean, defence: Defence) {
  const { width, height } = WORLD
  const line = route.map(({ x, y }) => `${x},${y}`).join(' ')
  const goal = route[route.length - 1]
  const point = defence.site === undefined ? undefined : level.sites[defence.site]
  const turn = vertical ? `translate(${height} 0) rotate(90)` : ''
  const marker = point
    ? `<g transform="translate(${point.x} ${point.y}) rotate(${vertical ? -90 : 0})">
      <circle r="105" fill="#422513" stroke="#fff2c1" stroke-width="12"/>
      <circle r="84" fill="${defence.build ? '#ffcf45' : '#24815f'}"/>
      <path d="${defence.build ? 'M-43 0H43M0 -43V43' : 'M-42 0L-8 32L44 -30'}" fill="none"
        stroke="${defence.build ? '#572d14' : '#fff6d0'}" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
    </g>`
    : ''
  return `<svg class="scout-sketch" viewBox="0 0 ${vertical ? `${height} ${width}` : `${width} ${height}`}" aria-hidden="true">
    <g transform="${turn}">
      <image href="${artUrl(level.map)}" width="${width}" height="${height}" preserveAspectRatio="none"/>
      <rect width="${width}" height="${height}" fill="#173724" opacity=".24"/>
      <g stroke-linecap="round" stroke-linejoin="round" fill="none">
        <polyline points="${line}" stroke="#4d2d18" stroke-width="59"/>
        <polyline points="${line}" stroke="#ffed9c" stroke-width="32"/>
      </g>
      <circle cx="${route[0].x}" cy="${route[0].y}" r="52" stroke="#fff2c7" stroke-width="16" fill="#cd4425"/>
      <path transform="translate(${goal.x} ${goal.y}) rotate(${vertical ? -90 : 0})" d="M0 -94L26 -32L93 -26L42 18L55 84L0 50L-55 84L-42 18L-93 -26L-26 -32Z"
        fill="#ffd654" stroke="#562b14" stroke-width="18" stroke-linejoin="round"/>
      ${marker}
    </g>
  </svg>`
}

function briefing(game: Combat, first: number, vertical: boolean, tracking?: string) {
  const threat = watch(game, first)
  if (!threat) return ''
  const { index, group, air, road } = threat
  const { level } = game
  const gate = gateNames(level, vertical)[group.path]
  const plan = defence(game, threat, tracking)
  const type = plan.kind && towerProfile(plan.kind).damage
  const map = sketch(level, road, vertical, plan)
  const jump =
    plan.site !== undefined && plan.kind
      ? `type="button" data-act="scout-site" data-pin="${plan.site}" data-pick="${plan.kind}"`
      : ''
  const cost = plan.build && plan.kind ? TOWERS[plan.kind].ranks[0].cost : 0
  const tag = jump ? 'button' : 'section'
  const route = `第 ${index + 1} 波${gate ? ` · ${gate}` : ''} · ${ENEMIES[group.kind].name}`
  return `<${tag} class="scout-brief${vertical ? ' tall' : ''}${plan.build || !plan.kind ? ' gap' : ''}" ${jump || 'aria-label="布防建议"'}>
    ${jump && plan.site !== undefined ? `<span class="scout-jump">${map}<span>看 ${plan.site + 1} 号台 <b aria-hidden="true">›</b></span></span>` : map}
    <span class="scout-note">
      <span class="scout-threat">${pic(group.kind)}${route}${air ? `<span>${sigil('air')}飞行</span>` : ''}</span>
      <strong>${plan.headline}</strong>
      <span class="scout-tip${cost > game.gold ? ' saving' : ''}">${plan.kind && type ? `${pic(plan.kind)}${sigil(type)}` : ''}${plan.tip}${cost ? `<span class="scout-price">${cost} 金</span>` : ''}</span>
    </span>
  </${tag}>`
}

function sequence(level: Level, wave: Wave, vertical: boolean) {
  if (wave.groups.length === 1) return ''
  const gates = gateNames(level, vertical)
  const batches = waveBatches(wave).map(([at, groups]) => {
    const time = at ? `${Math.round((at * 100) / HZ) / 100} 秒` : '开场'
    const team = groups
      .map(
        ({ kind, path, count }) =>
          `<span role="img" aria-label="${gates[path]}${ENEMIES[kind].name} ${count} 只">${pic(kind)}${gates[path]}</span>`,
      )
      .join('＋')
    return `<li><span>${team}</span><small>${time}</small></li>`
  })
  return `<ol class="scout-order" aria-label="各队首只入场时间">${batches.join('')}</ol>`
}

function formation(level: Level, wave: Wave, vertical: boolean, index: number, label: string) {
  const rows = waveRoster(level, wave, vertical)
  const enabled = level.affinities === true
  const flying = enabled ? rows.reduce((n, row) => n + (airborne(row.kind) ? row.count : 0), 0) : 0
  const warriors = rows.map(({ kind, count, gate }) => {
    const { name, trait } = ENEMIES[kind]
    const air = enabled && airborne(kind)
    const resist = enabled ? resistanceText(kind) : ''
    const stats =
      air || resist
        ? `<small class="scout-stats">${air ? `${sigil('air')}飞行` : ''}${air && resist ? ' · ' : ''}${resist}</small>`
        : ''
    return `<span class="scout-unit">${pic(kind)}<span>${name} × ${count}
      <small>${gate ? `<b>${gate}</b> · ` : ''}${trait}</small>${stats}</span></span>`
  })
  return `<article class="scout-wave${label ? ' near' : ''}">
    <h3>${label ? `<strong>${label}</strong>` : ''}第 ${index + 1} 波 <em>${wave.title}</em>
      <span>共 ${waveSummary(wave).count} 只${flying ? ` · ${sigil('air')}飞行 ${flying}` : ''}</span>
    </h3>
    ${label ? sequence(level, wave, vertical) : ''}
    <div class="scout-roster">${warriors.join('')}</div>
  </article>`
}

export function scouting(level: Level, first: number, vertical: boolean, game?: Combat, tracking?: string) {
  const active = game?.phase === 'active'
  const labels = active ? ['本波', '下波'] : ['即将迎战', '随后']
  const plan = game?.level.affinities ? briefing(game, first, vertical, tracking) : ''
  const waves = level.waves
    .slice(first)
    .map((wave, i) => formation(level, wave, vertical, first + i, labels[i] ?? ''))
  return `${plan}<div class="forecasts">${waves.join('')}</div>`
}
