import { beforeAll, describe, expect, it } from 'vitest'
import { ACHIEVEMENTS, evaluateAchievements } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { type Combat, HZ, type Level, LIGHT, type RecordEntry } from '../src/core/types'
import { frames } from '../src/rendering/atlas'
import { prismProofs, prismTrials, sanctumFive } from '../tools/achievement-trials'
import { campaign } from '../tools/campaign-plans'
import { type Strategy, simulate } from '../tools/strategies'

const prisms = ACHIEVEMENTS.filter((item) => item.tier === 'prism')
const allStars = Object.freeze(Object.fromEntries(LEVELS.map(({ id }) => [id, 3])))
let proofs: ReturnType<typeof prismProofs>

beforeAll(() => {
  proofs = prismProofs()
})

function replay(level: Level, seed: number, ticks: number, record: RecordEntry[]) {
  const game = new Battle(level, seed)
  let index = 0
  for (let tick = 0; tick < ticks; tick++) {
    while (record[index]?.tick === tick) expect(game.command(record[index++].command)).toEqual({ ok: true })
    game.step()
    if (tick + 1 < ticks) game.drain()
  }
  expect(game.tick).toBe(ticks)
  expect(game.record).toEqual(record)
  return game
}

function play(level: Level, plan: Strategy = campaign[level.id][0]) {
  const run = simulate(level, plan)
  return replay(level, run.seed, run.ticks, run.record)
}

function unlocked(game: Combat) {
  const progress = evaluateAchievements({}, game)
  return ACHIEVEMENTS.filter(({ id, target }) => progress[id] === target).map(({ id }) => id)
}

describe('成就目录与旅程', () => {
  it('目录只含可展示的元数据，裁片、关卡、目标和进度一一对应', () => {
    const ids = ACHIEVEMENTS.map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(Object.keys(evaluateAchievements({}))).toEqual(ids)
    expect(prisms.length).toBeGreaterThanOrEqual(5)
    expect(
      prisms.filter((item) => LEVELS.slice(6, 10).some((l) => l.id === item.levelId)).length,
    ).toBeGreaterThanOrEqual(3)
    for (const item of ACHIEVEMENTS) {
      expect(item).not.toHaveProperty('measure')
      expect(Object.hasOwn(frames, item.icon)).toBe(true)
      expect(Number.isSafeInteger(item.target) && item.target > 0).toBe(true)
      expect(item.tier === 'prism').toBe(item.category === 'prism')
      if (item.levelId || item.tier === 'prism')
        expect(LEVELS.some((l) => l.id === item.levelId)).toBe(true)
    }
  })

  it('空档、陌生关卡、继承属性和非法星数均不贡献进度', () => {
    const invalid = Object.assign(Object.create({ meadow: 3 }), {
      mill: -1,
      brook: 1.5,
      hive: 4,
      falls: Number.NaN,
      grotto: Infinity,
      other: 3,
    })
    const empty = evaluateAchievements({})
    expect(Object.values(empty).every((n) => n === 0)).toBe(true)
    expect(evaluateAchievements(invalid)).toEqual(empty)
  })

  it('各关只计一次，地貌、星数、精英与章末首领和两星覆盖分别计量，满星旧档只补发旅程', () => {
    const partial = evaluateAchievements({ meadow: 3, mill: 2, brook: 1, falls: 3, sanctum: 2, other: 3 })
    expect(partial).toMatchObject({
      'first-light': 1,
      'first-trio': 3,
      'morning-trail': 4,
      'moon-trail': 1,
      'two-crowns': 1,
      'paired-stars': 4,
      'starlit-pack': 11,
      'forest-sky': 11,
    })
    const full = evaluateAchievements(allStars)
    for (const { id, category, target } of ACHIEVEMENTS) {
      expect(full[id], id).toBe(category === 'journey' ? target : 0)
    }
  })
})

describe('同一场胜利的证据', () => {
  it('布阵、波间、暂停、即将胜利、败局和工坊同名副本都不发战术成就', () => {
    const level = LEVELS[0]
    const game = new Battle(level)
    const history = evaluateAchievements({ meadow: 2 })
    const unchanged = (battle: Combat) =>
      expect(evaluateAchievements({ meadow: 2 }, battle)).toEqual(history)
    unchanged(game)
    expect(game.command({ op: 'launch' }).ok).toBe(true)
    for (let i = 0; i < 2000 && game.phase === 'active'; i++) game.step()
    expect(game.phase).toBe('break')
    unchanged(game)
    expect(game.command({ op: 'pause' }).ok).toBe(true)
    unchanged(game)
    const run = simulate(level, campaign.meadow[0])
    const active = replay(level, run.seed, run.ticks - 1, run.record)
    expect(active.stats.cleared).toBe(4)
    unchanged(active)
    const lost = play(level, { name: '空场', purchases: [] })
    expect(lost.phase).toBe('lost')
    unchanged(lost)
    const copy = play({ ...level })
    expect(copy.phase).toBe('won')
    unchanged(copy)
  })

  it('本局星数可在存档更新前后计算，重复读取不叠加，也不取走胜利事件', () => {
    const game = play(LEVELS[0])
    const previous = Object.freeze({ meadow: 1, mill: 2 })
    const result = evaluateAchievements(previous, game)
    expect(result['forest-sky']).toBe(5)
    expect(result['honey-harvest']).toBe(4)
    expect(evaluateAchievements({ ...previous, meadow: 3 }, game)).toEqual(result)
    expect(game.drain().some((event) => event.type === 'won')).toBe(true)
    expect(evaluateAchievements(previous, game)).toEqual(result)
  })

  it('十关常规三星均不直接解锁炫彩，搭配指定打法可实证目录中全部单局成就', () => {
    const earned = new Set<string>()
    for (const level of LEVELS) {
      for (const plan of campaign[level.id].slice(0, 2)) {
        const game = play(level, plan)
        expect(game.stars).toBe(3)
        const ids = unlocked(game)
        expect(ids.filter((id) => prisms.some((p) => p.id === id))).toEqual([])
        for (const id of ids) earned.add(id)
      }
    }
    const bridge = play(LEVELS[2], {
      ...campaign.brook[0],
      purchases: campaign.brook[0].purchases.filter(([site]) => site !== 3),
      lights: [],
    })
    for (const id of unlocked(bridge)) earned.add(id)
    expect(proofs.map(({ id }) => id).sort()).toEqual(prisms.map(({ id }) => id).sort())
    for (const { id, levelId, seed, tick, record } of proofs) {
      const level = LEVELS.find((item) => item.id === levelId)
      if (!level) throw new Error(levelId)
      const game = replay(level, seed, tick, JSON.parse(JSON.stringify(record)))
      expect(game.phase).toBe('won')
      const ids = unlocked(game)
      expect(ids.filter((key) => prisms.some((p) => p.id === key))).toEqual([id])
      for (const key of ids) earned.add(key)
    }
    for (const { id, category } of ACHIEVEMENTS) {
      if (category !== 'journey') expect(earned.has(id), id).toBe(true)
    }
  })
})

describe('炫彩挑战', () => {
  for (const seed of [10086, 1, 7, 42]) {
    it(`种子 ${seed} 每项都有胜利记录和紧邻反例，旧三星无法替代本局条件`, () => {
      for (const { pass, miss } of prismTrials(seed)) {
        const key = `prism-${pass.level.id}`
        expect(evaluateAchievements({}, pass)[key]).toBe(1)
        expect(evaluateAchievements(allStars, miss)[key]).toBe(0)
        expect(evaluateAchievements(allStars, miss)['forest-sky']).toBe(30)
        if (pass.level.id === 'meadow') expect(miss.stats.lastLeak).toBe('crown')
        if (pass.level.id === 'marsh') {
          expect(pass.towers.filter((t) => t.litUntil > 0)).toHaveLength(5)
          expect(miss.towers.filter((t) => t.litUntil > 0)).toHaveLength(4)
          expect(evaluateAchievements({}, miss)['distant-glow']).toBe(4)
        }
        if (pass.level.id === 'sanctum') {
          const gap = (game: Combat) => {
            const [a, b] = game.record.filter(({ command }) => command.op === 'light')
            return b.tick - a.tick
          }
          expect(gap(pass)).toBe(6 * HZ)
          expect(gap(miss)).toBe(6 * HZ - 1)
        }
      }
    })
  }

  it('开波前可换位，临近结算再卖掉额外的塔无法绕过塔数限制', () => {
    const proof = proofs.find((p) => p.levelId === 'falls')
    if (!proof) throw new Error('缺少丹枫瀑布记录')
    const { seed, tick, record } = proof
    const swap = (at: number): RecordEntry[] => [
      { tick: at, command: { op: 'build', kind: 'bell', site: 0 } },
      { tick: at, command: { op: 'sell', site: 0 } },
    ]
    const planned = replay(LEVELS[4], seed, tick, [...swap(0), ...record])
    const sold = replay(LEVELS[4], seed, tick, [...record, ...swap(tick - 1)])
    expect(sold.stars).toBe(3)
    expect(sold.towers).toEqual(planned.towers)
    expect(unlocked(planned)).toContain(proof.id)
    expect(unlocked(sold)).not.toContain(proof.id)
    expect(unlocked(sold)).not.toContain('one-variety')
  })

  it('暮冠兽关点灯后第 180 步仍在加速，第 181 步已过期', () => {
    for (const [offset, age] of [
      [460, LIGHT.ticks],
      [459, LIGHT.ticks + 1],
    ]) {
      const game = play(LEVELS[8], { ...campaign.ruins[0], lights: [{ wave: 9, offset, site: 5 }] })
      const light = game.record.find(({ command }) => command.op === 'light')
      expect(game.stars).toBe(3)
      expect(light?.tick).toBe(game.tick - age)
      expect(evaluateAchievements({}, game)['prism-ruins']).toBe(Number(age === LIGHT.ticks))
    }
  })

  it('古树五塔在第九波点名玻璃螯能保住双灯和炫彩资格', () => {
    const level = LEVELS[9]
    const original = simulate(level, sanctumFive, 10087)
    const aimed = simulate(
      level,
      {
        ...sanctumFive,
        focus: { wave: 9, offset: 4 * HZ, kind: 'crab' },
      },
      original.seed,
    )
    expect(original.stats.firstLeakWave).toBe(9)
    expect(original.stars).toBe(2)
    expect(aimed.spent).toBe(original.spent)
    const commands = aimed.record.map(({ command }) => command)
    expect(commands.filter((cmd) => cmd.op !== 'focus' || cmd.target?.type !== 'enemy')).toEqual(
      original.record.map(({ command }) => command),
    )
    const game = replay(level, aimed.seed, aimed.ticks, aimed.record)
    expect(game.preselected).toBe(false)
    expect(game.stars).toBe(3)
    expect(evaluateAchievements({}, game)['prism-sanctum']).toBe(1)
  })

  it('古树首灯到胜利恰好 360 步仍有效，提前一步便超过十二秒', () => {
    const proof = proofs.find((p) => p.levelId === 'sanctum')
    if (!proof) throw new Error('缺少星灯古树记录')
    const { record, seed } = proof
    const [first, last] = record.slice(-2)
    const waveStart = first.tick - 8 * HZ
    const second = { ...last, tick: waveStart + 452 }
    for (const [offset, expected] of [
      [226, 1],
      [225, 0],
    ]) {
      const tick = waveStart + offset
      const game = replay(LEVELS[9], seed, second.tick + 1, [
        ...record.slice(0, -2),
        { ...first, tick },
        second,
      ])
      for (let i = 0; i < 60 * HZ && game.phase === 'active'; i++) game.step()
      expect(game.stars).toBe(3)
      expect(game.tick - tick).toBe(12 * HZ + 226 - offset)
      expect(evaluateAchievements({}, game)[proof.id]).toBe(expected)
    }
  })

  it('古树集火蛾王后两种落点都能三星，连续点同一塔不发炫彩', () => {
    const proof = proofs.find((p) => p.levelId === 'sanctum')
    if (!proof) throw new Error('缺少星灯古树记录')
    const [first, last] = proof.record.slice(-2)
    const tick = first.tick + 15
    for (const next of [first, last]) {
      const game = replay(LEVELS[9], proof.seed, tick + 15, [
        ...proof.record.slice(0, -2),
        { ...first, tick },
      ])
      const moth = game.enemies.find((enemy) => enemy.kind === 'moth')
      if (!moth) throw new Error('末波缺少蛾王')
      expect(game.command({ op: 'focus', target: { type: 'enemy', id: moth.id } }).ok).toBe(true)
      expect(game.preselected).toBe(false)
      for (let i = 15; i < LIGHT.ticks; i++) game.step()
      expect(game.command(next.command).ok).toBe(true)
      for (let i = 0; i < 60 * HZ && game.phase === 'active'; i++) game.step()
      expect(game.stars).toBe(3)
      expect(game.stats.lights).toBe(2)
      expect(game.tick - tick).toBeLessThanOrEqual(12 * HZ)
      expect(evaluateAchievements({}, game)[proof.id]).toBe(Number(next === last))
    }
  })
})
