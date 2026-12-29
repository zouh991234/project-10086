import { hz, tone } from './synth'

export type Track = 'menu' | 'battle' | 'boss'

// 原创《树梢邮路》。6/8 拍，每行一小节，0 休止，-1 延长前音一拍。
// 和弦按低音、三音、五音排列，B7 用七音替代五音。旋律均为 MIDI 音高。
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

export function pulseDuration(track: Track): number {
  return 20 / { menu: 72, battle: 92, boss: 106 }[track]
}

export function playPulse(bus: GainNode, track: Track, index: number, at: number) {
  const beat = index % 6
  const bar = Math.floor(index / 6)
  const part = Math.floor(bar / 8)
  const phrase = arrangements[track][part % 4]
  const [chord, ...melody] = phrase[bar % 8]
  const span = pulseDuration(track)
  const boss = track === 'boss'
  const quiet = phrase === hollow && !boss
  const cadence = bar % 8 === 7 && beat >= 3
  const answer = (part + Math.floor(part / 4)) % 3 === 1

  // 木笛和木琴轮流领奏，下一轮交换音色。尾音上方轻叠一个泛音。
  const note = melody[beat]
  if (note > 0) {
    let held = 1
    while (melody[beat + held] === -1) held++
    const length = span * (held - 0.09)
    const pitch = hz(note)
    if (answer) {
      tone(bus, at, pitch, length + 0.22, 0.112, 'triangle')
      tone(bus, at, pitch * 3.99, 0.082, 0.009)
    } else {
      tone(bus, at, pitch * 0.991, length, 0.062, 'sine', pitch, true)
      tone(bus, at, pitch * 2.002, length * 0.68, 0.009, 'sine', pitch * 2, true)
    }
  }

  if (cadence) return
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
