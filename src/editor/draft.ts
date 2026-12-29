import { LEVELS } from '../core/content'
import type { Grade, Level, Point } from '../core/types'
import { validateLevel } from '../core/validate'

export type Tab = 'map' | 'waves' | 'rules'
export type Tool = 'select' | 'node' | 'entry' | 'site' | 'crystal'
export interface Cursor {
  tab: Tab
  path: number
  node: number
  site: number | null
  wave: number
  tower: number
  grade: Grade
}

interface Snapshot {
  level: Level
  cursor: Cursor
}

export type Edit = (level: Level, cursor: Cursor) => void

export const maps = [...new Set(LEVELS.map((level) => level.map))]

function check(value: unknown): string[] {
  const errors = validateLevel(value)
  if (!errors.length && !maps.includes((value as Level).map)) {
    errors.push(`level.map 没有登记这个底图，可选底图为 ${maps.join('、')}`)
  }
  return errors
}

function initial(): Cursor {
  return { tab: 'map', path: 0, node: 0, site: null, wave: 0, tower: 0, grade: 1 }
}

/** 选中对象随内容一起回退，切换面板和单纯点选不占用撤销次数。 */
export class Draft {
  level: Level
  cursor = initial()
  errors: string[]
  private past: Snapshot[] = []
  private future: Snapshot[] = []
  private input?: symbol

  constructor(level: Level) {
    this.level = structuredClone(level)
    this.errors = check(level)
  }

  get canUndo() {
    return this.past.length > 0
  }

  get canRedo() {
    return this.future.length > 0
  }

  private snapshot(): Snapshot {
    return { level: this.level, cursor: { ...this.cursor } }
  }

  private restore(snapshot: Snapshot) {
    this.level = snapshot.level
    Object.assign(this.cursor, snapshot.cursor)
    this.errors = check(this.level)
    this.input = undefined
  }

  private commit(next: Snapshot, input?: symbol) {
    if (!input || this.input !== input) {
      this.past.push(this.snapshot())
      if (this.past.length > 100) this.past.shift()
    }
    this.future.length = 0
    this.restore(next)
    this.input = input
  }

  change(edit: Edit, input?: symbol) {
    const next = structuredClone(this.snapshot())
    edit(next.level, next.cursor)
    this.commit(next, input)
  }

  undo() {
    const previous = this.past.pop()
    if (!previous) return
    this.future.push(this.snapshot())
    this.restore(previous)
  }

  redo() {
    const next = this.future.pop()
    if (!next) return
    this.past.push(this.snapshot())
    this.restore(next)
  }

  open(source: string): string[] {
    let parsed: unknown
    try {
      parsed = JSON.parse(source)
    } catch (error) {
      return [`无法解析 JSON。请检查引号、逗号与括号。${error instanceof Error ? error.message : ''}`]
    }
    const errors = check(parsed)
    if (!errors.length) this.commit({ level: parsed as Level, cursor: initial() })
    return errors
  }

  exportJson(): string | null {
    this.errors = check(this.level)
    return this.errors.length ? null : `${JSON.stringify(this.level, null, 2)}\n`
  }
}

export function selected(level: Level, cursor: Cursor): Point {
  return cursor.site === null ? level.paths[cursor.path][cursor.node] : level.sites[cursor.site]
}

function sharedGoal(level: Level, cursor: Cursor) {
  return level.paths.length > 1 && cursor.site === null && cursor.node === level.paths[cursor.path].length - 1
}

/** 所有路线守护同一盏星灯。预览、拖动、方向键和坐标输入都更新同一组终点。 */
export function movePoint(level: Level, cursor: Cursor, change: Partial<Point>) {
  if (sharedGoal(level, cursor)) {
    for (const path of level.paths) Object.assign(path[path.length - 1], change)
  } else Object.assign(selected(level, cursor), change)
}

export function place(tool: Exclude<Tool, 'select'>, point: Point): Edit {
  return (level, cursor) => {
    cursor.tab = 'map'
    if (tool === 'entry') {
      const main = level.paths[0]
      cursor.path = level.paths.push([point, { ...main[main.length - 1] }]) - 1
      cursor.node = 0
      cursor.site = null
    } else if (tool === 'node') {
      const path = level.paths[cursor.path]
      cursor.node = Math.min(cursor.node + 1, path.length - 1)
      path.splice(cursor.node, 0, point)
      cursor.site = null
    } else {
      const crystal = tool === 'crystal' ? { crystal: { hp: 144, gold: 45 } } : {}
      cursor.site = level.sites.push({ ...point, ...crystal }) - 1
    }
  }
}

export function canRemove(level: Level, cursor: Cursor) {
  if (cursor.site !== null) return level.sites.length > 1
  return level.paths[cursor.path].length > 2 && !sharedGoal(level, cursor)
}

export const removePoint: Edit = (level, cursor) => {
  if (!canRemove(level, cursor)) return
  if (cursor.site === null) {
    const path = level.paths[cursor.path]
    path.splice(cursor.node, 1)
    cursor.node = Math.min(cursor.node, path.length - 1)
  } else {
    level.sites.splice(cursor.site, 1)
    cursor.site = Math.min(cursor.site, level.sites.length - 1)
  }
}

export function referencingWave(level: Level, path: number) {
  return level.waves.findIndex((wave) => wave.groups.some((group) => group.path === path))
}

/** 已被编队使用的入口必须先在波次中改派。后方入口随数组前移，同步修正引用。 */
export const removePath: Edit = (level, cursor) => {
  if (level.paths.length === 1 || referencingWave(level, cursor.path) !== -1) return
  level.paths.splice(cursor.path, 1)
  for (const wave of level.waves) {
    for (const group of wave.groups) {
      if (group.path > cursor.path) group.path--
    }
  }
  cursor.path = Math.min(cursor.path, level.paths.length - 1)
  cursor.node = 0
}

export function locate(error: string, cursor: Cursor) {
  const [, key, index, node] = /^level\.(\w+)(?:\[(\d+)\])?(?:\[(\d+)\])?/.exec(error) ?? []
  if (key === 'paths' || key === 'sites') {
    cursor.tab = 'map'
    cursor.site = key === 'sites' ? Number(index ?? 0) : null
    if (key === 'paths') {
      cursor.path = Number(index)
      cursor.node = Number(node ?? 0)
    }
  } else if (key === 'waves') {
    cursor.tab = 'waves'
    cursor.wave = Number(index ?? 0)
  } else {
    cursor.tab = 'rules'
  }
}
