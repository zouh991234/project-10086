import { Battle } from '../../src/core/battle'
import type { ActionResult, BattleEvent, Enemy, Group, Level, Point, TowerKind } from '../../src/core/types'

const entrance = { x: 76, y: 470 }
const fork = { x: 274, y: 470 }
const mouth = { x: 1280, y: 470 }
const lamp = { x: 1540, y: 470 }

// 试航共用一个岔口和汇口。短渠时全队过下桥，长渠时小兽绕上湾，头领走露出的滩路。
export const routes: Point[][] = [
  [
    entrance,
    fork,
    { x: 386, y: 680 },
    { x: 476, y: 734 },
    { x: 1028, y: 734 },
    { x: 1140, y: 674 },
    mouth,
    lamp,
  ],
  [
    entrance,
    fork,
    { x: 378, y: 234 },
    { x: 484, y: 174 },
    { x: 660, y: 174 },
    { x: 752, y: 266 },
    { x: 954, y: 266 },
    { x: 1046, y: 158 },
    { x: 1150, y: 158 },
    { x: 1230, y: 238 },
    mouth,
    lamp,
  ],
  [entrance, fork, mouth, lamp],
]

export const sites: Point[] = [
  { x: 470, y: 350 },
  { x: 480, y: 600 },
  { x: 782, y: 598 },
  { x: 838, y: 365 },
  { x: 1086, y: 588 },
  { x: 1340, y: 334 },
]

export const bridges = {
  short: { name: '短渠', hint: '两队挤上同一座桥，爆栗炮能同时打到它们。', paths: [0] },
  long: { name: '长渠', hint: '潮群绕远湾，头领抄滩路直奔星灯。', paths: [1, 2] },
}

export const presets = {
  battery: {
    name: '桥头炮阵',
    hint: '双炮压住短渠，霜铃花拖慢前队。',
    towers: ['pod', 'nut', 'bell', 'pod', 'nut', 'bell'],
  },
  watch: {
    name: '分岸哨阵',
    hint: '双炮守远湾和汇口，豆荚夹击滩路。',
    towers: ['nut', 'bell', 'pod', 'pod', 'bell', 'nut'],
  },
} satisfies Record<string, { name: string; hint: string; towers: TowerKind[] }>

// 编队的出发时刻、速度和血量均不随落桥改变。这里只用首章现有小兽代演。
type Convoy = Omit<Group, 'path'> & { lead?: boolean }
export const scenarios = {
  surge: {
    name: '潮群赶渡',
    hint: '岩甲龟领路，露珠医结队回血，掘根鼹随后突进。',
    groups: [
      { kind: 'turtle', count: 3, at: 0, gap: 75, lead: true },
      { kind: 'medic', count: 8, at: 60, gap: 12 },
      { kind: 'mole', count: 12, at: 130, gap: 18 },
    ],
  },
  escort: {
    name: '暮冠压桥',
    hint: '紫绒球探路，3 秒后暮冠兽登场，飞耳狐追来。暮冠兽半血冲刺。',
    groups: [
      { kind: 'puff', count: 6, at: 0, gap: 14 },
      { kind: 'crown', count: 1, at: 90, gap: 1, lead: true },
      { kind: 'fox', count: 8, at: 290, gap: 12 },
    ],
  },
  relay: {
    name: '两岸急件',
    hint: '岩甲龟先行，4 秒后露珠医接队，第 7 秒飞耳狐追来。留意两队相遇的位置。',
    groups: [
      { kind: 'turtle', count: 3, at: 0, gap: 75, lead: true },
      { kind: 'medic', count: 7, at: 120, gap: 15 },
      { kind: 'fox', count: 8, at: 210, gap: 15 },
    ],
  },
} satisfies Record<string, { name: string; hint: string; groups: Convoy[] }>

export type Choice = {
  scenario: keyof typeof scenarios
  bridge: keyof typeof bridges
  preset: keyof typeof presets
  hero: 'guo' | 'wei'
  seed: number
}
export const defaultChoice: Choice = {
  scenario: 'surge',
  bridge: 'short',
  preset: 'battery',
  hero: 'guo',
  seed: 10086,
}

function levelFor({ scenario, bridge }: Choice): Level {
  const { name, hint, groups } = scenarios[scenario]
  const [shoalPath, leaderPath = shoalPath] = bridges[bridge].paths
  return {
    id: 'tide-study',
    name,
    theme: '潮汐邮港 · 试航',
    map: 'tide-study',
    objective: hint,
    difficulty: 1,
    gold: 1220,
    hearts: 5,
    hpScale: 1,
    breakTicks: 0,
    paths: routes,
    sites,
    available: ['pod', 'nut', 'bell'],
    waves: [
      {
        title: name,
        groups: groups.map(({ lead, ...group }: Convoy) => ({
          ...group,
          path: lead ? leaderPath : shoalPath,
        })),
      },
    ],
  }
}

function check(result: ActionResult) {
  if (!result.ok) throw new Error(result.reason)
}

export function createTrial(input: Choice) {
  const choice = { ...input }
  const battle = new Battle(levelFor(choice), choice.seed, 'current', choice.hero)
  presets[choice.preset].towers.forEach((kind, site) => {
    check(battle.command({ op: 'build', site, kind }))
    check(battle.command({ op: 'upgrade', site }))
  })
  battle.drain()

  // 出生点远离全部塔位，入场步不会受击。保留实际入场的引用，灯灭时尚在场的敌人不记漏怪。
  const arrivals: Enemy[] = []
  const entered = routes.map(() => 0)
  let skillHits = 0
  let skillDamage = 0
  let skillShield = 0
  function step(): BattleEvent[] {
    if (battle.paused || battle.phase !== 'active') return []
    battle.step()
    // 核心保留上次大招的命中记录。只在实际结算那一步累加，群缓记命中，不折算伤害。
    const impact = battle.hero.last?.impact
    if (impact?.tick === battle.tick) {
      skillHits += impact.hits
      skillDamage += impact.damage
      skillShield += impact.shield
    }
    for (const enemy of battle.enemies) {
      if (enemy.born !== battle.tick) continue
      arrivals.push(enemy)
      entered[enemy.path]++
    }
    return battle.drain()
  }

  function report() {
    const leaked = routes.map(() => 0)
    const leaksByEnemy = []
    for (const enemy of arrivals) {
      if (enemy.hp === 0 || battle.enemies.includes(enemy)) continue
      leaked[enemy.path]++
      leaksByEnemy.push({ kind: enemy.kind, path: enemy.path, hp: enemy.hp })
    }
    return {
      phase: battle.phase,
      tick: battle.tick,
      hearts: battle.hearts,
      entered: [...entered],
      leaked,
      kills: battle.stats.kills,
      leaks: battle.stats.leaks,
      leaksByEnemy,
      onRoad: battle.enemies.length,
      guardShots: battle.hero.guard?.shots ?? 0,
      guardDamage: battle.hero.guard?.damage ?? 0,
      skillHits,
      skillDamage,
      skillShield,
      casts: battle.record.filter(({ command }) => command.op === 'hero').map(({ tick }) => tick),
      gold: battle.gold,
    }
  }
  return {
    choice,
    battle,
    step,
    report,
    launch: () => battle.command({ op: 'launch' }),
    cast: () => battle.command({ op: 'hero', hero: choice.hero }),
  }
}

export type Trial = ReturnType<typeof createTrial>
export type TrialReport = ReturnType<Trial['report']>

/** 按同一种子与手动出招的战斗步重演。暂停没有经过战斗步，无需录入。 */
export function replay(choice: Choice, castTicks: readonly number[] = []): TrialReport {
  const trial = createTrial(choice)
  check(trial.launch())
  let next = 0
  while (trial.battle.phase === 'active') {
    if (trial.battle.tick === castTicks[next]) {
      check(trial.cast())
      next++
    }
    trial.step()
  }
  if (next !== castTicks.length) throw new Error('大招步号超出本局或顺序有误')
  return trial.report()
}
