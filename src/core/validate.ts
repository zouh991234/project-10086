import { ENEMIES, TOWERS } from './content'
import { HERO_IDS } from './hero'
import { enemyProfile, towerProfile } from './matchups'
import { distance } from './path'
import {
  ENEMY_IDS as enemyIds,
  type Level,
  type Point,
  TOWER_IDS as towerIds,
  type TowerKind,
  type TowerSpec,
  WORLD,
} from './types'

const abilities = new Map([
  ['quill', 'pierce'],
  ['volt', 'chain'],
  ['wax', 'burn'],
  ['prism', 'relay'],
])
const traits = new Map([
  ['snail', 'armor'],
  ['medic', 'heal'],
  ['crab', 'shield'],
])
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function integer(value: unknown, min = 1): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}

/** 到整段道路的距离。只看拐点会漏掉长直道中央的遮挡。 */
function roadDistance(site: Point, path: Point[]) {
  let nearest = Infinity
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const dx = path[i].x - a.x
    const dy = path[i].y - a.y
    const t = ((site.x - a.x) * dx + (site.y - a.y) * dy) / (dx * dx + dy * dy)
    const u = Math.max(0, Math.min(t, 1))
    nearest = Math.min(nearest, distance(site, { x: a.x + u * dx, y: a.y + u * dy }))
  }
  return nearest
}

class Checks {
  errors: string[] = []

  requireObject(value: unknown, key: string): value is Record<string, unknown> {
    if (object(value)) return true
    this.errors.push(`${key} 需要对象`)
    return false
  }

  list(value: unknown, key: string): unknown[] {
    if (Array.isArray(value) && value.length) return value
    this.errors.push(`${key} 需要非空数组`)
    return []
  }

  text(value: unknown, key: string) {
    if (typeof value !== 'string' || !value.trim()) this.errors.push(`${key} 需要非空文本`)
  }

  count(value: unknown, key: string, min = 1) {
    if (!integer(value, min)) this.errors.push(`${key} 需要不小于 ${min} 的安全整数`)
  }

  roster(value: unknown, type: 'towers' | 'enemies') {
    if (!this.requireObject(value, type)) return 0
    let maxHp = 0
    const ids: readonly string[] = type === 'towers' ? towerIds : enemyIds
    for (const id of Object.keys(value)) {
      if (!ids.includes(id)) this.errors.push(`${type}.${id} 类型未登记`)
    }
    for (const id of ids) {
      const spec = value[id]
      const key = `${type}.${id}`
      if (!object(spec)) {
        this.errors.push(`${key} 缺少配置对象`)
        continue
      }
      this.text(spec.name, `${key}.name`)
      if (!positive(spec.speed)) this.errors.push(`${key}.speed 需要正数`)
      if (type === 'enemies') {
        this.text(spec.trait, `${key}.trait`)
        this.count(spec.hp, `${key}.hp`)
        if (integer(spec.hp)) maxHp = Math.max(maxHp, spec.hp)
        this.count(spec.gold, `${key}.gold`, 0)
        this.count(spec.leak, `${key}.leak`)
        const trait = traits.get(id)
        if (trait) this.count(spec[trait], `${key}.${trait}`)
        if (!positive(spec.size)) this.errors.push(`${key}.size 需要正数`)
        continue
      }
      this.text(spec.role, `${key}.role`)
      const ranks = this.list(spec.ranks, `${key}.ranks`)
      if (ranks.length !== 3) this.errors.push(`${key}.ranks 应有三级`)
      ranks.forEach((rank, i) => {
        const at = `${key}.ranks[${i}]`
        if (!this.requireObject(rank, at)) return
        for (const field of ['cost', 'interval']) this.count(rank[field], `${at}.${field}`)
        if (id === 'fan') {
          if (rank.damage !== 0) this.errors.push(`${at}.damage 辅助塔不能直接攻击`)
          if (!positive(rank.boost) || rank.boost > 1)
            this.errors.push(`${at}.boost 需要正的加速比例，上限为 1`)
        } else this.count(rank.damage, `${at}.damage`)
        const ability = abilities.get(id)
        if (ability) this.count(rank[ability], `${at}.${ability}`)
        if (!positive(rank.range)) this.errors.push(`${at}.range 需要正数`)
        if (rank.radius !== 0 && !positive(rank.radius)) this.errors.push(`${at}.radius 需要非负数`)
        if (rank.slow !== 0 && (!positive(rank.slow) || rank.slow >= 1)) {
          this.errors.push(`${at}.slow 减速比例应大于等于 0 且小于 1`)
        }
      })
    }
    return maxHp
  }

  point(value: unknown, key: string): value is Point {
    if (!object(value)) {
      this.errors.push(`${key} 需要坐标对象`)
      return false
    }
    for (const axis of ['x', 'y'] as const) {
      const n = value[axis]
      const max = axis === 'x' ? WORLD.width : WORLD.height
      if (typeof n !== 'number' || !(n >= 0 && n <= max)) {
        this.errors.push(`${key}.${axis} 应在 0 到 ${max} 之间`)
        return false
      }
    }
    return true
  }

  level(
    value: unknown,
    key: string,
    towers: Record<TowerKind, TowerSpec> | undefined,
    maxHp = Math.max(...enemyIds.map((id) => ENEMIES[id].hp)),
  ) {
    if (!this.requireObject(value, key)) return
    const before = this.errors.length
    for (const field of ['name', 'theme', 'objective']) this.text(value[field], `${key}.${field}`)
    for (const field of ['id', 'map']) {
      const id = value[field]
      if (typeof id !== 'string' || !identifier.test(id)) this.errors.push(`${key}.${field} 需要有效标识符`)
    }
    this.count(value.gold, `${key}.gold`, 0)
    this.count(value.hearts, `${key}.hearts`)
    if (value.affinities !== undefined && typeof value.affinities !== 'boolean')
      this.errors.push(`${key}.affinities 需要布尔值`)
    this.count(value.difficulty, `${key}.difficulty`)
    this.count(value.breakTicks, `${key}.breakTicks`, 0)
    if (!positive(value.hpScale)) this.errors.push(`${key}.hpScale 需要正数`)
    else if (!Number.isSafeInteger(Math.round(maxHp * value.hpScale)))
      this.errors.push(`${key}.hpScale 使敌人生命超出安全整数范围`)

    const available = this.list(value.available, `${key}.available`)
    if (available.length > 3) this.errors.push(`${key}.available 战斗面板最多放三种塔`)
    if (available.length === 1 && available[0] === 'fan')
      this.errors.push(`${key}.available 至少配置一种能攻击的塔`)
    available.forEach((id, i) => {
      if (!towerIds.some((kind) => kind === id)) this.errors.push(`${key}.available[${i}] 未知塔种`)
      else if (available.indexOf(id) !== i) this.errors.push(`${key}.available[${i}] 重复解锁 ${id}`)
    })

    const paths = this.list(value.paths, `${key}.paths`)
    let goal: Point | undefined
    paths.forEach((route, p) => {
      const at = `${key}.paths[${p}]`
      const points = this.list(route, at)
      if (points.length === 1) this.errors.push(`${at} 至少要有起点和终点`)
      let last: Point | undefined
      points.forEach((point, i) => {
        if (!this.point(point, `${at}[${i}]`)) return
        if (last && distance(point, last) === 0) this.errors.push(`${at}[${i}] 与上一点重合`)
        if (i === points.length - 1) {
          if (p === 0) goal = point
          else if (goal && (point.x !== goal.x || point.y !== goal.y))
            this.errors.push(`${at} 终点必须与第一条路线的守护目标重合`)
        }
        last = point
      })
    })
    this.list(value.sites, `${key}.sites`).forEach((site, i) => {
      const at = `${key}.sites[${i}]`
      if (!this.point(site, at) || !('crystal' in site)) return
      if (!this.requireObject(site.crystal, `${at}.crystal`)) return
      for (const field of Object.keys(site.crystal)) {
        if (field !== 'hp' && field !== 'gold') this.errors.push(`${at}.crystal.${field} 不是蜜晶配置项`)
      }
      this.count(site.crystal.hp, `${at}.crystal.hp`)
      this.count(site.crystal.gold, `${at}.crystal.gold`, 0)
    })
    const waves = this.list(value.waves, `${key}.waves`)
    if (waves.length > 50) this.errors.push(`${key}.waves 每关最多 50 波`)
    waves.forEach((wave, i) => {
      const at = `${key}.waves[${i}]`
      if (!this.requireObject(wave, at)) return
      this.text(wave.title, `${at}.title`)
      let count = 0
      this.list(wave.groups, `${at}.groups`).forEach((group, j) => {
        const g = `${at}.groups[${j}]`
        if (!this.requireObject(group, g)) return
        if (!enemyIds.some((id) => id === group.kind)) this.errors.push(`${g}.kind 未知敌人`)
        if (!integer(group.path, 0) || group.path >= paths.length) this.errors.push(`${g}.path 路径不存在`)
        this.count(group.at, `${g}.at`, 0)
        this.count(group.count, `${g}.count`)
        this.count(group.gap, `${g}.gap`)
        if (integer(group.count)) count += group.count
        if (
          integer(group.at, 0) &&
          integer(group.gap) &&
          integer(group.count) &&
          !Number.isSafeInteger(group.at + (group.count - 1) * group.gap)
        ) {
          this.errors.push(`${g} 末只敌人的出场步数溢出`)
        }
      })
      if (count > 500) this.errors.push(`${at}.groups 单波敌人总数不能超过 500`)
    })
    if (towers && this.errors.length === before) this.layout(value as unknown as Level, key, towers)
  }

  layout(level: Level, key: string, towers: Record<TowerKind, TowerSpec>) {
    const { sites, paths } = level
    const ranks = level.available.filter((kind) => kind !== 'fan').map((kind) => towers[kind].ranks)
    const maxRange = Math.max(...ranks.flatMap((grades) => grades.map((rank) => rank.range)))
    let initialRange = 0
    for (const grades of ranks) {
      let cost = 0
      for (const rank of grades) {
        cost += rank.cost
        if (cost <= level.gold) initialRange = Math.max(initialRange, rank.range)
      }
    }
    if (initialRange === 0) this.errors.push(`${key}.gold 不够建造任一已解锁的塔`)
    const open = sites.filter((site) => !site.crystal)
    if (!open.length) this.errors.push(`${key}.sites 缺少初始空塔位`)
    for (const [i, site] of sites.entries()) {
      const at = `${key}.sites[${i}]`
      for (let j = 0; j < i; j++) {
        if (distance(sites[j], site) < 110) this.errors.push(`${at} 与 sites[${j}] 间距不足 110`)
      }
      paths.forEach((path, p) => {
        if (roadDistance(site, path) < 60) this.errors.push(`${at} 距 paths[${p}] 中线不足 60`)
      })
    }

    // 能从空塔位打碎的蜜晶也会释放塔位，允许从新位置接力清障。
    const reachable = new Set(open)
    for (const from of reachable) {
      for (const to of sites) {
        if (distance(from, to) <= maxRange) reachable.add(to)
      }
    }
    sites.forEach((site, i) => {
      if (!reachable.has(site)) this.errors.push(`${key}.sites[${i}].crystal 没有可清障的塔位`)
    })
    paths.forEach((path, p) => {
      if (![...reachable].some((site) => roadDistance(site, path) < maxRange)) {
        this.errors.push(`${key}.paths[${p}] 全程不在任何可用塔的射程内`)
      }
    })
    const first = level.waves[0].groups
    if (level.affinities) {
      const airPaths = new Set(
        level.waves.flatMap((wave) =>
          wave.groups.filter(({ kind }) => enemyProfile(kind).layer === 'air').map(({ path }) => path),
        ),
      )
      const antiAir = level.available.filter((kind) => towerProfile(kind).targets === 'both')
      for (const path of airPaths) {
        const covers = antiAir.some((kind) =>
          towers[kind].ranks.some(({ range }) =>
            [...reachable].some((site) => roadDistance(site, paths[path]) < range),
          ),
        )
        if (!covers) this.errors.push(`${key}.paths[${path}] 有飞行敌人，但没有对空塔能覆盖来路`)
      }
    }
    if (
      initialRange > 0 &&
      !first.some(({ path }) => open.some((s) => roadDistance(s, paths[path]) < initialRange))
    ) {
      this.errors.push(`${key}.waves[0] 初始可建造的塔均无法攻击首波敌人`)
    }
  }
}

/** 与图鉴、战斗和旧存档共用同一套种类标识。先拒绝缺项，避免把漏配当成零抗性。 */
export function validateMatchups(value: unknown): string[] {
  const check = new Checks()
  if (!check.requireObject(value, 'matchups')) return check.errors
  const outlets = { enemies: enemyIds, towers: towerIds, heroes: HERO_IDS }
  const validType = (type: unknown) => type === 'physical' || type === 'magic'
  for (const [section, ids] of Object.entries(outlets)) {
    const entries = value[section]
    if (!check.requireObject(entries, section)) continue
    for (const id of Object.keys(entries)) {
      if (!ids.some((key) => id === key)) check.errors.push(`${section}.${id} 类型未登记`)
    }
    for (const id of ids) {
      const spec = entries[id]
      const key = `${section}.${id}`
      if (section === 'heroes') {
        if (!validType(spec)) check.errors.push(`${key} 缺少物理或魔法类型`)
      } else if (check.requireObject(spec, key)) {
        if (section === 'towers') {
          const valid = id === 'fan'
            ? spec.damage === 'support' && spec.targets === 'none'
            : validType(spec.damage) && (spec.targets === 'both' || spec.targets === 'ground')
          if (!valid) check.errors.push(`${key} 伤害与攻击范围类型不匹配`)
        } else {
          if (spec.layer !== 'ground' && spec.layer !== 'air') check.errors.push(`${key}.layer 移动类型无效`)
          for (const type of ['physical', 'magic']) {
            const rate = spec[type]
            if (!integer(rate, 0) || rate > 90) check.errors.push(`${key}.${type} 需要 0–90 的整数百分比`)
          }
          if (spec.hp !== undefined) check.count(spec.hp, `${key}.hp`)
        }
      }
    }
  }
  return check.errors
}

/** 编辑器导入、导出前共用。返回空数组才可按 Level 使用。 */
export function validateLevel(value: unknown): string[] {
  const check = new Checks()
  check.level(value, 'level', TOWERS)
  return check.errors
}

export function validateContent(
  levels: unknown,
  towers: unknown = TOWERS,
  enemies: unknown = ENEMIES,
): string[] {
  const check = new Checks()
  check.roster(towers, 'towers')
  const validTowers = check.errors.length === 0 ? (towers as Record<TowerKind, TowerSpec>) : undefined
  const maxHp = check.roster(enemies, 'enemies')
  const ids = new Set<string>()
  check.list(levels, 'levels').forEach((level, index) => {
    const key = `levels[${index}]`
    check.level(level, key, validTowers, maxHp)
    if (!object(level) || typeof level.id !== 'string') return
    if (ids.has(level.id)) check.errors.push(`${key}.id 重复的解锁关卡 ${level.id}`)
    ids.add(level.id)
  })
  return check.errors
}

/** 关卡在地图上的次序必须与通关解锁、存档及主线重放使用的次序一致。 */
export function validateChapters(chapters: unknown, levels: Level[]): string[] {
  const check = new Checks()
  const ids = new Set<string>()
  let index = 0
  for (const [i, chapter] of check.list(chapters, 'chapters').entries()) {
    const key = `chapters[${i}]`
    if (!check.requireObject(chapter, key)) continue
    check.text(chapter.name, `${key}.name`)
    for (const field of ['id', 'map', 'portrait']) {
      const value = chapter[field]
      if (typeof value !== 'string' || !identifier.test(value)) check.errors.push(`${key}.${field} 标识无效`)
    }
    if (typeof chapter.id === 'string') {
      if (ids.has(chapter.id)) check.errors.push(`${key}.id 重复章节`)
      ids.add(chapter.id)
    }
    const stages = check.list(chapter.stages, `${key}.stages`)
    for (const [j, stage] of stages.entries()) {
      const at = `${key}.stages[${j}]`
      const level = levels[index++]
      if (!check.requireObject(stage, at)) continue
      if (!level || level.id !== stage.id) check.errors.push(`${at}.id 未按关卡解锁顺序登记`)
      for (const view of ['wide', 'tall']) {
        const pair = stage[view]
        if (!Array.isArray(pair) || pair.length !== 2 || pair.some((n) => !positive(n) || n >= 100))
          check.errors.push(`${at}.${view} 需要两个画面内的百分比坐标`)
      }
      if (stage.after !== undefined) check.text(stage.after, `${at}.after`)
      if (stage.teaser !== undefined) check.text(stage.teaser, `${at}.teaser`)
      const last = j === stages.length - 1
      if (last ? stage.rank !== 'boss' : stage.rank !== 'normal' && stage.rank !== 'elite')
        check.errors.push(`${at}.rank 只有最后一关标记为章末首领`)
      if (!level) continue
      const moths = level.waves.flatMap((wave) => wave.groups.filter((g) => g.kind === 'moth'))
      if (last) {
        const boss = level.waves.at(-1)?.groups.find((group) => group.kind === 'moth')
        if (boss?.count !== 1 || moths.length !== 1 || ENEMIES.moth.leak < level.hearts)
          check.errors.push(`${at} 应在末波安排一只必须拦截的月冠蛾王`)
      } else if (moths.length) check.errors.push(`${at} 章末之前不应出现月冠蛾王`)
      if (stage.rank === 'elite' && !level.waves.some((w) => w.groups.some((g) => g.kind === 'crown')))
        check.errors.push(`${at} 精英关缺少暮冠兽`)
    }
  }
  if (index !== levels.length) check.errors.push('章节没有完整覆盖主线关卡')
  return check.errors
}
