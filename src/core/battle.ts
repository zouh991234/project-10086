import { enemySkills, fanBoost, lightTargets } from './abilities'
import {
  advanceShot,
  chainTargets,
  coveredByTower,
  pierceTargets,
  resolveStrike,
  selectTarget,
  targetOf,
  type Unit,
} from './combat'
import { ENEMIES, levelForRules, TOWERS } from './content'
import { castHero, createHeroState, defend, heroBonus, type HeroId, type HeroState, stepHero } from './hero'
import { canHit, enemyHealth, towerProfile } from './matchups'
import { Path, within } from './path'
import {
  type ActionResult,
  type BattleEvent,
  type BattleRules,
  type BattleStats,
  type Combat,
  type Command,
  type Crystal,
  type Enemy,
  type EnemyKind,
  type Grade,
  type Group,
  HZ,
  type Level,
  type Phase,
  type RecordEntry,
  type Shot,
  type Target,
  type Tower,
} from './types'

const SLOW_TICKS = 1.5 * HZ
const RAGE_SPEED = 1.5
type Spawn = Pick<Group, 'at' | 'kind' | 'path'>

export class Battle implements Combat {
  readonly level: Level
  readonly hero: HeroState
  tick = 0
  phase: Phase = 'ready'
  paused = false
  wave = 0
  lastRush = 0
  breach?: Combat['breach']
  breakLeft = 0
  gold: number
  hearts: number
  sparks = 0
  stars = 0
  focus: Target | null = null
  // 旧断点和纯塔凭证只能含当时已进入塔射程的集火指令。
  preselected = false
  towers: Tower[] = []
  enemies: Enemy[] = []
  crystals: Crystal[] = []
  shots: Shot[] = []
  record: RecordEntry[] = []
  stats: BattleStats = {
    kills: 0,
    leaks: 0,
    cleared: 0,
    earned: 0,
    lights: 0,
    shots: 0,
    damage: 0,
    hits: 0,
    firstLeakWave: 0,
    firstClearWave: 0,
    clearWave: 0,
    lastLeak: null,
  }

  private readonly paths: Path[]
  private events: BattleEvent[] = []
  private schedule: Spawn[] = []
  private nextSpawn = 0
  private nextId = 1
  private waveStart = 0
  private rushAt = 0
  private random: number

  constructor(
    source: Level,
    readonly seed = 10086,
    readonly rules: BattleRules = 'current',
    leader?: HeroId,
  ) {
    const level = levelForRules(source, rules)
    this.level = level
    this.hero = createHeroState(leader)
    this.paths = level.paths.map((points) => new Path(points))
    this.gold = level.gold
    this.hearts = level.hearts
    this.random = seed
    level.sites.forEach(({ x, y, crystal }, site) => {
      if (crystal) this.crystals.push({ site, x, y, ...crystal, maxHp: crystal.hp, hitAt: -HZ })
    })
  }

  private get affinities() {
    return this.level.affinities === true
  }

  drain(): BattleEvent[] {
    const list = this.events
    this.events = []
    return list
  }

  links(site: number): number[] {
    return lightTargets(this.towers, site, this.tick).map(({ tower }) => tower.site)
  }

  refund(site: number): number {
    const tower = this.towers.find((item) => item.site === site)
    if (!tower) return 0
    return this.phase === 'ready' ? tower.spent : Math.floor(tower.spent * 0.75)
  }

  command(input: Command): ActionResult {
    const reason = this.apply(input)
    if (reason) return { ok: false, reason }
    const command =
      input.op === 'focus' && input.target ? { ...input, target: { ...input.target } } : { ...input }
    this.record.push({ tick: this.tick, command })
    return { ok: true }
  }

  private apply(input: Command): string | undefined {
    if (this.phase === 'won' || this.phase === 'lost') return '本局已结束'
    if (input.op === 'resume') {
      if (!this.paused) return '当前没有暂停'
      this.paused = false
      return
    }
    // 在暂停页切换追踪也要写入回放。只改变下一步是否普攻，不结算任何伤害。
    if (input.op === 'guard') {
      const { guard } = this.hero
      if (!guard || guard.resting === input.resting) return '守灯状态未改变'
      guard.resting = input.resting
      return
    }
    if (this.paused) return '请先继续游戏'
    switch (input.op) {
      case 'hero':
        return castHero(this.hero, input.hero, this)
      case 'pause':
        this.paused = true
        return
      case 'launch':
        if (this.phase === 'active') return '本波还未结束'
        this.launch()
        return
      case 'rush':
        if (!this.canRush) return '当前不能提前迎战'
        // 只替换已经出齐的编队。沿用场上小兽、目标、弹道、剩余加速和技能冷却。
        this.launch()
        this.lastRush = this.wave
        return
      case 'focus': {
        const target = input.target
        if (!target) {
          this.focus = null
          return
        }
        const unit = this.resolve(target)
        if (!unit) return '目标已消失'
        if (unit === this.resolve(this.focus)) {
          this.focus = null
          return
        }
        if (!coveredByTower(this, unit)) {
          // 移动中的目标可以预先指定。每座塔仍独立判断能否射到它，固定蜜晶则提示补塔。
          if (target.type === 'crystal') return '没有塔能打到这里'
          this.preselected = true
        }
        this.focus = { ...target }
        return
      }
      case 'build': {
        const { site, kind } = input
        const spot = this.level.sites[site]
        if (!spot) return '这里没有塔位'
        if (!this.level.available.includes(kind)) return '本关不能建造这种塔'
        if (this.crystals.some((crystal) => crystal.site === site)) return '先打碎这里的蜜晶'
        if (this.towers.some((tower) => tower.site === site)) return '这里已有防御塔'
        const spent = TOWERS[kind].ranks[0].cost
        if (this.gold < spent) return '金币不足'
        const { x, y } = spot
        this.gold -= spent
        this.towers.push({
          site,
          x,
          y,
          kind,
          grade: 1,
          spent,
          cooldown: 0,
          litUntil: 0,
          lastShot: -HZ,
          aim: null,
          born: this.tick,
        })
        this.events.push({ type: 'build', x, y, site, tower: kind, amount: spent })
        return
      }
      case 'upgrade':
      case 'sell':
      case 'light': {
        const site = input.site
        const tower = this.towers.find((item) => item.site === site)
        if (!tower) return '这里没有防御塔'
        const { x, y, kind } = tower
        if (input.op === 'upgrade') {
          const next = TOWERS[kind].ranks[tower.grade]
          if (!next) return '已升到最高级'
          if (this.gold < next.cost) return '金币不足'
          this.gold -= next.cost
          tower.spent += next.cost
          tower.grade = (tower.grade + 1) as Grade
          this.events.push({ type: 'upgrade', x, y, site, tower: kind, amount: next.cost })
        } else if (input.op === 'sell') {
          const amount = this.refund(site)
          this.gold += amount
          this.towers.splice(this.towers.indexOf(tower), 1)
          if (this.focus?.type === 'crystal') {
            const crystal = this.resolve(this.focus)
            if (!crystal || !coveredByTower(this, crystal)) this.focus = null
          }
          this.events.push({ type: 'sell', x, y, site, tower: kind, amount })
        } else {
          if (kind === 'fan') return '风车苔常驻加速，请点亮攻击塔'
          if (!this.sparks) return '打碎蜜晶可获得萤火'
          const targets = lightTargets(this.towers, site, this.tick)
          if (targets.every(({ tower, until }) => tower.litUntil >= until)) return '这些塔已经点亮了'
          this.sparks--
          this.stats.lights++
          this.events.push({ type: 'light', x, y, site, tower: kind, amount: targets.length })
          for (const { tower: ally, until, from } of targets) {
            ally.litUntil = Math.max(ally.litUntil, until)
            if (from) {
              this.events.push({
                type: 'relay',
                from: { x: from.x, y: from.y },
                x: ally.x,
                y: ally.y,
                site: ally.site,
                tower: from.kind,
                amount: until - this.tick,
              })
            }
          }
        }
      }
    }
  }

  /** 本波开波指令或倒计时归零的步号，第一只敌人最早在下一步出现。 */
  get launchedAt() {
    return this.waveStart - 1
  }

  /** 本波允许合波。还须等最后一批入场一秒，且届时仍有小兽在场。 */
  get allowsRush() {
    return (
      this.phase === 'active' &&
      this.lastRush !== this.wave &&
      this.wave < this.level.waves.length &&
      !this.crystals.length &&
      this.stats.cleared > 0
    )
  }

  get canRush() {
    return this.phase === 'active' && this.rushAt > 0 && this.tick >= this.rushAt
  }

  private launch() {
    const wave = this.level.waves[this.wave]
    this.wave++
    this.phase = 'active'
    this.breakLeft = 0
    this.waveStart = this.tick + 1
    this.rushAt = 0
    this.nextSpawn = 0
    this.schedule = []
    for (const { at, count, gap, kind, path } of wave.groups) {
      for (let i = 0; i < count; i++) {
        this.schedule.push({ at: at + i * gap, kind, path })
      }
    }
    this.schedule.sort((a, b) => a.at - b.at)
    // 每组首步和同刻编队不动，其他个体最多晚一步，保持原有的出场顺序。
    const starts = new Set(wave.groups.map((group) => group.at))
    for (let i = 1; i < this.schedule.length; i++) {
      const spawn = this.schedule[i]
      if (
        starts.has(spawn.at) ||
        spawn.at === this.schedule[i - 1].at ||
        spawn.at === this.schedule[i + 1]?.at
      )
        continue
      this.random = (Math.imul(1664525, this.random) + 1013904223) >>> 0
      spawn.at += this.random >>> 31
    }
    const { x, y } = this.level.paths[0][0]
    this.events.push({ type: 'wave', x, y, amount: this.wave })
  }

  private spawnEnemies() {
    const elapsed = this.tick - this.waveStart
    while (this.nextSpawn < this.schedule.length && this.schedule[this.nextSpawn].at <= elapsed) {
      const { path, kind } = this.schedule[this.nextSpawn++]
      this.spawn(kind, path, 0)
    }
  }

  private spawn(kind: EnemyKind, path: number, travelled: number) {
    const { x, y } = this.paths[path].at(travelled)
    const { shield } = ENEMIES[kind]
    const hp = enemyHealth(this.level, kind)
    this.enemies.push({
      id: this.nextId++,
      kind,
      x,
      y,
      path,
      distance: travelled,
      remaining: this.paths[path].length - travelled,
      hp,
      maxHp: hp,
      slow: 0,
      slowUntil: 0,
      enraged: false,
      shield,
      hitAt: -HZ,
      born: this.tick,
    })
    if (kind === 'crown' || kind === 'moth') this.events.push({ type: 'boss', x, y, enemy: kind })
  }

  private spawnBuds(parent: Enemy, count: number) {
    const { x, y, kind, path, distance } = parent
    this.events.push({ type: 'split', x, y, enemy: kind, amount: count })
    for (let i = 0; i < count; i++) this.spawn('bud', path, distance)
  }

  private resolve(target: Target | null): Unit | undefined {
    if (!target) return
    return target.type === 'enemy'
      ? this.enemies.find((enemy) => enemy.id === target.id && enemy.hp > 0)
      : this.crystals.find((crystal) => crystal.site === target.site)
  }

  private fire() {
    const focus = this.resolve(this.focus)
    const fans = this.towers.filter((tower) => tower.kind === 'fan')
    for (const tower of this.towers) {
      if (tower.kind === 'fan') continue
      if (tower.cooldown > 0) {
        const speed = (this.tick <= tower.litUntil ? 2 : 1) * (1 + fanBoost(tower, fans))
        // 风车的加速精确到百分之一，防止浮点余量让整步到期的攻击延后一帧。
        tower.cooldown = Math.round((tower.cooldown - speed) * 100) / 100
      }
      if (tower.cooldown > 0) continue
      const target = selectTarget(tower, this.enemies, focus, this.affinities)
      if (!target) {
        tower.cooldown = 0
        tower.aim = null
        continue
      }
      const { x, y, kind, site, grade } = tower
      // 双倍推进时，奇数间隔可能多走一步，余量计入下一发。空闲时不攒射速。
      tower.cooldown += TOWERS[kind].ranks[grade - 1].interval
      tower.lastShot = this.tick
      tower.aim = { x: target.x, y: target.y }
      this.shots.push({
        x,
        y,
        from: { x, y },
        kind,
        site,
        grade,
        target: targetOf(target),
        born: this.tick,
      })
      this.stats.shots++
      this.events.push({ type: 'fire', x, y, site, tower: kind })
    }
  }

  private impacts() {
    const affinities = this.affinities
    let flying = 0
    for (const shot of this.shots) {
      const target = this.resolve(shot.target)
      if (!target || ('id' in target && !canHit(shot.kind, target.kind, affinities))) continue
      if (!advanceShot(shot, target)) {
        this.shots[flying++] = shot
        continue
      }
      // 用出膛时的塔种和等级结算，升级、售出或原位补塔都不影响余弹。
      const rank = TOWERS[shot.kind].ranks[shot.grade - 1]
      const { x, y } = target
      const radius = 'id' in target ? rank.radius : 0
      const impact: BattleEvent = { type: 'impact', x, y, radius, site: shot.site, tower: shot.kind }
      if (affinities && 'id' in target) impact.enemyId = target.id
      this.events.push(impact)
      if ('id' in target && (rank.pierce || rank.chain)) {
        // 先排除不能命中的小兽，避免占用穿透名额或改变下一跳的起点。
        const candidates =
          affinities && towerProfile(shot.kind).targets !== 'both'
            ? this.enemies.filter((enemy) => canHit(shot.kind, enemy.kind))
            : this.enemies
        const hits = rank.pierce
          ? pierceTargets(shot.from, target, candidates, rank.pierce, rank.range)
          : chainTargets(target, candidates, rank.chain ?? 1, rank.range)
        let from = shot.from
        for (const [index, enemy] of hits.entries()) {
          const { x, y } = enemy
          const power = rank.chain ? Math.round(rank.damage * 0.75 ** index) : rank.damage
          const arc: BattleEvent = {
            type: 'arc',
            x,
            y,
            from,
            site: shot.site,
            tower: shot.kind,
            amount: power,
          }
          if (affinities) {
            arc.enemyId = enemy.id
            if (index === 0) arc.grade = shot.grade
          }
          this.events.push(arc)
          this.hit(enemy, power, shot)
          from = { x, y }
        }
        continue
      }
      // 锁定爆炸瞬间的敌群，这一发打出的幼菇不能再承受同一次爆炸。
      const count = this.enemies.length
      this.hit(target, rank.damage, shot)
      if (radius <= 0) continue
      for (let i = 0; i < count; i++) {
        const enemy = this.enemies[i]
        if (
          enemy !== target &&
          enemy.hp > 0 &&
          within(enemy, target, radius) &&
          canHit(shot.kind, enemy.kind, affinities)
        ) {
          this.hit(enemy, rank.damage, shot)
        }
      }
    }
    if (flying < this.shots.length) this.shots.length = flying
  }

  private hit(unit: Unit, power: number, shot?: Shot) {
    const { x, y } = unit
    if ('id' in unit) {
      // 粉笔先放大塔的直接命中，再扣护甲和对应抗性。英雄与灼伤传入的是折算后的伤害。
      if (shot) {
        if (this.hero.bonusLeft) power += heroBonus(this.hero, unit, this.tick, power)
        power = resolveStrike(unit, power, towerProfile(shot.kind).damage, this.tick, this.affinities)
      }
      if (unit.shield) {
        const blocked = Math.min(unit.shield, power)
        unit.shield -= blocked
        power -= blocked
        this.events.push({ type: 'shield', x, y, enemy: unit.kind, amount: blocked })
      }
    }
    const damage = Math.min(unit.hp, power)
    unit.hp -= damage
    unit.hitAt = this.tick
    this.stats.hits++
    this.stats.damage += damage
    if (unit.hp === 0) {
      const amount = 'id' in unit ? ENEMIES[unit.kind].gold : unit.gold
      this.gold += amount
      this.stats.earned += amount
      if ('id' in unit) {
        this.stats.kills++
        this.events.push({ type: 'kill', x, y, enemy: unit.kind, amount })
        if (unit.kind === 'spore') this.spawnBuds(unit, 2)
      } else {
        this.sparks++
        this.stats.cleared++
        this.stats.firstClearWave ||= this.wave
        this.crystals.splice(this.crystals.indexOf(unit), 1)
        if (!this.crystals.length) this.stats.clearWave = this.wave
        this.events.push({ type: 'clear', x, y, site: unit.site, amount })
      }
      return
    }
    if (!('id' in unit)) return
    const rank = shot && TOWERS[shot.kind].ranks[shot.grade - 1]
    if (rank?.slow && rank.slow >= unit.slow) {
      unit.slow = rank.slow
      unit.slowUntil = this.tick + SLOW_TICKS
    }
    if (rank?.burn) {
      unit.burn = Math.max(unit.burn ?? 0, rank.burn)
      unit.burnNext ??= this.tick + HZ
      unit.burnUntil = this.tick + 3 * HZ
    }
    if ((unit.kind === 'crown' || unit.kind === 'moth') && !unit.enraged && unit.hp * 2 <= unit.maxHp) {
      unit.enraged = true
      this.events.push({ type: 'rage', x, y, enemy: unit.kind })
      if (unit.kind === 'moth') this.spawnBuds(unit, 4)
    }
  }

  private updateStatuses() {
    for (const enemy of this.enemies) {
      if (enemy.slowUntil <= this.tick) enemy.slow = 0
      if (!enemy.burn) continue
      if (enemy.burnNext === this.tick) {
        const { x, y, kind, burn } = enemy
        const power = resolveStrike(enemy, burn, 'magic', this.tick, this.affinities, true)
        this.events.push({ type: 'burn', x, y, tower: 'wax', enemy: kind, amount: power })
        this.hit(enemy, power)
        enemy.burnNext += HZ
      }
      if (enemy.burnUntil === this.tick) {
        enemy.burn = undefined
        enemy.burnNext = undefined
        enemy.burnUntil = undefined
      }
    }
  }

  private moveEnemies() {
    // 按出场顺序保留存活者。先发者的选敌优先级和同一步越线顺序都不能改变。
    let survivors = 0
    for (const enemy of this.enemies) {
      if (enemy.hp <= 0) continue
      if (!this.hearts) {
        this.enemies[survivors++] = enemy
        continue
      }
      const spec = ENEMIES[enemy.kind]
      const path = this.paths[enemy.path]
      const rage = enemy.kind === 'crown' && enemy.enraged
      const dash = (enemy.dashUntil ?? 0) > this.tick
      const speed = spec.speed * (rage ? RAGE_SPEED : dash ? 2.5 : 1) * (1 - enemy.slow)
      enemy.distance += speed / HZ
      enemy.remaining = path.length - enemy.distance
      path.place(enemy, enemy.distance)
      // 飞耳狐走满一秒时，逐步累加的路程可能比终点小约 1e-13 个像素。
      if (enemy.remaining > 1e-9) {
        this.enemies[survivors++] = enemy
        continue
      }
      // 旧规则只用于确认上一版漏王后留下的断点当时仍有效。游玩和炫彩验证始终使用现行配置。
      const damage = this.rules === '0.4.0' && enemy.kind === 'moth' ? 6 : spec.leak
      const amount = Math.min(this.hearts, damage)
      this.hearts -= amount
      this.stats.leaks++
      this.stats.firstLeakWave ||= this.wave
      this.stats.lastLeak = enemy.kind
      if (this.affinities && this.hearts === 0) {
        this.breach = {
          path: enemy.path,
          hp: enemy.hp,
          focused: this.focus?.type === 'enemy' && this.focus.id === enemy.id,
        }
      }
      this.events.push({ type: 'leak', x: enemy.x, y: enemy.y, enemy: enemy.kind, amount })
    }
    if (survivors === this.enemies.length) return false
    this.enemies.length = survivors
    return true
  }

  private finish(result: 'won' | 'lost') {
    this.phase = result
    this.shots = []
    this.focus = null
    if (result === 'won') {
      this.stars = 1 + Number(this.hearts === this.level.hearts) + Number(this.crystals.length === 0)
    }
    const path = this.paths[0]
    this.events.push({ type: result, ...path.at(path.length), amount: this.stars })
  }

  step() {
    if (this.paused || (this.phase !== 'active' && this.phase !== 'break')) return
    this.tick++
    if (this.phase === 'active') this.spawnEnemies()
    this.updateStatuses()
    if (this.hero.last)
      stepHero(
        this.hero,
        this.tick,
        this.enemies,
        this.paths,
        (enemy, power) => this.hit(enemy, power),
        this.affinities,
      )
    if (this.hero.guard && this.enemies.length)
      defend(this.hero, this.hero.guard, this, (enemy, power) => this.hit(enemy, power))
    // 先命中再移动。即使最后一只正好抵达终点，已被拦下就不扣灯火。
    this.fire()
    const crystals = this.crystals.length
    this.impacts()
    enemySkills(this.enemies, this.tick, this.events)
    const removed = this.moveEnemies()
    // 只有击杀、越线或破晶才可能使仍在飞行的弹道失去目标。
    if (removed || this.crystals.length !== crystals) {
      if (this.focus && !this.resolve(this.focus)) this.focus = null
      this.shots = this.shots.filter((shot) => this.resolve(shot.target))
    }

    if (this.hearts === 0) {
      this.finish('lost')
    } else if (this.phase === 'break') {
      if (--this.breakLeft === 0) this.launch()
    } else if (this.nextSpawn === this.schedule.length && !this.enemies.length) {
      if (this.wave === this.level.waves.length) {
        this.finish('won')
      } else if (this.level.breakTicks === 0) {
        this.launch()
      } else {
        this.phase = 'break'
        this.breakLeft = this.level.breakTicks
      }
    } else if (!this.rushAt && this.nextSpawn === this.schedule.length && this.allowsRush) {
      // 等玩家看清最后一批来敌。合波后先守完这一组，不能连续叠第三波。
      this.rushAt = this.tick + HZ
    }
  }
}
