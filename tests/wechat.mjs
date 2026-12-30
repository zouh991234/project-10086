import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const pack = (file) => `dist-wechat/${file}`
const script = readFileSync(pack('game.js'), 'utf8')
const level = JSON.parse(readFileSync('data/levels/01-meadow.json', 'utf8'))
const towerNames = '豆荚连射 · 爆栗炮 · 霜铃花'
const files = ['art/actors.png', 'art/ranks.png', 'art/tokens.png', 'art/stride.png', 'art/meadow.jpg']

test('小游戏成品只包含独立脚本、项目配置和首关资源，发行清单小于 4 MB', () => {
  const entries = readdirSync('dist-wechat', { recursive: true })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => name !== 'project.private.config.json' && statSync(pack(name)).isFile())
  assert.deepEqual(entries.sort(), ['game.js', 'game.json', 'project.config.json', ...files].sort())
  assert.ok(entries.reduce((total, name) => total + statSync(pack(name)).size, 0) < 4_000_000)
  const config = JSON.parse(readFileSync(pack('project.config.json'), 'utf8'))
  assert.equal(config.compileType, 'game')
  assert.equal(config.projectname, '保卫郭郭')
  assert.equal(config.appid, undefined)
  assert.equal(JSON.parse(readFileSync(pack('game.json'), 'utf8')).deviceOrientation, 'portrait')
  const maps = readdirSync('data/levels')
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(`data/levels/${name}`, 'utf8')).name)
  assert.deepEqual(
    maps.filter((name) => script.includes(name)),
    [level.name],
  )
  assert.doesNotMatch(
    script,
    /\b(document|window|localStorage|HTMLImageElement|globalThis|require|fetch|Image|URL)\b/,
  )
  for (const name of files) {
    const data = readFileSync(pack(name))
    if (name.endsWith('.png')) {
      assert.equal(data.subarray(1, 4).toString(), 'PNG')
      assert.equal(data[25], 6, '保留 RGBA 透明通道')
      const edge = name === 'art/stride.png' ? 628 : 836
      const expected = name === 'art/tokens.png' ? [418, 136] : [edge, edge]
      assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], expected)
    } else {
      assert.equal(data.readUInt16BE(), 0xffd8)
      assert.equal(data.readUInt16BE(data.length - 2), 0xffd9)
    }
  }
})

const nothing = () => {}
const settle = () => new Promise((resolve) => setImmediate(resolve))

// 仅从画布绘制和存储观察结果。通过实际地形绘制矩阵定位塔位，不读取游戏内部状态。
async function boot({
  failArt,
  storage = new Map(),
  failWrite = false,
  width = 390,
  height = 844,
  pixelRatio = 3,
} = {}) {
  const hooks = {}
  const calls = []
  const labels = []
  const forecasts = new Set()
  const pictures = []
  const rings = []
  const colors = new Set()
  const stack = []
  let matrix = [1, 0, 0, 1, 0, 0]
  let terrain
  let frame
  let now = 0
  let writes = 0
  let draws = 0
  const viewport = {
    windowWidth: width,
    windowHeight: height,
    pixelRatio,
    safeArea: { left: 0, right: width, top: 30, bottom: height - 26 },
  }
  const dpr = Math.min(2, pixelRatio)
  const at = ([a, b, c, d, e, f], x, y) => ({
    clientX: (a * x + c * y + e) / dpr,
    clientY: (b * x + d * y + f) / dpr,
    identifier: 9,
  })
  const pen = {
    beginPath: nothing,
    closePath: nothing,
    fill() {
      colors.add(this.fillStyle)
    },
    stroke() {
      colors.add(this.strokeStyle)
    },
    arc(x, y, radius) {
      if (radius === 410) rings.push(at(matrix, x, y))
    },
    arcTo: nothing,
    moveTo: nothing,
    lineTo: nothing,
    quadraticCurveTo: nothing,
    setLineDash: nothing,
    strokeText: nothing,
    createRadialGradient: () => ({ addColorStop: nothing }),
    save() {
      stack.push({ matrix, mode: this.globalCompositeOperation })
    },
    restore() {
      const saved = stack.pop()
      matrix = saved.matrix
      this.globalCompositeOperation = saved.mode
    },
    translate(x, y) {
      const [a, b, c, d, e, f] = matrix
      matrix = [a, b, c, d, e + a * x + c * y, f + b * x + d * y]
    },
    rotate(angle) {
      const [a, b, c, d, e, f] = matrix
      const u = Math.cos(angle),
        v = Math.sin(angle)
      matrix = [a * u + c * v, b * u + d * v, c * u - a * v, d * u - b * v, e, f]
    },
    scale(x, y) {
      const [a, b, c, d, e, f] = matrix
      matrix = [a * x, b * x, c * y, d * y, e, f]
    },
    fillRect(x, y, w, h) {
      if (x === 0 && y === 0 && w === viewport.windowWidth && h === viewport.windowHeight) {
        draws++
        labels.length = 0
        pictures.length = 0
        rings.length = 0
        colors.clear()
      }
    },
    fillText(text, x, y, maxWidth) {
      labels.push({ text, color: this.fillStyle, maxWidth, ...at(matrix, x, y) })
      if (text.startsWith('下波 ')) forecasts.add(text)
    },
    drawImage(img, ...args) {
      if (args.length === 4) {
        assert.equal(img.path, 'art/meadow.jpg')
        terrain = matrix
      } else {
        const [x, y, w, h] = args
        assert.equal(args.length, 8)
        assert.ok(
          x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= img.width + 1e-6 && y + h <= img.height + 1e-6,
          `${img.path} 切片越界`,
        )
        pictures.push({
          source: img.path,
          sx: x,
          sy: y,
          mode: this.globalCompositeOperation ?? 'source-over',
          ...at(matrix, args[4] + args[6] / 2, args[5] + args[7] / 2),
        })
      }
    },
  }
  const canvas = {
    getContext(type) {
      assert.equal(type, '2d')
      return pen
    },
  }
  const wx = {
    createCanvas() {
      calls.push('canvas')
      return canvas
    },
    getWindowInfo() {
      calls.push('windowInfo')
      return viewport
    },
    getMenuButtonBoundingClientRect: () => ({
      bottom: viewport.windowHeight > viewport.windowWidth ? 70 : 34,
    }),
    getStorageSync(key) {
      calls.push('read')
      return storage.get(key) ?? ''
    },
    setStorageSync(key, value) {
      writes++
      if (failWrite) throw new Error('存储空间不足')
      storage.set(key, value)
    },
    createImage() {
      return {
        set src(path) {
          calls.push(path)
          assert.ok(files.includes(path))
          assert.equal(typeof this.onload, 'function')
          assert.equal(typeof this.onerror, 'function')
          if (path === failArt) {
            failArt = null
            this.onerror()
            return
          }
          const data = readFileSync(pack(path))
          this.path = path
          this.width = path.endsWith('jpg') ? 1672 : data.readUInt32BE(16)
          this.height = path.endsWith('jpg') ? 941 : data.readUInt32BE(20)
          this.onload()
        },
      }
    },
  }
  for (const event of [
    'TouchStart',
    'TouchMove',
    'TouchEnd',
    'TouchCancel',
    'Hide',
    'Show',
    'WindowResize',
  ]) {
    wx[`on${event}`] = (handler) => {
      assert.equal(hooks[event], undefined)
      hooks[event] = handler
    }
  }
  runInNewContext(
    script,
    {
      wx,
      Date: { now: () => now },
      requestAnimationFrame(fn) {
        assert.equal(frame, undefined)
        frame = fn
      },
    },
    { filename: 'game.js', contextCodeGeneration: { strings: false, wasm: false } },
  )
  const advance = (ms = 0) => {
    now += ms
    const callback = frame
    frame = undefined
    callback?.()
    assert.equal(stack.length, 0)
  }
  const find = (text) =>
    labels.findLast((item) => (typeof text === 'string' ? item.text === text : text.test(item.text)))
  const start = (finger) => hooks.TouchStart({ touches: [finger], changedTouches: [finger] })
  const move = (finger) => hooks.TouchMove({ touches: [finger], changedTouches: [finger] })
  const end = (finger) => hooks.TouchEnd({ touches: [], changedTouches: [finger] })
  const tap = (point) => {
    const finger = typeof point === 'string' ? find(point) : point
    assert.ok(finger, `${String(point)} 未显示，屏幕文字 ${labels.map((item) => item.text).join(' / ')}`)
    start(finger)
    end(finger)
  }
  const site = (index) => at(terrain, level.sites[index].x, level.sites[index].y)
  const spark = () => pictures.findLast((img) => img.source === 'art/tokens.png' && img.sx === 831 / 3)
  // 首关一级塔位于 actors 图集第一行，菜单中的三枚图标最后绘制。
  const offers = () => pictures.filter((item) => item.source === 'art/actors.png' && item.sy < 60).slice(-3)
  const stats = () => {
    const header = find('暂停').clientY
    return labels
      .filter((item) => Math.abs(item.clientY - header) < 8 && /^\d+$/.test(item.text))
      .map((item) => Number(item.text))
  }
  await settle()
  advance()
  assert.equal(calls[0], 'canvas')
  assert.deepEqual(calls.filter((name) => name.startsWith('art/')).sort(), [...files].sort())
  assert.equal(canvas.width, width * dpr)
  assert.equal(canvas.height, height * dpr)
  return {
    hooks,
    advance,
    site,
    offers,
    stats,
    find,
    tap,
    start,
    move,
    end,
    spark,
    rings,
    colors,
    pictures,
    forecasts,
    storage,
    viewport,
    writes: () => writes,
    draws: () => draws,
    pending: () => !!frame,
  }
}

test('无 DOM 启动，图片报错可重试，触摸拖出、取消、多指和重复抬手不扣费', async () => {
  const game = await boot({ failArt: 'art/ranks.png' })
  const { hooks, advance, site, stats, find, tap } = game
  assert.ok(find('保卫郭郭'))
  assert.ok(find('插画加载失败 · ranks'))
  assert.equal(game.pending(), false)
  tap('重新加载')
  await settle()
  advance()
  assert.deepEqual(stats(), [10, 180, 0])
  tap(site(2))
  const finger = find('90')
  const start = { touches: [finger], changedTouches: [finger] }
  const end = { touches: [], changedTouches: [finger] }
  hooks.TouchStart(start)
  hooks.TouchCancel(end)
  hooks.TouchEnd(end)
  hooks.TouchStart(start)
  hooks.TouchMove({ touches: [find('135')] })
  hooks.TouchEnd(end)
  hooks.TouchStart(start)
  hooks.TouchStart({ touches: [finger, { ...finger, identifier: 12 }] })
  hooks.TouchEnd(end)
  hooks.TouchStart(start)
  hooks.TouchEnd({ touches: [], changedTouches: [{ ...finger, identifier: 10 }] })
  assert.deepEqual(stats(), [10, 180, 0])
  tap(finger)
  hooks.TouchEnd(end)
  assert.deepEqual(stats(), [10, 90, 0])
  tap(site(2))
  tap('升级')
  assert.deepEqual(stats(), [10, 10, 0])
  assert.ok(game.pictures.some((img) => img.source === 'art/ranks.png'))
  assert.equal(find('升级').color, '#505050')
  assert.equal(find('125 金').color, '#505050')
  tap('升级')
  assert.deepEqual(stats(), [10, 10, 0])
  assert.ok(find('豆荚连射 2级 · 伤害 25 → 36'))
  assert.ok(!find(/还差|金币不足/))
  tap('出售')
  tap('取消')
  tap('出售')
  tap('卖出 +170')
  assert.deepEqual(stats(), [10, 180, 0])
  Object.assign(game.viewport, { windowWidth: 844, windowHeight: 390 })
  hooks.WindowResize()
  tap(site(3))
  tap('135')
  assert.deepEqual(stats(), [10, 45, 0])
})

test('空木台旁列出三种塔和原价，换台、收起、转屏不扣费，按最终塔位建造', async () => {
  for (const [width, height, pixelRatio] of [
    [320, 568, 2],
    [375, 812, 3],
    [390, 844, 3],
    [568, 290, 2],
    [568, 300, 2],
    [568, 320, 2],
    [844, 390, 3],
    [768, 768, 2],
    [1366, 768, 1],
  ]) {
    const { site, offers, find, tap, stats, hooks, viewport } = await boot({ width, height, pixelRatio })
    assert.ok(!find(towerNames))
    for (const [index, spot] of level.sites.entries()) {
      if (spot.crystal) continue
      const p = site(index)
      tap(p)
      assert.ok(find(towerNames))
      const icons = offers()
      assert.deepEqual(
        icons.map((icon) => Math.round(icon.sx * 1.5)),
        [56, 443, 849],
      )
      const prices = ['90', '135', '110'].map(find)
      for (const label of [...icons, ...prices]) {
        assert.ok(label.clientX > 8 && label.clientX < width - 8)
        assert.ok(label.clientY > find('暂停').clientY + 24 && label.clientY < find('开波').clientY - 22)
      }
      for (const [i, icon] of icons.entries()) {
        assert.ok(Math.abs(prices[i].clientX - icon.clientX) < 16)
        assert.ok(prices[i].clientY > icon.clientY)
      }
      assert.ok(Math.hypot(icons[1].clientX - p.clientX, icons[1].clientY - p.clientY) < 200)
      for (const [other, target] of level.sites.entries()) {
        if (other === index || target.crystal) continue
        tap(site(other))
        assert.ok(find(towerNames), `${width}×${height} 从木台 ${index} 换到 ${other} 时误购或关闭`)
        tap(p)
      }
      tap(p)
      assert.ok(!find(towerNames))
    }
    tap(site(0))
    tap({ clientX: 12, clientY: find('开波').clientY - 28, identifier: 9 })
    assert.ok(!find(towerNames))
    tap(site(0))
    tap(site(4))
    assert.deepEqual(stats(), [10, 180, 0])
    const finger = offers()[2]
    hooks.TouchStart({ touches: [finger] })
    Object.assign(viewport, { windowWidth: height, windowHeight: width })
    hooks.WindowResize()
    hooks.TouchEnd({ touches: [], changedTouches: [finger] })
    assert.deepEqual(stats(), [10, 180, 0])
    tap(offers()[2])
    assert.ok(!find(towerNames))
    assert.deepEqual(stats(), [10, 70, 0])
    tap(site(4))
    assert.ok(find(/^霜铃花 1级/))
  }
})

test('塔章间的空白可以收起建造菜单，点图标和价签都能建塔', async () => {
  const { site, offers, find, tap, stats } = await boot()
  tap(site(2))
  const [pod, nut] = offers()
  tap({
    clientX: (pod.clientX + nut.clientX) / 2,
    clientY: (pod.clientY + nut.clientY) / 2,
    identifier: 9,
  })
  assert.ok(!find(towerNames))
  assert.deepEqual(stats(), [10, 180, 0])
  tap(site(2))
  tap(offers()[0])
  assert.deepEqual(stats(), [10, 90, 0])
  tap(site(3))
  tap('90')
  assert.deepEqual(stats(), [10, 0, 0])
})

test('余额不足时建塔和升级置灰，收入到账恢复，按住灰色卡片期间到账不会误买', async () => {
  const { hooks, site, offers, find, tap, stats, advance } = await boot({ width: 320, height: 568 })
  tap(site(2))
  tap(offers()[0])
  tap(site(8))
  tap('开波')
  tap(site(4))
  assert.deepEqual(
    offers().map((icon) => icon.mode),
    ['source-over', 'luminosity', 'luminosity'],
  )
  assert.equal(find('90').color, '#FFF3CA')
  assert.equal(find('135').color, '#dedede')
  assert.equal(find('110').color, '#dedede')
  tap('135')
  tap(offers()[2])
  assert.deepEqual(stats(), [10, 90, 0])
  assert.ok(find(towerNames))
  assert.ok(!find(/还差|金币不足/))
  const finger = offers()[1]
  hooks.TouchStart({ touches: [finger] })
  for (let i = 0; i < 16 && !stats()[2]; i++) advance(250)
  hooks.TouchEnd({ touches: [], changedTouches: [finger] })
  assert.deepEqual(stats(), [10, 135, 1])
  assert.equal(find('135').color, '#FFF3CA')
  assert.equal(offers()[1].mode, 'source-over')
  assert.equal(offers()[1].clientX, finger.clientX)
  assert.equal(offers()[1].clientY, finger.clientY)
  tap(offers()[1])
  assert.deepEqual(stats(), [10, 0, 1])
  tap(site(2))
  assert.equal(find('升级').color, '#505050')
  for (let i = 0; i < 240 && stats()[1] < 80; i++) advance(250)
  assert.equal(find('升级').color, '#412718')
  const before = stats()[1]
  tap('升级')
  assert.equal(stats()[1], before - 80)
  assert.ok(find('豆荚连射 2级 · 伤害 25 → 36'))
})

test('首波预告、蜜晶不可建塔、无萤火提示、触摸移动目标与取消集火', async () => {
  for (const [width, height] of [
    [320, 568],
    [844, 390],
  ]) {
    const { find, site, tap, advance, stats, pictures } = await boot({ width, height })
    assert.ok(find('首波 紫绒球×6 · 点木桩，再选塔'))
    tap(site(8))
    assert.ok(!find(towerNames))
    assert.ok(find('没有塔能打到这里'))
    tap(site(0))
    tap('90')
    assert.deepEqual(stats(), [10, 90, 0])
    tap(site(0))
    assert.ok(!find('点灯'))
    tap('萤火')
    assert.ok(find('打碎蜜晶可获得萤火'))
    tap('升级')
    assert.ok(find('豆荚连射 2级 · 伤害 25 → 36'))
    tap('开波')
    assert.ok(find('下波 紫绒球×9'))
    advance(200)
    const puff = pictures.find((image) => image.source === 'art/stride.png')
    assert.ok(puff)
    tap(puff)
    assert.ok(find('集火紫绒球 · 65/65'))
    tap(puff)
    assert.ok(find('已取消集火'))
    tap(site(10))
    assert.ok(find('没有塔能打到这里'))
  }
})

// 从开波起按 1× 推进，每次回调不超过宿主的 250 毫秒上限。
function battleClock(advance) {
  let elapsed = 0
  return (tick) => {
    const deadline = Math.ceil((tick * 1000) / 30)
    while (elapsed < deadline) {
      const delta = Math.min(250, deadline - elapsed)
      advance(delta)
      elapsed += delta
    }
  }
}

const waitingArc = '#ffdc51'
const reticle = '#c2381c'
const podShot = '#6bff4c'

test('提前点名紫绒球，进射程自动从金弧改为红准星，首发命中后可取消', async () => {
  for (const [width, height] of [
    [320, 568],
    [320, 320],
    [568, 290],
    [844, 390],
  ]) {
    const { site, tap, advance, find, pictures, colors, stats } = await boot({ width, height })
    const until = battleClock(advance)
    // 点名的小兽绘在同伴前面，移动后要从新一帧取得它的触点。
    const puff = () => pictures.findLast((image) => image.source === 'art/stride.png')
    tap(site(2))
    tap('90')
    tap('开波')
    until(22)
    tap(puff())
    const waiting = find('紫绒球 65/65 · 等入射程')
    assert.ok(waiting)
    assert.ok(waiting.clientX - waiting.maxWidth / 2 > 0)
    assert.ok(waiting.clientX + waiting.maxWidth / 2 < find('第 1 波').clientX - 35)
    until(72)
    assert.ok(find(waiting.text))
    assert.ok(colors.has(waitingArc))
    assert.ok(!colors.has(reticle))
    // 本步先开火再移动。第 73 步走进射程，第 74 步发射，第 80 步命中。
    until(73)
    assert.ok(find('集火紫绒球 · 65/65'))
    assert.ok(!colors.has(waitingArc))
    assert.ok(colors.has(reticle))
    assert.ok(!colors.has(podShot))
    until(74)
    assert.ok(colors.has(podShot))
    until(79)
    assert.ok(find('集火紫绒球 · 65/65'))
    until(80)
    assert.ok(find('集火紫绒球 · 49/65'))
    tap(puff())
    assert.ok(find('已取消集火'))
    assert.ok(!colors.has(reticle))
    assert.ok(!colors.has(waitingArc))
    assert.deepEqual(stats(), [10, 90, 0])
  }
})

test('无塔可提前点名和取消，补塔后接手原目标，蜜晶仍需有塔覆盖', async () => {
  const { tap, advance, site, find, pictures, colors, stats } = await boot({ width: 320, height: 568 })
  const until = battleClock(advance)
  tap('开波')
  until(22)
  tap(site(8))
  assert.ok(find('没有塔能打到这里'))
  const puff = pictures.find((image) => image.source === 'art/stride.png')
  tap(puff)
  assert.ok(find('紫绒球 65/65 · 等入射程'))
  tap(puff)
  assert.ok(find('已取消集火'))
  assert.ok(!colors.has(waitingArc))
  tap(puff)
  until(80)
  assert.ok(find('紫绒球 65/65 · 等入射程'))
  assert.ok(colors.has(waitingArc))
  assert.ok(!colors.has(reticle))
  assert.ok(!colors.has(podShot))
  assert.deepEqual(stats(), [10, 180, 0])
  tap(site(2))
  tap('90')
  assert.ok(find('集火紫绒球 · 65/65'))
  assert.ok(colors.has(reticle))
  until(87)
  assert.ok(find('集火紫绒球 · 49/65'))
  assert.deepEqual(stats(), [10, 90, 0])
})

test('暂停停止请求和绘制新帧，静态按钮仍能按下和取消，继续后仅有一条帧循环', async () => {
  const { tap, advance, hooks, find, pending, draws } = await boot()
  tap('开波')
  tap('暂停')
  const atPause = draws()
  for (let i = 0; i < 60; i++) advance(16)
  assert.equal(pending(), false)
  assert.equal(draws(), atPause)
  const resume = find('继续')
  hooks.TouchStart({ touches: [resume] })
  assert.ok(find('继续').clientY > resume.clientY)
  hooks.TouchCancel()
  assert.equal(find('继续').clientY, resume.clientY)
  assert.equal(pending(), false)
  tap('继续')
  tap('暂停')
  tap('继续')
  const atResume = draws()
  for (let i = 0; i < 60; i++) advance(16)
  assert.equal(pending(), true)
  assert.equal(draws(), atResume + 60)
})

test('按 30 步推进清障与点灯，隐藏和主动暂停后均须手动恢复', async () => {
  const { hooks, advance, site, stats, find, tap, start, move, end, spark } = await boot({
    width: 320,
    height: 568,
  })
  tap(site(2))
  tap('90')
  tap(site(8))
  assert.ok(find('集火蜜晶 · 击碎可得萤火'))
  tap('开波')
  assert.ok(find('蜜晶 128/128 · +45 金币'))
  for (let i = 0; i < 8; i++) advance(250)
  assert.deepEqual(stats(), [10, 90, 0])
  hooks.TouchStart({ touches: [find('暂停')] })
  hooks.Hide()
  advance(15000)
  hooks.Show()
  assert.ok(find('已暂停'))
  tap(site(2))
  advance(5000)
  tap('继续')
  assert.deepEqual(stats(), [10, 90, 0])
  tap('1×')
  advance(250)
  advance(250)
  advance(100)
  assert.deepEqual(stats(), [10, 135, 1])
  tap(site(2))
  assert.ok(!find('点灯'))
  assert.ok(find('升级'))
  assert.ok(find('出售'))
  assert.deepEqual(stats(), [10, 135, 1])
  start(spark())
  move(site(2))
  assert.ok(find('松手点亮 1 座塔 · 加速 6 秒'))
  assert.ok(!find('升级'))
  assert.deepEqual(stats(), [10, 135, 1])
  end(site(2))
  assert.deepEqual(stats(), [10, 135, 0])
  assert.ok(find('已点亮 · 加速 6 秒'))
  tap('暂停')
  hooks.Hide()
  hooks.Show()
  tap('重开')
  assert.ok(find('1×'))
  assert.deepEqual(stats(), [10, 180, 0])
  tap('开波')
  for (let i = 0; i < 800 && !find('星灯熄灭了'); i++) advance(250)
  assert.ok(find('星灯熄灭了'))
  assert.ok(find('先在弯道建塔，再开波'))
  tap('再来一局')
  assert.deepEqual(stats(), [10, 180, 0])
})

// 两个回弯各建一座豆荚，先后打碎相邻蜜晶。保留两枚萤火可检出重复扣费。
async function twoSparks(options) {
  const game = await boot(options)
  const { site, tap, advance, stats } = game
  for (const index of [2, 3]) {
    tap(site(index))
    tap('90')
  }
  tap(site(8))
  tap('开波')
  for (let i = 0; i < 20 && stats()[2] === 0; i++) advance(250)
  tap(site(9))
  for (let i = 0; i < 36 && stats()[2] === 1; i++) advance(250)
  assert.equal(stats()[2], 2)
  return game
}

test('从顶部图标拖出萤火，横竖屏跟手预览范围和联动塔数，松手只扣一枚', async () => {
  for (const [width, height, pixelRatio] of [
    [320, 568, 2],
    [390, 844, 3],
    [568, 290, 2],
    [844, 390, 3],
    [1366, 768, 1],
  ]) {
    const { site, tap, start, move, end, spark, stats, find, rings, advance } = await twoSparks({
      width,
      height,
      pixelRatio,
    })
    const before = stats()
    const icon = spark()
    assert.ok(find('拖动'))
    tap(icon)
    tap(site(2))
    assert.ok(find('升级'))
    assert.ok(!find('点灯'))
    assert.deepEqual(stats(), before)
    start(icon)
    const cancel = find('取消')
    assert.ok(Math.hypot(cancel.clientX - icon.clientX, cancel.clientY - icon.clientY) < 24)
    assert.ok(!find('出售'))
    for (const index of [2, 3]) {
      const tower = site(index)
      move({ ...tower, clientX: tower.clientX + 3 })
      assert.ok(find('松手点亮 2 座塔 · 加速 6 秒'))
      assert.deepEqual(rings, [tower])
      assert.deepEqual(stats(), before)
    }
    end(site(3))
    end(site(3))
    assert.deepEqual(rings, [])
    assert.ok(!find('取消'))
    assert.ok(find('已点亮 · 加速 6 秒'))
    assert.equal(stats()[2], 1)
    start(spark())
    move(site(2))
    assert.ok(find('这里不能点灯，松手取消'))
    end(site(2))
    assert.equal(stats()[2], 1)
    start(spark())
    move(site(2))
    advance(40)
    assert.ok(find('松手点亮 2 座塔 · 加速 6 秒'))
    end(find('取消'))
    assert.equal(stats()[2], 1)
  }
})

test('拖回红区、松在空地或操作栏、移出屏幕及多指打断都不点灯', async () => {
  const { site, start, move, end, spark, stats, find, hooks, rings } = await twoSparks()
  const before = stats()
  const target = site(2)
  const other = { ...target, identifier: 12 }
  for (const interrupt of [
    () => {
      move(find('取消'))
      assert.deepEqual(rings, [])
      end(find('取消'))
    },
    () => end(site(0)),
    () => {
      move(site(0))
      assert.ok(find('这里不能点灯，松手取消'))
      end(site(0))
    },
    () => end(find('暂停')),
    () => end(find('1×')),
    () => end(find(/^松手点亮/)),
    () => end({ ...target, clientX: -1 }),
    () => {
      move({ ...target, clientX: -1 })
      move(target)
    },
    () => hooks.TouchStart({ touches: [target, other] }),
    () => hooks.TouchMove({ touches: [target, other] }),
    () => move(other),
    () => end(other),
    () => hooks.TouchCancel(),
    () => hooks.WindowResize(),
  ]) {
    start(spark())
    move(target)
    assert.ok(find(/^松手点亮/))
    interrupt()
    end(target)
    assert.deepEqual(stats(), before)
    assert.ok(find('1×'))
    assert.ok(!find('取消'))
    assert.deepEqual(rings, [])
  }
})

test('拖动中切后台会取消，回来继续后不能补交旧手势', async () => {
  const { site, start, move, end, spark, stats, find, hooks, tap, advance, rings } = await twoSparks()
  const before = stats()
  start(spark())
  move(site(3))
  assert.ok(find(/^松手点亮/))
  hooks.Hide()
  advance(15000)
  hooks.Show()
  assert.ok(find('已暂停'))
  assert.deepEqual(rings, [])
  tap('继续')
  end(site(3))
  assert.deepEqual(stats(), before)
  assert.ok(!find('取消'))
  start(find('拖动'))
  move(site(3))
  end(site(3))
  assert.equal(stats()[2], 1)
})

// 首关默认种子，按“优先清障”策略记录的模拟步号执行真实点按，另一组用例覆盖失败终局。
function playToVictory({ tap, site, advance, find, pictures }) {
  const until = battleClock(advance)
  function build(tick, id, price) {
    until(tick)
    tap(site(id))
    tap(price)
  }
  function upgrade(tick, id) {
    until(tick)
    tap(site(id))
    tap('升级')
    tap(site(id))
  }
  build(0, 2, '90')
  build(0, 3, '90')
  tap('开波')
  tap(site(8))
  until(120)
  tap(site(9))
  upgrade(300, 2)
  build(713, 0, '90')
  tap(site(7))
  build(1132, 4, '90')
  tap(site(10))
  upgrade(1342, 3)
  build(1818, 8, '135')
  upgrade(2313, 8)
  upgrade(3066, 8)
  upgrade(3486, 2)
  upgrade(3958, 3)
  build(4336, 9, '110')
  upgrade(4426, 9)
  build(4456, 1, '135')
  upgrade(4576, 1)
  until(4890)
  assert.ok(find('暮冠兽 · 半血后冲刺'))
  // 动作图集第四行是暮冠兽。从实际绘制的中心点名，立刻取消，保持原战斗策略。
  const boss = pictures.find((image) => image.source === 'art/stride.png' && image.sy > 450)
  assert.ok(boss)
  tap(boss)
  assert.ok(find(/^集火暮冠兽 · \d+\/2150$/))
  tap(boss)
  assert.ok(find('已取消集火'))
  upgrade(5114, 1)
  until(5199)
  assert.ok(find('第 10 波'))
  until(5200)
  assert.ok(find('守住了星灯'))
  assert.ok(find('获得 3 星 · 最佳 3 星'))
}

test('触摸完成十波无伤全清，保存一次，重新启动后可读回最高星', async () => {
  const game = await boot()
  playToVictory(game)
  assert.ok(game.forecasts.has('下波 岩甲龟×2 紫绒球×10 飞耳狐×4'))
  assert.ok(game.forecasts.has('下波 岩甲龟×3 暮冠兽×1 紫绒球×10 飞耳狐×8'))
  assert.equal(game.pending(), false)
  game.advance(250)
  assert.equal(game.writes(), 1)
  assert.equal(JSON.parse(game.storage.get('project10086.profile')).stars.meadow, 3)
  const again = await boot({ storage: game.storage })
  again.tap('暂停')
  assert.ok(again.find('晴风草甸 · 最佳 3 星'))
})

test('写入失败保留旧档，未知存档版本不覆盖', async () => {
  const key = 'project10086.profile'
  const storage = new Map([
    [key, JSON.stringify({ version: 1, stars: { meadow: 1 }, music: true, sfx: false })],
  ])
  const full = await boot({ storage, failWrite: true })
  playToVictory(full)
  assert.ok(full.find('无法保存进度，请检查本机存储'))
  assert.equal(JSON.parse(storage.get(key)).stars.meadow, 1)
  storage.set(key, '{"version":99}')
  const newer = await boot({ storage })
  assert.ok(newer.find('存档损坏或版本不兼容，已保留原档'))
  newer.tap('暂停')
  assert.ok(newer.find('存档损坏或版本不兼容，已保留原档'))
  newer.tap('继续')
  newer.advance(2300)
  assert.ok(newer.find('首波 紫绒球×6 · 点木桩，再选塔'))
  playToVictory(newer)
  assert.ok(newer.find('存档损坏或版本不兼容，已保留原档'))
  assert.equal(newer.writes(), 0)
  assert.equal(storage.get(key), '{"version":99}')
})
