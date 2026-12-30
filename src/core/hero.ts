import { inRange, resolveStrike } from './combat'
import { TOWERS } from './content'
import { canHit, heroDamage, strikePower, towerProfile } from './matchups'
import { distance, type Path, within } from './path'
import { type Combat, type Enemy, HZ, isBoss, type Point, type Target } from './types'

export const HERO_IDS = ['guo', 'xu', 'wei', 'king'] as const
export type HeroId = (typeof HERO_IDS)[number]
export type HeroCommand = { op: 'hero'; hero: HeroId } | { op: 'guard'; resting: boolean }
export const HERO_COOLDOWN = 24 * HZ

/** 全队共用终点圆形射程。步枪攻速快，单次伤害低，更怕护甲。 */
export const GUARD_RANGE = 200
export const GUARD_ATTACKS = {
  guo: { name: '蛋壳弹', power: 16, interval: 30 },
  xu: { name: '粉笔头', power: 13, interval: 24 },
  wei: { name: '咸鱼拍', power: 18, interval: 36 },
  king: { name: 'M14 步枪', power: 8, interval: 15 },
} as const
const sniperPower = 160
export const AWM_SNIPE = {
  name: 'AWM 破晓狙击',
  power: sniperPower,
  description: `全场单发 ${sniperPower} 点伤害，优先狙击点名的小兽。`,
} as const

export function guardDescription(id: HeroId) {
  const attack = GUARD_ATTACKS[id]
  return `自动攻击终点附近的小兽，每 ${attack.interval / HZ} 秒打出 ${attack.power} 点伤害。`
}

export type Guard = {
  leader: HeroId
  resting: boolean
  shots: number
  damage: number
  last?: Point & { id: number; tick: number; damage: number }
}

const groupRadius = 150
const groupLimit = 4
const damage = { egg: 32, chalk: 20, m14: 28, awm: 40 }
const knockback = 180
const chalkTicks = 4 * HZ
const chalkLimit = 100
const fishTicks = 2 * HZ
export const CHASE_TICKS = 0.4 * HZ
const chaseDamage = 60

export const HERO_SKILLS = {
  egg: {
    name: '金蛋弹退',
    description: `打出 ${damage.egg} 点伤害，沿原路弹退 ${knockback}，精英和首领退 ${knockback / 2}。`,
  },
  chalk: {
    name: '粉笔划重点',
    description: `打出 ${damage.chalk} 点伤害，${chalkTicks / HZ} 秒内塔对它的直接伤害提高 50%，最多额外打出 ${chalkLimit} 点。`,
  },
  fish: {
    name: '摸鱼时间',
    description: `让目标和附近小兽减速 75%，最多 ${groupLimit} 只，持续 ${fishTicks / HZ} 秒。精英和首领减速 50%。`,
  },
  m14: {
    name: 'M14 金蛋群袭',
    description: `向目标和附近小兽发射金蛋，最多 ${groupLimit} 只，每只受到 ${damage.m14} 点伤害。`,
  },
  awm: {
    name: 'AWM 红弹追击',
    description: `首击最多 ${damage.awm} 点，${CHASE_TICKS / HZ} 秒后若原目标仍在场，再追击最多 ${chaseDamage} 点。`,
  },
} as const

export type HeroSkill = keyof typeof HERO_SKILLS
export type HeroState = {
  id?: HeroId
  guard?: Guard
  casts: number
  readyAt: number
  bonusLeft: number
  last?: {
    skill: HeroSkill
    tick: number
    targets: (Point & { id: number })[]
    followed?: true
    impact?: { tick: number; hits: number; damage: number; shield: number }
  }
}

export function createHeroState(leader?: HeroId): HeroState {
  const state: HeroState = { casts: 0, readyAt: 0, bonusLeft: 0 }
  if (leader) state.guard = { leader, resting: false, shots: 0, damage: 0 }
  return state
}

export function isHeroId(value: unknown): value is HeroId {
  return HERO_IDS.some((id) => id === value)
}

export function nextHeroSkill(id: HeroId, casts: number, guard?: Guard): HeroSkill {
  switch (id) {
    case 'guo':
      return 'egg'
    case 'xu':
      return 'chalk'
    case 'wei':
      return 'fish'
    case 'king':
      // 已开始的旧局仍按原来顺序轮流出招。
      return !guard && casts % 2 === 0 ? 'm14' : 'awm'
  }
}

// 双生菇漏掉扣一盏灯，原地分裂的两只幼菇却可能扣两盏。按当前位置判断有没有火力接手。
function canCoverBuds(towers: Combat['towers'], enemy: Enemy, affinities: boolean) {
  let single = false
  for (const tower of towers) {
    if (!inRange(tower, enemy, affinities)) continue
    const rank = TOWERS[tower.kind].ranks[tower.grade - 1]
    if (single || rank.radius || rank.chain || rank.pierce) return true
    single = true
  }
  return false
}

/** 点名优先。自动守灯才避开无人接手的分裂，手动技能和明确点名仍交给玩家。 */
export function heroTarget(
  enemies: readonly Enemy[],
  focus: Target | null,
  origin?: Point,
  towers?: Combat['towers'],
  affinities = false,
) {
  let first: Enemy | undefined
  for (const enemy of enemies) {
    if (enemy.hp <= 0 || (origin && !within(origin, enemy, GUARD_RANGE))) continue
    if (focus?.type === 'enemy' && focus.id === enemy.id) return enemy
    if (towers && enemy.kind === 'spore' && !canCoverBuds(towers, enemy, affinities)) continue
    if (!first || enemy.remaining < first.remaining) first = enemy
  }
  return first
}

// 首次开火前能换人，按全队中对这只小兽伤害最高的一击判断是否让弹。
const lastStretch = 24
function waitForSplash(game: Pick<Combat, 'enemies' | 'shots'>, enemy: Enemy, affinities: boolean) {
  if (game.enemies.length < 2 || !game.shots.length) return false
  const hp = enemy.hp + (enemy.shield ?? 0)
  let finish = 0
  for (const id of HERO_IDS) {
    const power = strikePower(GUARD_ATTACKS[id].power, heroDamage(id), enemy.kind, affinities)
    finish = Math.max(finish, power)
  }
  const urgent = enemy.remaining <= lastStretch
  let atRisk = hp <= finish
  let splash = false
  for (const shot of game.shots) {
    if (shot.target.type !== 'enemy' || shot.target.id !== enemy.id) continue
    const tower = TOWERS[shot.kind]
    const rank = tower.ranks[shot.grade - 1]
    const damage = strikePower(rank.damage, towerProfile(shot.kind).damage, enemy.kind, affinities)
    const radius = rank.radius
    if (radius && !splash) {
      // 快越线时优先救急。只有本步能击杀、且旁边还有另一只要越线时才让炮先打。
      if (urgent && (damage < hp || !within(shot, enemy, tower.speed / HZ))) continue
      splash = game.enemies.some(
        (other) =>
          other !== enemy &&
          other.hp > 0 &&
          (!urgent || other.remaining <= lastStretch) &&
          canHit(shot.kind, other.kind, affinities) &&
          within(other, enemy, radius),
      )
    } else if (!radius && !rank.chain && !rank.pierce && damage < hp && hp <= damage + finish) {
      // 单体弹本身打不死，与普攻合击却可能让在途炮弹失去目标。
      atRisk = true
    }
    if (atRisk && splash) return true
  }
  return false
}

/** 开火前不锁出战人选。守灯普攻只拦截活敌，不消耗大招、金币和萤火，也不替塔清障。 */
export function defend(
  state: HeroState,
  guard: Guard,
  game: Pick<Combat, 'tick' | 'level' | 'enemies' | 'shots' | 'focus' | 'towers'>,
  hit: (enemy: Enemy, damage: number) => void,
) {
  const { leader, last } = guard
  const attack = GUARD_ATTACKS[leader]
  if (guard.resting || (last && game.tick - last.tick < attack.interval)) return
  const path = game.level.paths[0]
  const affinities = game.level.affinities === true
  const enemy = heroTarget(game.enemies, game.focus, path[path.length - 1], game.towers, affinities)
  if (!enemy || waitForSplash(game, enemy, affinities)) return
  const { id, x, y, hp, shield = 0 } = enemy
  hit(enemy, resolveStrike(enemy, attack.power, heroDamage(leader), game.tick, affinities))
  const dealt = hp - enemy.hp + shield - (enemy.shield ?? 0)
  state.id = leader
  guard.shots++
  guard.damage += dealt
  guard.last = { id, x, y, tick: game.tick, damage: dealt }
}

/** 仅成功出手才锁定本局英雄和名单。施放瞬间的坐标供画面使用，后续按编号认目标。 */
export function castHero(
  state: HeroState,
  id: HeroId,
  game: Pick<Combat, 'tick' | 'phase' | 'paused' | 'enemies' | 'focus'>,
): string | undefined {
  if (game.paused) return '请先继续游戏'
  if (game.phase !== 'active') return '小兽来袭时才能使用英雄技能'
  if (!isHeroId(id)) return '没有这位英雄'
  if (state.guard?.resting) return '追踪炫彩时英雄休战'
  if ((state.id && state.id !== id) || (state.guard && state.guard.leader !== id)) return '本局不能更换英雄'
  if (game.tick < state.readyAt) return '英雄技能还在蓄力'
  const target = heroTarget(game.enemies, game.focus)
  if (!target) return '等待小兽出场'

  const skill = nextHeroSkill(id, state.casts, state.guard)
  const targets = [target]
  if (skill === 'fish' || skill === 'm14') {
    const nearby = game.enemies
      .filter((enemy) => enemy !== target && enemy.hp > 0 && within(enemy, target, groupRadius))
      .sort((a, b) => distance(a, target) - distance(b, target) || a.id - b.id)
    targets.push(...nearby.slice(0, groupLimit - 1))
  }
  state.id = id
  state.casts++
  state.readyAt = game.tick + HERO_COOLDOWN
  state.last = { skill, tick: game.tick, targets: targets.map(({ id, x, y }) => ({ id, x, y })) }
}

/** 灼伤结算后、塔开火前执行。英雄不附带塔的状态，扣盾、击杀和分裂交给战斗统一结算。 */
export function stepHero(
  state: HeroState,
  tick: number,
  enemies: readonly Enemy[],
  paths: readonly Path[],
  hit: (enemy: Enemy, damage: number) => void,
  affinities = false,
) {
  const { id: hero, last } = state
  if (!last || !hero) return
  const age = tick - last.tick
  if (state.bonusLeft && age > chalkTicks) state.bonusLeft = 0
  const chase = !state.guard && last.skill === 'awm' && age === 1 + CHASE_TICKS
  if (age !== 1 && !chase) return

  // 只记本招实际扣除的生命和护盾。追击累加首发，已被其他攻击拦下的目标不补算。
  const impact = { tick, hits: 0, damage: last.impact?.damage ?? 0, shield: last.impact?.shield ?? 0 }
  for (const { id } of last.targets) {
    const enemy = enemies.find((item) => item.id === id && item.hp > 0)
    if (!enemy) continue
    const boss = isBoss(enemy.kind)
    if (last.skill === 'fish') {
      const slow = boss ? 0.5 : 0.75
      if (slow >= enemy.slow) {
        impact.hits++
        enemy.slow = slow
        enemy.slowUntil = tick + fishTicks
      }
      continue
    }

    if (last.skill === 'chalk') state.bonusLeft = chalkLimit
    // 同一步的灼伤可能先拦下目标。画面只在红弹实际追击后保留第二发的落点。
    if (chase) last.followed = true
    const power =
      state.guard && last.skill === 'awm' ? AWM_SNIPE.power : chase ? chaseDamage : damage[last.skill]
    const hp = enemy.hp
    const shield = enemy.shield ?? 0
    hit(enemy, resolveStrike(enemy, power, heroDamage(hero), tick, affinities))
    impact.hits++
    impact.damage += hp - enemy.hp
    impact.shield += shield - (enemy.shield ?? 0)
    if (last.skill === 'egg' && enemy.hp > 0) {
      const path = paths[enemy.path]
      enemy.distance = Math.max(0, enemy.distance - (boss ? knockback / 2 : knockback))
      enemy.remaining = path.length - enemy.distance
      path.place(enemy, enemy.distance)
    }
  }
  if (impact.hits) last.impact = impact
}

/** 粉笔只加强塔对标记小兽的直接命中，按原伤害算加成，合并后再扣护甲和对应抗性。 */
export function heroBonus(state: HeroState, enemy: Enemy, tick: number, power: number) {
  if (!state.bonusLeft) return 0
  const { last } = state
  if (last?.skill !== 'chalk' || last.targets[0].id !== enemy.id || tick > last.tick + chalkTicks) return 0
  const bonus = Math.min(state.bonusLeft, Math.floor(power / 2))
  state.bonusLeft -= bonus
  return bonus
}
