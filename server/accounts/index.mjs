import { createAccounts } from './accounts.mjs'
import { sessionCookie } from './credentials.mjs'
import { openDatabase } from './database.mjs'
import {
  checkOrigin,
  LoopbackServer,
  publicOrigin,
  readBody,
  RequestError,
  respond,
  respondError,
} from './http.mjs'

const formLimit = 4096

export function createAccountServer({ database, origin }) {
  const site = publicOrigin(origin)
  const cookie = sessionCookie(site.startsWith('https:'))
  const db = openDatabase(database)
  let accounts
  try {
    accounts = createAccounts(db)
  } catch (error) {
    db.close()
    throw error
  }

  async function route(req, res) {
    checkOrigin(req, site)
    accounts.purgeExpired()
    const digest = cookie.read(req.headers.cookie)
    const playerId = req.headers['x-player-id']
    switch (`${req.method} ${req.url}`) {
      case 'GET /v1/session':
        return { user: accounts.current(digest) }
      case 'POST /v1/register':
      case 'POST /v1/login': {
        const form = await readBody(req, ['name', 'password'], formLimit)
        const authenticate = req.url === '/v1/register' ? accounts.register : accounts.login
        const { user, token } = await authenticate(form, digest)
        cookie.set(res, token)
        return { user }
      }
      case 'POST /v1/logout':
        await readBody(req, [], formLimit)
        accounts.logout(digest)
        cookie.set(res)
        return { ok: true }
      case 'POST /v1/password': {
        const form = await readBody(req, ['password', 'newPassword'], formLimit)
        await accounts.changeAccount('password', form, digest, playerId)
        return { ok: true }
      }
      case 'POST /v1/delete': {
        const form = await readBody(req, ['password'], formLimit)
        await accounts.changeAccount('delete', form, digest, playerId)
        cookie.set(res)
        return { ok: true }
      }
      default:
        throw new RequestError(404, 'not_found', '请求的接口不存在。')
    }
  }

  const server = new LoopbackServer(
    { requestTimeout: 15_000, headersTimeout: 5000, connectionsCheckingInterval: 1000 },
    async (req, res) => {
      try {
        const result = await route(req, res)
        respond(res, 200, result)
      } catch (error) {
        respondError(req, res, error)
      }
    },
  )
  server.maxConnections = 64
  server.once('close', () => db.close())
  return server
}

if (import.meta.main) {
  const port = Number(process.argv[4] ?? '8787')
  const origin = process.argv[3] ?? `http://127.0.0.1:${port}`
  const database = process.argv[2] ?? ':memory:'
  const server = createAccountServer({ database, origin })
  server.listen(port, '127.0.0.1', () => {
    console.log(`账号服务正在本机运行 http://127.0.0.1:${server.address().port}`)
  })
}
