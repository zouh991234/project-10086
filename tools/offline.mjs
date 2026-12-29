import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const [source, target, revision] = process.argv.slice(2)
if (process.argv.length !== 5 || !source || !target || !/^[\w.-]{1,80}$/.test(revision)) {
  throw new Error('用法：node tools/offline.mjs <源 dist> <全新目标目录> <版本短提交号>')
}

const input = realpathSync(source)
const requested = resolve(target)
let ancestor = dirname(requested)
while (!existsSync(ancestor) && dirname(ancestor) !== ancestor) ancestor = dirname(ancestor)
const output = join(realpathSync(ancestor), relative(ancestor, requested))
const child = relative(input, output)
if (!isAbsolute(child) && child !== '..' && !child.startsWith(`..${sep}`)) {
  throw new Error('目标目录必须在源 dist 之外')
}
const templates = fileURLToPath(new URL('./offline/', import.meta.url))
const files = new Map()

// 只接收玩家端的静态产物。遇到混入的其他网页、配置或链接时停止打包。
function collect(dir, prefix = '') {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = prefix + entry.name
    const path = join(dir, entry.name)
    if (entry.isDirectory() && /^(art|assets)(\/[\w-]+)*$/.test(name)) {
      collect(path, `${name}/`)
    } else if (
      entry.isFile() &&
      (name === 'index.html' ||
        /^[\w-]+\.(png|svg)$/.test(name) ||
        /^(art|assets)\/[\w/-][\w./-]*\.(js|css|webp|svg|png|woff2|ogg|mp3|wav)$/.test(name))
    ) {
      files.set(name, readFileSync(path))
    } else {
      throw new Error(`请检查玩家端产物中的额外文件或链接：${name}`)
    }
  }
}

collect(input)
const html = files.get('index.html')?.toString('utf8')
if (!html?.includes('</head>') || !html.includes('src="./assets/') || /<base\b/i.test(html)) {
  throw new Error('需要使用相对路径构建的玩家端 index.html')
}
for (const [, name] of html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) {
  if (!files.has(name)) throw new Error(`入口引用的资源缺失：${name}`)
}
const links = `  <link rel="manifest" href="./manifest.webmanifest" />
    <link rel="apple-touch-icon" sizes="180x180" href="./icons/apple-touch-icon.png" />
    <script type="module" src="./offline.js"></script>`
files.set('index.html', html.replace('</head>', `${links}\n  </head>`))
files.set('offline.js', readFileSync(join(templates, 'register.js')))
files.set('manifest.webmanifest', readFileSync(join(templates, 'manifest.webmanifest')))
for (const name of ['apple-touch-icon', 'lili-192', 'lili-512', 'lili-maskable']) {
  const path = `icons/${name}.png`
  files.set(path, readFileSync(join(templates, path)))
}

// 版本号相同但资源或缓存策略不同，也要让浏览器区分这两次发布。
const entries = [...files.keys()].sort().map((name) => {
  const digest = createHash('sha256').update(files.get(name)).digest('base64')
  return [name, `sha256-${digest}`]
})
const inventory = JSON.stringify(entries)
const worker = readFileSync(join(templates, 'sw.js'), 'utf8')
const digest = createHash('sha256').update(inventory).update(worker).digest('hex').slice(0, 20)
const id = `${revision}-${digest}`
files.set('sw.js', `const release = '${id}'\nconst entries = ${inventory}\n${worker}`)

mkdirSync(dirname(output), { recursive: true })
mkdirSync(output)
for (const [name, content] of files) {
  const path = join(output, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content, { flag: 'wx' })
}
console.log(`Web 离线包 ${id}，${files.size} 个文件，${entries.length} 个预缓存资源`)
