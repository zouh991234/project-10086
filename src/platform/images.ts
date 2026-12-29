import type { Level } from '../core/types'
import { frames, type Pictures } from '../rendering/atlas'

// 每关只解码这局实际会用的图集，选关预览单独用缩略图。
export function battleArt(level: Level) {
  const keys = new Set(['actors', 'ranks', 'tokens', 'lili', level.map])
  if (level.theme === '月露菌林') keys.add('relays')
  for (const kind of level.available) keys.add(frames[kind][0])
  for (const wave of level.waves) {
    for (const group of wave.groups) {
      keys.add(frames[group.kind][0])
      keys.add(frames[`${group.kind}0`][0])
      if (group.kind === 'moth') keys.add(frames.bud0[0])
    }
  }
  return [...keys]
}

// drawHero、drawEnemy 在动作图未到时能直接画静态角色。升塔和精英会用到 ranks，必须先备齐。
const motionSheets = new Set(['lili', 'stride', 'springs', 'wings'])

export function battleLayers(level: Level) {
  const all = battleArt(level)
  const required = all.filter((name) => !motionSheets.has(name))
  const motion = all.filter((name) => motionSheets.has(name))
  return { all, required, motion }
}

export class ArtLibrary {
  readonly pictures: Pictures = {}
  private pending = new Map<string, Promise<void>>()
  private wanted = new Set<string>()

  keep(names = Object.keys(this.pictures)) {
    this.wanted = new Set(names)
    for (const key of Object.keys(this.pictures)) {
      if (!this.wanted.has(key)) delete this.pictures[key]
    }
  }

  async load(...names: string[]) {
    await Promise.all(names.map((name) => this.request(name, 'auto')))
  }

  // 营地预读和动作图一次只取一张。切换场景后，不再发出上一批剩余的请求。
  async preload(names: string[]) {
    const scene = this.wanted
    for (const name of names) {
      if (this.wanted !== scene) return
      try {
        await this.request(name, 'low')
      } catch (error) {
        console.warn(error instanceof Error ? error.message : error)
      }
    }
  }

  private request(name: string, priority: 'auto' | 'low') {
    this.wanted.add(name)
    if (this.pictures[name]) return Promise.resolve()
    const pending = this.pending.get(name)
    if (pending) return pending
    const task = new Promise<void>((resolve, reject) => {
      const image = new Image()
      image.fetchPriority = priority
      image.onload = () => {
        // 迟到的图片只有在当前场景也需要时才保留。
        if (this.wanted.has(name)) this.pictures[name] = image
        resolve()
      }
      image.onerror = () => reject(new Error(`无法载入插画 ${name}`))
      image.src = new URL(`art/${name}.webp`, document.baseURI).href
    }).finally(() => this.pending.delete(name))
    this.pending.set(name, task)
    return task
  }
}
