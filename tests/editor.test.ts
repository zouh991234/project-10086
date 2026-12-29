import { describe, expect, it } from 'vitest'
import { LEVELS } from '../src/core/content'
import { validateLevel } from '../src/core/validate'
import {
  Draft,
  locate,
  place,
  referencingWave,
  removePath,
  removePoint,
  selected,
} from '../src/editor/draft'
import { testBattle } from '../src/editor/trial'

const meadow = LEVELS[0]

describe('关卡工坊 · 导入、导出与历史', () => {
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
