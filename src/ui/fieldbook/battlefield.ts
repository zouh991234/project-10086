import { ENEMIES, LEVELS, TOWERS } from '../../core/content'
import { enemyHealth, enemyProfile, towerProfile } from '../../core/matchups'
import { type EnemyKind, type Level, type Wave, WORLD } from '../../core/types'
import { icon, pic } from '../icons'
import { counterTowers, scopeName, sigil } from '../matchup-ui'
import { waveRoster, waveSummary } from '../waves'
import { enemyMarks, type Entry, face, heading, link, order, spread, targetLink, thumb, to } from './book'
import { hiveFace, hiveLesson, type HiveTrial } from './hive'
import { firstFlight, stageTip } from './stages'

/** 古树末波的两套布阵共用木台。实线是直接点亮，虚线是换上逐光盏才有的余光。 */
export function relayMap() {
  const level = LEVELS[9]
  const from = level.sites[7]
  const links = [1, 4, 9].map((n) => {
    const site = level.sites[n - 1]
    return `<path d="M${from.x} ${from.y} L${site.x} ${site.y}" ${n === 9 ? 'stroke="#ffbbd5" stroke-dasharray="32 16"' : 'stroke="#ffdf63"'}/>`
  })
  const spots = [1, 4, 8, 9].map((n) => {
    const site = level.sites[n - 1]
    return `<g transform="translate(${site.x} ${site.y})">
      <circle r="65" stroke="#42241a" stroke-width="10" fill="${n === 9 ? '#ffc3dd' : '#ffdf63'}"/>
      <text y="32" fill="#412718" font-weight="900" font-size="94" text-anchor="middle">${n}</text>
    </g>`
  })
  return `<div class="fb-plan fb-relay-map">${thumb(level)}
    <svg viewBox="0 0 ${WORLD.width} ${WORLD.height}" role="img" aria-label="星灯古树，点亮 8 号带亮 1、4 号。换上逐光盏后，余光还会传给 9 号">
      <rect width="100%" height="100%" fill="#08213b4d"/>
      <g stroke-width="28">${links.join('')}</g>${spots.join('')}
    </svg>
  </div>`
}

function plan(level: Level, wave: Wave) {
  const paths = [...new Set(wave.groups.map((g) => g.path))].map((path) => {
    const line = level.paths[path].map(({ x, y }) => `${x},${y}`).join(' ')
    return `<polyline points="${line}" />`
  })
  const sites = level.sites.map(({ x, y, crystal }) =>
    crystal
      ? `<path transform="translate(${x} ${y})" d="M0 -42L32 0 0 42 -32 0Z" fill="#ffb400" />`
      : `<circle cx="${x}" cy="${y}" r="26" fill="#fff1c4" />`,
  )
  return `<div class="fb-plan">${thumb(level)}
    <svg viewBox="0 0 ${WORLD.width} ${WORLD.height}" aria-hidden="true">
      <g fill="none" stroke-linecap="round" stroke-linejoin="round">
        <g stroke="#fff6c6" stroke-width="34">${paths.join('')}</g>
        <g stroke="#b23e25" stroke-width="16">${paths.join('')}</g>
      </g>
      <g stroke="#633115" stroke-width="12">${sites.join('')}</g>
    </svg>
  </div>`
}

function waveEnemy(level: Level, kind: EnemyKind, amount: string) {
  const [pick] = counterTowers(level, kind)
  const flying = enemyProfile(kind).layer === 'air'
  const blocked = flying ? level.available.filter((tower) => towerProfile(tower).targets === 'ground') : []
  const warning = blocked.length ? `，${blocked.map((id) => TOWERS[id].name).join('、')}打不到` : ''
  return `<button type="button" class="fb-match" ${targetLink('enemies', kind, level)}>
    ${pic(kind)}
    <span><strong>${ENEMIES[kind].name}</strong> ${enemyMarks(kind)}
    <small>${amount} · 每只生命 ${enemyHealth(level, kind)}</small>
    <span class="fb-note">本关推荐${TOWERS[pick].name}${warning}</span></span>
    ${icon('arrow')}
  </button>`
}

function roster(level: Level, wave: Wave) {
  const groups = new Map<EnemyKind, string[]>()
  // 图鉴的缩略地图始终正立横放，门名采用同一构图。四路同门时不虚构四个入口。
  for (const { kind, count, gate } of waveRoster(level, wave, false)) {
    const list = groups.get(kind) ?? []
    list.push(gate ? `${gate} ${count} 只` : `${count} 只`)
    groups.set(kind, list)
  }
  const rows = [...groups]
    .sort(
      ([a], [b]) =>
        Number(b === 'moth') - Number(a === 'moth') ||
        Number(enemyProfile(b).layer === 'air') - Number(enemyProfile(a).layer === 'air'),
    )
    .map(([kind, counts]) => waveEnemy(level, kind, counts.join(' · ')))
  const extras = []
  if (groups.has('spore')) extras.push('每只双生菇倒下分出 2 只')
  if (groups.has('moth')) extras.push('蛾王首次半血或更低且存活时召来 4 只')
  if (extras.length) {
    rows.push(heading('还可能遇到'), waveEnemy(level, 'bud', extras.join('。')))
  }
  return rows.join('')
}

export function battlefield(entry: Extract<Entry, { section: 'stages' }>, trial?: HiveTrial) {
  const level = LEVELS.find((l) => l.id === entry.id)
  if (!level) throw new Error('图鉴中没有这个关卡')
  const wave = level.waves[entry.wave - 1]
  const flight = firstFlight(level)
  const crystals = level.sites.filter((s) => s.crystal).length
  const cover =
    level.id === 'hive' && trial
      ? hiveFace(level, trial)
      : face(
          plan(level, wave),
          `第 ${order(level)} 关 · ${level.name}`,
          flight ? `${sigil('air')}第 ${flight} 波起防空` : level.objective,
          `<div class="fb-supplies">
       <span>${pic('coin')}${level.gold} 金</span><span>${pic('heart')}${level.hearts} 灯火</span><span>${pic('crystal')}${crystals} 颗</span>
     </div>
     <p class="fb-legend">红线是第 ${entry.wave} 波来路，圆点是木台，菱形是蜜晶。</p>`,
        )
  const buttons = level.waves
    .map(({ title, groups }, i) => {
      const air = groups.some(({ kind }) => enemyProfile(kind).layer === 'air')
      return `<button type="button" data-act="fb-wave" data-choice="${i + 1}"
          aria-label="第 ${i + 1} 波，${title}${air ? '，有飞行小兽' : ''}" aria-pressed="${entry.wave === i + 1}">${i + 1}${air ? sigil('air') : ''}</button>`
    })
    .join('')
  const lineup = level.available.map((kind) => {
    const { damage } = towerProfile(kind)
    return `<button type="button" class="fb-lineup-tower" ${to('towers', kind)}>
      ${pic(kind)}<span>${TOWERS[kind].name}<small>${sigil(damage)}${scopeName(kind)}</small></span>
    </button>`
  })
  const body = `${level.id === 'hive' ? hiveLesson(trial) : ''}
    <div class="fb-links fb-lineup" role="group" aria-label="本关防御塔">${lineup.join('')}</div>
    ${heading('逐波看来路')}
    <div class="fb-choices fb-waves" role="group" aria-label="选择波次">${buttons}</div>
    <section aria-live="polite">
      <h4 class="fb-wave-title">第 ${entry.wave} 波 · ${wave.title}<small>编队 ${waveSummary(wave).count} 只</small></h4>
      ${roster(level, wave)}
    </section>
    <p class="fb-tip">${stageTip(level)}</p>
    ${level.id === 'sanctum' && entry.wave === level.waves.length ? link('how', 'relay') : ''}`
  return spread('stages', cover, body, entry)
}
