import { afterEach, expect, test, vi } from 'vitest'
import { pulseDuration } from '../src/audio/score'
import { Sound } from '../src/audio/sound'
import { hz } from '../src/audio/synth'
import type { EffectKind } from '../src/core/types'
import { createProfile } from '../src/storage/profile'

/** 只记录 Web Audio 的调度命令。波形和实际听感另在浏览器与设备检查。 */
class AudioProbe {
  currentTime = 0
  state = 'running'
  opens = 0
  destination = {}
  outputs: Array<{ value: number }> = []
  connected = new Set<object>()
  notes: Array<{ pitch: number; start: number; stop: number; ended: () => void }> = []

  createGain() {
    const gain = {
      value: 0,
      setValueAtTime(value: number) {
        this.value = value
      },
      linearRampToValueAtTime(value: number) {
        this.value = value
      },
      exponentialRampToValueAtTime(value: number) {
        this.value = value
      },
      setTargetAtTime(value: number) {
        this.value = value
      },
    }
    return {
      context: this,
      gain,
      connect: (target: object) => {
        if (target === this.destination) {
          this.outputs.push(gain)
          this.connected.add(gain)
        }
        return target
      },
      disconnect: () => {
        gain.value = 0
        this.connected.delete(gain)
      },
    }
  }

  createOscillator() {
    const note = { pitch: 0, start: -1, stop: -1, ended: () => oscillator.onended?.() }
    const oscillator = {
      onended: null as (() => void) | null,
      frequency: {
        setValueAtTime(value: number) {
          note.pitch = value
        },
        exponentialRampToValueAtTime() {},
      },
      connect: (target: object) => target,
      disconnect() {},
      start: (time: number) => {
        note.start = time
        this.notes.push(note)
      },
      stop: (time = this.currentTime) => {
        note.stop = time
      },
    }
    return oscillator
  }

  async suspend() {
    this.state = 'suspended'
  }
  async resume() {
    this.state = 'running'
  }
  async close() {
    this.state = 'closed'
  }
}

function setup() {
  vi.useFakeTimers()
  const audio = new AudioProbe()
  function createAudioContext() {
    audio.opens++
    return audio
  }
  vi.stubGlobal('AudioContext', createAudioContext)
  return { audio, sound: new Sound(), settings: createProfile().settings }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('手势前不创建上下文，不补播旧音效，重复解锁与切场景共用一条调度', () => {
  const { audio, sound } = setup()
  sound.music('menu')
  sound.cue('tap')
  expect(audio.opens).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
  sound.unlock()
  const first = audio.notes.length
  expect(first).toBeGreaterThan(0)
  expect(audio.notes.every(({ start }) => start > 0)).toBe(true)
  for (let i = 0; i < 10; i++) {
    sound.unlock()
    sound.music('menu')
  }
  expect(audio.notes).toHaveLength(first)
  expect(audio.opens).toBe(1)
  for (const scene of ['battle', 'boss', 'menu'] as const) {
    sound.music(scene)
    expect(vi.getTimerCount()).toBe(1)
    expect(audio.outputs.filter((channel) => channel.value > 0)).toHaveLength(2)
  }
  audio.currentTime = 90
  const scheduled = audio.notes.length
  vi.advanceTimersByTime(60)
  expect(audio.notes.length - scheduled).toBeLessThan(6)
  expect(audio.notes.at(-1)?.start).toBeGreaterThanOrEqual(90)
  sound.music('silent')
  expect(vi.getTimerCount()).toBe(0)
})

test('音效与音乐分别调音、开关和归零，重新开启不叠播', () => {
  const { audio, sound, settings } = setup()
  sound.music('battle')
  sound.unlock()
  sound.configure({ ...settings, sfxVolume: 0.19, musicVolume: 0.81 })
  expect(audio.outputs.map(({ value }) => value).sort()).toEqual([0.19, 0.81])
  sound.configure({ ...settings, music: false })
  expect(vi.getTimerCount()).toBe(0)
  const before = audio.notes.length
  sound.cue('tap')
  expect(audio.notes.length).toBeGreaterThan(before)
  sound.configure({ ...settings, sfx: false })
  const melody = audio.notes.length
  sound.event({ type: 'won', x: 0, y: 0 })
  sound.cue('focus')
  expect(vi.getTimerCount()).toBe(1)
  expect(audio.notes).toHaveLength(melody)
  sound.configure({ ...settings, musicVolume: 0, sfxVolume: 0 })
  sound.cue('pause')
  expect(audio.notes).toHaveLength(melody)
  expect(audio.outputs.every(({ value }) => value === 0)).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
  sound.configure(settings)
  expect(vi.getTimerCount()).toBe(1)
})

test('昼夜切换沿用营地和白天曲调，夜战与夜间首领各用独立乐句，暂停后沿用本局地貌', () => {
  const { audio, sound } = setup()
  sound.music('menu')
  sound.unlock()
  const menu = audio.notes.length
  sound.setNight(true)
  expect(audio.notes).toHaveLength(menu)
  expect(pulseDuration('menu', true)).toBe(pulseDuration('menu'))
  const firstNote = (scene: 'battle' | 'boss') => {
    const offset = audio.notes.length
    sound.music(scene)
    expect(vi.getTimerCount()).toBe(1)
    return audio.notes[offset].pitch
  }
  expect(firstNote('battle')).toBe(hz(69))
  const before = audio.notes.length
  sound.setNight(true)
  expect(audio.notes).toHaveLength(before)
  expect(firstNote('boss')).toBe(hz(62))
  expect(pulseDuration('boss', true)).toBeLessThan(pulseDuration('battle', true))
  sound.music('silent')
  expect(firstNote('boss')).toBe(hz(62))
  const offset = audio.notes.length
  sound.setNight(false)
  expect(vi.getTimerCount()).toBe(1)
  expect(audio.notes[offset].pitch).toBeCloseTo(hz(64) * 0.991)
  expect(firstNote('battle')).toBeCloseTo(hz(74) * 0.991)
})

test('重复齐射按塔种和事件合并，七种命中可区分，爆栗只对敌群触发低频爆破', () => {
  const { audio, sound } = setup()
  sound.unlock()
  const pitches = new Set<number>()
  for (const tower of ['pod', 'nut', 'bell', 'quill', 'volt', 'wax', 'prism'] as const) {
    const offset = audio.notes.length
    for (let i = 0; i < 100; i++) {
      sound.event({ type: 'impact', tower, radius: tower === 'nut' ? 92 : 0, x: 0, y: 0 })
    }
    pitches.add(audio.notes[offset].pitch)
    if (tower === 'nut') {
      expect(audio.notes).toHaveLength(offset + 2)
      expect(audio.notes[offset + 1].pitch).toBeLessThan(150)
    }
  }
  expect(pitches.size).toBe(7)
  expect(audio.notes).toHaveLength(9)
  expect(audio.notes.every((note) => note.start < 0.04)).toBe(true)
  for (const tower of ['volt', 'quill'] as const) {
    for (let i = 0; i < 100; i++) sound.event({ type: 'arc', tower, x: 0, y: 0 })
  }
  for (let i = 0; i < 100; i++) sound.event({ type: 'burn', tower: 'wax', x: 0, y: 0 })
  expect(audio.notes).toHaveLength(12)
  audio.currentTime = 0.2
  sound.event({ type: 'impact', tower: 'nut', radius: 0, x: 0, y: 0 })
  expect(audio.notes).toHaveLength(13)
})

test('齐射按塔种合并，三种开火音色有差异，同帧重要反馈不丢失', () => {
  const { audio, sound } = setup()
  sound.unlock()
  const pitches = new Set<number>()
  for (const tower of ['pod', 'nut', 'bell'] as const) {
    const offset = audio.notes.length
    for (let i = 0; i < 50; i++) sound.event({ type: 'fire', tower, x: 2, y: 4 })
    pitches.add(audio.notes[offset].pitch)
  }
  expect(pitches.size).toBe(3)
  expect(audio.notes.length).toBeLessThan(10)
  for (const type of ['impact', 'kill', 'clear', 'leak', 'won'] as const) {
    const before = audio.notes.length
    sound.event({ type, tower: 'nut', amount: 1, x: 2, y: 4 })
    expect(audio.notes.length).toBeGreaterThan(before)
  }
  audio.currentTime = 0.2
  const offset = audio.notes.length
  sound.event({ type: 'fire', tower: 'pod', x: 2, y: 4 })
  expect(audio.notes.length).toBeGreaterThan(offset)
})

test('战斗与界面反馈均安排了有结束时间的音符', () => {
  const { audio, sound } = setup()
  sound.unlock()
  const types: EffectKind[] = [
    'build',
    'upgrade',
    'sell',
    'fire',
    'impact',
    'kill',
    'clear',
    'leak',
    'wave',
    'light',
    'rage',
    'won',
    'lost',
    'boss',
    'arc',
    'heal',
    'split',
    'shield',
    'dash',
    'burn',
    'relay',
  ]
  for (const type of types) {
    audio.currentTime += 2
    const before = audio.notes.length
    sound.event({ type, amount: 1, x: 0, y: 0 })
    expect(audio.notes.length, type).toBeGreaterThan(before)
  }
  for (const name of ['tap', 'error', 'focus', 'gold', 'pause'] as const) {
    audio.currentTime += 1
    const before = audio.notes.length
    sound.cue(name)
    expect(audio.notes.length, name).toBeGreaterThan(before)
  }
  expect(audio.notes.every(({ stop, start, pitch }) => stop > start && pitch > 0)).toBe(true)
})

test('切后台停止调度并丢弃音效，恢复复用上下文，销毁后不再开声', () => {
  const { audio, sound } = setup()
  sound.unlock()
  sound.music('battle')
  sound.suspend()
  const before = audio.notes.length
  sound.cue('tap')
  sound.music('boss')
  expect(audio.state).toBe('suspended')
  expect(audio.notes).toHaveLength(before)
  expect(vi.getTimerCount()).toBe(0)
  sound.unlock()
  expect(audio.state).toBe('running')
  expect(audio.opens).toBe(1)
  expect(vi.getTimerCount()).toBe(1)
  sound.dispose()
  sound.unlock()
  expect(audio.state).toBe('closed')
  expect(audio.opens).toBe(1)
  expect(vi.getTimerCount()).toBe(0)
})

test('切曲后尾音释放旧通道，暂停时立即切后台也会切断淡出通道和预排提示声', () => {
  const { audio, sound } = setup()
  sound.unlock()
  sound.setNight(true)
  sound.music('battle')
  const first = audio.notes.slice()
  sound.music('boss')
  expect(audio.connected.size).toBe(3)
  expect(first.every((note) => note.stop < 0.06)).toBe(true)
  for (const note of first) note.ended()
  expect(audio.connected.size).toBe(2)
  sound.cue('pause')
  sound.music('silent')
  sound.suspend()
  expect(audio.connected.size).toBe(0)
  expect(audio.notes.slice(first.length).every((note) => note.stop === 0)).toBe(true)
  sound.unlock()
  expect(audio.connected.size).toBe(1)
  expect(vi.getTimerCount()).toBe(0)
  sound.dispose()
  expect(audio.connected.size).toBe(0)
})

test.each(['won', 'lost'] as const)('结算 %s 后立即重开，尾音淡出且新局可立即点击', (type) => {
  const { audio, sound } = setup()
  sound.unlock()
  const effects = audio.outputs[0]
  sound.music('boss')
  sound.cue('tap')
  sound.event({ type, x: 0, y: 0 })
  sound.music('silent')
  expect(effects.value).toBeGreaterThan(0)
  sound.music('battle')
  expect(effects.value).toBe(0)
  const before = audio.notes.length
  sound.cue('tap')
  expect(audio.notes.length).toBeGreaterThan(before)
  expect(vi.getTimerCount()).toBe(1)
})

test('无 Web Audio 时游戏仍可调用声音接口', () => {
  const { sound, audio } = setup()
  vi.stubGlobal('AudioContext', undefined)
  sound.unlock()
  sound.music('battle')
  sound.event({ type: 'build', x: 0, y: 0 })
  sound.cue('tap')
  sound.suspend()
  sound.dispose()
  expect(audio.opens).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})

test('炫彩展开和佩戴使用独立短音，连点防叠响且尊重静音', () => {
  const { audio, sound, settings } = setup()
  sound.unlock()
  sound.cue('prize')
  const prize = audio.notes.length
  expect(prize).toBeGreaterThan(3)
  sound.cue('prize')
  expect(audio.notes).toHaveLength(prize)
  sound.cue('wear')
  const equipped = audio.notes.length
  expect(equipped).toBeGreaterThan(prize)
  sound.cue('wear')
  expect(audio.notes).toHaveLength(equipped)
  sound.configure({ ...settings, sfx: false })
  audio.currentTime += 2
  sound.cue('prize')
  sound.cue('wear')
  expect(audio.notes).toHaveLength(equipped)
})

test('魔王郭海报短奏一次，首得可立即登场，落冠期间不重叠第二次提示', () => {
  const { audio, sound } = setup()
  sound.cue('king-poster')
  sound.cue('king-crown')
  sound.hero('m14')
  sound.unlock()
  expect(audio.notes).toHaveLength(0)
  sound.cue('king-poster')
  const poster = audio.notes.length
  expect(Math.max(...audio.notes.map((n) => n.stop))).toBeCloseTo(1.04)
  sound.cue('king-poster')
  expect(audio.notes).toHaveLength(poster)

  audio.currentTime = 0.12
  sound.cue('king-crown')
  const entrance = audio.notes.slice(poster)
  expect(entrance.some((n) => n.start > 1 && n.pitch === hz(55))).toBe(true)
  expect(Math.max(...entrance.map((n) => n.stop)) - audio.currentTime).toBeCloseTo(2.05)
  audio.currentTime = 1.3
  sound.cue('king-poster')
  sound.cue('king-crown')
  expect(audio.notes).toHaveLength(poster + entrance.length)
  expect(audio.connected.size).toBe(1)
  expect(vi.getTimerCount()).toBe(0)
})

test('五种英雄出手有不同起音，一次群袭只奏四次拨弦和尾音，追击回声随倍速提前', () => {
  const { audio, sound } = setup()
  sound.unlock()
  const pitches = new Set<number>()
  for (const skill of ['m14', 'awm', 'egg', 'chalk', 'fish'] as const) {
    const before = audio.notes.length
    sound.hero(skill)
    const notes = audio.notes.slice(before)
    pitches.add(notes[0].pitch)
    expect(notes.every((n) => n.start < n.stop && n.stop <= audio.currentTime + 0.65)).toBe(true)
    if (skill === 'm14') expect(notes).toHaveLength(5)
    if (skill === 'awm') expect(notes.at(-1)?.start).toBeCloseTo(audio.currentTime + 0.4)
    for (let i = 0; i < 100; i++) sound.hero(skill)
    expect(audio.notes).toHaveLength(before + notes.length)
    sound.event({ type: 'leak', x: 0, y: 0 })
    expect(audio.notes.length).toBeGreaterThan(before + notes.length)
    audio.currentTime++
  }
  expect(pitches.size).toBe(5)
  sound.hero('awm', 2)
  expect(audio.notes.at(-1)?.start).toBeCloseTo(audio.currentTime + 0.2)
})

test('登场和英雄跟随音效开关，切场景淡出，挂起后不补播预排的回声', () => {
  const { audio, sound, settings } = setup()
  sound.music('menu')
  sound.unlock()
  for (const disabled of [{ sfx: false }, { sfxVolume: 0 }]) {
    sound.configure({ ...settings, ...disabled })
    const count = audio.notes.length
    sound.cue('king-crown')
    sound.hero('m14')
    expect(audio.notes).toHaveLength(count)
    expect(vi.getTimerCount()).toBe(1)
  }
  sound.configure({ ...settings, music: false, sfxVolume: 0.2 })
  const start = audio.notes.length
  sound.cue('king-crown')
  expect(audio.outputs.at(-1)?.value).toBe(0.2)
  expect(audio.notes.length).toBeGreaterThan(start)
  sound.music('battle')
  expect(audio.notes.slice(start).every((n) => n.stop < 0.06)).toBe(true)
  sound.hero('awm')
  expect(audio.notes.at(-1)?.start).toBeCloseTo(0.4)
  const count = audio.notes.length
  sound.suspend()
  expect(audio.notes.at(-1)?.stop).toBe(0)
  sound.cue('king-poster')
  sound.hero('egg')
  sound.unlock()
  expect(audio.notes).toHaveLength(count)
  sound.hero('egg')
  expect(audio.notes.length).toBeGreaterThan(count)
  expect(audio.opens).toBe(1)
})
