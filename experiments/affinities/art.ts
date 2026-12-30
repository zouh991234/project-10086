import { type Pictures, type SpriteId, drawSprite, frames } from '../../src/rendering/atlas'

const images = import.meta.glob<string>(
  '../../public/art/{meadow,actors,branches,ranks,stride,visitors,wings,tokens,guardians,guardians-cast,guardians-hurt,lili}.webp',
  { eager: true, query: '?url', import: 'default' },
)
export const pictures: Pictures = {}

export async function loadArt() {
  await Promise.all(
    Object.entries(images).map(async ([path, url]) => {
      const key = path.slice(path.lastIndexOf('/') + 1, -5)
      if (pictures[key]) return
      const image = new Image()
      image.src = url
      await image.decode()
      pictures[key] = image
    }),
  )
  if (!pictures.meadow) throw new Error('缺少草甸插画')
}

export function icon(key: SpriteId) {
  return `<canvas data-art="${key}" aria-hidden="true"></canvas>`
}

// 图集有不同长宽比。图标统一用方形触点，裁片本身保留比例。
export function paintIcons(root: ParentNode) {
  for (const canvas of root.querySelectorAll<HTMLCanvasElement>('canvas[data-art]')) {
    const key = canvas.dataset.art as SpriteId
    if (canvas.dataset.drawn === key) continue
    const [, , , w, h] = frames[key]
    canvas.width = canvas.height = 176
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法绘制插画')
    drawSprite(context, pictures, key, 88, 88, 172 * Math.min(1, w / h))
    canvas.dataset.drawn = key
  }
}
