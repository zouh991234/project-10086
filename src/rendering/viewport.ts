import { type Point, WORLD } from '../core/types'

/** 世界始终保持同一套坐标。竖屏旋转地形，文字、角色和控制条继续朝上。 */
export class Viewport {
  readonly vertical: boolean
  readonly sx: number
  readonly sy: number
  readonly scale: number
  readonly mapWidth: number
  readonly mapHeight: number
  readonly offsetX: number
  readonly offsetY: number

  constructor(
    readonly width: number,
    readonly height: number,
    insets?: { top: number; bottom: number; landscapeTop?: number; landscapeBottom?: number },
  ) {
    this.vertical = height > width * 1.1
    const maxWidth = this.vertical ? width : Math.min(width, height * 2.28)
    const bottom = this.vertical ? (insets?.bottom ?? Math.min(height * 0.19, 150)) : (insets?.landscapeBottom ?? 0)
    const top = this.vertical ? (insets?.top ?? Math.min(height * 0.082, 70)) : (insets?.landscapeTop ?? 0)
    const space = height - top - bottom
    this.mapHeight = Math.min(space, maxWidth * (this.vertical ? 1.95 : 0.735))
    this.mapWidth = Math.min(maxWidth, this.mapHeight * (this.vertical ? 0.98 : 2.28))
    this.offsetX = (width - this.mapWidth) / 2
    this.offsetY = top + (space - this.mapHeight) / 2
    this.sx = (this.vertical ? this.mapHeight : this.mapWidth) / WORLD.width
    this.sy = (this.vertical ? this.mapWidth : this.mapHeight) / WORLD.height
    this.scale = Math.sqrt(this.sx * this.sy)
  }

  project(p: Point): Point {
    if (this.vertical) {
      return { x: this.offsetX + this.mapWidth - p.y * this.sy, y: this.offsetY + p.x * this.sx }
    }
    return { x: this.offsetX + p.x * this.sx, y: this.offsetY + p.y * this.sy }
  }

  unproject(p: Point): Point {
    if (this.vertical) {
      return { x: (p.y - this.offsetY) / this.sx, y: (this.mapWidth - p.x + this.offsetX) / this.sy }
    }
    return { x: (p.x - this.offsetX) / this.sx, y: (p.y - this.offsetY) / this.sy }
  }

  place(ctx: CanvasRenderingContext2D) {
    ctx.translate(this.offsetX, this.offsetY)
    if (this.vertical) {
      ctx.translate(this.mapWidth, 0)
      ctx.rotate(Math.PI / 2)
    }
    ctx.scale(this.sx, this.sy)
  }
}
