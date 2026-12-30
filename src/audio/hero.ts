import type { HeroId, HeroSkill } from '../core/hero'
import { type Channel, hz, tone } from './synth'

// 原创《星冠落定》。海报的竖琴和登场的钟声都用 E、B、G 三音，落冠时转到营地的 G 大调。
export function playKing(bus: Channel, name: 'king-poster' | 'king-crown') {
  const at = bus.context.currentTime
  if (name === 'king-poster') {
    tone(bus, at, hz(52) * 0.985, 0.79, 0.046, 'sine', hz(52), true)
    tone(bus, at + 0.03, hz(59), 0.68, 0.026, 'sine', hz(59), true)
    for (const [i, note] of [64, 71, 79, 83, 88].entries()) {
      tone(bus, at + 0.065 + i * 0.079, hz(note), 0.38, 0.065 - i * 0.006, 'triangle')
    }
    tone(bus, at + 0.52, hz(86), 0.52, 0.033)
    tone(bus, at + 0.532, hz(86) * 2.01, 0.17, 0.009)
    return
  }

  // 两个短音起势，旋律升到高八度的 E，再以 D 引出低音和钟声。
  tone(bus, at, hz(40), 0.78, 0.079, 'triangle')
  tone(bus, at + 0.26, hz(59), 0.62, 0.039, 'sine', hz(59), true)
  for (const [offset, note, length] of [
    [0, 64, 0.19],
    [0.13, 71, 0.2],
    [0.26, 67, 0.43],
    [0.61, 76, 0.32],
    [0.79, 74, 0.26],
  ]) {
    tone(bus, at + offset, hz(note), length, 0.074, 'triangle')
  }
  const crown = at + 1.1
  tone(bus, crown, 162, 0.31, 0.105, 'sine', hz(31))
  tone(bus, crown, hz(55), 0.95, 0.066, 'sine', hz(55), true)
  for (const [i, note] of [67, 71, 74, 79].entries()) {
    tone(bus, crown + i * 0.026, hz(note), 0.81, 0.055 - i * 0.005, 'triangle')
  }
  tone(bus, crown + 0.15, hz(91), 0.77, 0.028)
  tone(bus, crown + 0.157, hz(91) * 2.014, 0.25, 0.008)
}

/** 守灯普攻的尾音短于双倍速下的下一击，给塔和主动技能留出空间。 */
export function playGuard(bus: Channel, leader: HeroId) {
  const at = bus.context.currentTime
  switch (leader) {
    case 'guo':
      tone(bus, at, 438, 0.062, 0.052, 'triangle', 196)
      tone(bus, at + 0.028, 294, 0.091, 0.036, 'sine', 587)
      break
    case 'xu':
      tone(bus, at, 1480, 0.044, 0.026, 'triangle', 658)
      tone(bus, at + 0.012, 784, 0.081, 0.035, 'sine', 988)
      break
    case 'wei':
      tone(bus, at, 225, 0.129, 0.061, 'sine', 650)
      tone(bus, at + 0.039, 147, 0.086, 0.042, 'triangle', 98)
      break
    case 'king':
      tone(bus, at, 1047, 0.041, 0.043, 'triangle', 188)
      tone(bus, at, 215, 0.099, 0.073, 'sine', 82)
      break
  }
}

/** 新局的狙击只响一枪，旧局追击的回声按出手时的倍速安排。 */
export function playSkill(bus: Channel, skill: HeroSkill, speed: number, guard = false) {
  const at = bus.context.currentTime
  switch (skill) {
    case 'm14':
      for (const [i, note] of [64, 71, 79, 83].entries()) {
        tone(bus, at + i * 0.055, hz(note), 0.126, 0.084 - i * 0.008, 'triangle', hz(note - 7))
      }
      tone(bus, at + 0.19, hz(88), 0.28, 0.037)
      break
    case 'awm': {
      if (guard) {
        tone(bus, at, 1568, 0.082, 0.068, 'triangle', 196)
        tone(bus, at, 294, 0.29, 0.129, 'sine', 55)
        tone(bus, at + 0.012, 784, 0.34, 0.054, 'triangle', 392)
        break
      }
      tone(bus, at, 287, 0.147, 0.081, 'triangle', 987)
      tone(bus, at + 0.043, 740, 0.195, 0.048, 'sine', 1175)
      const echo = at + 0.4 / speed
      tone(bus, echo, 196, 0.245, 0.105, 'sine', 98)
      tone(bus, echo, 1175, 0.156, 0.059, 'triangle', 392)
      break
    }
    case 'egg':
      tone(bus, at, 368, 0.082, 0.093, 'triangle', 147)
      tone(bus, at + 0.055, 233, 0.22, 0.084, 'sine', 740)
      tone(bus, at + 0.19, 880, 0.144, 0.042, 'sine', 659)
      break
    case 'chalk':
      tone(bus, at, 1661, 0.065, 0.038, 'triangle', 784)
      tone(bus, at + 0.082, 831, 0.093, 0.042, 'triangle', 1480)
      tone(bus, at + 0.18, hz(83), 0.25, 0.057)
      tone(bus, at + 0.18, hz(71), 0.092, 0.05, 'triangle')
      break
    case 'fish':
      // 水泡由小到大，音高渐低，间隔逐渐拉长。
      tone(bus, at, 493, 0.135, 0.058, 'sine', 987)
      tone(bus, at + 0.09, 370, 0.184, 0.062, 'sine', 740)
      tone(bus, at + 0.23, 247, 0.236, 0.071, 'sine', 493)
      tone(bus, at + 0.36, 392, 0.274, 0.045, 'sine', 196)
      break
  }
}
