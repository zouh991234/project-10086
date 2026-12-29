import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import catalog from '../art-source/manifest.json'
import chapters from '../data/chapters.json'
import { HEROES } from '../src/camp/heroes'
import { LEVELS } from '../src/core/content'
import { frames } from '../src/rendering/atlas'

const encode = process.argv.includes('--encode')
const names = new Set(catalog.map((item) => item.id))
if (names.size !== catalog.length) throw new Error('素材编号重复')

// 只解析发行管线会生成的有损 WebP 及带 Alpha 的扩展头。
function webp(buf: Buffer) {
  if (
    buf.toString('ascii', 0, 4) !== 'RIFF' ||
    buf.toString('ascii', 8, 12) !== 'WEBP' ||
    buf.readUInt32LE(4) + 8 !== buf.length
  ) {
    throw new Error('无效的 WebP 文件或长度不匹配')
  }
  if (buf.toString('ascii', 12, 16) === 'VP8X')
    return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1, !!(buf[20] & 16)]
  if (buf.toString('ascii', 12, 16) !== 'VP8 ') throw new Error('未知的 WebP 图像头')
  return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff, false]
}

let bytes = 0
for (const item of catalog) {
  const { id, source, original, release, alpha, quality, compression } = item
  if (!/^[a-z0-9-]+$/.test(id) || source !== `${id}.png` || !item.prompt || !item.purpose || !item.status)
    throw new Error(`${id} 缺少来源信息`)
  const raw = readFileSync(resolve('art-source', source))
  if (
    raw.toString('ascii', 1, 4) !== 'PNG' ||
    raw.readUInt32BE(16) !== original[0] ||
    raw.readUInt32BE(20) !== original[1] ||
    alpha !== (raw[25] === 6)
  )
    throw new Error(`${id} 原图格式与台账不同`)
  if (item.references.some((ref) => !names.has(ref))) throw new Error(`${id} 缺少参考图`)
  const file = resolve('public', 'art', `${id}.webp`)
  if (encode) {
    const scale =
      original[0] === release[0] ? [] : ['-vf', `scale=${release[0]}:${release[1]}:flags=lanczos`]
    execFileSync(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-i',
        resolve('art-source', source),
        ...scale,
        '-c:v',
        'libwebp',
        '-quality',
        String(quality),
        '-compression_level',
        String(compression),
        file,
      ],
      { windowsHide: true },
    )
  }
  const image = readFileSync(file)
  const [w, h, a] = webp(image)
  if (w !== release[0] || h !== release[1] || a !== alpha)
    throw new Error(`${id} 发布图尺寸或透明通道不匹配`)
  bytes += image.length
}
for (const [id, [key, x, y, w, h]] of Object.entries(frames)) {
  const sheet = catalog.find((c) => c.id === key)
  if (
    !sheet?.alpha ||
    sheet.release[0] !== sheet.release[1] ||
    x < 0 ||
    y < 0 ||
    w <= 0 ||
    h <= 0 ||
    x + w > 1254 ||
    y + h > 1254
  )
    throw new Error(`图块越界 ${id}`)
}
for (const [id, hero] of Object.entries(HEROES)) {
  if (hero.rarity !== 'gold') continue
  const { name, pages } = hero.story
  if (!name.trim() || !pages.length) throw new Error(`${id} 需要完整传记`)
  for (const page of pages) {
    if (!page.title.trim() || !page.alt.trim() || !names.has(page.art))
      throw new Error(`${id} 缺少章节标题、插画或图注`)
    if (!page.lines.length || page.lines.some((line) => !line.trim()))
      throw new Error(`${id} 传记内容为空`)
  }
}
for (const name of [
  ...LEVELS.map((l) => l.map),
  ...chapters.flatMap((chapter) => [chapter.map, chapter.portrait]),
  'title',
  'portrait',
  'haven',
  'homecoming',
  'medals',
  'king',
  'king-awm',
  'coronation',
  'royal-title',
  'guardians',
  'guardians-cast',
  'guardians-hurt',
]) {
  if (!names.has(name)) throw new Error(`缺少场景 ${name}`)
}
if (!existsSync('public/sprig.svg')) throw new Error('缺少图标')
const thumbs = resolve('public', 'art', 'thumbs')
if (encode) mkdirSync(thumbs, { recursive: true })
// 营地和战场共用四人小图。打开英雄馆后才需要高清大图。
const party = resolve(thumbs, 'guardians.webp')
if (encode) {
  execFileSync(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-y',
      '-i',
      resolve('art-source', 'guardians.png'),
      '-vf',
      'scale=384:384:flags=lanczos',
      '-c:v',
      'libwebp',
      '-quality',
      '88',
      '-compression_level',
      '5',
      party,
    ],
    { windowsHide: true },
  )
}
const sprites = readFileSync(party)
const [sw, sh, transparent] = webp(sprites)
if (sw !== 384 || sh !== 384 || !transparent) throw new Error('守护英雄缩略图尺寸或透明通道不匹配')
bytes += sprites.length
// 战场的双式沿用活动立绘的独立小图，只有魔王郭出战才解码。
for (const [name, width, height] of [
  ['king', 288, 288],
  ['king-awm', 360, 240],
] as const) {
  const path = resolve(thumbs, `${name}.webp`)
  if (encode) {
    execFileSync(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-i',
        resolve('art-source', `${name}.png`),
        '-vf',
        `scale=${width}:${height}:flags=lanczos`,
        '-c:v',
        'libwebp',
        '-quality',
        '85',
        '-compression_level',
        '5',
        path,
      ],
      { windowsHide: true },
    )
  }
  const sprite = readFileSync(path)
  const [w, h, alpha] = webp(sprite)
  if (w !== width || h !== height || !alpha) throw new Error(`${name} 英雄技能图不匹配`)
  bytes += sprite.length
}
// 营地的单个入口使用小图，进入收藏室后才需要整张奖章图集。
const lamp = resolve(thumbs, 'medal-lamp.webp')
if (encode) {
  const [sheet, x, y, width, height] = frames.medalLamp
  execFileSync(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-y',
      '-i',
      resolve('art-source', `${sheet}.png`),
      '-vf',
      `crop=${width}:${height}:${x}:${y}:exact=1,scale=144:140:flags=lanczos`,
      '-c:v',
      'libwebp',
      '-quality',
      '88',
      '-compression_level',
      '5',
      lamp,
    ],
    { windowsHide: true },
  )
}
const badge = readFileSync(lamp)
const [w, h, alpha] = webp(badge)
if (w !== 144 || h !== 140 || !alpha) throw new Error('营地奖章缩略图尺寸或透明通道不匹配')
bytes += badge.length
for (const name of new Set(LEVELS.map((l) => l.map))) {
  const path = resolve(thumbs, `${name}.webp`)
  if (encode) {
    execFileSync(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-i',
        resolve('art-source', `${name}.png`),
        '-vf',
        'scale=320:180:flags=lanczos',
        '-c:v',
        'libwebp',
        '-quality',
        '82',
        '-compression_level',
        '5',
        path,
      ],
      { windowsHide: true },
    )
  }
  const buf = readFileSync(path)
  const [w, h] = webp(buf)
  if (w !== 320 || h !== 180) throw new Error(`${name} 缩略图尺寸不匹配`)
  bytes += buf.length
}
console.log(
  `${catalog.length} 张原图及发布图，${Object.keys(frames).length} 个裁片，发布图合计 ${bytes} 字节`,
)
