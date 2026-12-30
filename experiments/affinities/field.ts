import type { Pictures } from '../../src/rendering/atlas'
import { Viewport } from '../../src/rendering/viewport'
import { drawScene, drawTerrain, type Spot } from './field-art'
import type { Animation } from './field-effects'
import { type Battle, ENEMIES, type Effect, type Point, SITES, TOWERS, type TowerKind } from './rules'
import './field.css'

interface Handlers {
  site: (site: number) => void
  enemy: (id: number) => void
  empty: () => void
}

// 横向木台上缘和道路下缘留有草地，可让出一部分给操作栏。竖向从上方入场，要留出腾空高度。
function projection(root: HTMLElement) {
  const width = Math.max(1, root.clientWidth)
  const height = Math.max(1, root.clientHeight)
  const css = getComputedStyle(root)
  const top = Number.parseFloat(css.getPropertyValue('--field-top'))
  const bottom = Number.parseFloat(css.getPropertyValue('--field-bottom'))
  const free = height - top - bottom
  const view = new Viewport(width, height, {
    top: Math.min(height * 0.19, top + Math.max(0, 47 - free * 0.052)),
    bottom: Math.min(height * 0.31, bottom - Math.min(24, free * 0.035)),
    landscapeTop: Math.min(height * 0.2, Math.max(0, top - height * 0.105)),
    landscapeBottom: Math.min(height * 0.28, Math.max(0, bottom - height * 0.17)),
  })
  return { view, top, bottom }
}

function layer(root: HTMLElement) {
  const canvas = document.createElement('canvas')
  const pen = canvas.getContext('2d')
  if (!pen) throw new Error('无法绘制草甸，请换用支持画布的浏览器。')
  canvas.setAttribute('aria-hidden', 'true')
  root.append(canvas)
  return pen
}

function pointAt(spots: Spot[], x: number, y: number) {
  let hit: Spot | undefined
  let nearest = Infinity
  for (const spot of spots) {
    const distance = Math.hypot(x - spot.x, y - spot.y)
    if (distance > spot.radius) continue
    // 点中身体中心优先。落在两只小兽中间、距离接近时才优先已点名的小兽。
    const overlap = spot.front && nearest > 2 && distance < Math.min(spot.radius * 0.5, nearest + 3)
    if (distance < nearest || overlap) {
      hit = spot
      nearest = distance
    }
  }
  return hit
}

const arrows: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

export function createField(root: HTMLElement, pictures: Pictures, handlers: Handlers) {
  const ground = layer(root)
  const ink = layer(root)
  const births = new WeakMap<Effect, Animation>()
  const targets = new Map<string, HTMLButtonElement>()
  let spots: Spot[] = []
  let layout = projection(root)
  let density = 0
  let press: { pointer: number; x: number; y: number; spot?: Spot } | undefined

  function resizeCanvases() {
    layout = projection(root)
    const { width, height } = layout.view
    density = window.devicePixelRatio
    const dpr = Math.min(density, 2.5, Math.sqrt(5_000_000 / (width * height)))
    for (const c of [ground, ink]) {
      c.canvas.width = Math.round(width * dpr)
      c.canvas.height = Math.round(height * dpr)
      c.setTransform(c.canvas.width / width, 0, 0, c.canvas.height / height, 0, 0)
      c.imageSmoothingQuality = 'high'
    }
    drawTerrain(ground, layout.view, pictures.meadow)
    press = undefined
  }

  function activate(spot?: Spot) {
    if (root.inert) return
    if (!spot) handlers.empty()
    else if (spot.type === 'site') handlers.site(spot.id)
    else if (spots.some((s) => s.type === 'enemy' && s.id === spot.id)) handlers.enemy(spot.id)
  }

  // 按下时认出小兽，松手时只查它还在不在。路上移动的相邻目标不能接管这次点按。
  root.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || root.inert) {
      press = undefined
      return
    }
    const rect = root.getBoundingClientRect()
    const spot = pointAt(spots, e.clientX - rect.left, e.clientY - rect.top)
    press = { pointer: e.pointerId, x: e.clientX, y: e.clientY, spot }
    root.setPointerCapture(e.pointerId)
  })
  root.addEventListener('pointermove', (e) => {
    if (press?.pointer === e.pointerId && Math.hypot(press.x - e.clientX, press.y - e.clientY) > 16)
      press = undefined
  })
  root.addEventListener('pointerup', (e) => {
    if (press?.pointer !== e.pointerId) return
    const start = press
    press = undefined
    if (Math.hypot(start.x - e.clientX, start.y - e.clientY) <= 16) activate(start.spot)
  })
  root.addEventListener('lostpointercapture', () => {
    press = undefined
  })
  root.addEventListener('pointercancel', () => {
    press = undefined
  })
  window.addEventListener('blur', () => {
    press = undefined
  })

  function createTarget(spot: Spot) {
    const button = document.createElement('button')
    button.className = 'field-spot'
    button.type = 'button'
    button.dataset[spot.type] = String(spot.id)
    button.addEventListener('click', (e) => {
      if (e.detail === 0) activate(spot)
    })
    button.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) {
        if (e.key === 'Enter' || e.key === ' ') e.preventDefault()
        return
      }
      const direction = arrows[e.key]
      if (!direction || spot.type !== 'site') return
      e.preventDefault()
      e.stopPropagation()
      const from = position(spot.id)
      let best = Infinity
      let next: HTMLButtonElement | undefined
      for (const to of spots) {
        if (to.type !== 'site') continue
        const dx = to.x - from.x
        const dy = to.y - from.y
        const along = dx * direction[0] + dy * direction[1]
        if (along < 8) continue
        const score = along + 2 * Math.abs(dx * direction[1] - dy * direction[0])
        if (score >= best) continue
        best = score
        next = targets.get(`site${to.id}`)
      }
      next?.focus({ preventScroll: true })
    })
    root.append(button)
    return button
  }

  function syncTargets(state: Battle, selected: number | null) {
    const live = new Set<string>()
    for (const spot of spots) {
      const key = spot.type + spot.id
      live.add(key)
      let button = targets.get(key)
      if (!button) {
        button = createTarget(spot)
        targets.set(key, button)
      }
      const r = Math.ceil(spot.radius)
      const transform = `translate(${Math.round(spot.x) - r}px, ${Math.round(spot.y) - r}px)`
      if (button.style.transform !== transform) button.style.transform = transform
      const size = `${r * 2}px`
      if (button.style.width !== size) {
        button.style.width = size
        button.style.height = size
      }
      let label: string
      if (spot.type === 'site') {
        const tower = state.towers.find((t) => t.site === spot.id)
        const title = tower ? `${TOWERS[tower.kind].name}，${tower.grade} 级` : '空位，建造'
        label = `${spot.id + 1} 号木台，${title}`
      } else {
        const { kind } = spot
        if (button.dataset.kind !== kind) button.dataset.kind = kind
        const spec = ENEMIES[kind]
        label = (spot.id === state.focusId ? '取消点名' : '点名') + spec.name
        if (state.mode === 'affinity') label += spec.layer === 'air' ? '，飞行' : '，地面'
      }
      const pressed = String(spot.id === (spot.type === 'site' ? selected : state.focusId))
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed)
      if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label)
    }
    for (const [key, button] of targets) {
      if (live.has(key)) continue
      targets.delete(key)
      button.remove()
    }
  }

  function draw(
    state: Battle,
    selected: number | null,
    preview: TowerKind | null,
    time: number,
    reducedMotion: boolean,
  ) {
    const { view } = layout
    if (
      density !== window.devicePixelRatio ||
      view.width !== root.clientWidth ||
      view.height !== root.clientHeight
    )
      resizeCanvases()
    ink.clearRect(0, 0, layout.view.width, layout.view.height)
    spots = drawScene(ink, layout, pictures, state, selected, preview, time, reducedMotion, births)
    syncTargets(state, selected)
  }

  function position(site: number): Point {
    return layout.view.project(SITES[site])
  }

  return { draw, position }
}
