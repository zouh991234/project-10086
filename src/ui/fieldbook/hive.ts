import { TOWERS } from '../../core/content'
import { HZ, LIGHT, type Level, type Point, WORLD } from '../../core/types'
import { icon, pic } from '../icons'
import { thumb } from './book'

// tools/hive-study.ts 的 10086 局。射程内只数取松手前，出膛数取随后六秒，顺序为 5、9 号。
// 两次首龟坐标取整到战场设计像素。tests/fieldbook.test.ts 按同一串建造、清障指令复算。
export const hiveTimings = [
  { second: 10, turtle: { x: 828, y: 676 }, targets: [10, 0], shots: [10, 2], hearts: 0, stars: 0 },
  { second: 20, turtle: { x: 1408, y: 289 }, targets: [25, 5], shots: [10, 10], hearts: 10, stars: 3 },
] as const

type Timing = (typeof hiveTimings)[number]
export type HiveTrial = { top: number; pick?: Timing }

const guns = [5, 9] as const
const cannon = TOWERS.nut.ranks[0]
const price =
  TOWERS.wax.ranks[0].cost +
  TOWERS.wax.ranks[1].cost +
  TOWERS.pod.ranks[0].cost +
  TOWERS.pod.ranks[1].cost +
  guns.length * cannon.cost

function position({ x, y }: Point) {
  return `left:${(x / WORLD.width) * 100}%;top:${(y / WORLD.height) * 100}%`
}

function scene(level: Level, pick?: Timing) {
  const rings = guns
    .map((number) => {
      const { x, y } = level.sites[number - 1]
      return `<circle cx="${x}" cy="${y}" r="${cannon.range}"/>`
    })
    .join('')
  const towers = guns
    .map((number) => {
      const site = level.sites[number - 1]
      return `<span class="fb-hive-gun" data-gun="${number}" style="${position(site)}">
      ${pic('nut')}<b>${number}</b>
    </span>`
    })
    .join('')
  const turtle = pick
    ? `<span class="fb-hive-turtle" data-facing="${pick.second === 20 ? 'left' : 'right'}" style="${position(pick.turtle)}">${pic('turtle')}</span>`
    : ''
  return `<div class="fb-plan fb-hive-map" aria-hidden="true">
    ${thumb(level)}
    <svg viewBox="0 0 ${WORLD.width} ${WORLD.height}">
      <g fill="#ffde5452" stroke="#643916" stroke-width="13">${rings}</g>
      <g fill="none" stroke="#fff7b8" stroke-width="7" stroke-dasharray="26 12">${rings}</g>
    </svg>
    ${towers}${turtle}
  </div>`
}

export function hiveFace(level: Level, { pick }: HiveTrial) {
  const result = pick
    ? `<strong>${pick.stars === 3 ? '满灯三星' : '失守'} · ${pick.hearts} 灯</strong>
       <span>第 8 波领头龟在${pick.second === 10 ? '下方直道' : '右上弯道'}</span>
       <b>5 号 ${pick.shots[0]} 发 · 9 号 ${pick.shots[1]} 发</b>
       <span>${pick.second === 10 ? '9 号炮起初没目标' : '两炮都能连发'}</span>`
    : `<strong>哪次能守住满灯？</strong>
       <span>第 7、8 波合波</span>
       <b>这套阵容花 ${price} 金</b>
       <span>试选不扣萤火</span>`
  return `<div class="fb-face fb-hive-face">
    <h3 id="fb-subject">蜂蜜回廊 · 一枚萤火</h3>
    ${scene(level, pick)}
    <div class="fb-hive-result" id="fb-hive-result" role="status"${pick ? ` data-second="${pick.second}"` : ''}>${result}</div>
  </div>`
}

export function hiveLesson(trial?: HiveTrial) {
  const toggle = `<button type="button" class="fb-hive-tab" data-act="fb-hive" aria-expanded="${!!trial}" aria-controls="fb-hive-lesson">
    ${pic('spark')}<span>一枚萤火 · ${trial ? '点亮 5 号炮' : '何时点灯？'}</span><b>${trial ? '收起' : '试一试'}</b>
  </button>`
  if (!trial) return `${toggle}<div id="fb-hive-lesson"></div>`
  const { pick } = trial
  const options = hiveTimings
    .map(
      ({ second }) =>
        `<button type="button" data-act="fb-timing" data-choice="${second}" aria-pressed="${pick?.second === second}"
      aria-label="第 8 波开始后第 ${second} 秒点亮 5 号炮" aria-describedby="fb-hive-result">第 ${second} 秒点灯</button>`,
    )
    .join('')
  const response = pick
    ? `<p class="fb-hive-why">松手时，5 号炮射程内有 ${pick.targets[0]} 只，9 号炮有 ${pick.targets[1]} 只。${pick.second === 10 ? '9 号炮也亮了，却把大半时间花在等小兽上。' : '等领头龟拐弯，两炮都有目标。图中右上弯，对应竖屏战场的右下弯。'}</p>`
    : ''
  return `${toggle}<section id="fb-hive-lesson" class="fb-hive-lesson" aria-label="双炮点灯对照">
    <p class="fb-hive-prompt">第 7 波刚能合波就提前迎战。从第 8 波开场算，何时点亮 5 号爆栗炮？</p>
    <div class="fb-choices fb-hive-choices" role="group" aria-label="选择合波后的点灯时刻">${options}</div>
    ${response}
    <p>一枚萤火点亮 5、9 号炮，比较随后 ${LIGHT.ticks / HZ} 秒的出膛数。</p>
    <p class="fb-hive-setup">${icon('replay')}可重选，不扣资源。仅限这套 ${price} 金布阵。1 号蜜蜡炉、3 号豆荚连射均二级，两炮一级。唐王郭守灯，不放大招。</p>
  </section>`
}
