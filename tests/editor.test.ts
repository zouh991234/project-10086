import { describe, expect, it } from 'vitest'
import { LEVELS, TOWERS } from '../src/core/content'
import { towerProfile } from '../src/core/matchups'
import { ENEMY_IDS, TOWER_IDS } from '../src/core/types'
import { validateLevel } from '../src/core/validate'
import {
  Draft,
  canRemove,
  locate,
  maps,
  movePoint,
  place,
  referencingWave,
  removePath,
  removePoint,
  selected,
} from '../src/editor/draft'
import { testBattle } from '../src/editor/trial'

const meadow = LEVELS[0]

describe('关卡工坊 · 导入、导出与历史', () => {
  it('登记的十张底图都能逐关打开，原图、路线、编队、塔种与预览状态随关卡切换', () => {
    expect(maps).toHaveLength(10)
    expect(new Set(LEVELS.map((level) => level.theme)).size).toBe(2)
    const draft = new Draft(meadow)
    for (const level of LEVELS) {
      Object.assign(draft.cursor, {
        tab: 'waves', path: draft.level.paths.length - 1, node: 1, site: draft.level.sites.length - 1,
        wave: draft.level.waves.length - 1, tower: 2, grade: 3,
      })
      const before = structuredClone(draft.cursor)
      expect(draft.open(JSON.stringify(level))).toEqual([])
      expect(draft.cursor).toEqual({ tab: 'map', path: 0, node: 0, site: null, wave: 0, tower: 0, grade: 1 })
      expect(selected(draft.level, draft.cursor)).toEqual(level.paths[0][0])
      expect(draft.level.available).toHaveLength(3)
      expect(JSON.parse(draft.exportJson() ?? 'null')).toEqual(level)
      draft.undo()
      expect(draft.cursor).toEqual(before)
      draft.redo()
      expect(draft.level).toEqual(level)
    }
  })

  it('一至三种塔保留选择顺序，四种或仅有辅助塔时拒绝导入与导出', () => {
    const draft = new Draft(meadow)
    for (const available of [['quill'], ['fan', 'prism'], ['volt', 'wax', 'quill']]) {
      expect(draft.open(JSON.stringify({ ...meadow, available }))).toEqual([])
      expect(JSON.parse(draft.exportJson() ?? 'null').available).toEqual(available)
    }
    for (const available of [[], ['fan'], ['quill', 'nut', 'wax', 'prism']]) {
      expect(draft.open(JSON.stringify({ ...meadow, available }))[0]).toContain('level.available')
      expect(draft.level.available).toEqual(['volt', 'wax', 'quill'])
    }
    draft.change((level) => { level.available.push('pod') })
    expect(draft.exportJson()).toBeNull()
    expect(draft.errors[0]).toContain('level.available')
  })

  it('导入坏文件不覆盖草稿和撤销历史，也不从未登记的名称查找底图', () => {
    const draft = new Draft(meadow)
    draft.change((level) => { level.gold = 250 })
    expect(draft.open('{')[0]).toContain('JSON')
    expect(draft.open('null')[0]).toContain('level')
    expect(draft.open(JSON.stringify({ ...meadow, map: 'unregistered' }))[0]).toContain('level.map')
    expect(draft.open(JSON.stringify({ ...meadow, gold: 10 }))[0]).toContain('level.gold')
    expect(draft.level.gold).toBe(250)
    draft.undo()
    expect(draft.level).toEqual(meadow)
    expect(draft.canUndo).toBe(false)
  })

  it('往返保存编队与起始资源，导入有效文件本身也能撤销', () => {
    const draft = new Draft(meadow)
    draft.change((level) => {
      level.name = '<b>草稿</b>'
      level.gold = 400
      level.hearts = 5
      level.hpScale = 1.35
      level.breakTicks = 60
      level.waves[0].groups[0] = { kind: 'turtle', count: 3, at: 61, gap: 15, path: 0 }
    })
    const source = draft.exportJson()
    if (!source) throw new Error(draft.errors.join('\n'))
    expect(validateLevel(JSON.parse(source))).toEqual([])
    const copy = new Draft(meadow)
    expect(copy.open(source)).toEqual([])
    expect(copy.level).toEqual(draft.level)
    copy.undo()
    expect(copy.level).toEqual(meadow)
    copy.redo()
    expect(copy.level.name).toBe('<b>草稿</b>')
  })

  it('一次连续输入撤销一次，撤销后新建分支不再重做旧输入', () => {
    const draft = new Draft(meadow)
    draft.cursor.tab = 'rules'
    const input = Symbol()
    for (const n of [2, 28, 280]) draft.change((level) => { level.gold = n }, input)
    expect(draft.errors).toEqual([])
    draft.cursor.tab = 'map'
    draft.undo()
    expect(draft.cursor.tab).toBe('rules')
    expect(draft.canUndo).toBe(false)
    expect(draft.canRedo).toBe(true)
    draft.change((level) => { level.gold = 500 })
    expect(draft.canRedo).toBe(false)
    expect(meadow.gold).toBe(180)
  })

  it('草稿允许尚未修完的冲突，导出前重新校验并可定位到错误位置', () => {
    const draft = new Draft(meadow)
    draft.change((level) => {
      level.waves[4].groups[1].gap = 0
      level.paths[0][12].x = -1
    })
    expect(draft.exportJson()).toBeNull()
    const [path, wave] = draft.errors
    locate(path, draft.cursor)
    expect(draft.cursor).toMatchObject({ tab: 'map', path: 0, node: 12, site: null })
    locate(wave, draft.cursor)
    expect(draft.cursor).toMatchObject({ tab: 'waves', wave: 4 })
    draft.undo()
    draft.change((level) => { level.sites[3] = { ...level.sites[0] } })
    locate(draft.errors[0], draft.cursor)
    expect(draft.cursor).toMatchObject({ tab: 'map', site: 3 })
    draft.undo()
    expect(draft.errors).toEqual([])
    expect(draft.exportJson()).not.toBeNull()
  })
})

describe('关卡工坊 · 地图与入口', () => {
  it('多路共用一个终点，移动、单轴改值与撤销同步所有路线，仍能独立修改普通节点', () => {
    const source = LEVELS.find((level) => level.id === 'sanctum')
    if (!source) throw new Error('缺少星灯古树')
    const draft = new Draft(source)
    const path = 1
    const route = source.paths[path]
    const node = route.length - 1
    const goal = route[node]
    const first = { x: goal.x - 3, y: goal.y + 2 }
    Object.assign(draft.cursor, { path, node })
    expect(canRemove(draft.level, draft.cursor)).toBe(false)
    draft.change(removePoint)
    expect(draft.level).toEqual(source)
    draft.change((level, cursor) => movePoint(level, cursor, first))
    draft.change((level, cursor) => movePoint(level, cursor, { x: first.x + 1 }))
    for (const points of draft.level.paths) expect(points.at(-1)).toEqual({ x: first.x + 1, y: first.y })
    expect(draft.errors).toEqual([])
    draft.undo()
    for (const points of draft.level.paths) expect(points.at(-1)).toEqual(first)
    draft.undo()
    expect(draft.level).toEqual(source)
    draft.cursor.node--
    expect(canRemove(draft.level, draft.cursor)).toBe(true)
    draft.change((level, cursor) => movePoint(level, cursor, { x: 100 }))
    expect(draft.level.paths[path][node - 1].x).toBe(100)
    expect(draft.level.paths[0]).toEqual(source.paths[0])
    for (const points of draft.level.paths) expect(points.at(-1)).toEqual(goal)
  })

  it('插点、拖移、删除只修改副本，撤销时定位到刚才的节点', () => {
    const draft = new Draft(meadow)
    const a = { x: 133, y: 365 }
    draft.change(place('node', a))
    expect(selected(draft.level, draft.cursor)).toEqual(a)
    draft.change((level, cursor) => { selected(level, cursor).x = 134 })
    draft.change(removePoint)
    expect(draft.level).toEqual(meadow)
    draft.undo()
    expect(selected(draft.level, draft.cursor)).toEqual({ x: 134, y: 365 })
    draft.undo()
    expect(selected(draft.level, draft.cursor)).toEqual(a)
    draft.undo()
    expect(draft.cursor.node).toBe(0)
    expect(draft.level).toEqual(meadow)
  })

  it('新蜜晶占一处塔位，射程不足时不能导出，修正后仍可删除', () => {
    const draft = new Draft(meadow)
    draft.change(place('crystal', { x: 10, y: 900 }))
    expect(draft.errors[0]).toContain('没有可清障的塔位')
    expect(draft.exportJson()).toBeNull()
    draft.change((level, cursor) => {
      Object.assign(selected(level, cursor), { x: 755, y: 536 })
    })
    expect(draft.errors).toEqual([])
    expect(draft.level.sites.at(-1)?.crystal).toEqual({ hp: 144, gold: 45 })
    draft.change(removePoint)
    expect(draft.level).toEqual(meadow)
  })

  it('删除空闲入口同步校正后续编队，不能删掉在用入口或路径的最后两点', () => {
    const draft = new Draft(meadow)
    draft.change(place('entry', { x: 114, y: 754 }))
    draft.change(removePoint)
    expect(draft.level.paths[1]).toHaveLength(2)
    draft.change(place('entry', { x: 117, y: 760 }))
    draft.change(place('node', { x: 1257, y: 793 }))
    draft.change((level) => { level.waves[2].groups[1].path = 2 })
    expect(referencingWave(draft.level, 2)).toBe(2)
    draft.change(removePath)
    expect(draft.level.paths).toHaveLength(3)
    draft.cursor.path = 1
    draft.change(removePath)
    expect(draft.level.paths).toHaveLength(2)
    expect(draft.level.waves[2].groups[1].path).toBe(1)
    expect(draft.level.paths[1][0]).toEqual({ x: 117, y: 760 })
    expect(draft.errors).toEqual([])
    draft.undo()
    expect(draft.level.waves[2].groups[1].path).toBe(2)
    expect(draft.level.paths).toHaveLength(3)
  })
})

describe('关卡工坊 · 真实战斗试跑', () => {
  it.each(LEVELS)('$name 的每波均能独立试跑，编队从配置入口出发，首笔建造不回写关卡', (level) => {
    const draft = new Draft(level)
    const site = level.sites.findIndex((spot) => !spot.crystal)
    const kind = level.available.find((id) => TOWERS[id].ranks[0].cost <= level.gold)
    if (!kind) throw new Error('开场无法建塔')
    for (const [index, wave] of level.waves.entries()) {
      const game = testBattle(draft.level, index)
      expect(game.level.waves).toEqual([wave])
      expect(game.level.waves[0]).not.toBe(draft.level.waves[index])
      expect(game.crystals).toHaveLength(level.sites.filter((spot) => spot.crystal).length)
      const first = Math.min(...wave.groups.map((group) => group.at))
      for (let tick = 0; tick <= first; tick++) game.step()
      expect(game.enemies.map(({ kind, path }) => ({ kind, path }))).toEqual(
        wave.groups.filter((group) => group.at === first).map(({ kind, path }) => ({ kind, path })),
      )
      expect(game.command({ op: 'build', site, kind }).ok).toBe(true)
      expect(game.gold).toBe(level.gold - TOWERS[kind].ranks[0].cost)
    }
    expect(draft.level).toEqual(level)
    expect(draft.canUndo).toBe(false)
  })

  it('八种塔与十二种敌人可编入自定义草稿，试跑支持分裂子代和辅助塔', () => {
    const draft = new Draft(meadow)
    draft.change((level) => {
      level.gold = 1000
      level.waves[0].groups = ENEMY_IDS.map((kind) => ({ kind, count: 1, at: 0, gap: 1, path: 0 }))
    })
    for (const kind of TOWER_IDS) {
      draft.change((level) => {
        level.available = towerProfile(kind).targets === 'both' ? [kind] : [kind, 'pod']
      })
      expect(draft.errors).toEqual([])
      const saved = draft.exportJson()
      const game = testBattle(draft.level, 0)
      expect(game.command({ op: 'build', site: 0, kind }).ok).toBe(true)
      game.step()
      expect(game.enemies.map((enemy) => enemy.kind)).toEqual(ENEMY_IDS)
      expect(draft.exportJson()).toBe(saved)
    }
  })

  it('单波按改派入口与时间出怪，初始资源来自草稿，消耗与结算不会改写草稿', () => {
    const draft = new Draft(meadow)
    draft.change(place('entry', { x: 114, y: 754 }))
    draft.change(place('node', { x: 1257, y: 793 }))
    draft.change((level) => {
      level.gold = 300
      level.hearts = 1
      level.waves[3].groups = [{ kind: 'fox', path: 1, count: 1, at: 5, gap: 12 }]
    })
    expect(draft.errors).toEqual([])
    const before = draft.exportJson()
    const game = testBattle(draft.level, 3)
    expect(game.level.waves).toHaveLength(1)
    expect(game.gold).toBe(300)
    expect(game.command({ op: 'build', site: 0, kind: 'pod' }).ok).toBe(true)
    expect(game.gold).toBe(210)
    for (let i = 0; i < 5; i++) game.step()
    expect(game.enemies).toHaveLength(0)
    game.step()
    expect(game.enemies[0]).toMatchObject({ path: 1, kind: 'fox' })
    for (let i = 0; i < 500; i++) game.step()
    expect(game.phase).toBe('lost')
    expect(draft.exportJson()).toBe(before)
    const full = testBattle(draft.level)
    expect(full.level.waves).toHaveLength(10)
    expect(full.level).not.toBe(draft.level)
    expect(full.gold).toBe(300)
    expect(full.hearts).toBe(1)
  })
})
