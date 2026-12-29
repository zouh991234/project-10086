import type { Point } from '../../core/types'
import { drawSprite, type Pictures, type SpriteId } from '../../rendering/atlas'
import { type Pen, star } from '../../rendering/paint'
import type { Layout } from './host'

const ink = '#412718'
const cream = '#FFF3CA'
const gold = '#FFD65A'

interface Button {
  id: string
  x: number
  y: number
  width: number
  height: number
  tap(): void
}

export function slab(c: Pen, x: number, y: number, w: number, h: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.roundRect(x, y, w, h, 13)
  c.fill()
}

export function label(
  c: Pen,
  text: string,
  x: number,
  y: number,
  size: number,
  color = cream,
  maxWidth?: number,
) {
  c.fillStyle = color
  c.font = `bold ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`
  c.textBaseline = 'middle'
  c.textAlign = 'center'
  c.fillText(text, x, y, maxWidth)
}

/** 所有矩形都使用安全区内的逻辑像素。按钮沿用绘制时的矩形响应触摸。 */
export class Panel {
  private readonly buttons: Button[] = []
  readonly center: number
  readonly span: number
  readonly margin: number
  readonly slot: number
  readonly deck: number
  readonly coinX: number

  constructor(
    private c: Pen,
    layout: Layout,
    private pressed?: string,
  ) {
    this.center = layout.width / 2
    this.span = Math.min(layout.width - 12, 520)
    this.margin = this.center - this.span / 2
    this.slot = (this.span + 6) / 4
    this.deck = layout.height - 68
    this.coinX = this.margin + (this.span - 106) * 0.48 - 11
  }

  hit(p: Point) {
    return this.buttons.find((b) => p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height)
  }

  button(
    id: string,
    x: number,
    y: number,
    width: number,
    title: string,
    tap: () => void,
    detail = '',
    primary = false,
    icon?: { art: Pictures; name: SpriteId },
  ) {
    const c = this.c
    const height = detail ? 60 : 44
    this.buttons.push({ id, x, y, width, height, tap })
    const down = this.pressed === id ? 3 : 0
    slab(c, x, y, width, height, ink)
    slab(c, x + 2, y + down + 2, width - 4, height - 8, primary ? gold : cream)
    const cx = x + width / 2
    const cy = y + height / 2 - 2 + down
    if (icon) {
      drawSprite(c, icon.art, icon.name, cx, cy - 9, 32)
      drawSprite(c, icon.art, 'coin', cx - 16, cy + 16, 15)
      label(c, detail, cx + 7, cy + 16, 15, ink)
    } else {
      label(c, title, cx, cy - (detail ? 8 : 0), 16, ink)
      if (detail) label(c, detail, cx, cy + 12, 14, '#813f1c')
    }
  }

  card(
    index: number,
    id: string,
    title: string,
    detail: string,
    tap: () => void,
    primary = false,
    icon?: { art: Pictures; name: SpriteId },
  ) {
    this.button(
      id,
      this.margin + this.slot * index,
      this.deck,
      this.slot - 6,
      title,
      tap,
      detail,
      primary,
      icon,
    )
  }

  resources(art: Pictures, hearts: number, goldAmount: number, sparks: number) {
    const c = this.c
    const w = this.span - 106
    slab(c, this.margin, 2, w, 40, ink)
    const icons = ['heart', 'coin', 'spark'] as const
    const values = [hearts, goldAmount, sparks]
    for (const [i, part] of [0.15, 0.48, 0.84].entries()) {
      const x = this.margin + w * part
      drawSprite(c, art, icons[i], x - 11, 22, 22)
      label(c, String(values[i]), x + (i === 1 ? 19 : 12), 22, 16, i === 1 ? gold : cream)
    }
  }

  hint(text: string) {
    if (!text) return
    const w = Math.min(this.span, 28 + text.length * 15)
    slab(this.c, this.center - w / 2, this.deck - 36, w, 30, '#412718')
    label(this.c, text, this.center, this.deck - 20, 14, cream, w - 24)
  }

  banner(y: number, title: string, line: string, detail: string) {
    const w = Math.min(332, this.span)
    slab(this.c, this.center - w / 2, y - 98, w, 196, ink)
    slab(this.c, this.center - w / 2 + 4, y - 94, w - 8, 184, '#91471f')
    label(this.c, title, this.center, y - 59, 24, gold)
    label(this.c, line, this.center, y - 24, 16)
    label(this.c, detail, this.center, y + 4, 14)
  }

  loading(y: number, error: string, retry: () => void) {
    star(this.c, this.center, y - 70, 30, gold, 5)
    label(this.c, '芽灯小队', this.center, y - 10, 28)
    label(this.c, error || '正在点亮草甸…', this.center, y + 28, 16)
    if (error) this.button('retry', this.center - 60, y + 62, 120, '重新加载', retry, '', true)
  }
}
