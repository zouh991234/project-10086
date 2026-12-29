import type { BattleEvent } from '../core/types'
import { createProfile, type Settings } from '../storage/profile'
import { playPulse, pulseDuration, type Track } from './score'
import { hz, tone } from './synth'

type Scene = Track | 'silent'
type Cue = 'tap' | 'error' | 'focus' | 'gold' | 'pause'

function phrase(bus: GainNode, notes: number[], spacing: number, level = 0.095, length = 0.26) {
  const start = bus.context.currentTime
  for (const [i, note] of notes.entries()) {
    tone(bus, start + i * spacing, hz(note), length, level, 'triangle')
  }
}

function channel(context: AudioContext, bus: GainNode | undefined, volume: number) {
  if (!bus && volume > 0) {
    bus = context.createGain()
    bus.gain.value = 0
    bus.connect(context.destination)
  }
  bus?.gain.setTargetAtTime(volume, context.currentTime, 0.009)
  return volume > 0 ? bus : undefined
}

export class Sound {
  private settings = createProfile().settings
  private context?: AudioContext
  private musicBus?: GainNode
  private effectsBus?: GainNode
  private scene: Scene = 'silent'
  private pulse = 0
  private timer?: ReturnType<typeof setInterval>
  private suspended = false
  private disposed = false
  private nextEffect = new Map<string, number>()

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

  music(scene: Scene): void {
    if (this.scene === scene) return
    this.stopMusic()
    // 结算的最后一音比按键提示长。立即重开或回营地时，旧音效随旧局一起淡出。
    if (
      scene !== 'silent' &&
      this.effectsBus &&
      (this.nextEffect.has('won') || this.nextEffect.has('lost'))
    ) {
      this.effectsBus.gain.setTargetAtTime(0, this.effectsBus.context.currentTime, 0.009)
      this.effectsBus = undefined
      this.nextEffect.clear()
    }
    this.scene = scene
    this.pulse = 0
    this.mix()
  }

  private mix() {
    const ctx = this.context
    if (!ctx || this.suspended) return
    const { music, musicVolume, sfx, sfxVolume } = this.settings
    this.effectsBus = channel(ctx, this.effectsBus, sfx ? sfxVolume : 0)
    if (!this.effectsBus) this.nextEffect.clear()
    if (!music || !musicVolume || this.scene === 'silent') {
      this.stopMusic()
      return
    }
    this.musicBus = channel(ctx, this.musicBus, musicVolume)
    if (this.timer !== undefined || !this.musicBus) return
    const bus = this.musicBus
    const track = this.scene
    const span = pulseDuration(track)
    let next = ctx.currentTime + 0.018
    // 只预排即将到来的拍子。主线程卡顿后从当前时刻接着奏，不把错过的音堆在一帧。
    const schedule = () => {
      const now = ctx.currentTime
      if (next < now) next = now + 0.01
      while (next < now + 0.14) {
        playPulse(bus, track, this.pulse++, next)
        next += span
      }
    }
    schedule()
    this.timer = setInterval(schedule, 45)
  }

  private stopMusic() {
    clearInterval(this.timer)
    this.timer = undefined
    if (this.musicBus) {
      this.musicBus.gain.setTargetAtTime(0, this.musicBus.context.currentTime, 0.009)
      this.musicBus = undefined
    }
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
    const bus = this.effect(name, name === 'gold' ? 0.24 : 0.055)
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
      case 'pause':
        phrase(bus, [74, 67], 0.085, 0.07)
        break
    }
  }

  event({ type, tower, amount }: BattleEvent): void {
    // 同种塔齐射与爆栗群伤合并发声，不能吞掉同帧的破晶、漏怪和结算。
    const volley = type === 'fire' || type === 'impact'
    const bus = this.effect(volley ? type + tower : type, volley ? 0.09 : 0.12)
    if (!bus) return
    const now = bus.context.currentTime
    switch (type) {
      case 'fire':
        if (tower === 'nut') {
          tone(bus, now, 184, 0.17, 0.128, 'triangle', 62)
          tone(bus, now + 0.014, 335, 0.065, 0.048, 'sine', 110)
        } else if (tower === 'bell') {
          tone(bus, now, 784, 0.29, 0.043)
          tone(bus, now, 1584, 0.135, 0.016)
        } else if (tower === 'quill') {
          tone(bus, now, 1100, 0.093, 0.045, 'triangle', 257)
        } else if (tower === 'volt') {
          tone(bus, now, 349, 0.085, 0.048, 'triangle', 1175)
          tone(bus, now + 0.041, 880, 0.1, 0.024, 'sine', 1319)
        } else if (tower === 'wax') {
          tone(bus, now, 254, 0.158, 0.075, 'sine', 112)
          tone(bus, now + 0.076, 414, 0.08, 0.034, 'sine', 707)
        } else if (tower === 'prism') {
          tone(bus, now, 987, 0.185, 0.04, 'sine', 1174)
          tone(bus, now, 1480, 0.11, 0.012)
        } else {
          tone(bus, now, 429, 0.076, 0.079, 'sine', 159)
        }
        break
      case 'impact':
        if (tower === 'nut') tone(bus, now, 117, 0.22, 0.135, 'sine', 47)
        else if (tower === 'bell') tone(bus, now, 1180, 0.11, 0.031, 'sine', 800)
        else tone(bus, now, 280, 0.045, 0.047, 'triangle', 198)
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
        phrase(bus, [62, 69, 74], 0.093, 0.095, 0.33)
        break
      case 'boss':
        phrase(bus, [40, 47, 52], 0.2, 0.19, 0.64)
        break
      case 'rage':
        phrase(bus, [47, 51, 59, 63], 0.085, 0.139, 0.36)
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

  suspend(): void {
    if (!this.context || this.suspended) return
    this.suspended = true
    this.musicBus?.disconnect()
    this.stopMusic()
    this.effectsBus?.disconnect()
    this.effectsBus = undefined
    this.nextEffect.clear()
    void this.context.suspend().catch(() => console.warn('音频暂停失败'))
  }

  dispose(): void {
    this.disposed = true
    this.stopMusic()
    this.effectsBus?.disconnect()
    this.effectsBus = undefined
    this.nextEffect.clear()
    if (this.context) {
      void this.context.close().catch(() => console.warn('音频释放失败'))
      this.context = undefined
    }
  }
}
