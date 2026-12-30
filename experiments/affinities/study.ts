import { build, sell, startWave, step, upgrade } from './combat'
import { type Battle, HEARTS, SEED, SITES, type TowerKind } from './rules'
import { newAttempt, type Opening, towerKinds } from './tactics'

function oneWave(game: Battle) {
  if (startWave(game)) while (game.phase === 'running') step(game)
}

function remaining(game: Battle) {
  while (game.phase === 'ready') oneWave(game)
  return game.hearts
}

// 在同一局的两个波间分别保存状态。单换、单升不继承另一组的操作。
function outcomes(opening: Opening) {
  const classic = remaining(newAttempt('classic', false, opening, SEED))
  const run = newAttempt('affinity', false, opening, SEED)
  oneWave(run)
  const first = structuredClone(run)
  oneWave(run)
  const second = structuredClone(run)
  const untouched = remaining(run)
  let swap = untouched
  let promote = untouched
  for (const [site, kind] of opening) {
    if (first.hearts > swap) {
      for (const replacement of towerKinds) {
        if (replacement === kind) continue
        const copy = structuredClone(first)
        if (!sell(copy, site) || !build(copy, site, replacement)) continue
        swap = Math.max(swap, remaining(copy))
        if (swap === first.hearts) break
      }
    }
    if (second.hearts > promote) {
      const copy = structuredClone(second)
      if (upgrade(copy, site)) promote = Math.max(promote, remaining(copy))
    }
  }
  return { classic, untouched, swap, promote }
}

function* formations() {
  for (let a = 0; a < SITES.length; a++) {
    for (let b = a + 1; b < SITES.length; b++) {
      for (let c = b + 1; c < SITES.length; c++) {
        for (const left of towerKinds)
          for (const middle of towerKinds)
            for (const right of towerKinds) {
              yield [
                [a, left],
                [b, middle],
                [c, right],
              ] as const
            }
      }
    }
  }
}

function counts() {
  return { openings: 0, wins: 0, full: 0 }
}

function report() {
  return { classic: counts(), untouched: counts(), swap: counts(), promote: counts() }
}

function tally(group: ReturnType<typeof report>, result: ReturnType<typeof outcomes>) {
  for (const k of Object.keys(result) as (keyof typeof result)[]) {
    group[k].openings++
    group[k].wins += Number(result[k] > 0)
    group[k].full += Number(result[k] === HEARTS)
  }
}

// 单独问全对地阵容有没有补救窗口。首波后原位换一座对空塔，第三波前再升一座。
function rescueGround(opening: Opening) {
  const first = newAttempt('affinity', false, opening, SEED)
  oneWave(first)
  let best = 0
  for (const [site] of opening) {
    for (const replacement of ['pod', 'volt'] as const) {
      const run = structuredClone(first)
      if (!sell(run, site) || !build(run, site, replacement)) continue
      oneWave(run)
      for (const [promoteSite] of opening) {
        const copy = structuredClone(run)
        if (upgrade(copy, promoteSite)) best = Math.max(best, remaining(copy))
        if (best === first.hearts) return best
      }
    }
  }
  return best
}

export function study() {
  const all = report()
  const bends = report()
  const groups: Record<TowerKind, ReturnType<typeof report>> = {
    pod: report(),
    nut: report(),
    volt: report(),
    quill: report(),
  }
  const ground = report()
  const physical = report()
  const groundRescue = counts()
  const winsWithoutPod: Opening[] = []
  for (const opening of formations()) {
    const result = outcomes(opening)
    tally(all, result)
    if (opening.every(([site], index) => site === index + 1)) tally(bends, result)
    const kinds = new Set<TowerKind>(opening.map(([, kind]) => kind))
    for (const kind of kinds) tally(groups[kind], result)
    if (!kinds.has('pod') && result.untouched > 0) winsWithoutPod.push(opening)
    if (!kinds.has('pod') && !kinds.has('volt')) {
      tally(ground, result)
      const rescue = rescueGround(opening)
      groundRescue.openings++
      groundRescue.wins += Number(rescue > 0)
      groundRescue.full += Number(rescue === HEARTS)
    }
    if (!kinds.has('volt')) tally(physical, result)
  }
  return { seed: SEED, all, bends, ground, groundRescue, physical, winsWithoutPod, contains: groups }
}

if (import.meta.main) console.log(JSON.stringify(study(), null, 2))
