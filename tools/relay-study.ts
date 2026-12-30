// node --import tsx tools/relay-study.ts
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { constants, setPriority } from 'node:os'
import { version } from '../package.json'
import { lightTargets } from '../src/core/abilities'
import { Battle } from '../src/core/battle'
import { advanceShot, inRange } from '../src/core/combat'
import { LEVELS, TOWERS } from '../src/core/content'
import { canHit, strikePower, towerProfile } from '../src/core/matchups'
import { distance, within } from '../src/core/path'
import {
  type BattleEvent,
  type Enemy,
  type EnemyKind,
  HZ,
  type Level,
  LIGHT,
  type RecordEntry,
  type Shot,
  type Tower,
} from '../src/core/types'
import { campaign } from './campaign-plans'
import { simulate } from './strategies'

setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL)
const output = 'test-results/chapter-relay'
const seed = 10086

function route(id: string, index: number) {
  const level = LEVELS.find((l) => l.id === id)
  assert(level?.affinities)
  const run = simulate(level, campaign[id][index], seed)
  assert.equal(run.stars, 3, `${id} 方案 ${index + 1} 未满灯清晶`)
  return { ...run, level }
}

const marsh = route('marsh', 0)
const treeA = route('sanctum', 0)
const treeB = route('sanctum', 1)

interface Trial {
  name: string
  level: Level
  leader: 'guo' | null
  wave: number
  waveStart: number
  offset: number
  site: number
  record: RecordEntry[]
}

// 环池的延后组只挪动指定的一条 light，其余指令保留原步号和先后顺序。
function original(
  name: string,
  source: ReturnType<typeof route>,
  wave: number,
  at: number,
  offset = at,
): Trial {
  const light = source.lights.find((l) => l.wave === wave && l.offset === at)
  assert(light)
  const waveStart = source.waves[wave - 1].start
  const record = source.record.map((entry) =>
    entry.tick === light.tick && entry.command.op === 'light'
      ? { ...entry, tick: waveStart + offset }
      : entry,
  )
  record.sort((a, b) => a.tick - b.tick)
  return { name, level: source.level, leader: null, wave, waveStart, offset, site: light.site, record }
}

// 唐王郭只普攻。开局至第九波沿用 A 的实际指令，末波只点一次。
function lastLight(suffix: string, site: number): Trial {
  const waveStart = treeA.waves[9].start
  const offset = 15 * HZ
  const record = treeA.record.filter((e) => e.tick < waveStart)
  record.push({ tick: waveStart + offset, command: { op: 'light', site } })
  return {
    name: `sanctum-a-450${suffix}`,
    level: treeA.level,
    leader: 'guo',
    wave: 10,
    waveStart,
    offset,
    site,
    record,
  }
}

function fireLight(game: Battle, site: number, control: boolean) {
  const { tick, gold, sparks } = game
  const targets = lightTargets(game.towers, site, tick)
  const direct = targets.filter((t) => !t.from).map((t) => t.tower.site + 1)
  const relays = targets.filter((t) => t.from)
  assert(relays.length <= 1, '本实验仅统计单束余光')
  const relay = relays[0]
  const remote = relay?.tower
  const previous = remote?.litUntil
  const before = {
    tick,
    gold,
    sparks,
    direct,
    towers: game.towers.map(({ site, kind, grade, x, y }) => ({ number: site + 1, kind, grade, x, y })),
    enemies: game.enemies.map(({ id, kind, path, x, y, hp, maxHp }) => ({
      id,
      kind,
      path,
      x,
      y,
      hp,
      maxHp,
    })),
    relay: relay?.from && {
      from: relay.from.site + 1,
      to: remote.site + 1,
      distance: distance(relay.from, remote),
      range: TOWERS[remote.kind].ranks[remote.grade - 1].range,
      previous,
      until: relay.until,
    },
  }
  assert(game.command({ op: 'light', site }).ok)
  assert.equal(game.sparks, sparks - 1)
  assert.equal(game.gold, gold)
  const events = game.drain()
  const delivered = events.filter((e) => e.type === 'relay')
  assert.equal(delivered.length, relays.length)
  if (relay?.from) {
    assert.equal(delivered[0].site, remote.site)
    assert.equal(delivered[0].amount, relay.until - tick)
    assert.deepEqual(delivered[0].from, { x: relay.from.x, y: relay.from.y })
    assert.equal(remote.litUntil, relay.until)
  }
  // 唯一的反事实改动。保留成功点灯、萤火扣费和所有直连塔，仅撤销本次余光。
  if (control) {
    assert(remote && previous !== undefined && previous <= tick)
    remote.litUntil = previous
  }
  for (const t of targets) if (!t.from) assert.equal(t.tower.litUntil, tick + LIGHT.ticks)
  const moth = game.enemies.find((e) => e.kind === 'moth')
  return { before, remote, until: relay?.until ?? tick, moth }
}

type Hit = { id: number; kind: EnemyKind; hp: number; shield: number }
type Impact = { fired: number; landed: number; targets: Hit[] }
function counters() {
  return {
    ticks: 0,
    inRange: 0,
    nearest: Infinity,
    fired: [] as number[],
    inFlightAtEnd: [] as number[],
    impacts: [] as Impact[],
    priorImpacts: [] as Impact[],
    damage: 0,
    shield: 0,
    teamDamage: 0,
    teamShield: 0,
  }
}

// 两座豆荚和守灯人可能同一步命中。按守灯普攻、弹道落地的实际顺序扣盾和扣血，
// 每发以出膛时的等级为准，最后用目标的实际血量和护盾核对，不能把整步血差交给远塔。
function directHit(
  game: Battle,
  event: BattleEvent,
  events: BattleEvent[],
  incoming: Shot[],
  old: Enemy,
  enemy: Enemy,
) {
  let hp = old.hp
  let shield = old.shield ?? 0
  function deduct(power: number) {
    const blocked = Math.min(shield, power)
    const damage = Math.min(hp, power - blocked)
    shield -= blocked
    hp -= damage
    return { id: old.id, kind: old.kind, hp: damage, shield: blocked }
  }
  const guard = game.hero.guard?.last
  if (guard?.tick === game.tick && guard.id === old.id) deduct(guard.damage)
  let measured: { shot: Shot; hit: Hit } | undefined
  for (const e of events) {
    if ((e.type === 'burn' || e.type === 'heal') && e.x === old.x && e.y === old.y)
      assert.fail(`第 ${game.tick} 步存在灼伤或治疗，无法归因`)
    if (e.type !== 'impact') continue
    if (e.enemyId !== old.id) {
      if (e.radius && e.tower && canHit(e.tower, old.kind) && within(e, old, e.radius))
        assert.fail(`第 ${game.tick} 步存在其他范围伤害，无法归因`)
      continue
    }
    const arrivals = incoming.filter(
      (s) =>
        s.site === e.site &&
        s.target.type === 'enemy' &&
        s.target.id === old.id &&
        advanceShot({ ...s }, old),
    )
    assert.equal(arrivals.length, 1, `第 ${game.tick} 步未能唯一匹配弹道`)
    const [shot] = arrivals
    const rank = TOWERS[shot.kind].ranks[shot.grade - 1]
    assert(!rank.chain && !rank.pierce && canHit(shot.kind, old.kind))
    const hit = deduct(strikePower(rank.damage, towerProfile(shot.kind).damage, old.kind))
    if (e === event) measured = { shot, hit }
  }
  assert.deepEqual([hp, shield], [enemy.hp, enemy.shield ?? 0], `第 ${game.tick} 步伤害核算不符`)
  assert(measured && measured.hit.hp + measured.hit.shield > 0)
  return measured
}

// 只读观察弹道。保留原敌人引用，越线或死亡后也能取到当步末的生命和护盾。
function measure(game: Battle, tower: Tower, counts: ReturnType<typeof counters>, start: number) {
  const units = game.enemies.map((enemy) => ({ enemy, old: { ...enemy } }))
  const incoming = game.shots.map((s) => ({ ...s }))
  const damage = game.stats.damage
  const waveStart = game.launchedAt
  counts.ticks++
  if (game.enemies.some((e) => inRange(tower, e, game.level.affinities))) counts.inRange++
  for (const enemy of game.enemies) counts.nearest = Math.min(counts.nearest, distance(enemy, tower))
  assert.equal(game.crystals.length, 0)
  game.step()
  const events = game.drain()
  counts.teamDamage += game.stats.damage - damage
  for (const event of events) {
    if (event.type === 'shield') counts.teamShield += event.amount ?? 0
    if (event.site !== tower.site) continue
    if (event.type === 'fire') counts.fired.push(game.tick - waveStart)
    if (event.type !== 'impact') continue
    assert.equal(event.tower, 'pod', '本组远塔只统计豆荚连射的单体命中')
    const unit = units.find(({ old }) => old.id === event.enemyId)
    assert(unit && unit.old.x === event.x && unit.old.y === event.y)
    const { shot, hit } = directHit(game, event, events, incoming, unit.old, unit.enemy)
    const impact = { fired: shot.born - waveStart, landed: game.tick - waveStart, targets: [hit] }
    if (shot.born <= start) {
      counts.priorImpacts.push(impact)
      continue
    }
    assert(counts.fired.includes(impact.fired))
    counts.impacts.push(impact)
    counts.damage += hit.hp
    counts.shield += hit.shield
  }
  return events
}

type PurchaseFailure = {
  tick: number
  wave: number
  offset: number
  gold: number
  op: 'build' | 'upgrade'
  number: number
  reason: string
}

function replay(input: Trial, control = false) {
  const { level, leader, waveStart, wave, site, record } = input
  const tick = waveStart + input.offset
  const game = new Battle(level, seed, 'current', leader ?? undefined)
  const counts = counters()
  const boss = []
  let light: ReturnType<typeof fireLight> | undefined
  let failure: PurchaseFailure | null = null
  let lastKill: EnemyKind | undefined
  replayLoop: while (game.phase !== 'won' && game.phase !== 'lost') {
    assert(game.tick < HZ * 1800)
    while (record[game.record.length]?.tick === game.tick) {
      const { command } = record[game.record.length]
      if (command.op === 'light' && game.tick === tick) {
        assert.equal(game.wave, wave)
        assert.equal(game.launchedAt, waveStart)
        assert.equal(command.site, site)
        light = fireLight(game, site, control)
        continue
      }
      const result = game.command(command)
      if (!result.ok) {
        assert(
          control &&
            light &&
            (command.op === 'build' || command.op === 'upgrade') &&
            result.reason === '金币不足',
          `${input.name} 第 ${game.tick} 步 ${JSON.stringify(command)} ${result.reason}`,
        )
        failure = {
          tick: game.tick,
          wave: game.wave,
          offset: game.tick - game.launchedAt,
          gold: game.gold,
          op: command.op,
          number: command.site + 1,
          reason: result.reason,
        }
        break replayLoop
      }
    }
    let events: BattleEvent[]
    if (light?.remote && game.tick < light.until) {
      assert.equal(game.wave, wave)
      events = measure(game, light.remote, counts, tick)
      if (game.tick === light.until) {
        const { remote } = light
        counts.inFlightAtEnd = game.shots
          .filter((s) => s.site === remote.site)
          .map((s) => s.born - waveStart)
      }
    } else {
      game.step()
      events = game.drain()
    }
    if (light && wave === 10) {
      const { moth } = light
      assert(moth, '末波点灯时应有蛾王在场')
      for (const { type, enemy, x, y, amount } of events) {
        if (type === 'kill') lastKill = enemy
        if (enemy === 'moth' && (type === 'split' || type === 'kill' || type === 'leak'))
          boss.push({
            type,
            offset: game.tick - waveStart,
            x,
            y,
            amount,
            hp: moth.hp,
            impactNumbers: events.flatMap((e) =>
              e.type === 'impact' && e.enemyId === moth.id && e.site !== undefined ? [e.site + 1] : [],
            ),
          })
      }
    }
  }
  assert(light)
  assert.equal(game.hero.casts, 0)
  assert.equal(game.hero.guard?.leader ?? null, leader)
  assert.equal(counts.ticks, light.until - tick)
  if (!failure) assert.deepEqual(game.record, record)
  const end = failure
    ? null
    : { endTick: game.tick, phase: game.phase, stars: game.stars, hearts: game.hearts }
  return { before: light.before, counts: counts.ticks ? counts : null, boss, lastKill, failure, end }
}

const trials = [
  original('sanctum-a-w8-210', treeA, 8, 210),
  original('sanctum-a-w9-240', treeA, 9, 240),
  original('sanctum-a-240', treeA, 10, 240),
  original('sanctum-a-420', treeA, 10, 420),
  original('marsh-240', marsh, 5, 240),
  original('marsh-300', marsh, 5, 240, 300),
  original('marsh-w6-240', marsh, 6, 240),
  original('marsh-w8-300', marsh, 8, 300),
  original('marsh-w9-330', marsh, 9, 330),
  original('sanctum-b-330', treeB, 10, 330),
  lastLight('', 4),
  lastLight('-direct', 5),
  lastLight('-miss', 11),
]

function write(name: string, value: unknown) {
  writeFileSync(`${output}/${name}.json`, `${JSON.stringify(value, null, 2)}\n`)
}

mkdirSync(output, { recursive: true })
const results = trials.map((input) => {
  const { name, level, leader, wave, waveStart, offset, site, record } = input
  const tick = waveStart + offset
  const actual = replay(input)
  assert(actual.end)
  const control = actual.before.relay ? replay(input, true) : null
  if (control) {
    assert.deepEqual(control.before, actual.before)
    assert.equal(control.counts?.ticks, actual.counts?.ticks)
    if (control.failure) assert(control.failure.tick > tick + (actual.counts?.ticks ?? 0))
  }
  write(name, {
    level: level.id,
    seed,
    leader,
    rules: 'current',
    wave,
    waveStart,
    offset,
    tick,
    beforeTick: tick,
    afterTick: tick + 1,
    site,
    record,
    ...actual.end,
  })
  const { before, ...normal } = actual
  return {
    name,
    wave,
    waveStart,
    offset,
    number: site + 1,
    before,
    normal,
    withoutRelay: control && {
      counts: control.counts,
      boss: control.boss,
      lastKill: control.lastKill,
      failure: control.failure,
      end: control.end,
    },
  }
})

// 同一步同阵换落点。另保留 5 号直连，单独撤销 10 号的余光，验证这束余光能改变胜负。
const linked = results.find((r) => r.name === 'sanctum-a-450')
assert(linked?.normal.counts && linked.withoutRelay?.counts)
assert.deepEqual(linked.before.direct, [5, 4, 3])
assert.equal(linked.before.relay?.to, 10)
assert.deepEqual(
  [linked.normal.counts, linked.withoutRelay.counts].map((c) => [
    c.fired.length,
    c.impacts.length,
    c.damage,
  ]),
  [
    [23, 20, 587],
    [12, 11, 326],
  ],
)
assert.equal(linked.normal.end?.stars, 3)
assert.equal(linked.withoutRelay.end?.phase, 'lost')
assert.equal(linked.withoutRelay.boss.at(-1)?.hp, 240)
const pond = results.filter((r) => r.wave === 5)
assert.deepEqual(
  pond.map((r) => [r.offset, r.normal.counts?.damage, r.withoutRelay?.counts?.damage, r.normal.end?.stars]),
  [
    [240, 93, 50, 3],
    [300, 0, 0, 3],
  ],
)

// 只排除实际买不起的终局对照。完整余光窗口仍可比较，第九波能按原步号复演到底。
const excluded = results.flatMap(({ wave, offset, withoutRelay }) =>
  withoutRelay?.failure ? [{ wave, offset, failure: withoutRelay.failure }] : [],
)
assert.deepEqual(
  excluded.map(({ wave }) => wave),
  [5, 6, 8],
)
write('study', {
  version,
  node: process.version,
  seed,
  hz: HZ,
  directTicks: LIGHT.ticks,
  results,
  excluded,
})
console.table(
  results.map(({ name, before, normal, withoutRelay }) => {
    const summary = (c: ReturnType<typeof counters> | null) =>
      c ? [c.inRange, c.fired.length, c.impacts.length, c.damage, c.shield].join('/') : '—'
    return {
      剧本: name,
      直连: before.direct.join('、'),
      余光: before.relay?.to ?? '—',
      实战: summary(normal.counts),
      撤余光: summary(withoutRelay?.counts ?? null),
      星: normal.end?.stars,
      对照结果: withoutRelay?.end?.phase ?? withoutRelay?.failure?.reason ?? '—',
    }
  }),
)
console.log(`依次为射程内有敌步数 / 射出 / 命中 / 实扣生命 / 削盾。详见 ${output}/study.json`)
