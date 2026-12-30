import type { HeroId, HeroSkill } from '../core/hero'
import { enemyProfile } from '../core/matchups'
import type { BattleEvent, Combat, EffectKind } from '../core/types'
import { createProfile, type Settings } from '../storage/profile'
import { playGuard, playKing, playSkill } from './hero'
import { playPulse, pulseDuration, type Track } from './score'
import { Channel, hz, tone } from './synth'

type Scene = Track | 'silent'
type Cue = 'tap' | 'error' | 'focus' | 'gold' | 'pause' | 'prize' | 'wear' | 'king-poster' | 'king-crown'

// 留出原有乐句的时间。这里只约束来袭与抗性提示，不改变原事件的防重间隔。
const foreground: Partial<Record<EffectKind, number>> = {
  wave: 0.516,
  boss: 1.04,
  rage: 0.615,
  leak: 0.44,
  clear: 0.591,
  light: 0.69,
  relay: 0.56,
  shield: 0.26,
}

type WaveHints = { wave: number; airAt: number; hits: number; physical?: true; magic?: true }

function phrase(bus: Channel, notes: number[], spacing: number, level = 0.095, length = 0.26) {
  const start = bus.context.currentTime
  for (const [i, note] of notes.entries()) {
    tone(bus, start + i * spacing, hz(note), length, level, 'triangle')
  }
}

export class Sound {
  private settings = createProfile().settings
  private context?: AudioContext
  private readonly channels = new Set<Channel>()
  private musicBus?: Channel
  private effectsBus?: Channel
  private scene: Scene = 'silent'
  private night = false
  private pulse = 0
  private timer?: ReturnType<typeof setInterval>
  private suspended = false
  private disposed = false
  private nextEffect = new Map<string, number>()
  private readonly hints = new WeakMap<Combat, WaveHints>()
  private volleyAt = -1
  private volleyCount = 0

  /** 由用户的点击或按键同步调用。创建前只记录场景和选项，不积压音效。 */
  unlock(): void {
    if (this.disposed || typeof AudioContext === 'undefined') return
    if (!this.suspended && this.context?.state === 'running') return
    try {
      this.context ??= new AudioContext()
    } catch {
      console.warn('无法启动音频，游戏将静音运行')
      return
    }
    const context = this.context
    if (this.suspended || context.state !== 'running') {
      void context.resume().catch(() => {
        if (this.disposed || this.suspended) return
        this.suspend()
        console.warn('音频未能恢复，请再次点击启用')
      })
    }
    this.suspended = false
    this.mix()
  }

  configure(settings: Settings): void {
    this.settings = { ...settings }
    this.mix()
  }

  setNight(enabled: boolean): void {
    if (enabled === this.night) return
    this.night = enabled
    if (this.scene === 'menu' || this.scene === 'silent') return
    this.stopMusic()
    this.pulse = 0
    this.mix()
  }

  music(scene: Scene): void {
    if (this.scene === scene) return
    this.nextEffect.delete('flight')
    this.stopMusic()
    // 离开营地或重开战斗时，尚未奏完的登场和结算提示随原场景淡出。
    const entrance = this.nextEffect.get('king-poster') ?? 0
    if (
      (this.scene === 'menu' && this.effectsBus && this.effectsBus.context.currentTime < entrance) ||
      (scene !== 'silent' && (this.nextEffect.has('won') || this.nextEffect.has('lost')))
    )
      this.stopEffects()
    this.scene = scene
    this.pulse = 0
    this.mix()
  }

  private mix() {
    const ctx = this.context
    if (!ctx || this.suspended) return
    const { music, musicVolume, sfx, sfxVolume } = this.settings
    if (sfx && sfxVolume) {
      this.effectsBus ??= new Channel(ctx, this.channels)
      this.effectsBus.volume(sfxVolume)
    } else {
      this.stopEffects()
    }
    if (!music || !musicVolume || this.scene === 'silent') {
      this.stopMusic()
      return
    }
    this.musicBus ??= new Channel(ctx, this.channels)
    this.musicBus.volume(musicVolume)
    if (this.timer !== undefined) return
    const bus = this.musicBus
    const track = this.scene
    const span = pulseDuration(track, this.night)
    let next = ctx.currentTime + 0.018
    // 只预排即将到来的拍子。主线程卡顿后从当前时刻接着奏，不把错过的音堆在一帧。
    const schedule = () => {
      const now = ctx.currentTime
      if (next < now) next = now + 0.01
      while (next < now + 0.14) {
        playPulse(bus, track, this.pulse++, next, this.night)
        next += span
      }
    }
    schedule()
    this.timer = setInterval(schedule, 45)
  }

  private stopMusic() {
    clearInterval(this.timer)
    this.timer = undefined
    this.musicBus?.fade()
    this.musicBus = undefined
  }

  private stopEffects() {
    this.effectsBus?.fade()
    this.effectsBus = undefined
    this.nextEffect.clear()
    this.volleyAt = -1
  }

  private effect(name: string, gap: number) {
    const bus = this.effectsBus
    if (!bus) return
    const now = bus.context.currentTime
    if (now < (this.nextEffect.get(name) ?? 0)) return
    this.nextEffect.set(name, now + gap)
    return bus
  }

  cue(name: Cue): void {
    if (name === 'king-poster' || name === 'king-crown') {
      const duration = name === 'king-crown' ? 2.05 : 1.04
      const bus = this.effect(name, duration)
      if (!bus) return
      // 首得无需等海报奏完。登场期间再进活动页，不在落冠声上叠一遍竖琴。
      if (name === 'king-crown') this.nextEffect.set('king-poster', bus.context.currentTime + duration)
      playKing(bus, name)
      return
    }
    const bus = this.effect(name, name === 'prize' ? 1 : name === 'gold' || name === 'wear' ? 0.24 : 0.055)
    if (!bus) return
    const now = bus.context.currentTime
    switch (name) {
      case 'tap':
        tone(bus, now, 530, 0.075, 0.083, 'sine', 755)
        break
      case 'error':
        phrase(bus, [52, 48], 0.09, 0.095, 0.16)
        break
      case 'focus':
        phrase(bus, [67, 74], 0.052, 0.07, 0.18)
        break
      case 'gold':
        tone(bus, now + 0.036, 988, 0.12, 0.048)
        tone(bus, now + 0.095, 1318, 0.19, 0.036)
        break
      case 'prize':
        phrase(bus, [67, 74, 79, 83, 86], 0.096, 0.069, 0.42)
        tone(bus, now + 0.38, hz(79), 0.72, 0.047)
        break
      case 'wear':
        phrase(bus, [71, 79], 0.074, 0.061, 0.23)
        break
      case 'pause':
        phrase(bus, [74, 67], 0.085, 0.07)
        break
    }
  }

  guard(leader: HeroId): void {
    const bus = this.effect('guard', 0.09)
    if (bus) playGuard(bus, leader)
  }

  hero(skill: HeroSkill, speed = 1, guard = false): void {
    const bus = this.effect('hero', 0.65)
    if (bus) playSkill(bus, skill, speed, guard)
  }

  /** 每帧结算完战斗事件再调用。倍速跨步只认本帧新增的来敌和真实减伤。 */
  matchups(game: Combat, before: number): void {
    const bus = this.effectsBus
    if (!bus || game.level.affinities !== true || game.phase !== 'active') return
    if (game.paused || game.tick <= before) return
    let hints = this.hints.get(game)
    if (hints?.wave !== game.wave) {
      // 各组首只的出场步固定。续玩跨过首只时，不让同波后续小兽补响。
      let airAt = Infinity
      for (const group of game.level.waves[game.wave - 1].groups) {
        if (enemyProfile(group.kind).layer === 'air')
          airAt = Math.min(airAt, game.launchedAt + 1 + group.at)
      }
      hints = { wave: game.wave, airAt: airAt > before ? airAt : Infinity, hits: 0 }
      this.hints.set(game, hints)
    }
    const hit = hints.hits !== game.stats.hits
    hints.hits = game.stats.hits
    if (game.tick < hints.airAt && (!hit || (hints.physical && hints.magic))) return
    const now = bus.context.currentTime
    if (before < hints.airAt && hints.airAt <= game.tick) this.nextEffect.set('flight', now + 1.25)
    if (now < (this.nextEffect.get('foreground') ?? 0) || now < (this.nextEffect.get('hero') ?? 0)) return
    if (game.tick >= hints.airAt) {
      const born = hints.airAt
      hints.airAt = Infinity
      // 蛾王先奏完登场的三个低音。若已离场、暂停或关过声音，放弃这次提示。
      if (
        now < (this.nextEffect.get('flight') ?? 0) &&
        game.enemies.some((enemy) => enemy.born === born && enemyProfile(enemy.kind).layer === 'air')
      ) {
        this.nextEffect.delete('flight')
        tone(bus, now, hz(74), 0.124, 0.048, 'sine', hz(81), true)
        tone(bus, now + 0.104, hz(81), 0.205, 0.043, 'sine', hz(88), true)
        this.nextEffect.set('foreground', now + 0.55)
        return
      }
    }
    if (!hit || now < (this.nextEffect.get('resist') ?? 0)) return
    for (const { resistedAt, resistedType } of game.enemies) {
      if (!resistedType || hints[resistedType] || resistedAt === undefined || resistedAt <= before) continue
      // 每波每种抗性至多一次。物抗像敲在厚木上，魔抗两声向同一音高收拢。
      hints[resistedType] = true
      this.nextEffect.set('resist', now + 2.5)
      const at = Math.max(now + 0.018, this.nextEffect.get('guard') ?? 0)
      if (resistedType === 'physical') {
        tone(bus, at, hz(66), 0.045, 0.051, 'triangle', hz(59))
        tone(bus, at + 0.031, hz(50), 0.103, 0.044, 'sine', hz(45))
      } else {
        tone(bus, at, hz(76), 0.166, 0.036, 'sine', hz(74))
        tone(bus, at + 0.014, hz(79), 0.138, 0.026, 'sine', hz(74))
      }
      return
    }
  }

  private projectile({ type, tower, radius, site }: BattleEvent) {
    const bus = this.effect(type + tower, 0.09)
    if (!bus) return
    const now = bus.context.currentTime
    // 密集射击轻微错开发声，收低后排音量。木质与爆破音有细小音高变化。
    if (now - this.volleyAt >= 0.06) {
      this.volleyAt = now
      this.volleyCount = 0
    }
    const at = now + this.volleyCount * 0.002
    const level = 1 / Math.sqrt(1 + 0.36 * this.volleyCount)
    this.volleyCount++
    const pitch = 1 + Math.sin(now * 9 + (site ?? 0)) * 0.036
    if (type === 'impact') {
      if (tower === 'nut') {
        // 命中蜜晶没有范围爆炸，保留短促撞击。
        tone(bus, at, 337 * pitch, 0.073, 0.066 * level, 'triangle', 108)
        if (radius) tone(bus, at + 0.008, 127 * pitch, 0.255, 0.126 * level, 'sine', 48)
      } else if (tower === 'bell') {
        tone(bus, at, 1180, 0.123, 0.034 * level, 'sine', 784)
      } else if (tower === 'quill') {
        tone(bus, at, 513 * pitch, 0.067, 0.063 * level, 'triangle', 143)
      } else if (tower === 'volt') {
        tone(bus, at, 698, 0.076, 0.05 * level, 'triangle', 208)
      } else if (tower === 'wax') {
        tone(bus, at, 247 * pitch, 0.134, 0.074 * level, 'sine', 98)
      } else if (tower === 'prism') {
        tone(bus, at, 587, 0.183, 0.041 * level)
        tone(bus, at + 0.018, 880, 0.126, 0.024 * level)
      } else {
        tone(bus, at, 306 * pitch, 0.061, 0.052 * level, 'triangle', 182)
      }
    } else if (tower === 'nut') {
      tone(bus, at, 184 * pitch, 0.17, 0.115 * level, 'triangle', 62)
      tone(bus, at + 0.014, 335, 0.065, 0.048 * level, 'sine', 110)
    } else if (tower === 'bell') {
      tone(bus, at, 784, 0.29, 0.043 * level)
      tone(bus, at, 1584, 0.135, 0.016 * level)
    } else if (tower === 'quill') {
      tone(bus, at, 1100 * pitch, 0.093, 0.045 * level, 'triangle', 257)
    } else if (tower === 'volt') {
      tone(bus, at, 349, 0.085, 0.048 * level, 'triangle', 1175)
      tone(bus, at + 0.041, 880, 0.1, 0.024 * level, 'sine', 1319)
    } else if (tower === 'wax') {
      tone(bus, at, 254 * pitch, 0.158, 0.075 * level, 'sine', 112)
      tone(bus, at + 0.076, 414, 0.08, 0.034 * level, 'sine', 707)
    } else if (tower === 'prism') {
      tone(bus, at, 987, 0.185, 0.04 * level, 'sine', 1174)
      tone(bus, at, 1480, 0.11, 0.012 * level)
    } else {
      tone(bus, at, 429 * pitch, 0.076, 0.079 * level, 'sine', 159)
    }
  }

  event(event: BattleEvent): void {
    // 同种塔齐射与爆栗群伤合并发声，不能吞掉同帧的破晶、漏怪和结算。
    const { type, tower, amount } = event
    if (type === 'fire' || type === 'impact') {
      this.projectile(event)
      return
    }
    const bus = this.effect(type === 'arc' ? type + tower : type, 0.12)
    if (!bus) return
    const now = bus.context.currentTime
    const duration = foreground[type]
    if (duration)
      this.nextEffect.set('foreground', Math.max(now + duration, this.nextEffect.get('foreground') ?? 0))
    switch (type) {
      case 'arc':
        if (tower === 'volt') tone(bus, now + 0.026, 880, 0.094, 0.026, 'sine', 1175)
        else tone(bus, now + 0.017, 802, 0.053, 0.023, 'triangle', 302)
        break
      case 'burn':
        tone(bus, now, 654, 0.087, 0.024, 'triangle', 177)
        break
      case 'kill':
        tone(bus, now, 310, 0.123, 0.064, 'sine', 659)
        if (amount) this.cue('gold')
        break
      case 'clear':
        phrase(bus, [67, 79, 74, 83], 0.067, 0.109, 0.39)
        if (amount) this.cue('gold')
        break
      case 'build':
        tone(bus, now, 221, 0.16, 0.145, 'triangle', 97)
        phrase(bus, [60, 67], 0.091)
        break
      case 'upgrade':
        phrase(bus, [67, 71, 74, 79], 0.07)
        break
      case 'sell':
        phrase(bus, [71, 62], 0.06)
        this.cue('gold')
        break
      case 'light':
        phrase(bus, [64, 71, 76, 79, 83], 0.06, 0.08, 0.45)
        break
      case 'relay':
        phrase(bus, [79, 86, 90], 0.055, 0.05, 0.45)
        break
      case 'shield':
        phrase(bus, [86, 81, 74], 0.035, 0.036, 0.19)
        break
      case 'heal':
        tone(bus, now, 493, 0.2, 0.033, 'sine', 740)
        break
      case 'split':
        phrase(bus, [72, 76], 0.048, 0.043, 0.18)
        break
      case 'dash':
        tone(bus, now, 165, 0.15, 0.04, 'triangle', 392)
        break
      case 'leak':
        tone(bus, now, 370, 0.36, 0.145, 'triangle', 131)
        tone(bus, now + 0.13, 233, 0.31, 0.113, 'sine', 87)
        break
      case 'wave':
        phrase(bus, this.night ? [57, 64, 62] : [62, 69, 74], 0.093, 0.095, 0.33)
        break
      case 'boss':
        phrase(bus, this.night ? [38, 45, 50] : [40, 47, 52], 0.2, 0.19, 0.64)
        break
      case 'rage':
        phrase(bus, this.night ? [45, 49, 57, 61] : [47, 51, 59, 63], 0.085, 0.139, 0.36)
        break
      case 'won':
        phrase(bus, [55, 62, 67, 71, 74, 79], 0.123, 0.15, 0.62)
        tone(bus, now + 0.615, hz(67), 0.85, 0.08, 'sine', hz(67), true)
        break
      case 'lost':
        phrase(bus, [71, 67, 66, 64], 0.225, 0.12, 0.66)
        break
    }
  }

  private silence() {
    clearInterval(this.timer)
    this.timer = undefined
    for (const bus of this.channels) bus.disconnect()
    this.musicBus = undefined
    this.effectsBus = undefined
    this.nextEffect.clear()
    this.volleyAt = -1
  }

  suspend(): void {
    if (!this.context || this.suspended) return
    this.suspended = true
    this.silence()
    void this.context.suspend().catch(() => console.warn('音频暂停失败'))
  }

  dispose(): void {
    this.disposed = true
    this.silence()
    if (this.context) {
      void this.context.close().catch(() => console.warn('音频释放失败'))
      this.context = undefined
    }
  }
}
