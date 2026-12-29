import { Battle } from '../../src/core/battle'
import { FixedClock } from '../../src/core/clock'
import { LEVELS } from '../../src/core/content'
import { type Command, HZ, type Level, type RecordEntry } from '../../src/core/types'
import { validateLevel } from '../../src/core/validate'
import { ArtLibrary } from '../../src/platform/images'
import { Board, paintTerrain } from '../../src/rendering/board'
import { Effects } from '../../src/rendering/effects'
import { Viewport } from '../../src/rendering/viewport'
import { meadowPlans, simulate } from '../../tools/strategies'

const seed = 10086

// 普通组重现原关卡。压力组只改内存中的关卡参数，出敌和弹道均由战斗规则产生。
function scenario(stress: boolean): { level: Level; start: number; inputs: RecordEntry[] } {
  const meadow = LEVELS.find((level) => level.id === 'meadow')
  if (!meadow) throw new Error('未登记晴风草甸')
  if (!stress) {
    const plan = meadowPlans.find((entry) => entry.name === '混合防御')
    if (!plan) throw new Error('缺少混合防御对照')
    const run = simulate(meadow, plan, seed)
    const ninth = run.waves.find((wave) => wave.wave === 9)
    if (!ninth || ninth.ticks < 11 * HZ) throw new Error('第九波不足 11 秒，需复核采样窗口')
    return { level: meadow, start: ninth.start + HZ, inputs: run.record }
  }

  const groups = (['turtle', 'puff', 'fox'] as const).map((kind, index) => ({
    kind,
    count: 100,
    gap: 12,
    at: index * 4,
    path: 0,
  }))
  const level = {
    ...meadow,
    sites: meadow.sites.map(({ x, y }) => ({ x, y })),
    gold: 5000,
    hearts: 999,
    hpScale: 6,
    waves: [{ title: '连续出敌', groups }],
  }
  const towers = ['pod', 'bell', 'nut', 'pod', 'pod', 'pod', 'nut', 'pod', 'bell', 'pod', 'pod'] as const
  const commands: Command[] = []
  towers.forEach((kind, site) => {
    commands.push({ op: 'build', kind, site }, { op: 'upgrade', site }, { op: 'upgrade', site })
  })
  commands.push({ op: 'launch' })
  return { level, start: 22 * HZ, inputs: commands.map((command) => ({ tick: 0, command })) }
}

function layer(v: Viewport, scale: number) {
  const canvas = document.createElement('canvas')
  canvas.width = v.width * scale
  canvas.height = v.height * scale
  canvas.style.width = `${v.width}px`
  canvas.style.height = `${v.height}px`
  document.body.append(canvas)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建 Canvas 2D')
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.imageSmoothingQuality = 'high'
  return ctx
}

const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))

async function measure(mode: 'normal' | 'stress' | 'stress-low' | 'stress-half') {
  const stress = mode !== 'normal'
  const scale = mode === 'stress-half' ? 0.5 : 1
  const { level, start, inputs } = scenario(stress)
  const errors = validateLevel(level)
  if (errors.length) throw new Error(errors.join('\n'))
  const art = new ArtLibrary()
  await art.load('actors', 'ranks', 'tokens', 'stride', level.map)
  const v = new Viewport(innerWidth, innerHeight)
  if (devicePixelRatio !== 1 || v.vertical) throw new Error('本基准固定使用横屏和 DPR 1')
  paintTerrain(layer(v, scale), v, art.pictures, level)
  const ctx = layer(v, scale)
  if (mode === 'stress-low') ctx.imageSmoothingQuality = 'low'
  const board = new Board(level, art.pictures)
  const effects = new Effects()
  const selection = { site: null, kind: null, lighting: false }
  const cash = { x: 64, y: 32 }
  const game = new Battle(level, seed)
  let index = 0
  function step() {
    while (inputs[index]?.tick === game.tick) {
      const result = game.command(inputs[index++].command)
      if (!result.ok) throw new Error(`第 ${game.tick} 步指令失败，${result.reason}`)
    }
    if (game.phase !== 'active' && game.phase !== 'break') throw new Error('采样前战斗已停止')
    game.step()
  }

  while (game.tick < start - HZ) {
    step()
    game.drain()
  }
  const clock = new FixedClock()
  let last = await frame()
  let time = (game.tick * 1000) / HZ
  async function renderUntil(end: number) {
    const samples = []
    while (game.tick < end) {
      const now = await frame()
      if (document.hidden) throw new Error('采样过程中页面不可见')
      const interval = now - last
      last = now
      time += Math.min(interval, 250)
      const tick = game.tick
      const before = performance.now()
      clock.advance(interval, 1, () => {
        if (game.tick < end) step()
      })
      const drawing = performance.now()
      for (const event of game.drain()) effects.receive(event, time)
      ctx.clearRect(0, 0, v.width, v.height)
      board.draw(ctx, v, game, selection, time, effects.hurt(time), clock.fraction)
      effects.draw(ctx, v, art.pictures, time, false, cash)
      const done = performance.now()
      samples.push({
        interval,
        steps: game.tick - tick,
        simulation: drawing - before,
        draw: done - drawing,
        enemies: game.enemies.length,
        shots: game.shots.length,
        towers: game.towers.length,
      })
    }
    return samples
  }

  // 预热一秒，重置余量。两次采样都从同一步开始，最后一帧只推进到目标步。
  await renderUntil(start)
  clock.reset()
  const before = { ...game.stats }
  const samples = await renderUntil(start + 10 * HZ)
  const fired = game.stats.shots - before.shots
  if (!fired || (stress && (fired < 100 || samples.some((s) => s.enemies < 75 || s.enemies > 150)))) {
    throw new Error('战场负载已偏离基准，请复核关卡数据及采样窗口')
  }

  // 截图置于计时之后。固定步内插值和动画时间，排除粒子及受击抖动的时间差。
  ctx.clearRect(0, 0, v.width, v.height)
  board.draw(ctx, v, game, selection, (game.tick * 1000) / HZ, 0, 1)
  return {
    scenario: mode,
    canvas: [ctx.canvas.width, ctx.canvas.height],
    quality: ctx.imageSmoothingQuality,
    level: level.id,
    seed,
    hz: HZ,
    wave: game.wave,
    start,
    end: game.tick,
    commands: game.record,
    fired,
    hits: game.stats.hits - before.hits,
    kills: game.stats.kills - before.kills,
    samples,
  }
}

Object.assign(window, { measure })
