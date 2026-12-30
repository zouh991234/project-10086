import { Sound } from '../../src/audio/sound'
import { FixedClock } from '../../src/core/clock'
import { TOWERS } from '../../src/core/content'
import { HZ } from '../../src/core/types'
import { Harbor, illustrate, loadHarbor } from './harbor'
import {
  controls,
  forecast,
  heading,
  help,
  nextLetter,
  paused,
  type RecordCard,
  result,
  sailing,
  sign,
  skill,
} from './interface'
import { type Choice, createTrial, defaultChoice, presets, scenarios } from './model'
import './style.css'

function find<T extends HTMLElement = HTMLElement>(selector: string) {
  const control = document.querySelector<T>(selector)
  if (!control) throw new Error(`试航控件缺失 ${selector}`)
  return control
}

const root = find('#port')
const head = find('#head')
const dock = find('#dock')
const ribbon = find('#ribbon')
const note = find('#note')
const field = find('#field')
const panel = find<HTMLDialogElement>('#paper')
const clock = new FixedClock()
const sound = new Sound()
let audible = false
let trial = createTrial(defaultChoice)
let harbor: Harbor
let last: RecordCard | undefined
const delivered = new Set<string>()
let speed: 1 | 2 = 1
let noticeId = 0,
  frameId = 0,
  elapsed = 0,
  previous = 0

function notice(text: string) {
  clearTimeout(noticeId)
  note.textContent = text
  if (text)
    noticeId = window.setTimeout(() => {
      note.textContent = ''
    }, 3000)
}

function modal(content: string) {
  notice('')
  panel.innerHTML = `<div class="letter-body">${content}</div>`
  // 战报与来信共用纸页。只让正文滚动，保留换桥和再布阵的触点。
  const actions = panel.querySelector('.actions')
  if (actions) panel.append(actions)
  illustrate(panel)
  panel.showModal()
  panel.scrollTop = 0
  panel.querySelector<HTMLElement>('.gold')?.focus({ preventScroll: true })
}

function quiet() {
  return trial.battle.phase !== 'active' && harbor.reduced.matches
}

function refresh() {
  if (!frameId && !document.hidden && !panel.open) frameId = requestAnimationFrame(frame)
}

function sync() {
  const { battle } = trial
  const seconds = Math.ceil((battle.hero.readyAt - battle.tick) / HZ)
  const charge = seconds > 0 ? `冷却 ${seconds} 秒` : battle.enemies.length ? '点击出招' : '等待来袭'
  const updates = {
    life: String(battle.hearts),
    time: (battle.tick / HZ).toFixed(1),
    kills: String(battle.stats.kills),
    charge,
  }
  for (const [id, text] of Object.entries(updates)) {
    const value = find(`#${id}`)
    if (text !== value.textContent) value.textContent = text
  }
  const cast = find<HTMLButtonElement>('[data-act="cast"]')
  const disabled = seconds > 0 || !battle.enemies.length || battle.phase !== 'active'
  if (cast.disabled !== disabled) cast.disabled = disabled
}

function settle() {
  root.dataset.mode = 'result'
  sound.music('silent')
  const record = { choice: trial.choice, score: trial.report() }
  if (record.score.phase === 'won') {
    delivered.add(trial.choice.scenario)
    delivered.add(`${trial.choice.scenario}-${trial.choice.bridge}`)
  }
  modal(result(record, last, delivered))
  last = record
}

function frame(now: number) {
  frameId = 0
  if (document.hidden || panel.open) return
  const { battle } = trial
  const dt = previous ? Math.max(0, Math.min(250, now - previous)) : 0
  if (battle.phase === 'ready' && dt && dt < 33) return refresh()
  previous = now
  elapsed += dt * speed
  if (battle.phase === 'active' && !battle.paused) {
    const before = battle.hero.guard?.shots
    clock.advance(dt, speed, () => {
      if (battle.phase !== 'active') return
      const events = trial.step()
      const impact = battle.hero.last?.impact
      if (impact?.tick === battle.tick) {
        notice(
          trial.choice.hero === 'guo'
            ? `金蛋命中 · 生命 −${impact.damage}`
            : `摸鱼时间 · 减速 ${impact.hits} 只`,
        )
      }
      for (const e of events) {
        if (audible) sound.event(e)
        // 此处阵型已定，击倒小兽不会让玩家多买一座塔。
        harbor.effects.receive(e.type === 'kill' ? { ...e, amount: 0 } : e, elapsed, battle)
      }
    })
    if (audible && battle.hero.guard?.shots !== before) sound.guard(trial.choice.hero)
    sync()
  }
  harbor.draw(elapsed, clock.fraction)
  if (battle.phase === 'won' || battle.phase === 'lost') return settle()
  if (!quiet()) refresh()
}

function shell() {
  const ready = trial.battle.phase === 'ready'
  root.dataset.mode = ready ? 'ready' : 'playing'
  const active = document.activeElement
  const previousAction = active instanceof HTMLElement ? active.dataset.act : undefined
  head.innerHTML = heading(trial, audible, delivered)
  dock.innerHTML = ready ? controls(trial.choice) : sailing(trial.choice, speed)
  ribbon.innerHTML = ready ? forecast(trial) : scenarios[trial.choice.scenario].name
  field.setAttribute('aria-label', `潮汐邮港。${ribbon.textContent}`)
  illustrate(root)
  if (previousAction) {
    root.querySelector<HTMLElement>(`[data-act="${previousAction}"]`)?.focus({ preventScroll: true })
  }
  previous = 0
  harbor.resize()
  refresh()
}

function prepare(update: Partial<Choice> = {}) {
  notice('')
  if (panel.open) panel.close()
  trial = createTrial({ ...trial.choice, ...update })
  clock.reset()
  harbor.reset(trial)
  shell()
  sound.music('silent')
}

function launch() {
  const check = trial.launch()
  if (!check.ok) return notice(check.reason)
  notice('')
  clock.reset()
  shell()
  sync()
  if (audible) sound.music(trial.choice.scenario === 'escort' ? 'boss' : 'battle')
}

function pause() {
  const battle = trial.battle
  if (battle.phase !== 'active' || battle.paused || panel.open) return
  if (!battle.command({ op: 'pause' }).ok) return
  sound.suspend()
  modal(paused)
}

function close() {
  if (root.dataset.mode === 'result') return prepare()
  if (trial.battle.paused) trial.battle.command({ op: 'resume' })
  panel.close()
  previous = 0
  if (audible) sound.unlock()
  refresh()
}

function cast() {
  const answer = trial.cast()
  if (!answer.ok) return notice(answer.reason)
  const hero = trial.choice.hero
  if (audible) sound.hero(hero === 'guo' ? 'egg' : 'fish', speed, true)
  notice(skill(trial.choice).name)
  sync()
}

function select(action: string, button: HTMLButtonElement) {
  const { choice } = trial
  if (action === 'sound') {
    audible = !audible
    if (audible) {
      sound.unlock()
      sound.cue('tap')
      if (trial.battle.phase === 'active') sound.music(choice.scenario === 'escort' ? 'boss' : 'battle')
    } else sound.suspend()
    button.setAttribute('aria-pressed', String(audible))
    button.innerHTML = sign(audible ? 'sound' : 'mute')
    return
  }
  if (audible && action !== 'cast') {
    sound.unlock()
    sound.cue('tap')
  }
  switch (action) {
    case 'surge':
    case 'escort':
    case 'relay':
      prepare({ scenario: action })
      return notice(action === 'escort' ? '暮冠兽半血冲刺，越线会扣光 5 灯' : scenarios[action].hint)
    case 'hero':
      prepare({ hero: choice.hero === 'wei' ? 'guo' : 'wei' })
      return notice(skill(trial.choice).description)
    case 'preset':
      prepare({ preset: choice.preset === 'battery' ? 'watch' : 'battery' })
      return notice(presets[trial.choice.preset].hint)
    case 'short':
    case 'long':
      return prepare({ bridge: action })
    case 'help':
      return modal(help)
    case 'close':
      return close()
    case 'pause':
      return pause()
    case 'advance':
      return prepare({ scenario: nextLetter(delivered) })
    case 'reverse':
      return prepare({ bridge: choice.bridge === 'long' ? 'short' : 'long' })
    case 'choose':
      return prepare()
    case 'launch':
      return launch()
    case 'cast':
      return cast()
    case 'speed':
      speed = speed === 1 ? 2 : 1
      button.textContent = `${speed}×`
  }
}

function init() {
  harbor = new Harbor(trial)
  find('#loader').remove()
  root.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return
    const button = e.target.closest<HTMLButtonElement>('button[data-act]')
    if (button?.dataset.act && !button.disabled) select(button.dataset.act, button)
  })
  field.addEventListener('click', (e) => {
    if (trial.battle.paused || panel.open) return
    const box = field.getBoundingClientRect()
    const item = harbor.inspect(e.clientX - box.left, e.clientY - box.top)
    if (typeof item === 'string') {
      if (trial.battle.phase === 'ready') prepare({ bridge: item })
      else notice('开闸后桥面固定，下次出航前可以换桥')
    } else {
      notice(
        item
          ? `${TOWERS[item.kind].name} · ${item.grade} 级 · 射程 ${TOWERS[item.kind].ranks[item.grade - 1].range}`
          : '',
      )
      refresh()
    }
  })
  panel.addEventListener('cancel', (event) => {
    event.preventDefault()
    close()
  })
  document.addEventListener('keydown', (e) => {
    if (panel.open || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'Escape') return pause()
    if (e.code === 'KeyJ' && trial.battle.phase === 'active') cast()
    if (e.code === 'KeyX') dock.querySelector<HTMLButtonElement>('[data-act="speed"]')?.click()
  })
  new ResizeObserver(() => {
    harbor.resize()
    harbor.draw(elapsed, clock.fraction)
  }).observe(field)
  harbor.reduced.addEventListener('change', refresh)
  document.addEventListener('visibilitychange', () => {
    previous = 0
    if (document.hidden) {
      pause()
      sound.suspend()
    } else refresh()
  })
  window.addEventListener('blur', pause)
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) sound.dispose()
  })
  shell()
  notice('点塔看射程 · 点桥换路线 · 开闸后出招')
}

loadHarbor()
  .then(init)
  .catch(() => {
    const warning = document.getElementById('loader') ?? note
    warning.textContent = '未能打开港湾，请保留解压后的资源文件夹。'
    const retry = document.createElement('button')
    retry.textContent = '重试'
    retry.onclick = () => location.reload()
    warning.append(retry)
  })
