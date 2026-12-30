import '../ui/spark-drag.css'
import './editor.css'
import { LEVELS } from '../core/content'
import { type Point, WORLD } from '../core/types'
import { ArtLibrary } from '../platform/images'
import { frames } from '../rendering/atlas'
import { button, byId, element, row, waveChart } from './controls'
import { canRemove, Draft, locate, maps, movePoint, place, removePoint, selected, type Tab, type Tool } from './draft'
import { Inspector } from './inspector'
import { type Hit, MapView } from './map'
import { Trial } from './trial'

const art = new ArtLibrary()
const draft = new Draft(LEVELS[0])
const { cursor } = draft
const view = new MapView(art.pictures)
const { canvas } = view
const inspector = new Inspector(draft, refresh, update, () => startTrial(cursor.wave))
const tools = document.querySelectorAll<HTMLButtonElement>('[data-tool]')
const tabs = document.querySelectorAll<HTMLButtonElement>('[data-tab]')
const properties = byId('properties')
const reader = byId<HTMLDialogElement>('reader')
const replace = element('dialog')
const dirty = byId('dirty')
const source = byId<HTMLTextAreaElement>('json')
const file = byId<HTMLInputElement>('file')
const open = byId<HTMLSelectElement>('open')
const action = (id: string) => byId<HTMLButtonElement>(id)
const hints: Record<Tool, string> = {
  select: '拖动节点、塔位或蜜晶调整位置',
  node: '点地图，在所选节点后插入拐点',
  entry: '点地图设置新入口，终点沿用路线 1',
  site: '点地图放置空塔位',
  crystal: '点地图放置蜜晶',
}

let saved = JSON.stringify(draft.level)
let requested = ''
let tool: Tool = 'select'
let trial: Trial | undefined
let pressed: { id: number; start: Point; hit?: Hit } | undefined

function draw(point?: Point) {
  view.draw(draft.level, cursor, tool, point)
}

function chooseTool(mode: Tool) {
  pressed = undefined
  tool = mode
  for (const item of tools) item.setAttribute('aria-pressed', String(item.dataset.tool === mode))
  byId('hint').textContent = mode === 'node' && cursor.node === draft.level.paths[cursor.path].length - 1
    ? '点地图，在终点前插入拐点' : hints[mode]
  canvas.style.cursor = mode === 'select' ? 'default' : 'crosshair'
  draw()
}

function jump(error: string) {
  locate(error, cursor)
  refresh()
  const key = error.split(' ')[0].slice('level.'.length)
  const target = Array.from(properties.querySelectorAll<HTMLElement>('[data-key]'))
    .find((input) => input.dataset.key === key)
  if (target) {
    target.scrollIntoView({ block: 'nearest' })
    target.focus({ preventScroll: true })
  }
}

function status() {
  const root = byId('status')
  const errors = draft.errors
  const content = JSON.stringify(draft.level)
  dirty.hidden = content === saved
  dirty.textContent = requested === content ? '待确认下载' : '未导出'
  root.classList.toggle('bad', errors.length > 0)
  if (errors.length) {
    root.replaceChildren(element('strong', '', `${errors.length} 项需要修正`),
      ...errors.map((error) => button(error, () => jump(error), false, 'issue')))
  } else if (requested === content) {
    root.replaceChildren(element('strong', '', '已发起下载，请核对文件'))
    if (!dirty.hidden) {
      root.append(button('已确认保存', () => {
        saved = content
        requested = ''
        status()
      }))
    }
  } else {
    root.replaceChildren(element('strong', '', '✓  校验通过'), element('span', '', `${WORLD.width} × ${WORLD.height}`))
  }
  action('export').disabled = action('trial').disabled = !!errors.length
  action('undo').disabled = !draft.canUndo
  action('redo').disabled = !draft.canRedo
}

function update() {
  byId('title').textContent = draft.level.name || '未命名关卡'
  inspector.updateFields()
  waveChart(draft.level, cursor.wave, (i) => {
    cursor.wave = i
    cursor.tab = 'waves'
    properties.scrollTop = 0
    refresh()
  })
  status()
  draw()
}

function refresh() {
  if (cursor.tab === 'map') view.reveal(draft.level, cursor)
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.tab === cursor.tab))
  const scroll = properties.scrollTop
  inspector.show()
  properties.scrollTop = scroll
  chooseTool('select')
  update()
}

function startTrial(single?: number) {
  if (draft.errors.length) return
  pressed = undefined
  canvas.style.cursor = 'pointer'
  document.body.classList.add('testing')
  byId('playback').hidden = byId('exit').hidden = false
  properties.scrollTop = 0
  trial = new Trial(view, draft.level, single)
  byId('playback').scrollIntoView({ block: 'nearest' })
}

function endTrial() {
  trial?.stop()
  trial = undefined
  document.body.classList.remove('testing')
  byId('playback').hidden = byId('exit').hidden = true
  byId('playback').replaceChildren()
  properties.scrollTop = 0
  refresh()
}

function download() {
  const text = draft.exportJson()
  if (text === null) {
    status()
    return
  }
  const link = element('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  link.download = `${draft.level.id}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  // 浏览器无法告诉页面用户是否取消了下载，文件确认前仍保护当前改动。
  requested = JSON.stringify(draft.level)
  status()
}

function load(text: string) {
  const errors = draft.open(text)
  if (errors.length) {
    byId('rejected').replaceChildren(...errors.map((error) => element('div', '', error)))
    return
  }
  reader.close()
  saved = JSON.stringify(draft.level)
  requested = ''
  for (const box of byId('layers').querySelectorAll('input')) box.checked = true
  byId('coords').textContent = ''
  byId('chart').scrollLeft = 0
  properties.scrollTop = 0
  refresh()
}

function requestOpen(text: string) {
  if (dirty.hidden) return load(text)
  const title = element('h2', '', '替换当前草稿？')
  title.id = 'replace-title'
  const reason = requested === JSON.stringify(draft.level)
    ? '下载已发起，请先确认文件已保存在本机。'
    : '当前修改还没有导出，关闭页面后将无法找回。'
  const proceed = button('继续打开', () => {
    replace.close()
    load(text)
  }, false, 'danger')
  replace.replaceChildren(title, element('p', '', reason),
    row(button('取消', () => replace.close(), false, 'primary'), proceed))
  replace.showModal()
}

function files() {
  replace.setAttribute('aria-labelledby', 'replace-title')
  document.body.append(replace)
  const themes = new Map<string, HTMLOptGroupElement>()
  LEVELS.forEach(({ theme, name }, i) => {
    let group = themes.get(theme)
    if (!group) {
      group = element('optgroup')
      group.label = theme
      themes.set(theme, group)
      open.append(group)
    }
    group.append(new Option(`${i + 1} · ${name}`, String(i)))
  })
  open.onchange = () => {
    requestOpen(JSON.stringify(LEVELS[Number(open.value)]))
    open.value = ''
  }
  action('export').onclick = download
  action('import').onclick = () => {
    file.value = source.value = ''
    action('pick').textContent = '选择关卡文件'
    byId('rejected').replaceChildren()
    reader.showModal()
  }
  action('pick').onclick = () => file.click()
  file.onchange = async () => {
    const item = file.files?.[0]
    if (!item) return
    action('apply').disabled = true
    byId('rejected').replaceChildren()
    try {
      source.value = await item.text()
      action('pick').textContent = item.name
    } catch (error) {
      source.value = ''
      byId('rejected').textContent = error instanceof Error ? error.message : '无法读取关卡文件'
    } finally {
      action('apply').disabled = false
    }
  }
  action('apply').onclick = () => requestOpen(source.value)
  action('cancel').onclick = () => reader.close()
  window.addEventListener('beforeunload', (e) => {
    if (!dirty.hidden) e.preventDefault()
  })
}

function rounded(point: Point) {
  return {
    x: Math.min(WORLD.width, Math.max(0, Math.round(point.x))),
    y: Math.min(WORLD.height, Math.max(0, Math.round(point.y))),
  }
}

function moved(point: Point, down: { start: Point; hit?: Hit }) {
  if (!down.hit) return
  const origin = selected(draft.level, { ...cursor, ...down.hit })
  const dx = point.x - down.start.x
  const dy = point.y - down.start.y
  if (Math.hypot(dx, dy) * canvas.clientWidth / WORLD.width < 3) return
  return rounded({ x: origin.x + dx, y: origin.y + dy })
}

function pointers() {
  canvas.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary) return
    const start = view.point(event)
    const hit = tool === 'select' && !trial ? view.hit(draft.level, cursor, start) : undefined
    pressed = { id: event.pointerId, start, hit }
    canvas.setPointerCapture(event.pointerId)
  }
  canvas.onpointermove = (event) => {
    if (trial || !event.isPrimary) return
    const point = view.point(event)
    byId('coords').textContent = `X ${Math.round(point.x)}　Y ${Math.round(point.y)}`
    if (tool !== 'select') draw(point)
    else if (pressed?.hit) {
      const position = moved(point, pressed)
      if (!position) return draw()
      const copy = structuredClone(draft.level)
      const target = { ...cursor, ...pressed.hit }
      movePoint(copy, target, position)
      view.draw(copy, target, tool)
      canvas.style.cursor = 'grabbing'
    } else canvas.style.cursor = view.hit(draft.level, cursor, point) ? 'grab' : 'default'
  }
  canvas.onpointerup = (event) => {
    const down = pressed
    if (!down || down.id !== event.pointerId) return
    pressed = undefined
    const point = view.point(event)
    if (trial) {
      // 另一种输入设备在瞄准期间点画布，只取消瞄准，避免同时集火或建塔。
      if (!trial.cancelSpark()) trial.hit(point)
      return
    }
    if (tool !== 'select') {
      if (point.x < 0 || point.y < 0 || point.x > WORLD.width || point.y > WORLD.height) return draw()
      draft.change(place(tool, rounded(point)))
    } else if (down.hit) {
      const position = moved(point, down)
      Object.assign(cursor, down.hit, { tab: 'map' })
      if (position) draft.change((level, next) => movePoint(level, next, position))
    } else return
    properties.scrollTop = 0
    refresh()
  }
  canvas.onpointercancel = () => {
    pressed = undefined
    if (!trial) draw()
  }
  canvas.onpointerleave = () => {
    byId('coords').textContent = ''
    if (!trial && !pressed) draw()
  }
}

function history(back: boolean) {
  if (back) draft.undo()
  else draft.redo()
  refresh()
}

function keyboard(event: KeyboardEvent) {
  if (reader.open || replace.open) return
  const key = event.key.toLowerCase()
  if (trial) {
    if (key === 'escape' && !trial.cancelSpark()) endTrial()
    return
  }
  if ((event.ctrlKey || event.metaKey) && key === 's') {
    event.preventDefault()
    download()
    return
  }
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return
  if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
    event.preventDefault()
    history(key === 'z' && !event.shiftKey)
  } else if (key === 'escape') chooseTool('select')
  else if (event.target === canvas && cursor.tab === 'map' && tool === 'select') {
    if (key === 'delete' && canRemove(draft.level, cursor)) draft.change(removePoint)
    else if (key.startsWith('arrow')) {
      const step = event.shiftKey ? 10 : 1
      draft.change((level, next) => {
        const p = selected(level, next)
        const dx = Number(key === 'arrowright') - Number(key === 'arrowleft')
        const dy = Number(key === 'arrowdown') - Number(key === 'arrowup')
        movePoint(level, next, rounded({ x: p.x + step * dx, y: p.y + step * dy }))
      })
    } else return
    event.preventDefault()
    refresh()
  }
}

function controls() {
  for (const tab of tabs) tab.onclick = () => {
    cursor.tab = tab.dataset.tab as Tab
    properties.scrollTop = 0
    refresh()
  }
  for (const item of tools) item.onclick = () => {
    const mode = item.dataset.tool as Tool
    if (mode !== 'select' && mode === tool) return chooseTool('select')
    if (mode === 'node' || mode === 'entry') cursor.site = null
    cursor.tab = 'map'
    properties.scrollTop = 0
    refresh()
    chooseTool(mode)
  }
  byId('layers').onchange = () => draw()
  action('trial').onclick = () => startTrial()
  action('exit').onclick = endTrial
  action('undo').onclick = () => history(true)
  action('redo').onclick = () => history(false)
  document.addEventListener('keydown', keyboard)
  window.addEventListener('blur', () => trial?.cancelSpark())
  window.addEventListener('scroll', () => trial?.cancelSpark())
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pressed = undefined
      trial?.pause(true)
    }
  })
  window.addEventListener('resize', () => {
    if (trial) trial.resize()
    else draw()
  })
}

async function boot() {
  const loading = byId('loading')
  loading.textContent = '正在载入底图与图集…'
  try {
    const sheets = new Set(Object.values(frames).map(([sheet]) => sheet))
    await art.load(...maps, ...sheets)
  } catch (error) {
    const message = error instanceof Error ? error.message : '无法加载地图'
    loading.replaceChildren(message, button('重新载入', () => void boot()))
    return
  }
  loading.hidden = true
  files()
  controls()
  pointers()
  refresh()
}

void boot()
