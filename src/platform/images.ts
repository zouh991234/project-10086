import type { Pictures } from '../rendering/atlas'

export class ArtLibrary {
  readonly pictures: Pictures = {}
  private pending = new Map<string, Promise<void>>()

  async load(...names: string[]) {
    await Promise.all(
      names.map((name) => {
        if (this.pictures[name]) return Promise.resolve()
        let task = this.pending.get(name)
        if (!task) {
          task = new Promise<void>((resolve, reject) => {
            const image = new Image()
            image.onload = () => {
              this.pictures[name] = image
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
