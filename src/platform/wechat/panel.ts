import { TOWERS } from '../../core/content'
import type { Point, TowerKind } from '../../core/types'
import { drawSprite, type Pictures } from '../../rendering/atlas'
import type { pickerLayout } from '../../rendering/build-positions'
import { oval, type Pen, star } from '../../rendering/paint'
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
  round?: boolean
  tap: (() => void) | null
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

/** 在安全区内用逻辑像素绘制和判定触摸，塔的圆形图标与下方价签都可以点。 */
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
    return this.buttons.find((b) => {
      if (p.x < b.x || p.x >= b.x + b.width || p.y < b.y || p.y >= b.y + b.height) return false
      const r = b.width / 2
      return !b.round || Math.hypot(p.x - b.x - r, p.y - b.y - r) <= r
    })
  }

  button(
    id: string,
    x: number,
    y: number,
    width: number,
    title: string,
    tap: Button['tap'],
    detail = '',
    primary = false,
  ) {
    const c = this.c
    const height = detail ? 60 : 44
    this.buttons.push({ id, x, y, width, height, tap })
    const down = tap && this.pressed === id ? 3 : 0
    const color = tap ? ink : '#505050'
    slab(c, x, y, width, height, color)
    slab(c, x + 2, y + down + 2, width - 4, height - 8, !tap ? '#D1D1D1' : primary ? gold : cream)
    const cx = x + width / 2
    const cy = y + height / 2 - 2 + down
    label(c, title, cx, cy - (detail ? 8 : 0), 16, color)
    if (detail) label(c, detail, cx, cy + 12, 14, tap ? '#813f1c' : color)
  }

  buildMenu(
    art: Pictures,
    slots: ReturnType<typeof pickerLayout>,
    types: TowerKind[],
    funds: number,
    build: (type: TowerKind) => void,
  ) {
    const c = this.c
    for (const [index, box] of slots.entries()) {
      const type = types[index]
      const cost = TOWERS[type].ranks[0].cost
      const enabled = funds >= cost
      const tap = enabled ? () => build(type) : null
      const down = enabled && this.pressed === type ? 2 : 0
      const { left, top, width, height } = box
      const cx = left + width / 2
      const cy = top + width * 0.48 + down
      const r = width * 0.48
      // 圆形图标外的空白留给地图，允许直接切换木台。
      this.buttons.push({ id: type, x: left, y: top, width, height: width, round: true, tap })
      oval(c, cx, cy + 2 - down, r, r, enabled ? '#743917' : '#373737')
      oval(c, cx, cy, r, r, enabled ? '#55321b' : '#303030')
      oval(c, cx, cy, r * 0.93, r * 0.93, enabled ? '#ffc65b' : '#a8a8a8')
      oval(c, cx, cy, r * 0.84, r * 0.84, enabled ? '#fff3ca' : '#d5d5d5')
      c.save()
      if (!enabled) c.globalCompositeOperation = 'luminosity'
      drawSprite(c, art, type, cx, cy - width * 0.085, width * 0.77)
      c.restore()

      const price = String(cost)
      const font = Math.max(12, Math.round(width * 0.216))
      const w = Math.min(width, Math.max(width * 0.76, font * (1.8 + price.length * 0.63)))
      const h = Math.max(16, height * 0.29)
      const x = cx - w / 2
      const y = top + height - h
      this.buttons.push({ id: type, x, y, width: w, height: h, tap })
      slab(c, x, y + down, w, h, enabled ? '#4e2713' : '#282828')
      slab(c, x + 1, y + down + 1, w - 2, h - 2, enabled ? gold : '#a6a6a6')
      slab(c, x + 2, y + down + 2, w - 4, h - 4, enabled ? '#783c18' : '#303030')
      const baseline = y + down + h / 2
      c.save()
      if (!enabled) c.globalCompositeOperation = 'luminosity'
      drawSprite(c, art, 'coin', cx - font * (price.length * 0.3 + 0.1), baseline, font)
      c.restore()
      label(c, price, cx + font * 0.58, baseline, font, enabled ? cream : '#dedede')
    }
  }

  resources(art: Pictures, hearts: number, goldAmount: number, sparks: number, dragging: boolean) {
    const c = this.c
    const w = this.span - 106
    slab(c, this.margin, 2, w, 40, ink)
    const heartX = this.margin + w * 0.15
    drawSprite(c, art, 'heart', heartX - 11, 22, 22)
    label(c, String(hearts), heartX + 12, 22, 16)
    drawSprite(c, art, 'coin', this.coinX, 22, 22)
    label(c, String(goldAmount), this.coinX + 30, 22, 16, gold)

    // 萤火的命中区域和取消区重合，拖出后仍能在原处看到余量。
    const x = this.margin + w * 0.84
    const width = Math.min(w * 0.32, 82)
    const left = x - width / 2
    this.buttons.push({ id: 'spark', x: left, y: 0, width, height: 44, tap: null })
    slab(c, left, 0, width, 44, ink)
    slab(c, left + 2, 2, width - 4, 38, dragging ? '#B63528' : sparks ? gold : '#D1D1D1')
    const color = dragging ? cream : sparks ? ink : '#505050'
    drawSprite(c, art, 'spark', x - 11, 14, 21)
    label(c, String(sparks), x + 11, 14, 16, color)
    label(c, dragging ? '取消' : sparks ? '拖动' : '萤火', x, 32, 13, color)
  }

  hint(text: string, inDeck = false) {
    if (!text) return
    if (inDeck) {
      const w = this.slot * 3 - 6
      slab(this.c, this.margin, this.deck, w, 60, ink)
      label(this.c, text, this.margin + w / 2, this.deck + 30, 15, cream, w - 16)
      return
    }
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
    label(this.c, '保卫郭郭', this.center, y - 10, 28)
    label(this.c, error || '正在点亮草甸…', this.center, y + 28, 16)
    if (error) this.button('retry', this.center - 60, y + 62, 120, '重新加载', retry, '', true)
  }
}
