import type { HeroId } from '../core/hero'
import type { Level } from '../core/types'
import { frames, type Pictures } from '../rendering/atlas'

// 每关只解码这局实际会用的图集，选关预览单独用缩略图。
export function battleArt(level: Level, leader?: HeroId) {
  const keys = new Set([
    'actors',
    'tokens',
    'thumbs/guardians',
    level.map,
    'ranks',
    'guardians-cast',
    'guardians-hurt',
  ])
  if (leader === 'king') {
    keys.add('thumbs/king')
    keys.add('thumbs/king-awm')
  }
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

// 英雄与小兽在动作图未到时先画站姿，高清英雄与海报仅在打开相关面板时加载。
const motionSheets = new Set([
  'guardians-cast',
  'guardians-hurt',
  'thumbs/king',
  'thumbs/king-awm',
  'stride',
  'springs',
  'wings',
])

export function battleLayers(level: Level, leader?: HeroId) {
  const all = battleArt(level, leader)
  const required = all.filter((name) => !motionSheets.has(name))
  const motion = all.filter((name) => motionSheets.has(name))
  // 全新布阵只有一级塔和空木台。已有布局或续局仍须等全部静态图到齐。
  const opening = required.filter((name) => name !== 'ranks')
  return { all, required, opening, motion }
}

type PendingImage = { task: Promise<void>; image: HTMLImageElement; timeout?: AbortSignal }

export class ArtLibrary {
  readonly pictures: Pictures = {}
  private pending = new Map<string, PendingImage>()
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

  loadRanks(timeout: AbortSignal) {
    return this.request('ranks', 'auto', timeout)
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

  private request(name: string, priority: 'auto' | 'low', timeout?: AbortSignal) {
    this.wanted.add(name)
    if (this.pictures[name]) return Promise.resolve()
    const pending = this.pending.get(name)
    if (pending) {
      if (priority === 'low') return pending.task
      // 超时后仍可收下迟到的图。玩家重试才取消旧传输，下一轮再用同一地址取图，
      // 避免浏览器合并到挂起的请求。预读和当前操作仍共用同一张图。
      if (pending.timeout?.aborted) {
        const { image } = pending
        const src = image.src
        image.removeAttribute('src')
        image.fetchPriority = priority
        setTimeout(() => {
          image.src = src
        }, 0)
      }
      pending.timeout = timeout
      return pending.task
    }
    const image = new Image()
    const task = new Promise<void>((resolve, reject) => {
      image.fetchPriority = priority
      image.onload = () => {
        // 迟到的图片只有在当前场景也需要时才保留。
        if (this.wanted.has(name)) this.pictures[name] = image
        resolve()
      }
      image.onerror = () => reject(new Error(`无法载入插画 ${name}`))
      image.src = new URL(`art/${name}.webp`, document.baseURI).href
    }).finally(() => this.pending.delete(name))
    this.pending.set(name, { task, image, timeout })
    return task
  }
}
