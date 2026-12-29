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

export class ArtLibrary {
  readonly pictures: Pictures = {}
  private pending = new Map<string, Promise<void>>()
  private wanted = new Set<string>()

  keep(names: string[]) {
    this.wanted = new Set(names)
    for (const key of Object.keys(this.pictures)) {
      if (!names.includes(key)) delete this.pictures[key]
    }
  }

  async load(...names: string[]) {
    await Promise.all(
      names.map((name) => {
        this.wanted.add(name)
        if (this.pictures[name]) return Promise.resolve()
        let task = this.pending.get(name)
        if (!task) {
          task = new Promise<void>((resolve, reject) => {
            const image = new Image()
            image.onload = () => {
              // 慢网下营地预读可能晚于下一张地图完成。只留当前仍需使用的插图。
              if (this.wanted.has(name)) this.pictures[name] = image
              resolve()
            }
            image.onerror = () => reject(new Error(`无法载入插画 ${name}`))
            image.src = new URL(`art/${name}.webp`, document.baseURI).href
          }).finally(() => this.pending.delete(name))
          this.pending.set(name, task)
        }
        return task
      }),
    )
  }
}
