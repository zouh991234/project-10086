import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { version } from '../package.json'
import { evaluateAchievements, prismStatus } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { CLASSIC_LEVELS, LEVELS } from '../src/core/content'
import { HERO_COOLDOWN, HERO_IDS, type HeroId, type HeroSkill } from '../src/core/hero'
import { type Command, HZ, type Level, type RecordEntry } from '../src/core/types'
import { readMedalProof } from '../src/player/proof'
import { PROOF_VERSION } from '../src/player/schema'
import { prismTrials } from './achievement-trials'
import { campaign } from './campaign-plans'
import { invest, type Strategy, simulate } from './strategies'

const seeds = [10086, 1, 7, 42]
const teams = ['none', ...HERO_IDS] as const
type Team = (typeof teams)[number]
type Decision = (game: Battle) => void
const names: Record<Team, string> = {
  none: '不出手',
  guo: '唐王郭',
  xu: '徐教授',
  wei: '摸鱼伟',
  king: '魔王郭',
}
const seconds = Array.from({ length: 21 }, (_, i) => i + 5)
const meadow = LEVELS.find((level) => level.id === 'meadow')
assert(meadow)
const critical: Strategy = {
  name: '草甸 720 金，末波第 9 秒点灯',
  purchases: campaign.meadow[0].purchases.slice(0, 6),
  clear: 'break',
  lights: [{ wave: 10, offset: 9 * HZ, site: 2 }],
}

function issue(game: Battle, command: Command) {
  const result = game.command(command)
  if (!result.ok) {
    throw new Error(
      `${game.level.name} 种子 ${game.seed} 第 ${game.tick} 步 ${JSON.stringify(command)}，${result.reason}`,
    )
  }
}

function play(level: Level, seed: number, decide: Decision, leader?: HeroId) {
  const game = new Battle(level, seed, CLASSIC_LEVELS.includes(level) ? 'classic' : 'current', leader)
  while (game.phase !== 'won' && game.phase !== 'lost') {
    const tick = game.tick
    assert(tick < 1800 * HZ, `${level.name} 模拟超过 30 分钟`)
    decide(game)
    game.step()
    game.drain()
    assert.equal(game.tick, tick + 1, `${level.name} 第 ${tick} 步无法推进`)
  }
  return game
}

function fromRecord(level: Level, seed: number, record: RecordEntry[], extra?: Decision, leader?: HeroId) {
  let cursor = 0
  const game = play(
    level,
    seed,
    (battle) => {
      while (record[cursor]?.tick === battle.tick) issue(battle, record[cursor++].command)
      extra?.(battle)
    },
    leader,
  )
  assert.equal(cursor, record.length, `${level.name} 种子 ${seed} 有未执行的指令`)
  return game
}

// 复演只读正式关卡、种子、成功指令。不再调用策略，连同步号、资源、飞弹与英雄状态一起核对。
function checked(game: Battle) {
  const { level, seed, record, tick, phase, stars, hearts, gold, sparks, stats, hero } = game
  const replay = fromRecord(level, seed, record, undefined, hero.guard?.leader)
  assert.deepEqual(replay, game, `${level.name} 种子 ${seed} 第 ${tick} 步复演不一致`)
  return {
    levelId: level.id,
    seed,
    rules: game.rules,
    guard: hero.guard,
    hero: hero.id ?? 'none',
    casts: hero.casts,
    tick,
    phase,
    stars,
    prism: prismStatus(game)?.state,
    hearts,
    gold,
    sparks,
    spent: game.towers.reduce((sum, tower) => sum + tower.spent, 0),
    stats,
    record,
  }
}

// 英雄会改变金币到账和换波时刻，按当前战况重新决定每笔投资。
function playPlan(level: Level, plan: Strategy, seed: number, intervene: Decision, leader?: HeroId) {
  return play(
    level,
    seed,
    (game) => {
      if (game.phase === 'ready') {
        invest(game, plan)
        issue(game, { op: 'launch' })
      }
      const offset = game.tick - game.launchedAt
      const resting = game.phase === 'break'
      if (offset % HZ === 0 || (resting && game.breakLeft === level.breakTicks)) {
        invest(game, plan)
        if (!game.focus && (plan.clear === 'early' || (plan.clear === 'break' && resting))) {
          const crystal = game.crystals.find((c) => game.towers.some((tower) => inRange(tower, c)))
          if (crystal) issue(game, { op: 'focus', target: { type: 'crystal', site: crystal.site } })
        }
      }
      for (const light of plan.lights ?? []) {
        if (light.wave === game.wave && light.offset === offset)
          issue(game, { op: 'light', site: light.site })
      }
      intervene(game)
    },
    leader,
  )
}

function firstChapter() {
  const runs = []
  const seed = seeds[0]
  for (const level of LEVELS) {
    assert.equal(level.affinities, true, `${level.name} 必须使用第一章新局规则`)
    const plans = campaign[level.id]
    assert.equal(plans.length, 3)
    for (const [index, plan] of plans.entries()) {
      const reference = simulate(level, plan, seed)
      for (const team of teams) {
        const game = playPlan(
          level,
          plan,
          seed,
          (battle) => {
            if (team === 'none' || battle.phase !== 'active' || battle.tick < battle.hero.readyAt) return
            if (battle.enemies.some((enemy) => enemy.distance >= 320))
              issue(battle, { op: 'hero', hero: team })
          },
          team === 'none' ? undefined : team,
        )
        const label = `${level.name} · ${plan.name} · ${names[team]}`
        if (team === 'none') {
          // 每一套无英雄输入均须与既有策略逐条相同，防止两个决策入口日后偏离。
          assert.deepEqual(game.record, reference.record, label)
          assert.deepEqual(game.stats, reference.stats, label)
          assert.equal(game.tick, reference.ticks, label)
        } else assert.equal(game.hero.id, team, label)
        assert.equal(game.phase, index === 2 ? 'lost' : 'won', label)
        assert.equal(game.stars, index === 2 ? 0 : 3, label)
        runs.push({ plan: plan.name, role: ['main', 'alternate', 'empty'][index], ...checked(game) })
      }
    }
  }
  return runs
}

function meadowTiming(level: Level) {
  const runs = []
  for (const seed of seeds) {
    const reference = simulate(level, critical, seed)
    assert.equal(reference.spent, 720)
    assert.equal(reference.stars, 2)
    // 每组只插入一条英雄指令。无技能对照按同样的 21 个时间点配对，实际只有四个种子。
    for (const second of seconds) {
      for (const team of teams) {
        const game = playPlan(
          level,
          critical,
          seed,
          (battle) => {
            if (team !== 'none' && battle.wave === 10 && battle.tick - battle.launchedAt === second * HZ) {
              issue(battle, { op: 'hero', hero: team })
            }
          },
          team === 'none' ? undefined : team,
        )
        assert.equal(game.hero.casts, Number(team !== 'none'))
        assert.equal(game.phase, 'won')
        assert.equal(evaluateAchievements({}, game)['prism-meadow'], 0)
        runs.push({ second, ...checked(game) })
      }
    }
  }
  return runs
}

// 这三个命中步没有塔弹同时击中所选目标，可从同一只小兽的前后生命核对两式和追击。
function kingCombo(level: Level, seed: number) {
  const hits: { skill: HeroSkill; wave: number; tick: number; ids: number[]; damage: number[] }[] = []
  let before: number[] = []
  const game = playPlan(level, critical, seed, (battle) => {
    const offset = battle.tick - battle.launchedAt
    if ((battle.wave === 9 && offset === 7 * HZ) || (battle.wave === 10 && offset === 19 * HZ)) {
      issue(battle, { op: 'hero', hero: 'king' })
    }
    const last = battle.hero.last
    if (!last) return
    const age = battle.tick - last.tick
    if (age !== 0 && age !== 1 && !(last.skill === 'awm' && (age === 12 || age === 13))) return
    if (last.skill === 'awm' && age === 0) {
      const target = battle.enemies.find((enemy) => enemy.id === last.targets[0].id)
      assert.equal(target?.kind, 'crown', '红弹应追击暮冠兽')
    }
    const hp = last.targets.map(({ id }) => battle.enemies.find((enemy) => enemy.id === id)?.hp ?? 0)
    if (age === 0 || age === 12) {
      before = hp
      return
    }
    hits.push({
      skill: last.skill,
      wave: battle.wave,
      tick: battle.tick,
      ids: last.targets.map((target) => target.id),
      damage: hp.map((value, index) => before[index] - value),
    })
  })
  assert.equal(game.stars, 3)
  assert.equal(game.hero.casts, 2)
  assert.deepEqual(
    hits.map((hit) => hit.skill),
    ['m14', 'awm', 'awm'],
  )
  assert.deepEqual(
    hits.map((hit) => hit.damage),
    [[28, 28, 28, 28], [40], [60]],
  )
  assert.deepEqual(hits[1].ids, hits[2].ids)
  assert.equal(hits[2].tick - hits[1].tick, 12)
  return { hits, ...checked(game) }
}

function prismChecks() {
  const rows = []
  for (const seed of seeds) {
    for (const { pass, miss, change } of prismTrials(seed)) {
      const { level, record, tick } = pass
      const medal = { id: `prism-${level.id}`, levelId: level.id }
      // 只在原胜利前一步追加出招。抢先击倒跳电目标会改变余弹命中和最终结算步。
      const cast = fromRecord(level, seed, record, (game) => {
        if (game.tick !== tick - 1) return
        issue(game, { op: 'hero', hero: 'xu' })
        assert.equal(prismStatus(game)?.state, 'missed')
      })
      assert.equal(cast.stars, 3)
      assert.deepEqual(cast.record.slice(0, -1), record)
      assert.deepEqual(cast.record.at(-1), { tick: tick - 1, command: { op: 'hero', hero: 'xu' } })
      assert.equal(cast.hero.casts, 1)
      assert.equal(evaluateAchievements({}, pass)[medal.id], 1)
      assert.equal(evaluateAchievements({}, miss)[medal.id], 0)
      assert.equal(evaluateAchievements({}, cast)[medal.id], 0)
      // 只有正式种子能构造有效服务器凭证，避免把种子不符当作拒绝英雄的证据。
      if (seed === 10086) {
        const proof = { version: PROOF_VERSION, ...medal, seed, tick, record }
        assert.equal(readMedalProof(proof, medal)?.rules, 'current')
        assert.equal(readMedalProof({ ...proof, tick: cast.tick, record: cast.record }, medal), undefined)
      }
      rows.push({ ...medal, seed, change, pass: checked(pass), miss: checked(miss), cast: checked(cast) })
    }
  }
  return rows
}

if (import.meta.main) {
  const chapter = firstChapter()
  const timing = meadowTiming(meadow)
  const combo = seeds.map((seed) => kingCombo(CLASSIC_LEVELS[0], seed))
  // 相同的两次手动输入分别交给旧双式和新单发，终局步号由各自模型独立跑出。
  const snipe = checked(fromRecord(meadow, 10086, combo[0].record, undefined, 'king'))
  assert.equal(snipe.stars, 3)
  assert.equal(snipe.casts, 2)
  const prism = prismChecks()
  const summary = teams.map((team) => {
    const maps = chapter.filter((run) => run.hero === team)
    const trials = timing.filter((run) => run.hero === team)
    return {
      阵容: names[team],
      主副三星: maps.filter((run) => run.stars === 3).length,
      空场落败: maps.filter((run) => run.role === 'empty' && run.phase === 'lost').length,
      草甸三星: trials.filter((run) => run.stars === 3).length,
      草甸配对数: trials.length,
    }
  })
  const samples = chapter.length + timing.length + combo.length + prism.length * 3 + 1
  const output = 'test-results/hero-balance.json'
  const rules = {
    version,
    hz: HZ,
    cooldown: HERO_COOLDOWN,
    seeds,
    names,
    seconds,
    chapter: '种子 10086。新局主副策略与空场对照，英雄自动守灯，技能就绪且有小兽已走满 320 时出手。',
    timing: '新局 720 金，末波第 9 秒点 2 号塔。每局最多出手一次，不出手对照每个种子重复配对 21 次。',
    snipe: '现行 M14 自动守灯，按相同步号主动施放两次 AWM。另见 guardian-study 的全章对照。',
    combo: '旧局魔王郭第 9 波第 7 秒群袭，第 10 波第 19 秒追击暮冠兽。点灯按实际开波时刻计算。',
    prism: '每项各跑原正例、原反例和正例胜利前一步使用徐教授。仅种子 10086 验凭证格式。',
  }
  mkdirSync('test-results', { recursive: true })
  writeFileSync(
    output,
    `${JSON.stringify({ rules, samples, summary, chapter, timing, combo, snipe, prism })}\n`,
  )
  console.table(summary)
  console.log('新局草甸每组 4 种子 × 21 个时机。纯塔对照按时机重复配对，带队英雄自动守灯。')
  console.log(
    `新局双狙第 ${snipe.tick} 步三星。旧局两式连用 ${combo.length} 局三星。炫彩 ${prism.length} 组三方对照均符合预期。`,
  )
  console.log(`${samples} 局均按成功指令独立复演一致。结果已写入 ${output}`)
}
