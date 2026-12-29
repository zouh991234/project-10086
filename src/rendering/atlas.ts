import type { Grade, TowerKind } from '../core/types'

export type Frame = readonly [string, number, number, number, number]

export const frames = {
  pod: ['actors', 56, 33, 345, 372],
  nut: ['actors', 443, 26, 352, 378],
  bell: ['actors', 849, 52, 365, 353],
  puff: ['actors', 46, 464, 335, 316],
  fox: ['actors', 420, 456, 384, 318],
  turtle: ['actors', 845, 474, 390, 303],
  hero: ['actors', 36, 836, 381, 385],
  crystal: ['actors', 436, 850, 367, 358],
  stump: ['actors', 840, 889, 381, 276],
  pod2: ['ranks', 11, 2, 379, 399],
  nut2: ['ranks', 418, 4, 401, 399],
  bell2: ['ranks', 835, 9, 410, 395],
  pod3: ['ranks', 1, 414, 409, 381],
  nut3: ['ranks', 412, 413, 408, 385],
  bell3: ['ranks', 823, 408, 431, 392],
  crown: ['ranks', 0, 805, 434, 427],
  worried: ['ranks', 443, 805, 382, 419],
  happy: ['ranks', 827, 821, 427, 399],
  heart: ['tokens', 51, 74, 352, 318],
  coin: ['tokens', 456, 50, 325, 349],
  spark: ['tokens', 831, 25, 398, 374],
  map: ['tokens', 27, 466, 385, 320],
  book: ['tokens', 428, 437, 374, 377],
  gear: ['tokens', 838, 435, 383, 380],
  star: ['tokens', 38, 858, 352, 342],
  seed: ['tokens', 434, 890, 361, 293],
  pennant: ['tokens', 859, 847, 362, 350],
  puff0: ['stride', 39, 74, 252, 219],
  puff1: ['stride', 350, 44, 252, 246],
  puff2: ['stride', 658, 26, 256, 241],
  puff3: ['stride', 971, 57, 254, 235],
  fox0: ['stride', 21, 352, 274, 235],
  fox1: ['stride', 328, 341, 283, 241],
  fox2: ['stride', 631, 332, 292, 229],
  fox3: ['stride', 949, 352, 285, 235],
  turtle0: ['stride', 22, 661, 282, 226],
  turtle1: ['stride', 338, 653, 278, 232],
  turtle2: ['stride', 639, 643, 290, 232],
  turtle3: ['stride', 959, 658, 280, 230],
  crown0: ['stride', 20, 958, 292, 268],
  crown1: ['stride', 327, 951, 291, 271],
  crown2: ['stride', 641, 935, 284, 254],
  crown3: ['stride', 951, 955, 296, 267],
} as const satisfies Record<string, Frame>
export type SpriteId = keyof typeof frames
export type Pictures = Record<string, HTMLImageElement>

export function towerArt(kind: TowerKind, grade: Grade): SpriteId {
  return grade === 1 ? kind : `${kind}${grade}`
}

/** 裁去图块边缘的透明区，脚底落点由调用者指定。 */
export function drawSprite(
  ctx: CanvasRenderingContext2D,
  pictures: Pictures,
  sprite: SpriteId,
  x: number,
  y: number,
  width: number,
  anchor = 0.5,
  flip = false,
  tilt = 0,
) {
  const [key, sx, sy, sw, sh] = frames[sprite]
  const image = pictures[key]
  const ratio = image.width / 1254
  const height = (width * sh) / sw
  if (flip || tilt) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(tilt)
    if (flip) ctx.scale(-1, 1)
    ctx.drawImage(
      image,
      sx * ratio,
      sy * ratio,
      sw * ratio,
      sh * ratio,
      -width / 2,
      -height * anchor,
      width,
      height,
    )
    ctx.restore()
  } else {
    ctx.drawImage(
      image,
      sx * ratio,
      sy * ratio,
      sw * ratio,
      sh * ratio,
      x - width / 2,
      y - height * anchor,
      width,
      height,
    )
  }
}
