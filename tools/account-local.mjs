import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { parseArgs } from 'node:util'
import { accountService, databaseFile, listen, portNumber } from '../dist-server/account.mjs'

const { values } = parseArgs({
  options: { port: { type: 'string', default: '0' }, db: { type: 'string' } },
})
const port = portNumber(values.port, true)
const database = values.db === undefined ? ':memory:' : databaseFile(values.db)
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
}

// 启动时冻结这一版的玩家侧文件。请求只查内存清单，绝不把 URL 拼成磁盘路径。
const assets = new Map()
function collect(directory) {
  for (const file of readdirSync(`dist/${directory}`, { withFileTypes: true })) {
    const name = directory + file.name
    if (file.isDirectory() && ['art', 'art/thumbs', 'assets'].includes(name)) {
      collect(`${name}/`)
    } else if (
      file.isFile() &&
      /^(?:index\.html|sprig\.svg|assets\/(?:index|fieldbook)-[\w-]+\.(?:css|js)|art\/(?:thumbs\/)?[a-z0-9-]+\.webp)$/.test(
        name,
      )
    ) {
      assets.set(`/play/${name}`, readFileSync(`dist/${name}`))
    } else {
      throw new Error(`玩家构建目录包含额外文件或链接 ${name}`)
    }
  }
}
collect('')
const html = assets.get('/play/index.html')?.toString('utf8')
if (!html?.includes('</head>') || /name="game-api"|<base\b|offline\.js/i.test(html)) {
  throw new Error('请先构建普通 Web 版本')
}
const entry = Buffer.from(html.replace('</head>', '<meta name="game-api" content="./api/v1/" /></head>'))
assets.set('/play/index.html', entry)
assets.set('/play/', entry)

process.umask(0o077)
const server = createServer()
listen(server, port, (origin) => {
  const accounts = accountService(database, origin)
  server.once('close', () => accounts.close())
  server.on('request', (req, res) => {
    if (req.url.startsWith('/play/api/v1/')) {
      req.url = req.url.slice('/play/api'.length)
      accounts.emit('request', req, res)
      return
    }
    const path = req.url.split('?', 1)[0]
    const file = assets.get(path)
    if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, {
      'Content-Type': types[extname(path)] ?? types['.html'],
      'Cache-Control': 'no-store',
      'Content-Length': file.length,
    })
    res.end(req.method === 'HEAD' ? undefined : file)
  })
  console.log(`${origin}/play/`)
})
