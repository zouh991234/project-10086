// node --import tsx tools/guardian-study.ts [--extended]
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { version } from '../package.json'
import { evaluateAchievements } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { LEVELS, TOWERS } from '../src/core/content'
import {
  AWM_SNIPE,
  GUARD_ATTACKS,
  GUARD_RANGE,
  HERO_COOLDOWN,
  HERO_IDS,
  type HeroId,
  heroTarget,
} from '../src/core/hero'
import { enemyProfile, heroDamage, strikePower } from '../src/core/matchups'
import { distance, Path } from '../src/core/path'
import { type Command, type Enemy, HZ, isBoss, type Level, type RecordEntry } from '../src/core/types'
import { prismTrials } from './achievement-trials'
import { campaign } from './campaign-plans'
import { coverage, invest, type Strategy } from './strategies'

const originalSeeds = [10086, 1, 7, 42]
const extraSeeds = [2, 3, 5, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59]
const output = 'test-results/balancing'
const names = { none: '纯塔', guo: '唐王郭', xu: '徐教授', wei: '摸鱼伟', king: '魔王郭' }

function measurePaths(level: Level) {
  const end = level.paths[0].at(-1)
  assert(end)
  return level.paths.map((points, index) => {
    assert.deepEqual(points.at(-1), end)
    const length = new Path(points).length
    const reach = coverage(points, end, GUARD_RANGE)
    return { level: level.id, path: index, length, reach, percent: (100 * reach) / length }
  })
}

function issue(game: Battle, command: Command) {
  const result = game.command(command)
  if (!result.ok)
    throw new Error(
      `${game.level.name} / ${game.seed} 第 ${game.tick} 步 ${JSON.stringify(command)}，${result.reason}`,
    )
}

// 按实际开波时刻重算每次操作。英雄可能改变击杀和收入，不能假定下一座塔仍在原步号买得起。
function arrange(game: Battle, plan: Strategy) {
  if (game.phase === 'ready') {
    invest(game, plan)
    issue(game, { op: 'launch' })
  }
  const offset = game.tick - game.launchedAt
  const resting = game.phase === 'break'
  if (offset % HZ === 0 || (resting && game.breakLeft === game.level.breakTicks)) {
    invest(game, plan)
    if (!game.focus && (plan.clear === 'early' || (plan.clear === 'break' && resting))) {
      const crystal = game.crystals.find((c) => game.towers.some((tower) => inRange(tower, c)))
      if (crystal) issue(game, { op: 'focus', target: { type: 'crystal', site: crystal.site } })
    }
  }
  for (const light of plan.lights ?? []) {
    if (light.wave === game.wave && light.offset === offset) issue(game, { op: 'light', site: light.site })
  }
}

// 复演只用关卡、种子、守灯人和指令。炫彩用原来的纯塔指令，开局额外让英雄休息。
function replay(level: Level, seed: number, record: RecordEntry[], leader?: HeroId, rest = false) {
  const game = new Battle(level, seed, 'current', leader)
  assert.equal(game.level.affinities, true, `${level.name} 复演须使用第一章新规则`)
  if (rest) issue(game, { op: 'guard', resting: true })
  let index = 0
  while (game.phase !== 'won' && game.phase !== 'lost') {
    const tick = game.tick
    while (record[index]?.tick === tick) issue(game, record[index++].command)
    game.step()
    game.drain()
    assert.equal(game.tick, tick + 1)
  }
  assert.equal(index, record.length)
  return game
}

// 开火前取坐标和血量，避免同一步的移动、死亡或转阶段改变读数。
function snapshot(game: Battle) {
  const { tick, wave, launchedAt, hero, enemies, shots } = game
  const guard = hero.guard
  const target = heroTarget(enemies, game.focus, game.level.paths[0].at(-1), game.towers, true)
  const incoming = shots.find(
    (s) =>
      s.target.type === 'enemy' && s.target.id === target?.id && TOWERS[s.kind].ranks[s.grade - 1].radius,
  )
  const last = hero.last?.tick === tick ? hero.last : undefined
  const aimed = last && enemies.find((e) => e.id === last.targets[0].id)
  return {
    wave,
    tick: tick + 1,
    offset: tick + 1 - launchedAt,
    ready: guard && (!guard.last || tick + 1 >= guard.last.tick + GUARD_ATTACKS[guard.leader].interval),
    target: target && {
      id: target.id,
      kind: target.kind,
      layer: enemyProfile(target.kind).layer,
      guardPower:
        guard && strikePower(GUARD_ATTACKS[guard.leader].power, heroDamage(guard.leader), target.kind),
      hp: target.hp,
      shield: target.shield,
      remaining: target.remaining,
    },
    incoming: incoming && { kind: incoming.kind, site: incoming.site, born: incoming.born },
    cast: aimed && { tick, id: aimed.id, kind: aimed.kind, hp: aimed.hp },
  }
}

function play(
  level: Level,
  seed: number,
  plan: Strategy,
  leader?: HeroId,
  cast: boolean | number | 'legacy' = false,
  sampleWave?: number,
) {
  const guard = cast === 'legacy' ? undefined : leader
  const game = new Battle(level, seed, 'current', guard)
  assert.equal(game.level.affinities, true, `${level.name} 守灯对照须使用第一章新规则`)
  const { hero } = game
  assert.equal(hero.guard?.leader, guard)
  assert.equal(hero.id, undefined)
  const casts: NonNullable<typeof hero.last>[] = []
  const leaks = []
  const frames = []
  let boss: Enemy | undefined
  let shield = 0
  let firstShot = 0
  let lastShot = 0
  let maxRange = 0
  let guardDamage = 0
  const end = level.paths[0].at(-1)
  assert(end)
  while (game.phase !== 'won' && game.phase !== 'lost') {
    assert(game.tick < 1800 * HZ, `${level.name} 模拟超过 30 分钟`)
    arrange(game, plan)
    if (leader && game.phase === 'active' && game.tick >= hero.readyAt) {
      const ready =
        typeof cast === 'number'
          ? game.wave === 10 && game.tick - game.launchedAt === cast * HZ
          : cast && game.enemies.some((enemy) => enemy.distance >= 320)
      if (ready) {
        issue(game, { op: 'hero', hero: leader })
        assert(hero.last)
        if (guard === 'king') {
          assert.equal(hero.last.skill, 'awm')
          assert.equal(hero.last.targets.length, 1)
        }
        assert.equal(hero.readyAt, game.tick + HERO_COOLDOWN)
        casts.push(hero.last)
      }
    }
    const frame = game.wave === sampleWave ? snapshot(game) : undefined
    game.step()
    const shot = hero.guard?.last
    if (leader && shot?.tick === game.tick) {
      firstShot ||= game.tick
      maxRange = Math.max(maxRange, distance(end, shot))
      guardDamage += shot.damage
      assert(!lastShot || game.tick - lastShot >= GUARD_ATTACKS[leader].interval)
      lastShot = game.tick
    }
    const events = game.drain()
    if (frame && (frame.incoming || frame.cast || shot?.tick === game.tick)) {
      frames.push({
        ...frame,
        shot: shot?.tick === game.tick ? shot : undefined,
        skill: frame.cast ? hero.last?.impact : undefined,
        events: events.filter((e) => e.type === 'impact' || e.type === 'leak' || e.type === 'kill'),
      })
    }
    for (const event of events) {
      if (event.type === 'shield') shield += event.amount ?? 0
      if (event.type === 'boss') boss = game.enemies.find((enemy) => isBoss(enemy.kind))
      if (event.type === 'leak') {
        const hp = event.enemy && isBoss(event.enemy) ? boss?.hp : undefined
        leaks.push({ wave: game.wave, tick: game.tick, kind: event.enemy, loss: event.amount, bossHp: hp })
      }
    }
  }
  const { stats, tick, phase, stars, hearts, wave, record } = game
  const shots = hero.guard?.shots ?? 0
  const damage = hero.guard?.damage ?? 0
  assert(maxRange <= GUARD_RANGE)
  assert.equal(guardDamage, damage)
  if (guard === 'king') {
    for (const skill of casts) {
      assert(!skill.followed)
      if (skill.impact) {
        assert.equal(skill.impact.hits, 1)
        assert(skill.impact.damage + skill.impact.shield <= AWM_SNIPE.power)
      }
    }
  }
  const spent = game.towers.reduce((sum, tower) => sum + tower.spent, 0)
  const crystals = level.sites.reduce((sum, s) => sum + (s.crystal?.hp ?? 0), 0)
  const crystalDamage = crystals - game.crystals.reduce((sum, c) => sum + c.hp, 0)
  const enemyDamage = stats.damage - crystalDamage + shield
  const skillDamage = casts.reduce((sum, c) => sum + (c.impact?.damage ?? 0) + (c.impact?.shield ?? 0), 0)
  assert(damage + skillDamage <= enemyDamage)
  assert.equal(game.gold + spent, level.gold + stats.earned)
  assert.equal(leaks.length, stats.leaks)
  assert.equal(hero.casts, casts.length)
  assert.equal(stats.lights, plan.lights?.length ?? 0)
  if (typeof cast === 'number') assert.equal(casts.length, 1)
  if (shots || casts.length) assert.equal(evaluateAchievements({}, game)[`prism-${level.id}`] ?? 0, 0)
  assert.deepEqual(replay(level, seed, record, guard), game, `${level.name} / ${seed} / ${plan.name}`)
  return {
    level: level.id,
    seed,
    team: leader ?? ('none' as const),
    cast,
    phase,
    stars,
    hearts,
    wave,
    tick,
    spent,
    shots,
    firstShot,
    maxRange,
    damage,
    enemyDamage,
    skillDamage,
    casts: casts.length,
    leaks,
    record,
    frames: sampleWave ? frames : undefined,
  }
}

function chapter(level: Level, seed: number, extended: boolean) {
  const [main, alternate, empty] = campaign[level.id]
  const plans: Record<string, Strategy> = {
    A: main,
    B: alternate,
    empty,
    first6A: { ...main, purchases: main.purchases.slice(0, 6), lights: [] },
    cap2B: {
      ...alternate,
      purchases: alternate.purchases.map(([site, kind, grade]) => [site, kind, grade === 3 ? 2 : grade]),
      lights: [],
    },
  }
  if (['marsh', 'ruins', 'sanctum'].includes(level.id)) plans.darkA = { ...main, lights: [] }
  const rows = []
  for (const [route, plan] of Object.entries(plans)) {
    if (extended && route === 'empty') continue
    const tower = play(level, seed, plan)
    const original = route === 'A' || route === 'B'
    if (original && !extended) assert.equal(tower.stars, 3, `${level.name} / ${seed} / ${route}`)
    const wave = level.id === 'marsh' && seed === 7 && route === 'darkA' ? 5 : undefined
    const results = [tower]
    for (const hero of HERO_IDS) {
      results.push(play(level, seed, plan, hero, false, wave))
      if (!extended) results.push(play(level, seed, plan, hero, true))
    }
    for (const run of results) {
      const label = `${level.name} / ${seed} / ${route} / ${run.team} / ${run.cast}`
      // 同一新关、同一出招决策，另用旧招式顺序且不普攻，分辨是否因守灯新增退星。
      const legacy =
        original && run.cast && run.team !== 'none'
          ? play(level, seed, plan, run.team, 'legacy')
          : undefined
      if (route === 'empty') {
        assert.equal(run.phase, 'lost', label)
        assert.equal(run.spent, 0, label)
        if (run.team !== 'none') assert(run.shots > 0 && run.damage > 0, label)
      }
      if (run.cast) assert(run.casts > 0, label)
      rows.push({
        route,
        ...run,
        legacyStars: legacy?.stars,
        legacyHearts: legacy?.hearts,
        heartsDelta: run.hearts - tower.hearts,
        leaksDelta: run.leaks.length - tower.leaks.length,
        starsDelta: run.stars - tower.stars,
      })
    }
  }
  return rows
}

function medals(seed: number) {
  const rows = []
  for (const { pass, miss, change } of prismTrials(seed)) {
    const id = `prism-${pass.level.id}`
    for (const original of [pass, miss]) {
      for (const leader of HERO_IDS) {
        const { level, record, tick, stats, stars } = original
        const game = replay(level, seed, record, leader, true)
        assert.equal(game.hero.guard?.resting, true)
        assert.equal(game.hero.guard?.shots, 0)
        assert.equal(game.hero.casts, 0)
        assert.equal(game.tick, tick)
        assert.equal(game.stars, stars)
        assert.deepEqual(game.stats, stats)
        const awarded = evaluateAchievements({}, game)[id]
        assert.equal(awarded, Number(original === pass))
        rows.push({ seed, id, leader, trial: original === pass ? '达标' : change, tick, stars, awarded })
      }
    }
  }
  return rows
}

// 草甸把唯一一次点灯从第 11 秒提前到第 9 秒。每位英雄保留一局只普攻，再逐秒插入一次技能。
function meadow(seed: number) {
  const level = LEVELS.find((item) => item.id === 'meadow')
  assert(level)
  const plan: Strategy = {
    name: '草甸 720 金',
    purchases: campaign.meadow[0].purchases.slice(0, 6),
    clear: 'break',
    lights: [{ wave: 10, offset: 9 * HZ, site: 2 }],
  }
  const tower = play(level, seed, plan)
  assert.equal(tower.stars, 2)
  const rows = [tower]
  for (const leader of HERO_IDS) {
    const sample = seed === 10086 && leader === 'king'
    const passive = play(level, seed, plan, leader, false, sample ? 10 : undefined)
    rows.push(passive)
    for (let second = 5; second <= 25; second++) {
      const run = play(
        level,
        seed,
        plan,
        leader,
        second,
        sample && [10, 11, 25].includes(second) ? 10 : undefined,
      )
      assert.deepEqual(
        run.record.filter((entry) => entry.command.op !== 'hero'),
        passive.record,
      )
      rows.push(run)
    }
  }
  for (const row of rows) assert.equal(row.spent, 720)
  return rows
}

if (import.meta.main) {
  const extended = process.argv.includes('--extended')
  const seeds = extended ? [...originalSeeds, ...extraSeeds] : originalSeeds
  const levels = extended ? LEVELS.filter((level) => ['marsh', 'sanctum'].includes(level.id)) : LEVELS
  const runs = seeds.flatMap((seed) => levels.flatMap((level) => chapter(level, seed, extended)))
  const timing = extended ? [] : seeds.flatMap(meadow)
  const prism = extended ? [] : seeds.flatMap(medals)
  const summary = []
  for (const route of new Set(runs.map((r) => r.route))) {
    for (const team of ['none', ...HERO_IDS] as const) {
      for (const cast of team === 'none' || extended ? [false] : [false, true]) {
        const group = runs.filter((r) => r.route === route && r.team === team && r.cast === cast)
        const damage = group.reduce((sum, r) => sum + r.damage, 0)
        const total = group.reduce((sum, r) => sum + r.enemyDamage, 0)
        summary.push({
          方案: route,
          阵容: names[team],
          用技能: cast,
          局数: group.length,
          通关: group.filter((r) => r.stars > 0).length,
          三星: group.filter((r) => r.stars === 3).length,
          漏怪: group.reduce((sum, r) => sum + r.leaks.length, 0),
          多留灯: group.filter((r) => r.heartsDelta > 0).length,
          少留灯: group.filter((r) => r.heartsDelta < 0).length,
          普攻局: group.filter((r) => r.shots > 0).length,
          普攻实伤: damage,
          普攻占比: total ? `${((damage / total) * 100).toFixed(2)}%` : '—',
        })
      }
    }
  }
  const rules = {
    version,
    affinities: true,
    hz: HZ,
    seeds,
    extraSeeds: extended ? extraSeeds : [],
    cooldown: HERO_COOLDOWN,
    range: GUARD_RANGE,
    attacks: GUARD_ATTACKS,
    attackTypes: Object.fromEntries(HERO_IDS.map((id) => [id, heroDamage(id)])),
    awm: AWM_SNIPE.power,
    paths: levels.flatMap(measurePaths),
    routes:
      (extended ? '第 8、10 关主案 A、副案 B。' : '十关主案 A、副案 B、空场。') +
      'first6A 只买 A 前六项，cap2B 沿用 B 但最多升二级，两者不点灯。darkA 为第 8 至 10 关内的 A 去灯。',
    frames:
      '环池去灯 A 种子 7 第五波，草甸种子 10086 魔王郭末波。tick 为结算步号，目标与在途范围弹取自步前，guardPower 为扣甲和抗性后、扣盾前的普攻伤害。',
    cast: 'false 不用技能，true 冷却完成且有敌人走满 320 就出招，数字为草甸末波唯一出招的整秒。',
    legacy:
      '主副方案使用技能时，在同一新关和抗性下关闭普攻，沿用旧招式顺序、同一套购买和出招决策，记录对照星级与灯火。',
    damage: '普攻实伤与对敌总伤均含削盾，排除蜜晶。技能实伤只计直接伤害，不含粉笔增伤与减速收益。',
    prism: '炫彩正反例沿用原始指令。四位英雄均在第 0 步休息，核对是否获奖、终局步号、星级及战斗统计。',
  }
  mkdirSync(output, { recursive: true })
  const file = `${output}/guardian-${extended ? 'extended' : 'study'}.json`
  writeFileSync(file, `${JSON.stringify({ rules, summary, runs, timing, prism })}\n`)
  console.table(summary)
  if (extended) {
    const paired = runs.filter((r) => r.team !== 'none')
    assert.equal(paired.length, 800)
    console.log(`原 4 种子与额外 16 种子，共 ${paired.length} 组普攻对照，纯塔基线共用。详见 ${file}`)
    console.table(
      paired
        .filter((r) => r.heartsDelta < 0)
        .map(({ level, seed, route, team, hearts, heartsDelta }) => ({
          level,
          seed,
          route,
          team,
          hearts,
          heartsDelta,
        })),
    )
  } else {
    console.table(
      HERO_IDS.map((team) => {
        const group = timing.filter((r) => r.team === team)
        return {
          英雄: names[team],
          只普攻三星: group.filter((r) => !r.cast && r.stars === 3).length,
          单次技能三星: group.filter((r) => r.cast && r.stars === 3).length,
          技能时机数: group.filter((r) => r.cast).length,
        }
      }),
    )
    console.log(
      `战役 ${runs.length} 局和草甸 ${timing.length} 局复演一致，炫彩休息对照 ${prism.length} 局。详见 ${output}/guardian-study.json`,
    )
    const lessThanThree = runs.filter((r) => (r.route === 'A' || r.route === 'B') && r.stars < 3)
    if (lessThanThree.length)
      console.table(
        lessThanThree.map(({ level, seed, route, team, cast, hearts, legacyHearts, shots }) => ({
          level,
          seed,
          route,
          team,
          cast,
          hearts,
          legacyHearts,
          shots,
        })),
      )
    assert(
      lessThanThree.every((r) => r.stars >= (r.legacyStars ?? 3)),
      '主副方案出现新增退星',
    )
  }
}
