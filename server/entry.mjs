import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { PROOF_VERSION } from '../src/player/schema.ts'
import { validateSave } from '../tools/validate-save.ts'
import { createAccountServer } from './accounts/index.mjs'
import { privacyDesk } from './accounts/privacy.mjs'

export function accountService(database, origin) {
  return createAccountServer({ database, origin, validateSave, proofVersion: PROOF_VERSION })
}

export function databaseFile(path) {
  if (!isAbsolute(path)) throw new Error('需要数据库绝对路径')
  // 只接受已存在的父目录。SQLite 自行新建指定文件，拒绝目录和指向其他文件的链接。
  const file = join(realpathSync(dirname(path)), basename(path))
  const entry = lstatSync(file, { throwIfNoEntry: false })
  if (entry && !entry.isFile()) throw new Error('数据库路径必须是普通文件')
  const workspace = dirname(import.meta.dirname)
  const root = existsSync(join(workspace, 'server/accounts/index.mjs')) ? workspace : import.meta.dirname
  const rel = relative(root, file)
  if (!isAbsolute(rel) && !rel.startsWith(`..${sep}`)) throw new Error('数据库须保存在项目和程序目录之外')
  return file
}

export function portNumber(raw, local = false) {
  if (!/^\d{1,5}$/.test(raw) || Number(raw) > 65535 || (!local && Number(raw) === 0))
    throw new Error('请检查回环端口')
  return Number(raw)
}

export function listen(server, port, ready) {
  const stop = () => server.close()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  server.once('error', (error) => {
    console.error('回环监听失败', error.code)
    process.exitCode = 1
    stop()
  })
  server.listen(port, '127.0.0.1', () => {
    try {
      ready(`http://127.0.0.1:${server.address().port}`)
    } catch (error) {
      console.error('初始化失败，请核对账号库与数据目录', error.code ?? error.name)
      process.exitCode = 1
      stop()
    }
  })
}

// 构建只禁用依赖模块里的 import.meta.main。这里解构的是成品启动时的实际入口标记。
const { main } = import.meta
if (main && process.argv[2] === 'privacy') {
  try {
    await privacyDesk(databaseFile(process.argv[3]), process.argv.slice(4))
  } catch (error) {
    console.error('隐私请求操作失败，请核对账号库、未回复工单号和单行回复格式', error.code ?? error.name)
    console.error(
      '用法 node account.mjs privacy <库文件绝对路径> list 或 reply <工单编号>。回复从标准输入读取。',
    )
    process.exitCode = 1
  }
} else if (main) {
  const [database, origin, rawPort] = process.argv.slice(2)
  try {
    if (process.argv.length !== 5 || !origin.startsWith('https://')) throw new Error('需要 HTTPS 来源')
    const port = portNumber(rawPort)
    process.umask(0o077)
    const server = accountService(databaseFile(database), origin)
    listen(server, port, (address) => console.log(`账号服务已启动 ${address}`))
  } catch (error) {
    console.error('启动失败，请检查数据库、HTTPS 来源和端口', error.code ?? error.name)
    console.error('用法 node account.mjs <库文件绝对路径> <https://游戏域名> <回环端口>')
    process.exitCode = 1
  }
}
