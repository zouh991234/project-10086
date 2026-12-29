import './ui/base.css'
import './ui/battle.css'
import './ui/panels.css'
import { Sound } from './audio/sound'
import { LEVELS } from './core/content'
import type { TowerKind } from './core/types'
import { ArtLibrary, battleArt } from './platform/images'
import { Progress } from './storage/profile'
import {
  audioPanel,
  forecast,
  guide,
  nextLevel,
  settlement,
  stageSelect,
  titleScreen,
  unlocked,
} from './ui/menu'
import { notice, Session } from './ui/session'

const game = document.querySelector('#game') as HTMLElement
const field = document.querySelector('#field') as HTMLDivElement
const cover = document.querySelector('#cover') as HTMLElement
const ui = document.querySelector('#ui') as HTMLElement
const panel = document.querySelector('#panel') as HTMLDialogElement
const world = document.querySelector('#world') as HTMLCanvasElement
const sound = new Sound()
const art = new ArtLibrary()
const progress = new Progress({
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
})
sound.configure(progress.profile.settings)
let session: Session | undefined
let index = 0
let loading = false
let modal = ''
let beforeDialog: HTMLElement | null = null

function show(content: string, kind: string) {
  if (!panel.open) beforeDialog = document.activeElement as HTMLElement
  modal = kind
  panel.innerHTML = content
  if (!panel.open) panel.showModal()
  const initial = panel.querySelector<HTMLElement>(
    'button[aria-pressed="true"].tab, .menu-row .primary, .middle, .level.current, .close',
  )
  initial?.focus({ preventScroll: true })
  const paper = panel.querySelector('.paper')
  if (paper) paper.scrollTop = 0
  if (kind === 'levels') panel.querySelector('.level.current')?.scrollIntoView({ block: 'nearest' })
}

function clearModal() {
  if (panel.open) panel.close()
  panel.replaceChildren()
  modal = ''
  beforeDialog?.focus({ preventScroll: true })
  beforeDialog = null
}

function close() {
  if (modal === 'result') {
    void home()
    return
  }
  if (modal === 'error') return
  clearModal()
  session?.resume()
}

function unavailable(message: string) {
  loading = false
  ui.innerHTML =
    '<div class="loading" role="alert"><span></span><button class="primary" data-act="reload">重新加载</button></div>'
  const detail = ui.querySelector('span')
  if (detail) detail.textContent = message
}

function banner() {
  return window.innerHeight > window.innerWidth * 1.1 ? 'portrait' : 'haven'
}

function reset() {
  clearModal()
  session?.dispose()
  session = undefined
  field.hidden = true
  ui.innerHTML = '<div class="loading" role="status">点亮星灯…</div>'
  game.className = ''
  notice('')
}

async function home() {
  if (loading) return
  loading = true
  reset()
  try {
    const bg = banner()
    await art.load(bg, 'title', 'tokens')
    cover.style.backgroundImage = `url("./art/${bg}.webp")`
    game.className = 'camp'
    ui.innerHTML = titleScreen(progress.profile)
    sound.music('menu')
    if (progress.warning) notice(progress.warning, true, 4500)
    const ahead = battleArt(LEVELS[nextLevel(progress.profile)])
    art.keep([bg, 'title', ...ahead])
    void art.load(...ahead).catch((e: Error) => console.warn(e.message))
  } catch (e) {
    unavailable(e instanceof Error ? e.message : '营地加载失败')
  } finally {
    loading = false
  }
}

async function play(i: number) {
  if (loading || !LEVELS[i] || !unlocked(i, progress.profile)) return
  loading = true
  reset()
  index = i
  const level = LEVELS[i]
  try {
    const required = battleArt(level)
    await art.load(...required)
    art.keep(required)
    field.hidden = false
    game.className = 'playing'
    cover.style.backgroundImage = `url("./art/${level.map}.webp")`
    session = new Session(level, art.pictures, sound, progress, () => {
      if (!session) return
      notice('')
      show(settlement(session.game, index), 'result')
      if (progress.warning) notice(progress.warning, true, 4200)
    })
    if (document.hidden) pause()
  } catch (error) {
    field.hidden = true
    unavailable(error instanceof Error ? error.message : '战场加载失败')
  } finally {
    loading = false
  }
}

function pause() {
  if (!session || panel.open) return
  session.pause()
  show(audioPanel(progress.profile.settings, true), 'pause')
}

function changeTrack(id: 'music' | 'sfx') {
  const settings = progress.profile.settings
  settings[id] = !settings[id]
  sound.configure(settings)
  progress.save()
  show(audioPanel(settings, modal === 'pause'), modal)
  panel.querySelector<HTMLButtonElement>(`[data-act="toggle-${id}"]`)?.focus({ preventScroll: true })
}

game.addEventListener('click', (event) => {
  const control = (event.target as Element).closest<HTMLButtonElement>('button[data-act]')
  if (!control || loading || (panel.open && !panel.contains(control))) return
  const { act, tab, kind, site } = control.dataset
  if (!act) return
  sound.unlock()
  if (!session || panel.open) sound.cue('tap')
  switch (act) {
    case 'start':
      return void play(nextLevel(progress.profile))
    case 'levels':
      return show(stageSelect(progress.profile), 'levels')
    case 'guide':
      return show(guide(tab ?? 'how'), 'guide')
    case 'stage':
      return void play(Number(control.dataset.index))
    case 'settings':
      return show(audioPanel(progress.profile.settings, false), 'settings')
    case 'toggle-music':
      return changeTrack('music')
    case 'toggle-sfx':
      return changeTrack('sfx')
    case 'home':
      return void home()
    case 'close':
      return close()
    case 'retry':
      return void play(index)
    case 'next':
      return void play(index + 1)
    case 'pause':
      return pause()
    case 'reload':
      return location.reload()
    case 'forecast':
      if (session) {
        session.pause()
        const state = session.game
        const first = state.phase === 'active' ? state.wave - 1 : state.wave
        show(forecast(state.level, Math.max(0, first)), 'forecast')
      }
      return
    case 'site':
      return session?.site(Number(site))
    default:
      session?.action(act, kind as TowerKind | undefined)
  }
})

panel.addEventListener('input', (event) => {
  const slider = event.target as HTMLInputElement
  const id = slider.dataset.slider
  if (!id) return
  const settings = progress.profile.settings
  settings[id === 'music' ? 'musicVolume' : 'sfxVolume'] = Number(slider.value) / 100
  const out = slider.nextElementSibling
  if (out) out.textContent = `${slider.value}%`
  sound.unlock()
  sound.configure(settings)
  progress.save()
})
panel.addEventListener('change', () => sound.cue('focus'))
panel.addEventListener('cancel', (event) => {
  event.preventDefault()
  close()
})
panel.addEventListener('click', (event) => {
  if (event.target === panel && modal !== 'result') close()
})

let pointer: { id: number; x: number; y: number } | undefined
world.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || e.button !== 0) return
  sound.unlock()
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY }
  world.setPointerCapture(e.pointerId)
})
world.addEventListener('pointercancel', () => {
  pointer = undefined
})
world.addEventListener('pointerup', (e) => {
  const down = pointer
  if (!down || down.id !== e.pointerId) return
  pointer = undefined
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 16) return
  const rect = world.getBoundingClientRect()
  session?.hit({ x: e.clientX - rect.left, y: e.clientY - rect.top })
})
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || panel.open) return
  sound.unlock()
  if (!session) return
  if (e.key === 'Escape') {
    if (document.querySelector('.manage,.sell-prompt,.build-card[aria-pressed=true]')) session.deselect()
    else pause()
  }
  if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault()
    pause()
  }
  if (e.key === 'x' || e.key === 'X') session.action('speed')
  if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && session.game.phase !== 'active')
    session.action('launch')
  const kind = session.game.level.available[Number(e.key) - 1]
  if (kind) session.action('tower', kind)
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pointer = undefined
    pause()
    sound.suspend()
  }
})
window.addEventListener('pagehide', () => {
  pause()
  sound.suspend()
})
window.addEventListener('blur', () => {
  pointer = undefined
  if (session?.game.phase === 'active' || session?.game.phase === 'break') pause()
})
window.addEventListener('resize', () => {
  if (session) session.resize()
  else if (!loading) cover.style.backgroundImage = `url("./art/${banner()}.webp")`
})

void home()
