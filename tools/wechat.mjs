import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: ['src/platform/wechat/game.ts'],
  bundle: true,
  write: false,
  platform: 'neutral',
  define: { __SINGLE_STAGE__: 'true' },
  format: 'iife',
  target: 'es2019',
  charset: 'utf8',
  minify: true,
})

function picture(name, ...encoding) {
  return execFileSync(
    'ffmpeg',
    [
      '-nostdin',
      '-v',
      'error',
      '-i',
      `art-source/${name}.png`,
      '-frames:v',
      '1',
      ...encoding,
      '-f',
      'image2pipe',
      'pipe:1',
    ],
    { maxBuffer: 4_000_000, windowsHide: true },
  )
}

const files = {
  'game.js': outputFiles[0].contents,
  'game.json': JSON.stringify({ deviceOrientation: 'portrait' }, null, 2),
  'project.config.json': JSON.stringify(
    {
      projectname: '保卫郭郭',
      compileType: 'game',
      miniprogramRoot: './',
      setting: { es6: false, minified: false },
    },
    null,
    2,
  ),
  'art/meadow.jpg': picture('meadow', '-c:v', 'mjpeg', '-q:v', '3'),
}
for (const [atlas, transform] of Object.entries({
  actors: 'scale=836:836:flags=lanczos',
  ranks: 'scale=836:836:flags=lanczos',
  stride: 'scale=628:628:flags=lanczos',
  // 小游戏只画首行的灯火、金币、萤火。先等比缩放，再裁掉下方图标，保留共享切片的横向比例。
  tokens: 'scale=418:418:flags=lanczos,crop=418:136:0:0',
})) {
  files[`art/${atlas}.png`] = picture(
    atlas,
    '-vf',
    transform,
    '-pix_fmt',
    'rgba',
    '-c:v',
    'png',
    '-pred',
    'mixed',
  )
}

// 先完成转换与包体检查。只更新发行清单中的文件，保留开发者工具的个人设置。
const size = Object.values(files).reduce((total, data) => total + Buffer.byteLength(data), 0)
if (size >= 4_000_000) throw new Error(`微信实验包超出预算，共 ${size} 字节`)
mkdirSync('dist-wechat/art', { recursive: true })
for (const [name, data] of Object.entries(files)) writeFileSync(`dist-wechat/${name}`, data)
console.log(`微信小游戏实验包 dist-wechat/，${Object.keys(files).length} 个文件，共 ${size} 字节`)
