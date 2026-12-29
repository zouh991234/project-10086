import type { Point } from '../core/types'

export type Pen = CanvasRenderingContext2D
export const TAU = Math.PI * 2

export function oval(c: Pen, x: number, y: number, a: number, b: number, color: string | CanvasGradient) {
  c.fillStyle = color
  c.beginPath()
  c.ellipse(x, y, a, b, 0, 0, TAU)
  c.fill()
}

export function halo(c: Pen, x: number, y: number, r: number, color: string) {
  const glow = c.createRadialGradient(x, y, 0, x, y, r)
  glow.addColorStop(0, color)
  glow.addColorStop(1, 'rgba(255,243,130,0)')
  oval(c, x, y, r, r, glow)
}

export function star(c: Pen, x: number, y: number, r: number, color: string, points = 4) {
  c.fillStyle = color
  c.beginPath()
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points
    const length = i % 2 ? r * (points === 4 ? 0.33 : 0.55) : r
    c.lineTo(x + Math.sin(a) * length, y - Math.cos(a) * length)
  }
  c.closePath()
  c.fill()
}

export function shadow(c: Pen, x: number, y: number, width: number) {
  oval(c, x + 0.045 * width, y, width * 0.47, width * 0.155, 'rgba(36,59,24,.22)')
  oval(c, x + 0.02 * width, y, width * 0.36, width * 0.1, 'rgba(41,47,21,.22)')
}

export function reticle(c: Pen, x: number, y: number, r: number, time: number) {
  c.save()
  c.translate(x, y)
  c.rotate(time * 0.0014)
  c.lineCap = 'round'
  for (let pass = 0; pass <= 1; pass++) {
    c.strokeStyle = pass ? '#fff7ba' : '#c2381c'
    c.lineWidth = r * (pass ? 0.082 : 0.17)
    c.beginPath()
    for (let i = 0; i < 4; i++) {
      c.rotate(Math.PI / 2)
      c.moveTo(r, 0)
      c.arc(0, 0, r, 0, Math.PI / 6)
      c.moveTo(r, 0)
      c.arc(0, 0, r, 0, -Math.PI / 6, true)
      c.moveTo(r * 0.8, 0)
      c.lineTo(r * 1.14, 0)
    }
    c.stroke()
  }
  c.restore()
}

export function gauge(c: Pen, x: number, y: number, w: number, ratio: number, color: string) {
  const h = Math.max(4.5, w * 0.137)
  const inset = Math.max(1, h * 0.21)
  c.fillStyle = '#452819'
  c.beginPath()
  c.roundRect(x - w / 2, y, w, h, h / 2)
  c.fill()
  const remaining = Math.max(inset, (w - inset * 2) * ratio)
  c.fillStyle = color
  c.beginPath()
  c.roundRect(x - w / 2 + inset, y + inset, remaining, h - inset * 2, h / 2)
  c.fill()
}

export function flag(c: Pen, text: string, p: Point, size: number, fill: string, outline = '#572f1e') {
  c.font = `900 ${size}px "Microsoft YaHei", system-ui, sans-serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineWidth = size * 0.22
  c.strokeStyle = outline
  c.fillStyle = fill
  c.strokeText(text, p.x, p.y)
  c.fillText(text, p.x, p.y)
}
