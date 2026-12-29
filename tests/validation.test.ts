import { describe, expect, it } from 'vitest'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { validateContent, validateLevel } from '../src/core/validate'

const level = LEVELS[0]
const group = level.waves[0].groups[0]
const crystal = { hp: 10, gold: 5 }

describe('关卡导入与内容登记', () => {
  it('首波仅在单点与射程相切时，不能算有开火区间', () => {
    const tangent = {
      ...level,
      gold: 90,
      available: ['pod'],
      paths: [
        [
          { x: 0, y: 200 },
          { x: 1300, y: 200 },
        ],
      ],
      sites: [{ x: 601, y: 200 + TOWERS.pod.ranks[0].range }],
    }
    expect(validateLevel(tangent).join(' ')).toContain('无法攻击首波敌人')
  })

  it('正式数据和未改动的 JSON 可以通过', () => {
    expect(validateContent(LEVELS)).toEqual([])
    expect(validateLevel(JSON.parse(JSON.stringify(level)))).toEqual([])
  })

  it('生命倍率不能使现有或新登记的敌人溢出，含波中召唤物', () => {
    for (const hpScale of [1e308, Number.MAX_SAFE_INTEGER]) {
      expect(validateLevel({ ...level, hpScale }).join(' ')).toContain('hpScale')
    }
    const enemies = structuredClone(ENEMIES)
    enemies.puff.hp = Number.MAX_SAFE_INTEGER
    expect(validateContent([{ ...level, hpScale: 2 }], TOWERS, enemies).join(' ')).toContain('hpScale')
    expect(validateContent([{ ...level, hpScale: 1 }], TOWERS, enemies)).toEqual([])
  })

  it('错误有字段路径，无效嵌套类型不会导致导入器抛异常', () => {
    for (const input of [null, 3, {}, [], 'meadow', { waves: [null] }]) {
      expect(validateLevel(input).length).toBeGreaterThan(0)
    }
    for (const [key, value] of Object.entries({
      map: '../art',
      id: '',
      name: ' ',
      difficulty: -1,
      gold: 89,
      hearts: 0,
      hpScale: NaN,
      breakTicks: 0.5,
      paths: [[null, 'x']],
      sites: [{ x: 10, y: 20, crystal: null }],
      available: ['pod', 'pod', 'ghost'],
      waves: [42],
    })) {
      expect(validateLevel({ ...level, [key]: value }).join('\n')).toContain(`level.${key}`)
    }
    expect(validateContent(null, null, null)).toHaveLength(3)
  })

  it('解锁顺序不能重复使用同一关卡标识，塔种与敌人必须登记', () => {
    expect(validateContent([level, level]).join('\n')).toContain('levels[1].id')
    expect(validateLevel({ ...level, available: [] }).join('\n')).toContain('level.available')
    expect(validateContent([level], { ...TOWERS, fake: {} }, {}).join('\n')).toContain('towers.fake')
    expect(validateContent([level], TOWERS, { ...ENEMIES, fox: null }).join('\n')).toContain('enemies.fox')
  })

  it('逐个指出价格、塔级、射速、减速、敌人速度和奖励的错误', () => {
    const towers = structuredClone(TOWERS)
    towers.nut.ranks.pop()
    towers.pod.ranks[0].cost = 0
    towers.pod.ranks[1].interval = 1.2
    towers.bell.ranks[1].slow = 1
    towers.nut.ranks[1].radius = -1
    const enemies = structuredClone(ENEMIES)
    enemies.fox.speed = 0
    enemies.puff.gold = -1
    const errors = validateContent([level], towers, enemies).join('\n')
    for (const field of [
      'nut.ranks 应有三级',
      'pod.ranks[0].cost',
      'pod.ranks[1].interval',
      'bell.ranks[1].slow',
      'nut.ranks[1].radius',
      'fox.speed',
      'puff.gold',
    ]) {
      expect(errors).toContain(field)
    }
  })
})

describe('道路、塔位与蜜晶', () => {
  const path = [
    { x: 0, y: 200 },
    { x: 1300, y: 200 },
  ]
  const road = { ...level, paths: [path], sites: [{ x: 600, y: 300 }] }

  it('分支可以从不同方向接近，同一关只在栗栗所在的终点扣灯火', () => {
    const fork = [{ x: 0, y: 100 }, { ...path[1] }]
    expect(validateLevel({ ...road, paths: [path, fork] })).toEqual([])
    fork[1].x -= 1
    expect(validateLevel({ ...road, paths: [path, fork] }).join(' ')).toContain('paths[1] 终点')
  })

  it('检查整段道路与塔心间距，拒绝退化路段和界外坐标', () => {
    expect(validateLevel(road)).toEqual([])
    for (const points of [[], [path[0]], [path[0], path[0]], [path[0], { x: 1700, y: 0 }]]) {
      expect(validateLevel({ ...road, paths: [points] }).join('\n')).toContain('paths[0]')
    }
    const sites = [
      { x: 650, y: 240 },
      { x: 655, y: 270 },
    ]
    const errors = validateLevel({ ...road, sites }).join('\n')
    expect(errors).toContain('距 paths[0] 中线不足')
    expect(errors).toContain('与 sites[0] 间距不足')
  })

  it('拦截道路全程打不到与首波无可用火力的地图', () => {
    const remote = { ...road, sites: [{ x: 600, y: 800 }] }
    expect(validateLevel(remote).join('\n')).toContain('paths[0]')
    const edge = { ...road, gold: 90, sites: [{ x: 600, y: 445 }] }
    expect(validateLevel(edge).join('\n')).toContain('waves[0]')
    expect(validateLevel({ ...edge, gold: 170, available: ['pod'] })).toEqual([])
  })

  it('允许清完一处再建塔接力，拒绝孤立的蜜晶群', () => {
    const chain = [{ x: 1000, y: 300, crystal }, { x: 800, y: 300, crystal }, ...road.sites]
    expect(validateLevel({ ...road, sites: chain })).toEqual([])
    const isolated = [...chain.slice(0, 2), { x: 400, y: 300 }]
    const errors = validateLevel({ ...road, sites: isolated })
    expect(errors).toHaveLength(2)
    expect(errors[0]).toContain('sites[0].crystal')
    expect(validateLevel({ ...road, sites: chain.slice(0, 2) }).join('\n')).toContain('初始空塔位')
  })

  it('蜜晶内的额外字段不能覆盖关卡塔位编号与位置', () => {
    const sites = [...road.sites, { x: 800, y: 300, crystal: { ...crystal, site: 0, x: 0 } }]
    const errors = validateLevel({ ...road, sites }).join('\n')
    expect(errors).toContain('sites[1].crystal.site')
    expect(errors).toContain('sites[1].crystal.x')
  })
})

describe('波次与出怪编排', () => {
  it('拒绝无敌人波、非法时间、未知种类、错误路径与超量出怪', () => {
    const check = (groups: unknown[]) =>
      validateLevel({ ...level, waves: [{ title: '首波', groups }] }).join('\n')
    expect(check([])).toContain('waves[0].groups')
    expect(check([null])).toContain('waves[0].groups[0]')
    for (const [key, value] of Object.entries({ path: 1, kind: 'toString', count: 0, at: -1, gap: 0.5 })) {
      expect(check([{ ...group, [key]: value }])).toContain(`waves[0].groups[0].${key}`)
    }
    expect(check([{ ...group, count: 500 }])).toBe('')
    expect(check([{ ...group, count: 500 }, group])).toContain('500')
    expect(check([{ ...group, at: Number.MAX_SAFE_INTEGER }])).toContain('溢出')
    expect(validateLevel({ ...level, waves: Array(51).fill(level.waves[0]) }).join('\n')).toContain('50 波')
  })
})
