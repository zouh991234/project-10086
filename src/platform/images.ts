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

type PendingImage = {
  image: HTMLImageElement
  waiters: Set<(error?: Error) => void>
  retry: boolean
}

export class ArtLibrary {
  readonly pictures: Pictures = {}
  private pending = new Map<string, PendingImage>()
  private wanted = new Set<string>()
  private scene = new AbortController()

  keep(names = Object.keys(this.pictures)) {
    this.scene.abort()
    this.scene = new AbortController()
    this.wanted = new Set(names)
    for (const key of Object.keys(this.pictures)) {
      if (!this.wanted.has(key)) delete this.pictures[key]
    }
  }

  load(...names: string[]) {
    return this.loadScene(names)
  }

  async loadScene(names: readonly string[], signal?: AbortSignal) {
    await Promise.all(names.map((name) => this.request(name, 'auto', signal)))
  }

  // 玩家可以继续等待，也可以只重发当前画面还缺的图片，不影响已就绪的资源。
  retry(names: readonly string[]) {
    for (const name of names) {
      const pending = this.pending.get(name)
      if (!pending) continue
      // 营地首图还被页面预加载持有。只撤下同一张图的提示，否则浏览器会合并到旧请求。
      for (const preload of document.querySelectorAll<HTMLLinkElement>('link[rel=preload][as=image]')) {
        if (preload.href === pending.image.src) preload.remove()
      }
      this.restart(name, pending)
    }
  }

  private restart(name: string, pending: PendingImage) {
    const { image } = pending
    const src = image.src
    if (!src) return
    pending.retry = false
    image.removeAttribute('src')
    image.fetchPriority = 'auto'
    // 留出一次事件循环，让浏览器先取消同一地址上的旧请求。
    setTimeout(() => {
      if (this.pending.get(name) === pending) image.src = src
    }, 0)
  }

  loadRanks(signal: AbortSignal) {
    return this.request('ranks', 'auto', signal)
  }

  // 营地预读和动作图一次只取一张。切换场景后，不再发出上一批剩余的请求。
  async preload(names: string[]) {
    const { signal } = this.scene
    for (const name of names) {
      if (signal.aborted) return
      try {
        await this.request(name, 'low', signal)
      } catch (error) {
        console.warn(error instanceof Error ? error.message : error)
      }
    }
  }

  private request(name: string, priority: 'auto' | 'low', signal?: AbortSignal) {
    if (signal?.aborted) return Promise.resolve()
    this.wanted.add(name)
    if (this.pictures[name]) return Promise.resolve()
    const pending = this.pending.get(name) ?? this.start(name, priority)
    if (priority === 'auto' && pending.retry) this.restart(name, pending)

    // 未完成的 Promise 无法移除单个 then。按使用者登记，在离场时立即摘下等待的回调。
    return new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        pending.waiters.delete(finish)
        signal?.removeEventListener('abort', cancel)
        if (error) reject(error)
        else resolve()
      }
      const cancel = () => {
        if (signal?.reason?.name === 'TimeoutError') pending.retry = true
        finish()
      }
      pending.waiters.add(finish)
      signal?.addEventListener('abort', cancel, { once: true })
    })
  }

  private start(name: string, priority: 'auto' | 'low') {
    const image = new Image()
    const pending: PendingImage = { image, waiters: new Set(), retry: false }
    const settle = (error?: Error) => {
      this.pending.delete(name)
      image.onload = image.onerror = null
      for (const finish of pending.waiters) finish(error)
    }
    image.fetchPriority = priority
    image.onload = () => {
      if (this.wanted.has(name)) this.pictures[name] = image
      settle()
    }
    image.onerror = () => settle(new Error(`无法载入插画 ${name}`))
    this.pending.set(name, pending)
    image.src = new URL(`art/${name}.webp`, document.baseURI).href
    return pending
  }
}
