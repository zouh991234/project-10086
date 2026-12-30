import { ENEMIES } from './content'
import { distance, type Path, within } from './path'
import { type Combat, type Enemy, HZ, isBoss, type Point, type Target } from './types'

export const HERO_IDS = ['guo', 'xu', 'wei', 'king'] as const
export type HeroId = (typeof HERO_IDS)[number]
export type HeroCommand = { op: 'hero'; hero: HeroId }
export const HERO_COOLDOWN = 24 * HZ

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
    description: `打出 ${damage.awm} 点伤害，${CHASE_TICKS / HZ} 秒后再追击同一只小兽，打出 ${chaseDamage} 点伤害。`,
  },
} as const

export type HeroSkill = keyof typeof HERO_SKILLS
export type HeroState = {
  id?: HeroId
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

export function createHeroState(): HeroState {
  return { casts: 0, readyAt: 0, bonusLeft: 0 }
}

export function isHeroId(value: unknown): value is HeroId {
  return HERO_IDS.some((id) => id === value)
}

export function nextHeroSkill(id: HeroId, casts: number): HeroSkill {
  switch (id) {
    case 'guo':
      return 'egg'
    case 'xu':
      return 'chalk'
    case 'wei':
      return 'fish'
    case 'king':
      return casts % 2 === 0 ? 'm14' : 'awm'
  }
}

/** 点名蜜晶不打断清障，英雄另找最接近星灯的小兽。等距优先先出场者。 */
export function heroTarget(enemies: readonly Enemy[], focus: Target | null) {
  let first: Enemy | undefined
  for (const enemy of enemies) {
    if (enemy.hp <= 0) continue
    if (focus?.type === 'enemy' && focus.id === enemy.id) return enemy
    if (!first || enemy.remaining < first.remaining) first = enemy
  }
  return first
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
  if (state.id && state.id !== id) return '本局不能更换英雄'
  if (game.tick < state.readyAt) return '英雄技能还在蓄力'
  const target = heroTarget(game.enemies, game.focus)
  if (!target) return '等待小兽出场'

  const skill = nextHeroSkill(id, state.casts)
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
) {
  const { last } = state
  if (!last) return
  const age = tick - last.tick
  if (state.bonusLeft && age > chalkTicks) state.bonusLeft = 0
  const chase = last.skill === 'awm' && age === 1 + CHASE_TICKS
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
    const power = chase ? chaseDamage : damage[last.skill]
    const hp = enemy.hp
    const shield = enemy.shield ?? 0
    hit(enemy, Math.max(1, power - (ENEMIES[enemy.kind].armor ?? 0)))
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

/** 粉笔只加强塔对标记小兽的直接命中，按每一击原始伤害计算，随后一起扣护甲。 */
export function heroBonus(state: HeroState, enemy: Enemy, tick: number, power: number) {
  if (!state.bonusLeft) return 0
  const { last } = state
  if (last?.skill !== 'chalk' || last.targets[0].id !== enemy.id || tick > last.tick + chalkTicks) return 0
  const bonus = Math.min(state.bonusLeft, Math.floor(power / 2))
  state.bonusLeft -= bonus
  return bonus
}
