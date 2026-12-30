// 为 tests/browser/guard_timing.py 生成两份合成游客档。停在新旧普攻首次分歧之前，由 Web 继续操作。
import assert from 'node:assert/strict'
import { Battle } from '../src/core/battle'
import { coveredByTower } from '../src/core/combat'
import { CLASSIC_LEVELS } from '../src/core/content'
import { type Command, HZ } from '../src/core/types'
import { Checkpoints, RUN_KEY } from '../src/storage/checkpoint'
import { createProfile } from '../src/storage/profile'
import { invest, type Strategy } from './strategies'

function checkpoint(id: 'grotto' | 'marsh', plan: Strategy) {
  const level = CLASSIC_LEVELS.find((item) => item.id === id)
  assert(level)
  const grotto = id === 'grotto'
  const leader = grotto ? 'wei' : 'xu'
  const game = new Battle(level, 10086, 'classic', leader)
  function issue(command: Command) {
    assert.deepEqual(
      game.command(command),
      { ok: true },
      `${game.level.name} 第 ${game.tick} 步 ${command.op}`,
    )
  }

  // 与 guardian-timing.test.ts 一致，按本局实际收入、波间和开波时间决策。
  if (!grotto) issue({ op: 'guard', resting: true })
  invest(game, plan)
  issue({ op: 'launch' })
  while (game.tick < (grotto ? 5700 : 6200)) {
    assert(game.phase === 'active' || game.phase === 'break')
    const offset = game.tick - game.launchedAt
    const between = game.phase === 'break'
    if (offset % HZ === 0 || (between && game.breakLeft === level.breakTicks)) {
      invest(game, plan)
      if (between && !game.focus) {
        const crystal = game.crystals.find((c) => coveredByTower(game, c))
        if (crystal) issue({ op: 'focus', target: { type: 'crystal', site: crystal.site } })
      }
    }
    for (const light of plan.lights ?? []) {
      if (game.wave === light.wave && offset === light.offset) issue({ op: 'light', site: light.site })
    }
    if (!grotto && game.tick === 5707) {
      assert.equal(game.hero.guard?.shots, 0)
      issue({ op: 'pause' })
      issue({ op: 'guard', resting: false })
      issue({ op: 'resume' })
    }
    game.step()
    game.drain()
  }
  assert.equal(game.hero.id, leader)
  assert.equal(game.stats.lights, grotto ? 1 : 0)
  issue({ op: 'pause' })
  const storage = new Map<string, string>()
  const saves = new Checkpoints({
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  })
  saves.save(game, 1)
  const run = storage.get(RUN_KEY)
  assert(run, saves.warning)
  assert.equal(JSON.parse(run).version, 4)
  const profile = createProfile()
  profile.settings.music = false
  profile.settings.sfx = false
  profile.taught = true
  for (const prior of CLASSIC_LEVELS.slice(0, CLASSIC_LEVELS.indexOf(level))) profile.stars[prior.id] = 1
  return { profile, run }
}

// v4 守灯的两个时机样本必须使用当时的阵容、购买顺序和点灯步号。
export const classicGuardPlans: Record<'grotto' | 'marsh', Strategy> = {
  grotto: {
    name: '石窟双生菇分裂前的补刀',
    clear: 'break',
    purchases: [
      [2, 'nut'],
      [3, 'pod'],
      [1, 'nut'],
      [2, 'nut', 2],
      [4, 'pod'],
      [7, 'pod'],
      [8, 'fan'],
    ],
    lights: [{ wave: 8, offset: 240, site: 1 }],
  },
  marsh: {
    name: '环池逐光盏和爆栗炮同时瞄准幼菇',
    clear: 'break',
    purchases: [
      [2, 'nut', 2],
      [0, 'pod'],
      [3, 'pod'],
      [5, 'prism'],
      [1, 'pod'],
      [3, 'pod', 2],
      [0, 'pod', 2],
      [1, 'pod', 2],
      [5, 'prism', 2],
      [4, 'nut', 2],
      [9, 'nut', 2],
    ],
  },
}

if (import.meta.main) {
  const { grotto, marsh } = classicGuardPlans
  console.log(JSON.stringify([checkpoint('grotto', grotto), checkpoint('marsh', marsh)]))
}
