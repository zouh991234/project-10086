import { afterEach, expect, test, vi } from 'vitest'
import { Sound } from '../src/audio/sound'
import * as synth from '../src/audio/synth'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { CHASE_TICKS, GUARD_ATTACKS, GUARD_RANGE, HERO_IDS, type HeroId } from '../src/core/hero'
import type { Pictures } from '../src/rendering/atlas'
import { drawGuardPose, guardMotion } from '../src/rendering/guard'
import { awmAim, SNIPE_TICKS } from '../src/rendering/hero-aim'
import { drawGuardEffects } from '../src/rendering/hero-effects'
import type { Pen } from '../src/rendering/paint'
import { Viewport } from '../src/rendering/viewport'
import { createProfile } from '../src/storage/profile'

function approach(leader?: HeroId, remaining = GUARD_RANGE) {
  const level = {
    ...LEVELS[0],
    paths: [
      [
        { x: 1400 - remaining, y: 430 },
        { x: 1400, y: 430 },
      ],
    ],
    waves: [{ title: '守灯', groups: [{ kind: 'turtle' as const, count: 1, at: 0, gap: 1, path: 0 }] }],
  }
  const game = new Battle(level, 10086, 'current', leader)
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  game.step()
  return game
}

test.each(HERO_IDS)('%s 出手点随脚下支点镜像，转屏不倒置，下一次攻击前恢复站姿', (leader) => {
  const game = approach(leader)
  const shot = guardMotion(game, 0.5)
  if (!shot) throw new Error('第一只小兽进入射程后应有一次普攻')
  expect(shot.target).toBe(game.hero.guard?.last)
  expect(shot.age).toBe(0.5)
  const art: Pictures = { 'guardians-cast': { width: 512 } as HTMLImageElement }
  const pen = {
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    rect() {},
    clip() {},
    drawImage() {},
  } as unknown as Pen
  for (const view of [new Viewport(1366, 768), new Viewport(320, 568)]) {
    const feet = view.project(game.level.paths[0][1])
    const port = (sign: number) => drawGuardPose(pen, art, view, feet, 180 * view.scale, shot, sign, false)
    const left = port(1)
    const right = port(-1)
    expect(left.x).toBeLessThan(feet.x)
    expect(left.y).toBeLessThan(feet.y)
    expect(left.x + right.x).toBeCloseTo(2 * feet.x)
    expect(left.y).toBeCloseTo(right.y)
  }
  for (let i = 1; i < GUARD_ATTACKS[leader].interval; i++) game.step()
  expect(guardMotion(game, 0)).toBeUndefined()
})

test('旧局与休战不显示普攻，贴身和低动态只在原目标处出现命中亮点', () => {
  expect(guardMotion(approach(), 0)).toBeUndefined()
  for (const reduced of [false, true]) {
    const game = approach('king', reduced ? GUARD_RANGE : 35)
    const shot = guardMotion(game, 0)
    if (!shot) throw new Error('缺少步枪普攻')
    const lineTo = vi.fn()
    const pen = { save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {}, lineTo }
    drawGuardEffects(pen as unknown as Pen, shot, { x: 300, y: 180 }, { x: 92, y: 58 }, 1, reduced)
    expect(lineTo.mock.calls[0][0]).toBe(92)
    expect(lineTo.mock.calls[0][1]).toBeLessThan(58)
    expect(game.command({ op: 'guard', resting: true }).ok).toBe(true)
    expect(guardMotion(game, 0)).toBeUndefined()
  }
})

test('新版狙击命中仍在场的目标，经过旧局追击时刻也不重新开枪', () => {
  const game = approach('king', 1000)
  const enemy = game.enemies[0]
  expect(game.command({ op: 'hero', hero: 'king' }).ok).toBe(true)
  for (let age = 0; age < SNIPE_TICKS; age++) {
    expect(awmAim(game)).toEqual({ enemy, follow: false })
    game.step()
  }
  expect(game.tick).toBeGreaterThan(1 + CHASE_TICKS)
  expect(enemy.hp).toBeGreaterThan(0)
  expect(awmAim(game)).toBeUndefined()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('普攻与技能分别防重，静音、零音量和挂起期间不安排声音，单发狙击不排追击回声', () => {
  const tone = vi.spyOn(synth, 'tone').mockImplementation(() => {})
  vi.stubGlobal(
    'AudioContext',
    class {
      currentTime = 0
      state = 'running'
      createGain() {
        return { gain: { setTargetAtTime() {} }, connect() {}, disconnect() {} }
      }
      async suspend() {}
      async close() {}
    },
  )
  const sound = new Sound()
  const settings = createProfile().settings
  sound.guard('king')
  sound.unlock()
  for (const option of [{ sfx: false }, { sfxVolume: 0 }]) {
    sound.configure({ ...settings, ...option })
    sound.guard('king')
    sound.hero('awm', 2, true)
  }
  expect(tone).not.toHaveBeenCalled()
  const pitches = new Set<number>()
  for (const leader of HERO_IDS) {
    sound.configure(settings)
    tone.mockClear()
    sound.guard(leader)
    sound.guard(leader)
    expect(tone).toHaveBeenCalledTimes(2)
    pitches.add(tone.mock.calls[0][2])
    if (leader !== 'king') sound.configure({ ...settings, sfx: false })
  }
  expect(pitches.size).toBe(HERO_IDS.length)
  tone.mockClear()
  sound.hero('awm', 2, true)
  sound.hero('awm', 2, true)
  expect(tone).toHaveBeenCalledTimes(3)
  expect(tone.mock.calls.every(([, at]) => at < 0.05)).toBe(true)
  sound.suspend()
  tone.mockClear()
  sound.guard('king')
  expect(tone).not.toHaveBeenCalled()
  sound.dispose()
})
