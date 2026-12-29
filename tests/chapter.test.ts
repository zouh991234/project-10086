import { describe, expect, it } from 'vitest'
import chapters from '../data/chapters.json'
import { LEVELS } from '../src/core/content'
import { validateChapters } from '../src/core/validate'
import { createProfile } from '../src/storage/profile'
import { stageSelect } from '../src/ui/journey'
import { stageInfo } from '../src/ui/route'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

describe('第一章世界地图与章末条件', () => {
  it('十关连成一条路线，过瀑布不需要重解锁，既有星级照常显示', () => {
    expect(validateChapters(chapters, LEVELS)).toEqual([])
    expect(chapters).toHaveLength(1)
    const profile = createProfile()
    for (const level of LEVELS.slice(0, 5)) profile.stars[level.id] = 2
    const map = stageSelect(profile)
    expect(map.match(/data-act="stage"/g)).toHaveLength(10)
    expect(map.match(/data-rank="boss"/g)).toHaveLength(1)
    expect(map).toContain('data-index="4" data-rank="elite"')
    expect(map).toContain('第 6 关 蓝伞夜径 可挑战')
    expect(map).toContain('第 10 关 星灯古树 章末首领 未解锁')
    expect(stageInfo('nocturne')).toMatchObject({ order: 6, title: '第一章' })
  })

  it('拒绝缺关、重复关、非法坐标和提前标注的首领', () => {
    const data = structuredClone(chapters)
    const stages = data[0].stages
    stages[0].id = stages[1].id
    stages[1].tall = [0, 101]
    stages[2].rank = 'boss'
    stages.pop()
    const errors = validateChapters(data, LEVELS).join(' ')
    for (const text of ['解锁顺序', '百分比', '章末首领', '完整覆盖', '必须拦截']) expect(errors).toContain(text)
  })

  it('即使满灯，漏过月冠蛾王也不能进结局。无灯打法可以改为投资爆栗炮', () => {
    const level = LEVELS[9]
    const route = { ...campaign.sanctum[0], lights: [] }
    const missed = simulate(level, route)
    expect(missed.stats.firstLeakWave).toBe(10)
    expect(missed.stats.lastLeak).toBe('moth')
    expect(missed.phase).toBe('lost')
    expect(missed.stars).toBe(0)
    const covered = simulate(level, { ...route, purchases: [...route.purchases, [6, 'nut', 3]] })
    expect(covered.stars).toBe(3)
  })
})
