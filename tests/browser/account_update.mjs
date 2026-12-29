// 只用于 account_update.py。两个静态包共用一个回环地址和一个内存账号库。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const { accountService, listen } = await import(pathToFileURL(process.argv[2]).href)
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
}

function bundle(folder) {
  const files = new Map()
  for (const file of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (file.isDirectory()) continue
    const path = join(file.parentPath, file.name)
    const type = mime[extname(path)]
    if (!file.isFile() || !type) throw new Error('离线产物与静态资源清单不符')
    const url = `/play/${relative(folder, path).split(sep).join('/')}`
    files.set(url, { type, body: readFileSync(path) })
  }
  files.set('/play/', files.get('/play/index.html'))
  return files
}

const previous = bundle('previous')
const current = bundle('current')
const server = createServer()
listen(server, 0, (origin) => {
  const api = accountService(':memory:', origin)
  server.once('close', () => api.close())
  server.on('request', (req, res) => {
    if (req.url.startsWith('/play/api/v1/')) {
      req.url = req.url.slice('/play/api'.length)
      api.emit('request', req, res)
      return
    }
    // 由宿主测试在本地切换整包。页面只能按预先登记的 URL 取静态文件。
    const files = existsSync('use-current') ? current : previous
    const asset = files.get(req.url)
    if (!asset || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, {
      'Content-Type': asset.type,
      'Content-Length': asset.body.length,
      'Cache-Control': 'no-cache',
    })
    res.end(req.method === 'HEAD' ? undefined : asset.body)
  })
  console.log(`${origin}/play/`)
})
