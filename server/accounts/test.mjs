import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { Agent, request, Server } from 'node:http'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { passwordGuard } from './credentials.mjs'
import { createAccountServer } from './index.mjs'
import { privacyDesk } from './privacy.mjs'

const site = 'http://127.0.0.1:5173'
const player = { name: 'Light_01', password: ' 合成 口令样本🙂甲 ' }
const updated = ' 营地测试 乙🙂的口令 '

async function fixture(t, { origin = site, disk = false, validateSave, proofVersion } = {}) {
  const dir = disk ? mkdtempDisposableSync(join(import.meta.dirname, '.test-')) : null
  const database = dir ? join(dir.path, 'accounts.sqlite') : ':memory:'
  let server
  let address
  async function stop() {
    if (server?.listening) await new Promise((resolve) => server.close(resolve))
  }
  t.after(async () => {
    await stop()
    dir?.remove()
  })
  async function start() {
    server = createAccountServer({ database, origin, validateSave, proofVersion })
    assert.ok(server instanceof Server)
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, resolve)
    })
    assert.equal(server.address().address, '127.0.0.1')
    address = `http://127.0.0.1:${server.address().port}/v1/`
  }
  function inspect(operation) {
    const db = new DatabaseSync(database)
    try {
      return operation(db)
    } finally {
      db.close()
    }
  }
  async function call(path, body, auth, status = 200, options = {}) {
    const method = body === undefined ? 'GET' : path === 'save' ? 'PUT' : 'POST'
    const headers = new Headers(options.headers)
    if (method !== 'GET') {
      if (!options.omitOrigin && !headers.has('Origin')) headers.set('Origin', origin)
      if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json; charset=utf-8')
    }
    if (auth?.cookie) headers.set('Cookie', auth.cookie)
    if (auth?.id) headers.set('X-Player-Id', auth.id)
    const response = await fetch(address + path, {
      method,
      headers,
      body: options.raw ?? JSON.stringify(body),
    })
    const data = await response.json()
    assert.ok(
      [status].flat().includes(response.status),
      `${method} ${path} 收到 ${response.status}，预期 ${status}`,
    )
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('access-control-allow-origin'), null)
    const [cookie, ...flags] = (response.headers.get('set-cookie') ?? '').split('; ')
    if (response.status >= 400) {
      assert.deepEqual(Object.keys(data).sort(), ['error', 'message'])
      assert.equal(typeof data.error, 'string')
      assert.match(data.message, /\p{Script=Han}/u)
      assert.ok(!cookie)
    }
    return { data, cookie, id: data.user?.id, flags }
  }
  await start()
  return {
    call,
    database,
    inspect,
    stop,
    start,
    get address() {
      return address
    },
  }
}

test('另一连接在校验期间提交新档或撤销会话，旧请求无法覆盖', async (t) => {
  let concurrent
  const { call, inspect } = await fixture(t, {
    disk: true,
    validateSave(save) {
      concurrent()
      return save
    },
  })
  const auth = await call('register', player)
  const candidate = { revision: 0, save: { value: '本页' } }
  const other = JSON.stringify({ value: '另一个连接' })
  concurrent = () =>
    inspect((db) => {
      db.prepare('INSERT INTO saves(account_id, revision, data) VALUES (?, 1, ?)').run(auth.id, other)
    })
  await call('save', candidate, auth, 409)
  concurrent = () =>
    inspect((db) => {
      db.prepare('UPDATE saves SET revision = 2 WHERE account_id = ?').run(auth.id)
    })
  await call('save', { ...candidate, revision: 1 }, auth, 409)
  concurrent = () =>
    inspect((db) => {
      db.prepare('DELETE FROM sessions WHERE account_id = ?').run(auth.id)
    })
  await call('save', { ...candidate, revision: 2 }, auth, 401)
  const fresh = await call('login', player)
  assert.deepEqual((await call('save', undefined, fresh)).data, { revision: 2, save: JSON.parse(other) })
})

test('单条 HTTP 连接可复用，分块传输同样拒绝超过限制的请求', async (t) => {
  const app = await fixture(t)
  const agent = new Agent({ keepAlive: true, maxSockets: 1 })
  t.after(() => agent.destroy())
  function send(path, chunks) {
    return new Promise((resolve, reject) => {
      const req = request(
        app.address + path,
        {
          agent,
          method: chunks ? 'POST' : 'GET',
          headers: { Origin: site, 'Content-Type': 'application/json' },
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (part) => {
            text += part
          })
          res.on('error', reject)
          res.on('end', () => resolve({ status: res.statusCode, reused: req.reusedSocket, text }))
        },
      )
      req.on('error', reject)
      if (chunks) for (const chunk of chunks) req.write(chunk)
      req.end()
    })
  }
  const first = await send('session')
  const second = await send('logout', ['{', '}'])
  assert.equal(first.status, 200)
  assert.ok(second.reused)
  assert.deepEqual(JSON.parse(second.text), { ok: true })
  const large = await send('register', ['x'.repeat(4096), 'x'])
  assert.equal(large.status, 413)
  assert.equal(JSON.parse(large.text).error, 'body_too_large')
})

test('存档只接受当前页面玩家，切换账号、删除和重名注册不会串档', async (t) => {
  const { call, inspect } = await fixture(t, { disk: true })
  const one = await call('register', player)
  const two = await call('register', { ...player, name: 'Other_2' })
  const empty = { revision: 0, save: null }
  const body = { revision: 0, save: { stars: { meadow: 2 } } }
  const saved = { ...body, revision: 1 }
  for (const request of [undefined, body]) {
    await call('save', request, null, 401)
    for (const id of [undefined, one.id]) {
      const denied = await call('save', request, { cookie: two.cookie, id }, 403)
      assert.equal(denied.data.error, 'player_mismatch')
    }
  }
  assert.deepEqual((await call('save', undefined, one)).data, empty)
  assert.deepEqual((await call('save', body, one)).data, saved)
  assert.deepEqual((await call('save', undefined, two)).data, empty)
  await call('save', { ...body, accountId: one.id }, two, 400)
  await call('save', { revision: 0, save: { stars: {} } }, two)
  assert.deepEqual((await call('save', undefined, one)).data, saved)
  await call('delete', { password: player.password }, one)
  await call('save', undefined, one, 401)
  inspect((db) => {
    assert.equal(db.prepare('SELECT count(*) AS n FROM saves').get().n, 1)
    assert.equal(db.prepare('SELECT account_id FROM saves').get().account_id, two.id)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  })
  const replacement = await call('register', player)
  assert.deepEqual((await call('save', undefined, replacement)).data, empty)
  assert.deepEqual((await call('save', undefined, two)).data, { revision: 1, save: { stars: {} } })
})

test('双设备同时建档和更新只有一份成功，冲突不会覆盖，重启后可读', async (t) => {
  const { call, start, stop } = await fixture(t, { disk: true })
  const first = await call('register', player)
  const second = await call('login', player)
  let latest
  for (const revision of [0, 1]) {
    const results = await Promise.all(
      [first, second].map(async (auth, i) => {
        const save = { stars: { meadow: revision + i + 1 } }
        const { data } = await call('save', { revision, save }, auth, [200, 409])
        if (!data.error) assert.deepEqual(data, { revision: revision + 1, save })
        return data
      }),
    )
    assert.equal(results.filter((data) => data.error === 'revision_conflict').length, 1)
    latest = results.find((data) => !data.error)
    assert.deepEqual((await call('save', undefined, first)).data, latest)
  }
  await stop()
  await start()
  assert.deepEqual((await call('save', undefined, second)).data, latest)
})

test('炫彩复算版本只随读写响应返回，空档与已保存的成绩格式不变', async (t) => {
  const { call } = await fixture(t, { validateSave: (save) => save, proofVersion: 5 })
  const user = await call('register', player)
  assert.deepEqual((await call('save', undefined, user)).data, { revision: 0, save: null, proofVersion: 5 })
  const save = { version: 1, stars: { meadow: 3 }, medals: {}, equipped: null }
  const expected = { revision: 1, save, proofVersion: 5 }
  assert.deepEqual((await call('save', { revision: 0, save }, user)).data, expected)
  assert.deepEqual((await call('save', undefined, user)).data, expected)
})

test('规范化函数读到上版，冲突不调用，校验拒绝时不泄露细节、不涨版本', async (t) => {
  const history = []
  const { call } = await fixture(t, {
    validateSave(save, previous) {
      history.push(previous)
      if (save.bad) throw new Error('合成内部错误详情')
      if (save.output === 'array') return []
      if (save.output === 'large') return { text: '过'.repeat(100_000) }
      if (save.output === 'invalid') return { value: Infinity }
      if (save.output === 'async') return Promise.reject(new Error('异步细节'))
      return { best: Math.max(save.stars, previous?.best ?? 0) }
    },
  })
  const auth = await call('register', player)
  const initial = { revision: 0, save: { stars: 3, other: true } }
  assert.deepEqual((await call('save', initial, auth)).data, { revision: 1, save: { best: 3 } })
  await call('save', initial, auth, 409)
  const latest = { revision: 2, save: { best: 3 } }
  assert.deepEqual((await call('save', { revision: 1, save: { stars: 1 } }, auth)).data, latest)
  assert.deepEqual(history, [null, { best: 3 }])
  for (const output of ['array', 'large', 'invalid', 'async', 'throw']) {
    const save = { output, bad: output === 'throw' }
    const { data } = await call('save', { revision: 2, save }, auth, 400)
    assert.equal(data.error, 'invalid_save')
    assert.ok(!data.message.includes('细节'))
  }
  assert.deepEqual((await call('save', undefined, auth)).data, latest)
})

test('按紧凑 UTF-8 字节检查 256 KiB 上限，拒绝非法版本、过深结构与非有限数值', async (t) => {
  const { call } = await fixture(t)
  const auth = await call('register', player)
  for (const revision of [null, '0', -1, 0.5, 2 ** 53]) {
    await call('save', { revision, save: {} }, auth, 400)
  }
  let nested = {}
  for (let i = 0; i < 64; i++) nested = { child: nested }
  for (const save of [null, 'x', [], 100, nested]) {
    await call('save', { revision: 0, save }, auth, 400)
  }
  await call('save', {}, auth, 400, { raw: '{"revision":0,"save":{"n":1e400}}' })
  const size = 256 * 1024 - Buffer.byteLength(JSON.stringify({ text: '' }))
  const text = '灯'.repeat(Math.floor(size / 3)) + 'a'.repeat(size % 3)
  await call('save', { revision: 0, save: { text: `${text}x` } }, auth, 413)
  await call('save', { revision: 0, save: { text: text + 'x'.repeat(5000) } }, auth, 413)
  const result = await call('save', { revision: 0, save: { text } }, auth)
  assert.equal(result.data.revision, 1)
  assert.ok((await call('save', undefined, auth)).data.save.text === text)
})

test('旧版账号库升级后保留身份和登录，注销中途失败会回滚账号、会话与存档', async (t) => {
  const { call, inspect, stop, start } = await fixture(t, { disk: true })
  const auth = await call('register', player)
  await stop()
  inspect((db) => db.exec('DROP TABLE privacy_requests; DROP TABLE saves; PRAGMA user_version = 1'))
  await start()
  inspect((db) => assert.equal(db.prepare('PRAGMA user_version').get().user_version, 3))
  assert.deepEqual((await call('session', undefined, auth)).data, auth.data)
  const { data: saved } = await call('save', { revision: 0, save: { stars: {} } }, auth)
  const { data: pending } = await call('privacy', { kind: 'correct' }, auth)
  inspect((db) =>
    db.exec(`
    CREATE TRIGGER stop_delete AFTER DELETE ON accounts
    BEGIN SELECT RAISE(ABORT, '合成数据库错误详情'); END;
  `),
  )
  const failure = await call('delete', { password: player.password }, auth, 500)
  assert.equal(failure.data.error, 'internal_error')
  assert.ok(!failure.data.message.includes('详情'))
  assert.deepEqual((await call('session', undefined, auth)).data, auth.data)
  assert.deepEqual((await call('save', undefined, auth)).data, saved)
  assert.deepEqual((await call('privacy', undefined, auth)).data, pending)
})

test('旧标签不能退出另一页的新账号，无玩家编号的旧版仍可正常退出', async (t) => {
  const { call } = await fixture(t)
  const earlier = await call('register', player)
  const active = await call('register', { ...player, name: 'NewAccount' }, earlier)
  const stale = { cookie: active.cookie, id: earlier.id }
  const denied = await call('logout', {}, stale, 403)
  assert.equal(denied.data.error, 'player_mismatch')
  assert.equal(denied.cookie, '')
  await call('logout', undefined, stale, 404)
  assert.deepEqual((await call('session', undefined, active)).data, active.data)
  const out = await call('logout', {}, { cookie: active.cookie })
  assert.ok(out.flags.includes('Max-Age=0'))
  assert.deepEqual((await call('session', undefined, active)).data, { user: null })
})

test('隐私请求限定当前玩家与四种类别，玩家间互不可见，撤回后旧单不可答复', async (t) => {
  const { call, database } = await fixture(t, { disk: true })
  const auth = await call('register', player)
  const other = await call('register', { ...player, name: 'Other_01' })
  for (const body of [undefined, { kind: 'access' }, { kind: 'cancel' }]) {
    await call('privacy', body, null, 401)
    for (const id of [undefined, other.id]) {
      const rejected = await call('privacy', body, { cookie: auth.cookie, id }, 403)
      assert.equal(rejected.data.error, 'player_mismatch')
    }
  }
  for (const body of [
    {},
    { kind: 'access', note: '备注' },
    { kind: 'read' },
    { kind: null },
    { kind: ['access'] },
  ]) {
    await call('privacy', body, auth, 400)
  }
  const empty = { request: null }
  assert.deepEqual((await call('privacy', undefined, auth)).data, empty)
  for (const kind of ['access', 'correct', 'remove', 'other']) {
    const first = (await call('privacy', { kind }, auth)).data
    const { id, createdAt } = first.request
    assert.match(id, /^[0-9a-f-]{36}$/)
    assert.ok(Number.isSafeInteger(createdAt) && createdAt > 0 && createdAt <= Date.now())
    assert.deepEqual(first, { request: { id, kind, createdAt, status: 'open' } })
    assert.deepEqual((await call('privacy', { kind: 'other' }, auth)).data, first)
    assert.deepEqual((await call('privacy', undefined, other)).data, empty)
    await call('privacy', { kind: 'cancel' }, other)
    assert.deepEqual((await call('privacy', undefined, auth)).data, first)
    assert.deepEqual((await call('privacy', { kind: 'cancel' }, auth)).data, empty)
    assert.deepEqual((await call('privacy', { kind: 'cancel' }, auth)).data, empty)
    await assert.rejects(
      privacyDesk(database, ['reply', id], Readable.from([Buffer.from('已处理。')])),
      /不存在/,
    )
  }
})

test('v2 升级保留存档、会话，运维只看待答复匿名工单，答复可读且注销后清除', async (t) => {
  const { call, database, inspect, stop, start } = await fixture(t, { disk: true })
  const auth = await call('register', player)
  const saved = (await call('save', { revision: 0, save: { stars: { meadow: 2 } } }, auth)).data
  await stop()
  inspect((db) => db.exec('DROP TABLE privacy_requests; PRAGMA user_version = 2'))
  await assert.rejects(privacyDesk(database, ['list']), /迁移/)
  inspect((db) => assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2))
  await start()
  assert.deepEqual((await call('save', undefined, auth)).data, saved)
  const { request } = (await call('privacy', { kind: 'access' }, auth)).data
  const lines = []
  const print = (line) => lines.push(line)
  const list = () => privacyDesk(database, ['list'], undefined, print)
  const reply = (text) =>
    privacyDesk(database, ['reply', request.id], Readable.from([Buffer.from(text)]), print)
  await list()
  assert.deepEqual(lines, [`${request.id}\t${new Date(request.createdAt).toISOString()}\taccess`])
  lines.length = 0
  for (const bad of [
    '',
    '  ',
    '多行\n内容',
    '例'.repeat(181),
    '灯'.repeat(500),
    '请发往 @ 示例',
    '<b>内容</b>',
    '电话 12345678',
  ]) {
    await assert.rejects(reply(bad))
  }
  await assert.rejects(privacyDesk(database, ['reply', request.id, '内容']))
  assert.deepEqual(lines, [])
  const answer = '灯'.repeat(180)
  await reply(`${answer}\n`)
  assert.deepEqual(lines, ['回复已保存'])
  lines.length = 0
  await assert.rejects(reply('再次答复'))
  await list()
  assert.deepEqual(lines, [])
  const answered = { request: { ...request, status: 'answered', answer } }
  await stop()
  await start()
  assert.deepEqual((await call('privacy', undefined, auth)).data, answered)
  const next = (await call('privacy', { kind: 'remove' }, auth)).data.request
  assert.notEqual(next.id, request.id)
  assert.equal(next.status, 'open')
  assert.ok(!('answer' in next))
  await assert.rejects(reply('旧编号不可再用。'))
  await call('delete', { password: player.password }, auth)
  inspect((db) => assert.equal(db.prepare('SELECT count(*) AS n FROM privacy_requests').get().n, 0))
  await list()
  assert.deepEqual(lines, [])
  const fresh = await call('register', player)
  assert.deepEqual((await call('privacy', undefined, fresh)).data, { request: null })
})

test('账号库只存独立盐、口令派生值和会话摘要，重启保留有效登录并回收过期会话', async (t) => {
  const { call, inspect, stop, start } = await fixture(t, { disk: true })
  const first = await call('register', player)
  const second = await call('register', { ...player, name: 'Light_02' })
  inspect((db) => {
    const rows = db.prepare('SELECT salt, password_hash FROM accounts').all()
    assert.equal(rows.length, 2)
    assert.ok(rows.every((row) => row.salt.length === 16 && row.password_hash.length === 32))
    assert.ok(!Buffer.from(rows[0].salt).equals(rows[1].salt))
    assert.ok(!Buffer.from(rows[0].password_hash).equals(rows[1].password_hash))
    const { digest, expires_at: until } = db
      .prepare('SELECT digest, expires_at FROM sessions WHERE account_id = ?')
      .get(first.id)
    assert.equal(digest.length, 32)
    assert.ok(Buffer.from(digest).toString('base64url') !== first.cookie.split('=')[1])
    assert.ok(until > Date.now() + 6 * 86_400_000 && until <= Date.now() + 7 * 86_400_000)
    db.prepare('UPDATE sessions SET expires_at = ? WHERE account_id = ?').run(Date.now(), second.id)
  })
  assert.deepEqual((await call('session', undefined, second)).data, { user: null })
  await stop()
  await start()
  assert.deepEqual((await call('session', undefined, first)).data, first.data)
  assert.deepEqual((await call('session', undefined, second)).data, { user: null })
  inspect((db) => assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get().n, 1))
  assert.deepEqual((await call('login', player)).data, first.data)
})

test('遇到其他应用数据库和未来版本时拒绝启动，保留现有内容', async (t) => {
  const { call, inspect, stop, start } = await fixture(t, { disk: true })
  await call('register', player)
  await stop()
  inspect((db) => db.exec('PRAGMA user_version = 999'))
  await assert.rejects(start(), /版本不兼容/)
  inspect((db) => {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 999)
    assert.equal(db.prepare('SELECT count(*) AS n FROM accounts').get().n, 1)
    db.exec('PRAGMA user_version = 0; PRAGMA application_id = 0')
  })
  await assert.rejects(start(), /空库/)
  inspect((db) => assert.equal(db.prepare('SELECT count(*) AS n FROM accounts').get().n, 1))
})

test('只绑定回环地址，拒绝公网明文来源和非来源地址', async () => {
  const database = ':memory:'
  for (const origin of ['http://game.invalid', 'https://game.invalid/path', 'null', 'file:///']) {
    assert.throws(() => createAccountServer({ database, origin }))
  }
  const server = createAccountServer({ database, origin: site })
  assert.throws(() => server.listen(0, '0.0.0.0'), /回环/)
  assert.throws(() => server.listen({ port: 0, host: '::' }), /回环/)
  await new Promise((resolve) => server.listen({ port: 0, host: '127.0.0.1' }, resolve))
  await new Promise((resolve) => server.close(resolve))
})

test('游客不建号，校验请求来源、类型、字段、字节数和 UTF-8', async (t) => {
  const { call, inspect } = await fixture(t, { disk: true })
  const guest = await call('session')
  assert.deepEqual(guest.data, { user: null })
  assert.ok(!guest.cookie)
  await call('session', undefined, null, 403, { headers: { Origin: 'https://other.invalid' } })
  await call('session', undefined, null, 403, { headers: { 'Sec-Fetch-Site': 'same-site' } })
  await call('register', player, null, 403, { omitOrigin: true })
  await call('register', player, null, 403, { headers: { Origin: `${site}0` } })
  for (const type of ['text/plain', 'application/jsonp', 'application/json; charset=gbk']) {
    await call('register', player, null, 415, { headers: { 'Content-Type': type } })
  }
  await call('register', player, null, 415, { headers: { 'Content-Encoding': 'gzip' } })
  await call('register', player, null, 400, { raw: '{' })
  await call('register', player, null, 400, { raw: Buffer.from([0xff]) })
  await call('register', { ...player, name: 'x'.repeat(5000) }, null, 413)
  for (const body of [null, [], 1, { ...player, id: 'extra' }, { name: 'test' }]) {
    await call('register', body, null, 400)
  }
  for (const name of ['abc', 'X'.repeat(21), '小队玩家', 'test-1', 'name ', 1234]) {
    await call('register', { ...player, name }, null, 400)
  }
  for (const password of [null, 1234567890, '🙂'.repeat(9), '🙂'.repeat(129), 'xxxxxxxxxx\ud800']) {
    await call('register', { ...player, password }, null, 400)
  }
  await call('logout', { extra: 1 }, null, 400)
  await call('register', undefined, null, 404)
  inspect((db) => assert.equal(db.prepare('SELECT count(*) AS n FROM accounts').get().n, 0))
})

test('注册即登录，名称忽略大小写，口令保留空格，替换会话和退出立即生效', async (t) => {
  const { call } = await fixture(t)
  const one = await call('register', player)
  assert.ok(one.cookie && one.id)
  assert.deepEqual(one.data, { user: { id: one.id, name: player.name } })
  assert.deepEqual(one.flags.sort(), ['HttpOnly', 'Max-Age=604800', 'Path=/', 'SameSite=Strict'])
  assert.deepEqual((await call('session', undefined, one)).data, one.data)
  const form = { ...player, name: player.name.toLowerCase() }
  await call('register', form, null, 409)
  const wrong = await call('login', { ...form, password: player.password.trimStart() }, null, 401)
  const absent = await call('login', { ...form, name: 'Missing' }, null, 401)
  assert.deepEqual(wrong.data, absent.data)
  const two = await call('login', form, one)
  assert.deepEqual(two.data, one.data)
  assert.ok(two.cookie && two.cookie !== one.cookie)
  assert.deepEqual((await call('session', undefined, one)).data, { user: null })
  const out = await call('logout', {}, two)
  assert.deepEqual(out.data, { ok: true })
  assert.ok(out.flags.includes('Max-Age=0'))
  assert.deepEqual((await call('session', undefined, two)).data, { user: null })
  await call('logout', {})
})

test('HTTPS 采用 Secure 主机 Cookie，Unicode 口令和账号名长度包含边界值', async (t) => {
  const { call } = await fixture(t, { origin: 'https://game.invalid' })
  const shortest = { name: 'a_10', password: '🙂'.repeat(10) }
  const first = await call('register', shortest)
  assert.ok(first.flags.includes('Secure') && first.flags.includes('HttpOnly'))
  assert.ok(first.cookie.startsWith('__Host-') && !first.flags.some((flag) => flag.startsWith('Domain')))
  const longest = { name: 'X'.repeat(20), password: `${'🙂'.repeat(127)}甲` }
  const second = await call('register', longest, first)
  assert.deepEqual((await call('session', undefined, first)).data, { user: null })
  assert.deepEqual((await call('session', undefined, second)).data, second.data)
  await call('login', { ...longest, password: `${'🙂'.repeat(127)}乙` }, null, 401)
  assert.deepEqual((await call('login', longest)).data, second.data)
})

test('改密和注销核对页面玩家、会话和口令，改密仅保留本会话，注销清除所有会话', async (t) => {
  const { call, inspect } = await fixture(t, { disk: true })
  const one = await call('register', player)
  const two = await call('login', player)
  const change = { password: player.password, newPassword: updated }
  const remove = { password: updated }
  for (const [path, form] of [
    ['password', change],
    ['delete', remove],
  ]) {
    await call(path, form, null, 401)
    for (const id of [undefined, 'other']) {
      const denied = await call(path, form, { cookie: one.cookie, id }, 403)
      assert.equal(denied.data.error, 'player_mismatch')
    }
  }
  await call('password', { password: player.password }, one, 400)
  await call('password', { ...change, newPassword: 'short' }, one, 400)
  await call('password', { ...change, password: updated }, one, 401)
  assert.deepEqual((await call('session', undefined, two)).data, two.data)
  assert.deepEqual((await call('password', change, one)).data, { ok: true })
  assert.deepEqual((await call('session', undefined, one)).data, one.data)
  assert.deepEqual((await call('session', undefined, two)).data, { user: null })
  await call('login', player, null, 401)
  const three = await call('login', { ...player, password: updated })
  await call('delete', { password: player.password }, one, 401)
  const gone = await call('delete', remove, one)
  assert.deepEqual(gone.data, { ok: true })
  assert.ok(gone.flags.includes('Max-Age=0'))
  assert.deepEqual((await call('session', undefined, three)).data, { user: null })
  inspect((db) => {
    assert.equal(db.prepare('SELECT count(*) AS n FROM accounts').get().n, 0)
    assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get().n, 0)
  })
  const again = await call('register', player)
  assert.notEqual(again.id, one.id)
})

test('会话按固定期限过期，日常请求回收旧记录，途中查看不续期', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { call, inspect } = await fixture(t, { disk: true })
  const auth = await call('register', player)
  t.mock.timers.tick(7 * 86_400_000 - 1)
  assert.deepEqual((await call('session', undefined, auth)).data, auth.data)
  t.mock.timers.tick(1)
  assert.deepEqual((await call('session', undefined, auth)).data, { user: null })
  await call('save', undefined, auth, 401)
  t.mock.timers.tick(60_000)
  await call('session')
  inspect((db) => assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get().n, 0))
})

test('口令计算单项执行、只排两项，失败释放名额，账号大小写共享频率上限', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const guard = passwordGuard()
  const order = []
  const hold = Promise.withResolvers()
  const first = guard('One1', async () => {
    order.push(1)
    await hold.promise
    throw new Error('合成失败')
  })
  const second = guard('Two2', () => order.push(2))
  const third = guard('Three3', () => order.push(3))
  await assert.rejects(
    guard('Four4', () => order.push(4)),
    { status: 503, code: 'account_busy' },
  )
  assert.deepEqual(order, [1])
  hold.resolve()
  await assert.rejects(first, /合成失败/)
  await Promise.all([second, third])
  assert.deepEqual(order, [1, 2, 3])
  for (let i = 0; i < 11; i++) await guard('one1', () => true)
  await assert.rejects(
    guard('ONE1', () => true),
    { status: 429, code: 'rate_limited' },
  )
  for (let i = 0; i < 46; i++) await guard(`other${i}`, () => true)
  await assert.rejects(
    guard('next', () => true),
    { status: 429 },
  )
  t.mock.timers.tick(60_000)
  await guard('one1', () => true)
})
