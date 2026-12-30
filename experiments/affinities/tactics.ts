import { build, coverage, createBattle, preview, sellPrice, startWave, step, upgrade } from './combat'
import {
  type Battle,
  ENEMIES,
  type EnemyKind,
  type Grade,
  type Mode,
  TOWERS,
  type TowerKind,
  WAVES,
} from './rules'

export type Opening = readonly (readonly [site: number, kind: TowerKind, grade?: Grade])[]
export const towerKinds = Object.keys(TOWERS) as TowerKind[]
export const modeName = { affinity: '地空战', classic: '旧规则' } as const
export const role = { pod: '速射', nut: '爆破', volt: '跳电', quill: '穿透' } as const
export const waveNames = ['石甲过弯', '林梢来客', '双翼合围']

export function newAttempt(mode: Mode, hero: boolean, lineup: Opening, seed: number) {
  const game = createBattle(mode, seed, hero)
  for (const [site, kind, grade] of lineup) {
    if (!build(game, site, kind) || (grade === 2 && !upgrade(game, site))) {
      throw new Error('开局阵容超出木台或金币限制')
    }
  }
  return game
}

/** 仅由同一初始阵容生成对照，不推断玩家中途会选谁、卖哪座塔或何时升级。 */
export function compareOpenings(game: Battle, lineup: Opening) {
  return (['classic', 'affinity'] as const).map((mode) => {
    const run = newAttempt(mode, game.hero, lineup, game.seed)
    while (startWave(run)) {
      while (run.phase === 'running') step(run)
    }
    return { mode, hearts: run.hearts }
  })
}

export function incoming(wave: number) {
  const groups = new Map<EnemyKind, number>()
  for (const { kind } of WAVES[wave - 1]) groups.set(kind, (groups.get(kind) ?? 0) + 1)
  return Array.from(groups, ([kind, count]) => ({ kind, count }))
}

export function towerType(mode: Mode, kind: TowerKind) {
  if (mode === 'classic') return '通打'
  const spec = TOWERS[kind]
  return `${spec.targets === 'both' ? '地空' : '仅地'} · ${spec.damageType === 'physical' ? '物理' : '魔法'}`
}

export function enemyType(mode: Mode, kind: EnemyKind) {
  const { layer, magic, physical } = ENEMIES[kind]
  if (mode === 'classic') return '全塔能打 · 无减伤'
  const resistance = magic ? `魔抗 ${magic}%` : physical ? `物抗 ${physical}%` : '无减伤'
  return `${layer === 'air' ? '飞行' : '地面'} · ${resistance}`
}

/** 可选层和减伤分开判断。英雄的近身补射绝不作为整条路已设防的依据。 */
export function threat(game: Battle, kind: EnemyKind) {
  const sites = coverage(game, kind)
  if (!sites.length) return 'blocked'
  return game.towers.some((tower) => {
    const shot = preview(game.mode, tower.kind, kind, tower.grade)
    return shot.canHit && !shot.resistance
  })
    ? 'covered'
    : 'resisted'
}

export function warning(game: Battle, wave: number) {
  const entries = incoming(wave).map(({ kind }) => ({ kind, reason: threat(game, kind) }))
  for (const risk of ['blocked', 'resisted']) {
    const risky = entries.filter(({ reason }) => reason === risk)
    if (risky.length) return risky.find(({ kind }) => ENEMIES[kind].layer === 'air') ?? risky[0]
  }
}

export function adviceFor(game: Battle, kind: EnemyKind) {
  const { name, layer, magic, physical } = ENEMIES[kind]
  const reason = threat(game, kind)
  if (game.mode === 'affinity' && layer === 'air' && reason !== 'covered') {
    const answer = magic ? 'pod' : 'volt'
    const counter = magic ? '豆荚' : '电萤'
    const cost = TOWERS[answer].ranks[0].cost
    const risk = `${name}会飞，有${magic ? '魔' : '物'}抗`
    const back = game.towers.find((tower) => tower.site === 3)
    if (back && game.gold < cost) {
      if (physical && back.kind === 'pod' && back.grade === 1 && game.gold >= TOWERS.pod.ranks[1].cost)
        return `${risk}，补电萤或升 4 号豆荚`
      if (game.gold + sellPrice(game, 3) >= cost) return `${risk}，4 号换${counter}`
    }
    return `${risk}，优先${counter}`
  }
  if (!game.towers.length) return '点木台上的加号，先布一座塔'
  if (reason === 'resisted') return `${name}有物抗，电萤能打满伤害`
  if (game.mode === 'classic') return '全塔都能命中，进圈后优先打前排'
  if (magic) return '让豆荚打飞兵，电萤留给岩甲龟'
  if (physical) return layer === 'air' ? '留一座电萤枝守住后弯' : '龟壳挡物理，电萤打满伤害'
  return '挤在一起时，爆栗炮能打中一群'
}
