import { LEVELS } from '../../src/core/content'
import { type Command, HZ, type Level, type RecordEntry } from '../../src/core/types'
import { campaign } from '../../tools/campaign-plans'
import { meadowPlans, simulate } from '../../tools/strategies'

export const seed = 10086
export type Mode = 'normal' | 'nocturne' | 'stress' | 'stress-low' | 'stress-half'

// 两个正式关卡按原指令推进。只有连续出敌组改动内存中的关卡参数。
export function scenario(mode: Mode): { level: Level; start: number; inputs: RecordEntry[] } {
  if (mode === 'nocturne') {
    const level = LEVELS.find((entry) => entry.id === 'nocturne')
    const plan = campaign.nocturne.find((entry) => entry.name === '右弯放电，左弯连射')
    if (!level || !plan) throw new Error('缺少蓝伞夜径或对应的通关方案')
    const run = simulate(level, plan, seed)
    const last = run.waves.at(-1)
    // v0.3.0 末波中，连续 300 步在场敌人数总和最高的首个窗口从偏移 154 开始。
    const offset = 154
    if (
      run.phase !== 'won' ||
      last?.wave !== 8 ||
      last.peakEnemies !== 44 ||
      last.ticks < offset + 10 * HZ
    ) {
      throw new Error('蓝伞夜径末波已变化，请复核采样窗口')
    }
    return { level, start: last.start + offset, inputs: run.record }
  }

  const meadow = LEVELS.find((level) => level.id === 'meadow')
  if (!meadow) throw new Error('未登记晴风草甸')
  if (mode === 'normal') {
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
