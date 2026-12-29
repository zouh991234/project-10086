import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { Server } from 'node:http'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { passwordGuard } from './credentials.mjs'
import { createAccountServer } from './index.mjs'

const site = 'http://127.0.0.1:5173'
const player = { name: 'Light_01', password: ' 合成 口令样本🙂甲 ' }
const updated = ' 营地测试 乙🙂的口令 '

async function fixture(t, { origin = site, disk = false, validateSave } = {}) {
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
    server = createAccountServer({ database, origin, validateSave })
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
    assert.equal(response.status, status, `${method} ${path} 收到 ${response.status}，预期 ${status}`)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('access-control-allow-origin'), null)
    const [cookie, ...flags] = (response.headers.get('set-cookie') ?? '').split('; ')
    if (status >= 400) {
      assert.deepEqual(Object.keys(data).sort(), ['error', 'message'])
      assert.equal(typeof data.error, 'string')
      assert.match(data.message, /\p{Script=Han}/u)
      assert.ok(!cookie)
    }
    return { data, cookie, id: data.user?.id, flags, retry: response.headers.get('retry-after') }
  }
  await start()
  return { call, inspect, stop, start }
}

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
    const { digest, expires_at: until } = db.prepare(
      'SELECT digest, expires_at FROM sessions WHERE account_id = ?',
    ).get(first.id)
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
  await call('register', player, null, 403, { headers: { Origin: site + '0' } })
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
  for (const password of [null, 1234567890, '🙂'.repeat(9), '🙂'.repeat(129), 'x'.repeat(10) + '\ud800']) {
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
  const longest = { name: 'X'.repeat(20), password: '🙂'.repeat(127) + '甲' }
  const second = await call('register', longest, first)
  assert.deepEqual((await call('session', undefined, first)).data, { user: null })
  assert.deepEqual((await call('session', undefined, second)).data, second.data)
  await call('login', { ...longest, password: '🙂'.repeat(127) + '乙' }, null, 401)
  assert.deepEqual((await call('login', longest)).data, second.data)
})

test('改密和注销核对页面玩家、会话和口令，改密仅保留本会话，注销清除所有会话', async (t) => {
  const { call, inspect } = await fixture(t, { disk: true })
  const one = await call('register', player)
  const two = await call('login', player)
  const change = { password: player.password, newPassword: updated }
  const remove = { password: updated }
  for (const [path, form] of [['password', change], ['delete', remove]]) {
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

test('口令计算单项执行、只排两项，失败释放名额，账号大小写共享频率上限', async () => {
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
  await assert.rejects(guard('Four4', () => order.push(4)), { status: 503, code: 'account_busy' })
  assert.deepEqual(order, [1])
  hold.resolve()
  await assert.rejects(first, /合成失败/)
  await Promise.all([second, third])
  assert.deepEqual(order, [1, 2, 3])
  for (let i = 0; i < 11; i++) await guard('one1', () => true)
  await assert.rejects(guard('ONE1', () => true), { status: 429, code: 'rate_limited' })
  await guard('other', () => true)
})
