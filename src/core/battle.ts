import { advanceShot, inRange, selectTarget, targetOf, type Unit } from './combat'
import { ENEMIES, TOWERS } from './content'
import { distance, Path } from './path'
import {
  type ActionResult,
  type BattleEvent,
  type BattleStats,
  type Combat,
  type Command,
  type Crystal,
  type Enemy,
  type Grade,
  type Group,
  HZ,
  type Level,
  LIGHT,
  type Phase,
  type Rank,
  type RecordEntry,
  type Shot,
  type Target,
  type Tower,
} from './types'

const SLOW_TICKS = 1.5 * HZ
const RAGE_SPEED = 1.5
type Spawn = Pick<Group, 'at' | 'kind' | 'path'>

export class Battle implements Combat {
  tick = 0
  phase: Phase = 'ready'
  paused = false
  wave = 0
  breakLeft = 0
  gold: number
  hearts: number
  sparks = 0
  stars = 0
  focus: Target | null = null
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
    clearWave: 0,
    lastLeak: null,
  }

  private readonly paths: Path[]
  private events: BattleEvent[] = []
  private schedule: Spawn[] = []
  private nextSpawn = 0
  private nextId = 1
  private waveStart = 0
  private random: number

  constructor(
    readonly level: Level,
    readonly seed = 10086,
  ) {
    this.paths = level.paths.map((points) => new Path(points))
    this.gold = level.gold
    this.hearts = level.hearts
    this.random = seed
    level.sites.forEach(({ x, y, crystal }, site) => {
      if (crystal) this.crystals.push({ site, x, y, ...crystal, maxHp: crystal.hp, hitAt: -HZ })
    })
  }

  drain(): BattleEvent[] {
    const list = this.events
    this.events = []
    return list
  }

  links(site: number): number[] {
    const origin = this.towers.find((tower) => tower.site === site)
    if (!origin) return []
    const nearby = this.towers
      .filter((tower) => tower !== origin && distance(tower, origin) <= LIGHT.reach)
      .sort((a, b) => distance(a, origin) - distance(b, origin) || a.site - b.site)
      .slice(0, LIGHT.limit - 1)
    return [site, ...nearby.map((tower) => tower.site)]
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
    if (this.paused) return '请先继续游戏'
    switch (input.op) {
      case 'pause':
        this.paused = true
        return
      case 'launch':
        if (this.phase === 'active') return '本波还未结束'
        this.launch()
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
        if (!this.towers.some((tower) => inRange(tower, unit))) return '没有塔能打到这里'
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
          this.events.push({ type: 'sell', x, y, site, tower: kind, amount })
        } else {
          if (!this.sparks) return '打碎蜜晶可获得萤火'
          const sites = this.links(site)
          const targets = this.towers.filter((ally) => sites.includes(ally.site))
          const until = this.tick + LIGHT.ticks
          if (targets.every((ally) => ally.litUntil >= until)) return '这些塔已经点亮了'
          this.sparks--
          this.stats.lights++
          for (const ally of targets) ally.litUntil = until
          this.events.push({ type: 'light', x, y, site, tower: kind, amount: sites.length })
        }
      }
    }
  }

  private launch() {
    const wave = this.level.waves[this.wave]
    this.wave++
    this.phase = 'active'
    this.breakLeft = 0
    this.waveStart = this.tick + 1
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
      const { x, y } = this.level.paths[path][0]
      const hp = Math.max(1, Math.round(ENEMIES[kind].hp * this.level.hpScale))
      this.enemies.push({
        id: this.nextId++,
        kind,
        x,
        y,
        path,
        distance: 0,
        remaining: this.paths[path].length,
        hp,
        maxHp: hp,
        slow: 0,
        slowUntil: 0,
        enraged: false,
        hitAt: -HZ,
        born: this.tick,
      })
      if (kind === 'crown') this.events.push({ type: 'boss', x, y, enemy: kind })
    }
  }

  private resolve(target: Target | null): Unit | undefined {
    if (!target) return
    return target.type === 'enemy'
      ? this.enemies.find((enemy) => enemy.id === target.id && enemy.hp > 0)
      : this.crystals.find((crystal) => crystal.site === target.site)
  }

  private fire() {
    const focus = this.resolve(this.focus)
    for (const tower of this.towers) {
      if (tower.cooldown > 0) tower.cooldown -= this.tick <= tower.litUntil ? 2 : 1
      if (tower.cooldown > 0) continue
      const target = selectTarget(tower, this.enemies, focus)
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
    const flying: Shot[] = []
    for (const shot of this.shots) {
      const target = this.resolve(shot.target)
      if (!target) continue
      if (!advanceShot(shot, target)) {
        flying.push(shot)
        continue
      }
      // 用出膛时的塔种和等级结算，升级、售出或原位补塔都不影响余弹。
      const rank = TOWERS[shot.kind].ranks[shot.grade - 1]
      const { x, y } = target
      const radius = 'id' in target ? rank.radius : 0
      this.events.push({ type: 'impact', x, y, radius, site: shot.site, tower: shot.kind })
      this.hit(target, rank)
      if (radius > 0) {
        for (const enemy of this.enemies) {
          if (enemy !== target && enemy.hp > 0 && distance(enemy, target) <= radius) this.hit(enemy, rank)
        }
      }
    }
    this.shots = flying
  }

  private hit(unit: Unit, rank: Rank) {
    const damage = Math.min(unit.hp, rank.damage)
    unit.hp -= damage
    unit.hitAt = this.tick
    this.stats.hits++
    this.stats.damage += damage
    const { x, y } = unit
    if (unit.hp === 0) {
      const amount = 'id' in unit ? ENEMIES[unit.kind].gold : unit.gold
      this.gold += amount
      this.stats.earned += amount
      if ('id' in unit) {
        this.stats.kills++
        this.events.push({ type: 'kill', x, y, enemy: unit.kind, amount })
      } else {
        this.sparks++
        this.stats.cleared++
        this.crystals.splice(this.crystals.indexOf(unit), 1)
        if (!this.crystals.length) this.stats.clearWave = this.wave
        this.events.push({ type: 'clear', x, y, site: unit.site, amount })
      }
      return
    }
    if (!('id' in unit)) return
    if (rank.slow > 0 && rank.slow >= unit.slow) {
      unit.slow = rank.slow
      unit.slowUntil = this.tick + SLOW_TICKS
    }
    if (unit.kind === 'crown' && !unit.enraged && unit.hp * 2 <= unit.maxHp) {
      unit.enraged = true
      this.events.push({ type: 'rage', x, y, enemy: unit.kind })
    }
  }

  private moveEnemies() {
    const survivors: Enemy[] = []
    for (const enemy of this.enemies) {
      if (enemy.hp <= 0) continue
      if (!this.hearts) {
        survivors.push(enemy)
        continue
      }
      const spec = ENEMIES[enemy.kind]
      const path = this.paths[enemy.path]
      const speed = spec.speed * (enemy.enraged ? RAGE_SPEED : 1) * (1 - enemy.slow)
      enemy.distance += speed / HZ
      enemy.remaining = path.length - enemy.distance
      const { x, y } = path.at(enemy.distance)
      enemy.x = x
      enemy.y = y
      // 飞耳狐走满一秒时，逐步累加的路程可能比终点小约 1e-13 个像素。
      if (enemy.remaining > 1e-9) {
        survivors.push(enemy)
        continue
      }
      const amount = Math.min(this.hearts, spec.leak)
      this.hearts -= amount
      this.stats.leaks++
      this.stats.firstLeakWave ||= this.wave
      this.stats.lastLeak = enemy.kind
      this.events.push({ type: 'leak', x, y, enemy: enemy.kind, amount })
    }
    this.enemies = survivors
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
    for (const enemy of this.enemies) {
      if (enemy.slowUntil <= this.tick) enemy.slow = 0
    }
    // 先命中再移动。即使最后一只正好抵达终点，已被拦下就不扣灯火。
    this.fire()
    this.impacts()
    this.moveEnemies()
    if (this.focus && !this.resolve(this.focus)) this.focus = null
    this.shots = this.shots.filter((shot) => this.resolve(shot.target))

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
    }
  }
}
