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
  sapling: ['tokens', 434, 890, 361, 293],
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
  quill: ['branches', 42, 56, 333, 323],
  quill2: ['branches', 430, 38, 369, 341],
  quill3: ['branches', 841, 17, 397, 362],
  volt: ['branches', 28, 413, 343, 381],
  volt2: ['branches', 430, 409, 362, 385],
  volt3: ['branches', 846, 394, 395, 402],
  wax: ['branches', 50, 847, 318, 361],
  wax2: ['branches', 432, 838, 351, 371],
  wax3: ['branches', 822, 827, 409, 383],
  fan: ['relays', 96, 59, 248, 348],
  fan2: ['relays', 466, 30, 291, 376],
  fan3: ['relays', 837, 18, 356, 389],
  prism: ['relays', 86, 459, 262, 346],
  prism2: ['relays', 452, 438, 308, 368],
  prism3: ['relays', 842, 419, 350, 391],
  moonCrystal: ['relays', 64, 857, 337, 336],
  moonStump: ['relays', 435, 902, 374, 280],
  flash: ['relays', 850, 867, 336, 302],
  snail: ['visitors', 47, 90, 336, 284],
  seed: ['visitors', 510, 77, 227, 295],
  spore: ['visitors', 854, 74, 352, 299],
  medic: ['visitors', 49, 458, 336, 321],
  crab: ['visitors', 449, 475, 354, 291],
  mole: ['visitors', 858, 495, 357, 279],
  bud: ['visitors', 66, 901, 286, 272],
  moth: ['visitors', 419, 851, 410, 338],
  firefly: ['visitors', 853, 884, 375, 291],
  snail0: ['springs', 51, 71, 255, 222],
  snail1: ['springs', 343, 63, 262, 230],
  snail2: ['springs', 645, 55, 260, 231],
  snail3: ['springs', 940, 74, 265, 220],
  seed0: ['springs', 84, 351, 195, 245],
  seed1: ['springs', 378, 347, 197, 253],
  seed2: ['springs', 673, 326, 202, 237],
  seed3: ['springs', 971, 356, 198, 242],
  spore0: ['springs', 27, 652, 300, 236],
  spore1: ['springs', 332, 644, 289, 237],
  spore2: ['springs', 626, 632, 290, 223],
  spore3: ['springs', 925, 650, 301, 240],
  bud0: ['springs', 56, 952, 241, 235],
  bud1: ['springs', 351, 943, 238, 237],
  bud2: ['springs', 646, 931, 241, 222],
  bud3: ['springs', 944, 954, 245, 233],
  medic0: ['wings', 34, 37, 255, 255],
  medic1: ['wings', 344, 38, 255, 247],
  medic2: ['wings', 651, 32, 256, 257],
  medic3: ['wings', 964, 36, 255, 253],
  crab0: ['wings', 22, 377, 281, 164],
  crab1: ['wings', 331, 374, 289, 171],
  crab2: ['wings', 647, 377, 280, 170],
  crab3: ['wings', 952, 379, 272, 165],
  mole0: ['wings', 28, 665, 273, 193],
  mole1: ['wings', 337, 650, 268, 211],
  mole2: ['wings', 651, 665, 268, 201],
  mole3: ['wings', 956, 675, 262, 189],
  moth0: ['wings', 23, 933, 275, 255],
  moth1: ['wings', 312, 947, 311, 232],
  moth2: ['wings', 633, 950, 284, 234],
  moth3: ['wings', 959, 947, 269, 228],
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
