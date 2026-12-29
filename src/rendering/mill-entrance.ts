import { type Combat, HZ, type Level } from '../core/types'
import type { Pictures } from './atlas'
import { halo, oval, type Pen } from './paint'
import type { Viewport } from './viewport'

type Entrance = { wave: number; at: number }

export function millEntrance(level: Level): Entrance | undefined {
  if (level.id !== 'mill' || level.map !== 'mill') return
  const index = level.waves.findIndex((wave) => wave.groups.some((group) => group.path === 1))
  if (index < 0) return
  const groups = level.waves[index].groups.filter((group) => group.path === 1)
  return { wave: index + 1, at: Math.min(...groups.map((group) => group.at)) }
}

const preview = { arrows: 0.72, glow: 0, opening: 0 }
const opened = { arrows: 0, glow: 0, opening: 1 }

export function millEntranceFrame(gate: Entrance, game: Combat, motion: boolean) {
  // 歇息时先标出下一波的新路线。提前开波和倒计时结束都沿用这组箭头。
  if (game.wave < gate.wave) {
    if (game.wave + 1 === gate.wave && game.phase === 'break') return preview
    return
  }
  if (game.wave > gate.wave || game.phase !== 'active') return opened
  // 开波后的下一步才是编队偏移 0。按步号还原门的状态，暂停、转屏和续玩都不会重播。
  const age = (game.tick - game.launchedAt - 1 - gate.at) / HZ
  if (age < -2.5) return preview
  if (age >= 2.5) return opened
  let opening = 0
  if (age >= 0) opening = 1
  else if (motion && age > -1) opening = 1 - age * age
  return {
    // 第一排小兽走上路面时收起箭头，不在脚下留下零碎的线条。
    arrows: Math.max(0, Math.min(1, 1 - 2 * age)),
    glow: Math.min(1, 2.5 - age),
    opening,
  }
}

// 门框和门柱保留底图原画，只在门框内侧露出暗道，把原有两扇木板向两边推开。
function openGate(c: Pen, map: HTMLImageElement, amount: number) {
  c.save()
  c.beginPath()
  c.moveTo(46, 669)
  c.lineTo(46, 609)
  c.bezierCurveTo(67, 576, 120, 576, 142, 609)
  c.lineTo(142, 669)
  c.closePath()
  c.clip()
  const shade = c.createRadialGradient(90, 621, 8, 90, 621, 59)
  shade.addColorStop(0, '#211514')
  shade.addColorStop(0.68, '#442116')
  shade.addColorStop(1, '#8b461d')
  c.fillStyle = shade
  c.fill()
  c.strokeStyle = '#371908'
  c.lineWidth = 5
  c.stroke()
  oval(c, 94, 671, 45, 23, '#88471d')
  oval(c, 94, 676, 39, 21, '#c3792d')
  oval(c, 103, 666, 12, 2, '#f3b456')
  oval(c, 80, 661, 6, 1.6, '#e49e44')
  const shift = 36 * amount
  c.drawImage(map, 46, 584, 48, 85, 46 - shift, 584, 48, 85)
  c.drawImage(map, 94, 584, 48, 85, 94 + shift, 584, 48, 85)
  c.restore()
}

export function drawMillEntrance(
  c: Pen,
  v: Viewport,
  art: Pictures,
  gate: Entrance,
  game: Combat,
  time: number,
) {
  const frame = millEntranceFrame(gate, game, time > 0)
  if (!frame) return
  c.save()
  v.place(c)
  const pulse = frame.glow ? Math.sin(time / 245) : 0
  if (frame.glow) {
    c.globalAlpha = (0.9 + pulse * 0.1) * frame.glow
    halo(c, 94, 618, 126 + pulse * 10, '#ffd653ce')
  }
  if (frame.arrows) {
    const start = game.level.paths[1][0]
    c.globalAlpha = frame.arrows
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.beginPath()
    for (let i = 0; i < 3; i++) {
      const x = start.x + 22 + i * 56 + pulse * 9
      c.moveTo(x - 12, start.y - 19)
      c.lineTo(x + 9, start.y)
      c.lineTo(x - 12, start.y + 19)
    }
    c.lineWidth = 23
    c.strokeStyle = '#81351a'
    c.stroke()
    c.lineWidth = 16
    c.strokeStyle = '#fff4c0'
    c.stroke()
    c.lineWidth = 10
    c.strokeStyle = frame.glow ? '#e85528' : '#e9952a'
    c.stroke()
  }
  c.globalAlpha = 1
  if (frame.opening) openGate(c, art.mill, frame.opening)
  c.restore()
}
