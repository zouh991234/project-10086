import type { Point } from '../../core/types'
import type { Pictures } from '../../rendering/atlas'
import type { Pen } from '../../rendering/paint'
import { Viewport } from '../../rendering/viewport'

interface Finger {
  identifier: number
  clientX: number
  clientY: number
}
type TouchHandler = (event: { touches: Finger[]; changedTouches: Finger[] }) => void
interface Screen {
  width: number
  height: number
  getContext(type: '2d'): Pen
}

/** 仅描述本入口用到的小游戏宿主接口，画布与图片沿用共享绘制器的静态类型。 */
export interface WeChat {
  createCanvas(): Screen
  createImage(): Pictures[string]
  getWindowInfo(): {
    windowWidth: number
    windowHeight: number
    pixelRatio: number
    safeArea?: { left: number; top: number; right: number; bottom: number }
  }
  getMenuButtonBoundingClientRect(): { bottom: number }
  onWindowResize(callback: () => void): void
  onTouchStart(callback: TouchHandler): void
  onTouchMove(callback: TouchHandler): void
  onTouchEnd(callback: TouchHandler): void
  onTouchCancel(callback: TouchHandler): void
  onHide(callback: () => void): void
  onShow(callback: () => void): void
  getStorageSync(key: string): unknown
  setStorageSync(key: string, value: string): void
}

export function measure(wx: WeChat, canvas: Screen) {
  const { windowWidth, windowHeight, pixelRatio, safeArea } = wx.getWindowInfo()
  const dpr = Math.min(2, pixelRatio)
  canvas.width = Math.round(windowWidth * dpr)
  canvas.height = Math.round(windowHeight * dpr)
  // 部分横屏设备仍报告竖屏安全区。只使用落在当前窗口内的边界。
  const safe =
    safeArea && safeArea.right <= windowWidth && safeArea.bottom <= windowHeight ? safeArea : null
  const left = safe?.left ?? 0
  const top = Math.max(safe?.top ?? 0, wx.getMenuButtonBoundingClientRect().bottom + 4)
  const width = (safe?.right ?? windowWidth) - left
  const height = (safe?.bottom ?? windowHeight) - top
  const vertical = height > width * 1.1
  const mapY = vertical ? 0 : 44
  // 竖屏在入口为敌人血条留出空间，终点与预告条分开。横屏把控制栏放在上下两侧。
  const view = new Viewport(width, vertical ? height : height - mapY - 68, { top: 64, bottom: 104 })
  return { windowWidth, windowHeight, dpr, left, top, width, height, mapY, view }
}
export type Layout = ReturnType<typeof measure>

export async function loadArt(wx: WeChat, map: string) {
  const art: Pictures = {}
  await Promise.all(
    [map, 'actors', 'ranks', 'tokens', 'stride'].map(
      (name) =>
        new Promise<void>((resolve, reject) => {
          const image = wx.createImage()
          image.onload = () => {
            art[name] = image
            resolve()
          }
          image.onerror = () => reject(new Error(`插画加载失败 · ${name}`))
          image.src = `art/${name}${name === map ? '.jpg' : '.png'}`
        }),
    ),
  )
  return art
}

// 共享绘制器只使用圆角矩形和完整椭圆。较早的 2D 上下文可用路径完成同样的绘制。
export function supportPaths(c: Pen) {
  if (!c.roundRect) {
    c.roundRect = (x, y, w, h, radii) => {
      const r = Math.min(Number(radii), w / 2, h / 2)
      c.moveTo(x + r, y)
      c.arcTo(x + w, y, x + w, y + h, r)
      c.arcTo(x + w, y + h, x, y + h, r)
      c.arcTo(x, y + h, x, y, r)
      c.arcTo(x, y, x + w, y, r)
      c.closePath()
    }
  }
  if (!c.ellipse) {
    c.ellipse = (x, y, rx, ry, rotation, start, end, counterclockwise) => {
      c.save()
      c.translate(x, y)
      c.rotate(rotation)
      c.scale(rx, ry)
      c.arc(0, 0, 1, start, end, counterclockwise)
      c.restore()
    }
  }
}

/** 只有从萤火按钮起手才能拖动。普通点按仍要求同指在原按钮内抬手。 */
export function listenForTouches(
  wx: WeChat,
  hit: (point: Point) => string | null,
  activate: (id: string, point: Point) => void,
  redrawIdle: () => void,
  previewSpark: (point: Point | null) => boolean,
) {
  let start: { id: string; finger: Finger } | null = null
  const cancel = () => {
    if (!start) return
    const { id } = start
    start = null
    if (id === 'spark') previewSpark(null)
    else redrawIdle()
  }
  const point = (f: Finger) => ({ x: f.clientX, y: f.clientY })
  const matches = (f: Finger) =>
    start &&
    Math.hypot(start.finger.clientX - f.clientX, start.finger.clientY - f.clientY) < 14 &&
    hit(point(f)) === start.id
  wx.onTouchStart(({ touches }) => {
    if (start || touches.length !== 1) return cancel()
    const finger = touches[0]
    const id = hit(point(finger))
    if (!id) return
    start = { id, finger }
    if (id === 'spark') previewSpark(point(finger))
    else redrawIdle()
  })
  wx.onTouchMove(({ touches }) => {
    if (!start) return
    const finger = touches[0]
    if (touches.length !== 1 || finger.identifier !== start.finger.identifier) return cancel()
    if (start.id === 'spark') {
      if (!previewSpark(point(finger))) cancel()
    } else if (!matches(finger)) cancel()
  })
  wx.onTouchCancel(cancel)
  wx.onTouchEnd(({ touches, changedTouches }) => {
    if (!start || touches.length || changedTouches.length !== 1) return cancel()
    const finger = changedTouches[0]
    const { id } = start
    if (finger.identifier !== start.finger.identifier || (id !== 'spark' && !matches(finger)))
      return cancel()
    start = null
    activate(id, point(finger))
  })
  return { cancel, pressed: () => start?.id }
}
