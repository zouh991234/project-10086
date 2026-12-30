import { ENEMIES, LEVELS, TOWERS } from '../../core/content'
import { type EnemyKind, type Level, type Wave, WORLD } from '../../core/types'
import { icon, pic } from '../icons'
import { waveRoster, waveSummary } from '../waves'
import { type Entry, face, heading, link, order, spread, thumb, to } from './book'
import { counters } from './counters'
import { hiveFace, hiveLesson, type HiveTrial } from './hive'
import { enemyHealth, stageTip } from './stages'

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
  const matches = counters.filter((pair) => kind === pair.enemy && level.available.includes(pair.tower))
  return `<button type="button" class="fb-match" ${to('enemies', kind)}>
    ${pic(kind)}
    <span><strong>${ENEMIES[kind].name}</strong><small>${amount} · 每只生命 ${enemyHealth(level, kind)}</small>
    <span>本关推荐${matches.map(({ tower }) => TOWERS[tower].name).join('、')}</span></span>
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
  const rows = [...groups].map(([kind, counts]) => waveEnemy(level, kind, counts.join(' · ')))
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
  const crystals = level.sites.filter((s) => s.crystal).length
  const cover =
    level.id === 'hive' && trial
      ? hiveFace(level, trial)
      : face(
          plan(level, wave),
          `第 ${order(level)} 关 · ${level.name}`,
          level.objective,
          `<div class="fb-supplies">
       <span>${pic('coin')}${level.gold} 金</span><span>${pic('heart')}${level.hearts} 灯火</span><span>${pic('crystal')}${crystals} 颗</span>
     </div>
     <p class="fb-legend">红线是第 ${entry.wave} 波来路，圆点是初始空台，菱形是蜜晶。</p>`,
        )
  const buttons = level.waves
    .map(
      ({ title }, i) => `<button type="button" data-act="fb-wave" data-choice="${i + 1}"
    aria-label="第 ${i + 1} 波，${title}" aria-pressed="${entry.wave === i + 1}">${i + 1}</button>`,
    )
    .join('')
  const body = `${level.id === 'hive' ? hiveLesson(trial) : ''}${heading('本关防御塔')}
    <div class="fb-links">${level.available.map((kind) => link('towers', kind)).join('')}</div>
    <p class="fb-tip">${stageTip(level)}</p>
    ${heading('逐波看来路')}
    <div class="fb-choices fb-waves" role="group" aria-label="选择波次">${buttons}</div>
    <section aria-live="polite">
      <h4 class="fb-wave-title">第 ${entry.wave} 波 · ${wave.title}<small>编队 ${waveSummary(wave).count} 只</small></h4>
      ${roster(level, wave)}
    </section>`
  return spread('stages', cover, body, entry)
}
