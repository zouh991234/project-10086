import { FixedClock } from '../../src/core/clock'
import { loadArt, paintIcons, pictures } from './art'
import { build, createBattle, focus, sell, sellPrice, startWave, step, upgrade } from './combat'
import { createField } from './field'
import { arrangePicker, element, refreshHud, type Selection, showPicker } from './hud'
import { forecastPanel, type Options, pausePanel, type Preset, resultPanel, rulesPanel } from './panels'
import { type EnemyKind, type Mode, SEED, TOWERS, type TowerKind } from './rules'
import { OPENINGS } from './scenarios'
import { incoming, newAttempt, type Opening, towerKinds, warning } from './tactics'
import './style.css'
import './paper.css'
import './compact.css'

const root = element('game')
const fieldRoot = element('field')
const sheet = element<HTMLDialogElement>('sheet')
const picker = element('picker')
const notice = element('notice')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const clock = new FixedClock()
const selection: Selection = { site: null, preview: null, selling: false }
let game = createBattle('affinity')
let speed: 1 | 2 = 1
let field: ReturnType<typeof createField>
let opening: Opening = []
let animation = 0
let previous = 0
let lastPaint = -Infinity
let settleUntil = 0
let noticeEnd = 0
let panel: 'pause' | 'rules' | 'forecast' | 'result' | null = null
let draft: Options
let shownWave = 1
let foe: EnemyKind = 'puff'
let confirmWave = false
let held: { id: number; kind: TowerKind; since: number; button: HTMLButtonElement; valid: boolean } | null =
  null
let guarded: { x: number; y: number; time: number } | undefined
let lastRelease: typeof guarded
let changedToAim = -Infinity
let blockedButton: HTMLButtonElement | null = null
let pressedPhase: typeof game.phase

function paint() {
  field.draw(game, selection.site, selection.preview, animation, reduced.matches)
  lastPaint = animation
}

function update() {
  refreshHud(game, selection, speed)
  paint()
}

function message(copy: string) {
  notice.textContent = copy
  notice.hidden = false
  noticeEnd = animation + 1650
}

function clearSelection() {
  selection.site = null
  selection.preview = null
  selection.selling = false
  held = null
  notice.hidden = true
}

function chooseSite(site: number) {
  const cancel = site === selection.site
  clearSelection()
  if (!cancel) {
    selection.site = site
    if (!game.towers.some((tower) => tower.site === site)) showPicker(game, field.position, site)
  }
  update()
}

function chooseEnemy(id: number | null) {
  clearSelection()
  focus(game, id)
  update()
}

function nextEnemy() {
  const index = game.enemies.findIndex((enemy) => enemy.id === game.focusId)
  if (game.enemies.length) chooseEnemy(game.enemies[(index + 1) % game.enemies.length].id)
}

function purchase(kind: TowerKind) {
  const site = selection.site
  if (site === null || picker.hidden || panel) return
  if (!build(game, site, kind)) {
    message(`还差 ${TOWERS[kind].ranks[0].cost - game.gold} 金`)
  } else {
    clearSelection()
    if (picker.contains(document.activeElement))
      fieldRoot.querySelector<HTMLButtonElement>(`[data-site="${site}"]`)?.focus()
  }
  update()
}

function start() {
  if (!game.wave) opening = game.towers.map(({ site, kind, grade }) => [site, kind, grade])
  if (!startWave(game)) return
  clearSelection()
  changedToAim = performance.now()
  clock.reset()
  previous = 0
  update()
}

function restart(mode: Mode, hero: boolean, lineup: Opening) {
  game = newAttempt(mode, hero, lineup, SEED)
  speed = 1
  opening = []
  clearSelection()
  clock.reset()
  dismiss()
  update()
}

function show(kind: NonNullable<typeof panel>, content: string, focusSelector?: string) {
  if (!panel) {
    held = null
    selection.preview = null
    fieldRoot.inert = true
    guarded = lastRelease
    notice.hidden = true
  }
  panel = kind
  sheet.dataset.panel = panel
  sheet.innerHTML = content
  paintIcons(sheet)
  if (!sheet.open) sheet.showModal()
  sheet.querySelector<HTMLButtonElement>(focusSelector ?? '.actions .gold')?.focus({ preventScroll: true })
}

function dismiss() {
  sheet.close()
  panel = null
  fieldRoot.inert = false
  previous = 0
  update()
}

function showRules() {
  draft = { mode: game.mode, hero: game.hero, preset: 'keep' }
  show('rules', rulesPanel(game, draft))
}

function showForecast(wave: number, confirm = false) {
  shownWave = wave
  confirmWave = confirm
  foe = warning(game, wave)?.kind ?? incoming(wave)[0].kind
  show(
    'forecast',
    forecastPanel(game, shownWave, foe, confirmWave),
    confirm ? '[data-do=close].green' : undefined,
  )
}

function askToStart() {
  if (warning(game, game.wave + 1)?.reason === 'blocked') showForecast(game.wave + 1, true)
  else start()
}

function toggleSpeed() {
  speed = speed === 1 ? 2 : 1
  refreshHud(game, selection, speed)
}

function handlePanel(button: HTMLButtonElement) {
  const { do: act, mode, preset, wave, foe: target } = button.dataset
  if (mode || preset || act === 'hero') {
    if (mode) draft.mode = mode as Mode
    if (preset) draft.preset = preset as Preset
    if (act === 'hero') draft.hero = !draft.hero
    show(
      'rules',
      rulesPanel(game, draft),
      mode ? `[data-mode=${mode}]` : preset ? `[data-preset=${preset}]` : '[data-do=hero]',
    )
    return
  }
  if (wave) {
    showForecast(Number(wave), confirmWave)
    sheet.querySelector<HTMLButtonElement>(`[data-wave="${wave}"]`)?.focus({ preventScroll: true })
  } else if (target) {
    foe = target as EnemyKind
    show('forecast', forecastPanel(game, shownWave, foe, confirmWave), `[data-foe=${foe}]`)
  } else if (act === 'close') dismiss()
  else if (act === 'apply') {
    const current: Opening = game.wave
      ? opening
      : game.towers.map(({ site, kind, grade }) => [site, kind, grade])
    restart(draft.mode, draft.hero, draft.preset === 'keep' ? current : OPENINGS[draft.preset])
  } else if (act === 'force') {
    dismiss()
    start()
  } else if (act === 'reset') restart(game.mode, game.hero, [])
  else if (act === 'again') restart(game.mode, game.hero, opening)
  else if (act === 'other') restart(game.mode === 'affinity' ? 'classic' : 'affinity', game.hero, opening)
}

function handleHud(button: HTMLButtonElement) {
  const act = button.dataset.do
  const site = selection.site
  if (act === 'rules') showRules()
  else if (act === 'forecast') showForecast(game.phase === 'ready' ? game.wave + 1 : game.wave)
  else if (act === 'pause') show('pause', pausePanel(game))
  else if (act === 'speed') toggleSpeed()
  else if (act === 'action') {
    if (game.phase === 'ready') askToStart()
    else if (performance.now() - changedToAim > 320) nextEnemy()
  } else if (act === 'cancel-focus') chooseEnemy(null)
  else if (site !== null) {
    if (act === 'ask-sell' || act === 'keep') selection.selling = act === 'ask-sell'
    else if (act === 'sell') {
      const price = sellPrice(game, site)
      if (sell(game, site)) {
        clearSelection()
        message(`收回 ${price} 金`)
      }
    } else if (act === 'upgrade') {
      if (upgrade(game, site)) message(`${site + 1} 号塔已升至 2 级`)
      else message('金币不够')
    }
    update()
  }
}

function buttonOf(event: Event) {
  return event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null
}

document.addEventListener(
  'pointerdown',
  (event) => {
    const button = buttonOf(event)
    blockedButton = button?.disabled || button?.getAttribute('aria-disabled') === 'true' ? button : null
    if (!event.isPrimary) {
      held = null
      return
    }
    if (button?.id === 'action') pressedPhase = game.phase
    if (!button?.dataset.build || event.button !== 0 || panel) return
    const kind = button.dataset.build as TowerKind
    held = { id: event.pointerId, kind, since: performance.now(), button, valid: !blockedButton }
    button.setPointerCapture(event.pointerId)
    selection.preview = kind
    update()
  },
  true,
)

document.addEventListener(
  'pointerup',
  (event) => {
    if (!event.isPrimary) return
    lastRelease = { time: performance.now(), x: event.clientX, y: event.clientY }
    if (!held || event.pointerId !== held.id) return
    const { kind, button, since, valid } = held
    held = null
    const box = button.getBoundingClientRect()
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    ) {
      selection.preview = null
      update()
    } else if (valid && performance.now() - since < 340) {
      purchase(kind)
    } else if (!valid && game.gold < TOWERS[kind].ranks[0].cost) {
      message(`还差 ${TOWERS[kind].ranks[0].cost - game.gold} 金`)
    }
  },
  true,
)

document.addEventListener('pointercancel', () => {
  held = null
  selection.preview = null
})

for (const name of ['pointerover', 'focusin']) {
  picker.addEventListener(name, (event) => {
    const kind = buttonOf(event)?.dataset.build
    if (kind && !held && !panel) {
      selection.preview = kind as TowerKind
      update()
    }
  })
}

picker.addEventListener('pointerout', (event) => {
  if (held || panel || picker.hidden || event.pointerType !== 'mouse') return
  if (buttonOf(event)?.contains(event.relatedTarget as Node | null)) return
  selection.preview = null
  update()
})

document.addEventListener('click', (event) => {
  const button = buttonOf(event)
  if (!button || button.disabled || root.hidden) return
  if (event.detail && button === blockedButton) return
  if (event.detail && button.id === 'action' && pressedPhase !== game.phase) return
  if (button.dataset.build) {
    if (!event.detail) purchase(button.dataset.build as TowerKind)
    return
  }
  if (panel) {
    if (!sheet.contains(button)) return
    if (
      event.detail &&
      guarded &&
      performance.now() - guarded.time < 420 &&
      Math.hypot(event.clientX - guarded.x, event.clientY - guarded.y) < 44
    )
      return
    handlePanel(button)
  } else if (button.dataset.do) handleHud(button)
})

sheet.addEventListener('cancel', (event) => {
  event.preventDefault()
  if (panel !== 'result') dismiss()
})

document.addEventListener('keydown', (event) => {
  if (root.hidden || event.metaKey || event.altKey || event.ctrlKey) return
  const key = event.key.toLowerCase()
  if (event.repeat && (key === 'enter' || key === ' ')) event.preventDefault()
  if (panel || event.repeat || event.defaultPrevented) return
  if (key === 'escape') {
    event.preventDefault()
    if (selection.site !== null) {
      clearSelection()
      update()
    } else if (game.focusId !== null) chooseEnemy(null)
    else show('pause', pausePanel(game))
  } else if (key === 'v') showForecast(game.phase === 'ready' ? game.wave + 1 : game.wave)
  else if (key === 'x') toggleSpeed()
  else if (key === 'q') nextEnemy()
  else if (key === 'c') chooseEnemy(null)
  else if (key === ' ' && !buttonOf(event)) {
    event.preventDefault()
    show('pause', pausePanel(game))
  } else if (key === 'enter' && !buttonOf(event) && game.phase === 'ready') askToStart()
  else if (!picker.hidden && /^[1-4]$/.test(key)) purchase(towerKinds[Number(key) - 1])
})

function loseFocus() {
  if (root.hidden || panel) return
  held = null
  selection.preview = null
  if (game.phase === 'running' || document.hidden) show('pause', pausePanel(game))
}

window.addEventListener('blur', loseFocus)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) loseFocus()
})
window.addEventListener('resize', () => {
  if (root.hidden) return
  held = null
  paint()
  if (!picker.hidden && selection.site !== null) arrangePicker(field.position, selection.site)
})

function frame(time: number) {
  requestAnimationFrame(frame)
  const elapsed = previous ? Math.min(250, Math.max(0, time - previous)) : 0
  previous = time
  if (panel || document.hidden) return
  animation += elapsed
  if (animation >= noticeEnd) notice.hidden = true
  if (game.phase === 'running') {
    const advanced = clock.advance(elapsed, speed, () => step(game))
    if (game.phase !== 'running') {
      clearSelection()
      settleUntil = animation + 1000
      update()
      if (game.phase === 'won' || game.phase === 'lost') show('result', resultPanel(game, opening))
    } else if (advanced) update()
  } else if ((!reduced.matches || lastPaint < settleUntil) && animation - lastPaint >= 65) paint()
}

let generation = 0
async function boot() {
  const request = ++generation
  const retry = element('retry')
  const status = element('load-message')
  retry.hidden = true
  status.textContent = '栗栗正在点亮星灯…'
  const slow = window.setTimeout(() => {
    if (generation !== request) return
    status.textContent = '插画还在加载'
    retry.hidden = false
  }, 8000)
  try {
    await loadArt()
    if (generation !== request) return
    paintIcons(root)
    field = createField(fieldRoot, pictures, {
      site: chooseSite,
      enemy: chooseEnemy,
      empty: () => {
        clearSelection()
        update()
      },
    })
    root.hidden = false
    update()
    element('splash').hidden = true
    requestAnimationFrame(frame)
  } catch (error) {
    if (generation !== request) return
    root.hidden = true
    status.textContent = '战场插画加载失败，请检查试玩包是否完整'
    retry.hidden = false
    console.error(error)
  } finally {
    clearTimeout(slow)
  }
}

element('retry').addEventListener('click', boot)
void boot()
