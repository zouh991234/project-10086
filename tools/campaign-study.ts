import { parseArgs } from 'node:util'
import { version } from '../package.json'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { HZ, type Level, LIGHT } from '../src/core/types'
import { campaign, grottoPods, prismAirDefense } from './campaign-plans'
import { rangeReport, type Strategy, simulate } from './strategies'

const seeds = [10086, 1, 7, 42]
const { values } = parseArgs({ options: { level: { type: 'string' }, json: { type: 'boolean' } } })
const levels = LEVELS.filter((level) => values.level === undefined || level.id === values.level)
if (!levels.length) throw new Error(`未登记关卡 ${values.level}`)

function study(level: Level) {
  const [a, b] = campaign[level.id]
  const ranges = rangeReport(level)
  const openings = [a, b].map(({ purchases }) => {
    const [site, kind, grade = 1] = purchases[0]
    const rank = ranges[site].towers.find((tower) => tower.kind === kind)?.ranks[grade - 1]
    if (!rank) throw new Error(`${level.name} 首笔投资不在可用塔谱中`)
    return { site, kind, grade, lengths: rank.paths.map((path) => Math.round(path.length)) }
  })
  // 环池看第一次点灯，遗迹和古树看最后一次。所有对照都量同一个六秒窗口。
  const timing = ['marsh', 'ruins', 'sanctum'].includes(level.id)
  const keyLight = timing ? a.lights?.at(level.id === 'marsh' ? 0 : -1) : undefined
  if (timing && !keyLight) throw new Error(`${level.name} 缺少点灯时机对照`)
  const window = keyLight && { wave: keyLight.wave, offset: keyLight.offset }
  type Run = ReturnType<typeof simulate> & { route: string; trial: string; clear: Strategy['clear'] }
  const runs: Run[] = []

  for (const seed of seeds) {
    function run(route: string, trial: string, plan: Strategy) {
      const result = simulate(level, plan, seed, window)
      if (result.stats.lights !== (plan.lights?.length ?? 0)) {
        throw new Error(`${level.name} / ${route} / ${trial} / ${seed} 有点灯指令未执行`)
      }
      if (
        plan.focus &&
        !result.record.some(({ command }) => command.op === 'focus' && command.target?.type === 'enemy')
      ) {
        throw new Error(`${level.name} / ${route} / ${trial} / ${seed} 未执行点名指令`)
      }
      runs.push({ route, trial, clear: plan.clear, ...result })
    }

    for (const [route, plan] of [
      ['A', a],
      ['B', b],
    ] as const) {
      run(route, '原案', plan)
      const dark = { ...plan, lights: [] }
      if (plan.lights?.length) run(route, '不点灯', dark)
      run(route, '不点灯换清障时段', { ...dark, clear: plan.clear === 'early' ? 'break' : 'early' })

      // 只替换购买项里的塔种，保留塔位、等级目标和清障方式。风车苔在混编阵容里单测。
      if (seed === seeds[0] || (level.id === 'grotto' && route === 'B')) {
        for (const kind of level.available) {
          if (kind === 'fan') continue
          run(route, `只建${TOWERS[kind].name}`, {
            ...dark,
            purchases: plan.purchases.map(([site, , grade]) => [site, kind, grade]),
          })
        }
      }
    }

    const dark = { ...a, lights: [] }
    if (keyLight) {
      const shifts = level.id === 'sanctum' ? [-6, -4, -3, 0, 3] : [-3, 0, 3]
      for (const shift of shifts) {
        const offset = keyLight.offset + shift * HZ
        run('A', `仅第${keyLight.wave}波${offset / HZ}秒`, { ...a, lights: [{ ...keyLight, offset }] })
      }
    }
    if (level.id === 'grotto') {
      const index = a.purchases.findIndex(([, kind]) => kind === 'fan')
      if (index < 0) throw new Error(`${level.name} 缺少风车苔购买项`)
      const [site] = a.purchases[index]
      const purchases = a.purchases.slice(0, index)
      run('A', '停在风车前', { ...dark, purchases })
      for (const kind of ['fan', 'volt'] as const) {
        run('A', `只补一级${TOWERS[kind].name}`, { ...dark, purchases: [...purchases, [site, kind]] })
      }
      run('B', grottoPods.name, grottoPods)
    }
    if (level.id === 'ruins') {
      run('A', '不点灯补霜铃', { ...dark, purchases: [...a.purchases, [7, 'bell', 3]] })
    }
    if (level.id === 'sanctum') {
      run('A', '不点灯补爆栗', { ...dark, purchases: [...a.purchases, [6, 'nut', 3]] })
      run('A', '不点灯补豆荚', { ...dark, purchases: [...a.purchases, [6, 'pod', 3]] })
      run('C', '逐光防空，自动选敌', { ...prismAirDefense, focus: undefined })
      run('C', '逐光防空，第九波点名露珠医', prismAirDefense)
    }
  }
  return { id: level.id, name: level.name, waveCount: level.waves.length, openings, runs }
}

const results = levels.map(study)
if (values.json) {
  console.log(JSON.stringify({ version, hz: HZ, light: LIGHT, seeds, results }))
} else if (!values.level) {
  console.log(`v${version} · 种子 ${seeds.join('、')} · 每格为三星局数 / 样本局数，单塔种只用 ${seeds[0]}`)
  console.table(
    results.map(({ name, runs }) => {
      const original = runs.filter((r) => r.trial === '原案')
      const dark = runs.filter((r) => r.trial === '不点灯' || (r.trial === '原案' && !r.stats.lights))
      const paired = dark.concat(runs.filter((r) => r.trial === '不点灯换清障时段'))
      const perfect = (rows: typeof runs) => `${rows.filter((r) => r.stars === 3).length}/${rows.length}`
      return {
        关卡: name,
        原案: perfect(original),
        原案去灯: perfect(dark),
        去灯波间清障: perfect(paired.filter((r) => r.clear === 'break')),
        去灯随时清障: perfect(paired.filter((r) => r.clear === 'early')),
        单塔种去灯: perfect(runs.filter((r) => r.seed === seeds[0] && r.trial.startsWith('只建'))),
      }
    }),
  )
} else {
  for (const { name, waveCount, runs } of results) {
    console.log(`${name} v${version} · ${HZ} 步/秒 · 原案无点灯时兼作不点灯对照`)
    console.table(
      runs.map((r) => ({
        种子: r.seed,
        方案: r.route,
        条件: r.trial,
        清障: r.clear === 'early' ? '随时' : '波间',
        星: r.stars,
        灯火: r.hearts,
        首漏波: r.stats.firstLeakWave || '—',
        全清波: r.stats.clearWave || '—',
        最后漏怪: r.stats.lastLeak ? ENEMIES[r.stats.lastLeak].name : '—',
        末波最远: r.waves.length === waveCount ? `${r.waves.at(-1)?.farthestPercent}%` : '—',
        窗内实伤: r.sample?.ticks === LIGHT.ticks ? r.sample.enemyDamage : '—',
        花费: r.spent,
        余额: r.gold,
      })),
    )
  }
}
