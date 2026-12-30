import assert from 'node:assert/strict'
import { evaluateAchievements } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { HZ } from '../src/core/types'
import { PROOF_VERSION, type Proof } from '../src/player/schema'
import { campaign } from './campaign-plans'
import { type Strategy, simulate } from './strategies'

type Trial = {
  levelId: string
  purchases: Strategy['purchases']
  clear?: Strategy['clear']
  lights?: Strategy['lights']
  change: string
  near: Partial<Strategy>
}

const falls: Strategy['purchases'] = [
  [2, 'nut'],
  [3, 'nut'],
  [4, 'nut'],
  [2, 'nut', 2],
  [3, 'nut', 2],
  [4, 'nut', 2],
  [3, 'nut', 3],
  [2, 'nut', 3],
  [4, 'nut', 3],
]
const grotto: Strategy['purchases'] = [
  [2, 'volt'],
  [3, 'pod'],
  [1, 'volt'],
  [2, 'volt', 2],
  [4, 'volt'],
  [7, 'volt'],
  [8, 'fan'],
  [1, 'volt', 2],
  [3, 'pod', 2],
  [4, 'volt', 2],
  [7, 'volt', 2],
  [8, 'fan', 2],
]
const marsh: Strategy['purchases'] = [
  [5, 'pod', 2],
  [2, 'pod'],
  [3, 'pod'],
  [1, 'pod'],
  [5, 'pod', 3],
  [2, 'pod', 3],
  [3, 'pod', 3],
  [1, 'pod', 3],
  [4, 'prism', 3],
  [0, 'nut', 3],
]

// 主案的前十笔恰好升满两座爆栗炮和三座豆荚。挑战只留末波两灯，之后不再补塔。
export const sanctumFive = {
  name: '十二秒接星',
  clear: 'break',
  purchases: campaign.sanctum[0].purchases.slice(0, 10),
  lights: [
    { wave: 10, offset: 8 * HZ, site: 3 },
    { wave: 10, offset: 14 * HZ, site: 2 },
  ],
} satisfies Strategy

// 只改一笔投资或一次点灯。offset 从本波开始计，塔位从 0 编号。
const trials: Trial[] = [
  {
    levelId: 'meadow',
    purchases: campaign.meadow[0].purchases.slice(0, 6),
    lights: [{ wave: 10, offset: 11 * HZ, site: 2 }],
    change: '点灯提前 2 秒，漏掉暮冠兽',
    near: { lights: [{ wave: 10, offset: 9 * HZ, site: 2 }] },
  },
  {
    levelId: 'falls',
    purchases: falls,
    change: '多建第 4 座爆栗炮',
    near: { purchases: [...falls, [1, 'nut']] },
  },
  {
    levelId: 'grotto',
    purchases: grotto,
    clear: 'early',
    change: '风车苔从 2 级升至 3 级',
    near: { purchases: [...grotto, [8, 'fan', 3]] },
  },
  {
    levelId: 'marsh',
    purchases: [...marsh, [7, 'prism', 3]],
    lights: [{ wave: 9, offset: 11 * HZ, site: 4 }],
    change: '7 号改建豆荚，只亮 4 座塔',
    near: { purchases: [...marsh, [7, 'pod', 3]] },
  },
  {
    levelId: 'ruins',
    purchases: campaign.ruins[0].purchases,
    lights: [{ wave: 9, offset: 16 * HZ, site: 5 }],
    change: '点灯提前 2 秒，结算时已熄灭',
    near: { lights: [{ wave: 9, offset: 14 * HZ, site: 5 }] },
  },
  {
    levelId: 'sanctum',
    ...sanctumFive,
    change: '第二次点灯提前 1 步',
    near: {
      lights: sanctumFive.lights.map((light, i) =>
        i === 1 ? { ...light, offset: light.offset - 1 } : light,
      ),
    },
  },
]

function play(trial: Trial, seed: number, counterexample: boolean) {
  const { levelId, purchases, lights, clear = 'break', near } = trial
  const level = LEVELS.find((item) => item.id === levelId)
  assert(level, `未登记关卡 ${levelId}`)
  assert.equal(level.affinities, true, `${levelId} 必须按第一章新局规则生成凭证`)
  const id = `prism-${levelId}`
  const plan = { name: id, purchases, lights, clear, ...(counterexample ? near : {}) }
  const run = simulate(level, plan, seed)
  const label = `${id} / ${seed} / ${counterexample ? trial.change : '达标'}`
  assert.equal(run.stats.lights, plan.lights?.length ?? 0, label)

  // 策略只负责生成输入。用新战斗按原顺序复演，没有策略、事件或中间状态参与裁决。
  const game = new Battle(level, seed)
  let index = 0
  for (let tick = 0; tick < run.ticks; tick++) {
    while (run.record[index]?.tick === tick) {
      const result = game.command(run.record[index++].command)
      if (!result.ok) throw new Error(`${label} 第 ${tick} 步，${result.reason}`)
    }
    game.step()
    game.drain()
  }
  assert.equal(game.tick, run.ticks, label)
  assert.deepEqual(game.record, run.record, label)
  assert.deepEqual(game.stats, run.stats, label)
  assert.equal(game.phase, 'won', label)
  assert.equal(game.stars, counterexample && levelId === 'meadow' ? 2 : 3, label)
  assert.equal(evaluateAchievements({}, game)[id], Number(!counterexample), label)
  return game
}

/** 每项仅返回一局已复演的达标输入，供外部逐步独立校验。 */
export function prismProofs(): Required<Proof>[] {
  return trials.map((trial) => {
    const { levelId } = trial
    const { seed, tick, record } = play(trial, 10086, false)
    return { version: PROOF_VERSION, id: `prism-${levelId}`, levelId, seed, tick, record }
  })
}

export function prismTrials(seed: number) {
  return trials.map((trial) => ({
    change: trial.change,
    pass: play(trial, seed, false),
    miss: play(trial, seed, true),
  }))
}

if (import.meta.main) {
  const results = [10086, 1, 7, 42].flatMap((seed) =>
    prismTrials(seed).map(({ change, pass, miss }) => ({
      关卡: pass.level.name,
      种子: seed,
      达标星数: pass.stars,
      达标步数: pass.tick,
      成功指令: pass.record.length,
      反例: change,
      反例星数: miss.stars,
      反例步数: miss.tick,
    })),
  )
  console.table(results)
}
