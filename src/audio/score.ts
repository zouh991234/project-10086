import { type Channel, hz, tone } from './synth'

export type Track = 'menu' | 'battle' | 'boss'

// 原创《树梢邮路》。6/8 拍，每行一小节，0 休止，-1 延长前音一拍。
// 和弦按低音、三音、五音排列，属七和弦用七音替代五音。旋律均为 MIDI 音高。
const G = [43, 59, 62]
const C = [48, 64, 67]
const D = [50, 66, 69]
const Em = [40, 55, 59]
const Am = [45, 60, 64]
const B7 = [47, 63, 69]
type Bar = [number[], number, number, number, number, number, number]

const canopy: Bar[] = [
  [G, 71, -1, 74, 76, -1, 74],
  [C, 72, -1, -1, 67, 0, 69],
  [Em, 71, 67, 64, 67, -1, 71],
  [D, 69, -1, -1, 0, 0, 67],
  [G, 71, -1, 74, 79, -1, 78],
  [C, 76, -1, 74, 72, 0, 67],
  [D, 69, 71, 72, 74, -1, 66],
  [G, 67, -1, -1, 0, 0, 0],
]

const trail: Bar[] = [
  [G, 74, 71, 67, 69, 71, 0],
  [D, 69, -1, 66, 62, 0, 66],
  [Em, 67, 71, 74, 76, -1, 67],
  [C, 72, -1, 71, 67, 0, 0],
  [Am, 0, 64, 67, 69, 72, 76],
  [G, 74, 71, 67, 71, -1, 69],
  [C, 67, 72, 76, 79, -1, 76],
  [D, 74, -1, -1, 0, 69, 72],
]

const hollow: Bar[] = [
  [Em, 71, -1, 67, 64, -1, -1],
  [Am, 0, 0, 64, 69, -1, 72],
  [C, 76, -1, -1, 74, 72, 0],
  [G, 71, -1, 67, 0, 0, 0],
  [Em, 64, 67, 71, 74, -1, 71],
  [Am, 72, -1, -1, 69, 0, 64],
  [C, 67, -1, 72, 76, -1, -1],
  [D, 0, 0, 0, 74, 72, 69],
]

const pursuit: Bar[] = [
  [Em, 64, 0, 71, 67, 64, 71],
  [C, 72, -1, 67, 64, 0, 67],
  [Am, 69, 72, 76, 0, 74, 72],
  [B7, 71, -1, 69, 66, -1, 63],
  [Em, 64, 67, 71, 76, -1, 74],
  [D, 78, 0, 74, 69, 0, 66],
  [C, 67, 72, 76, 79, 76, 72],
  [B7, 71, -1, -1, 0, 66, 63],
]

const arrangements = {
  menu: [canopy, hollow, trail, canopy],
  battle: [trail, canopy, hollow, trail],
  boss: [pursuit, hollow, pursuit, trail],
}

// 原创《月露回声》。D 多利亚调式，落句用 A7 引回 D 小和弦。
const Dm = [38, 53, 57]
const F = [41, 57, 60]
const A7 = [45, 61, 67]

const dew: Bar[] = [
  [Dm, 69, -1, 76, 74, -1, 72],
  [G, 71, -1, -1, 0, 67, 69],
  [C, 72, -1, 76, 79, -1, 76],
  [Am, 69, -1, -1, 0, 0, 64],
  [Dm, 65, 69, 72, 74, -1, 76],
  [G, 79, -1, 76, 74, -1, 71],
  [Am, 72, 71, 69, 64, -1, 67],
  [Dm, 65, -1, 64, 62, -1, -1],
]

const pool: Bar[] = [
  [F, 0, 0, 69, 72, -1, -1],
  [Em, 71, -1, 67, 0, 0, 64],
  [Dm, 65, -1, -1, 69, -1, 72],
  [G, 71, -1, -1, 0, 0, 0],
  [F, 0, 69, 72, 76, -1, 77],
  [C, 76, -1, -1, 72, -1, 67],
  [G, 69, -1, 71, 74, -1, -1],
  [A7, 73, -1, 69, 0, 0, 0],
]

const wings: Bar[] = [
  [Dm, 62, 69, 65, 74, -1, 72],
  [G, 71, 67, 62, 0, 67, 71],
  [Am, 72, -1, 69, 76, 72, 69],
  [A7, 67, -1, 64, 61, 0, 64],
  [Dm, 65, 69, 74, 77, -1, 76],
  [C, 79, -1, 76, 72, 67, 64],
  [G, 67, 69, 71, 74, 76, 79],
  [A7, 76, -1, 73, 69, 0, 61],
]

const moonlight = {
  battle: [dew, pool, dew, wings],
  boss: [wings, dew, wings, pool],
}

export function pulseDuration(track: Track, night = false): number {
  if (night && track !== 'menu') return 20 / (track === 'boss' ? 101 : 80)
  return 20 / { menu: 72, battle: 92, boss: 106 }[track]
}

export function playPulse(bus: Channel, track: Track, index: number, at: number, night = false) {
  const beat = index % 6
  const bar = Math.floor(index / 6)
  const part = Math.floor(bar / 8)
  const lunar = night && track !== 'menu'
  const phrase = (lunar ? moonlight[track] : arrangements[track])[part % 4]
  const [chord, ...melody] = phrase[bar % 8]
  const span = pulseDuration(track, night)
  const boss = track === 'boss'
  const quiet = phrase === hollow && !boss
  const cadence = bar % 8 === 7 && beat >= 3
  const answer = (part + Math.floor(part / 4)) % 3 === 1

  const note = melody[beat]
  if (note > 0) {
    let held = 1
    while (melody[beat + held] === -1) held++
    const length = span * (held - 0.09)
    const pitch = hz(note)
    if (lunar) {
      // 玻璃琴与低八度的长笛交替。只在长音后回应，给击中音留出空隙。
      if (phrase === pool || (answer && !boss)) {
        tone(bus, at, pitch * 0.496, length + 0.15, 0.067, 'sine', pitch / 2, true)
        tone(bus, at, pitch, length, 0.017, 'sine', pitch, true)
      } else {
        tone(bus, at, pitch, length + 0.32, 0.094)
        tone(bus, at, pitch * 3.01, 0.15, 0.012)
      }
      if (held > 1 && !boss) tone(bus, at + span * 1.5, pitch * 2, 0.42, 0.018)
    } else if (answer) {
      // 晨光森林的木笛和木琴轮流领奏，下一轮交换音色。
      tone(bus, at, pitch, length + 0.22, 0.112, 'triangle')
      tone(bus, at, pitch * 3.99, 0.082, 0.009)
    } else {
      tone(bus, at, pitch * 0.991, length, 0.062, 'sine', pitch, true)
      tone(bus, at, pitch * 2.002, length * 0.68, 0.009, 'sine', pitch * 2, true)
    }
  }

  if (cadence) return
  if (lunar) {
    if (beat === 0 || (boss && beat === 3)) {
      const bass = hz(chord[0] + (beat === 3 ? 7 : 0))
      tone(bus, at, bass, span * (boss ? 2.9 : 5.6), 0.104, 'triangle')
      if (boss) tone(bus, at, 149, 0.18, 0.085, 'sine', 53)
    }
    if (beat === 2 || beat === 4 || (boss && beat === 5)) {
      const harp = beat === 5 ? chord[0] + 24 : chord[beat === 2 ? 1 : 2]
      tone(bus, at + 0.012, hz(harp), span * 2.2, 0.049, 'triangle')
    }
    if (beat === 3 && !boss && phrase !== pool) tone(bus, at, 107, 0.19, 0.049, 'sine', 57)
    if (boss && (beat === 2 || beat === 5)) tone(bus, at, 725, 0.052, 0.032, 'triangle', 295)
    return
  }
  if (beat === 0 || (beat === 3 && !quiet)) {
    const bass = chord[0] + (beat === 3 && bar % 2 === 0 ? 7 : 0)
    tone(bus, at, hz(bass), span * 2.85, 0.108, 'triangle')
    if (track !== 'menu' && !quiet) {
      tone(bus, at, boss ? 158 : 124, 0.145, boss ? 0.086 : 0.055, 'sine', 55)
    }
  } else if (beat === 1 || beat === 4 || (beat === 5 && bar % 2 === 0 && !quiet)) {
    const third = answer ? beat === 4 : beat === 1
    const pluck = beat === 5 ? chord[0] + 24 : chord[third ? 1 : 2]
    tone(bus, at + 0.009, hz(pluck), span * 1.8, 0.048, 'triangle')
  }
  if ((boss && (beat === 2 || beat === 5)) || (track === 'battle' && !quiet && beat === 4)) {
    tone(bus, at, 630, 0.045, 0.032, 'triangle', 351)
    tone(bus, at, 1030, 0.032, 0.015, 'sine', 884)
  }
}
