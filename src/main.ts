import './ui/base.css'
import './ui/matchup.css'
import './ui/battle.css'
import './ui/scouting.css'
import './ui/build-picker.css'
import './ui/panels.css'
import './collection/gallery.css'
import './ui/identity.css'
import './ui/journey.css'
import './ui/finale.css'
import './ui/medal-watch.css'
import './ui/squad.css'
import './ui/festival.css'
import './ui/hero-story.css'
import './ui/field-guide.css'
import './ui/spark-drag.css'
import './ui/spark-school.css'
import './ui/target.css'
import './ui/guardhall.css'
import './ui/camp-home.css'
import './ui/hive-light.css'
import { meadowRetryWave, medalStatus, tracksLevel } from './achievements'
import { Sound } from './audio/sound'
import { LETTERS } from './camp/bulletins'
import { type GalleryState, gallery, type MedalView, trackAt } from './collection/gallery'
import { chapterIndex, LEVELS } from './core/content'
import { beforeWave, openingOf, regroupWave } from './core/opening'
import type { TowerKind } from './core/types'
import { ArtLibrary, artUrl, battleLayers } from './platform/images'
import { portableFiles } from './platform/portable'
import { gameTransport } from './player/client'
import { lastPlayer, PlayerHub } from './player/hub'
import { Victory } from './player/victory'
import type { Checkpoints } from './storage/checkpoint'
import { AccountPanel } from './ui/account-panel'
import { CampPanel } from './ui/camp-panel'
import { campIdentity, collectionButton, prizeStrip } from './ui/identity'
import { bindJourney, chapterTrials, stageSelect } from './ui/journey'
import { loadBook } from './ui/load-book'
import {
  audioPanel,
  challengeRetry,
  forecast,
  frame,
  homecoming,
  newBattlePrompt,
  nextLevel,
  payoutText,
  settlement,
  titleScreen,
  unlocked,
} from './ui/menu'
import { refreshDew } from './ui/nobles'
import { notice, Session } from './ui/session'
import { mountPractice, practicePanel } from './ui/spark-school'

const game = document.querySelector('#game') as HTMLElement
const field = document.querySelector('#field') as HTMLDivElement
const cover = document.querySelector('#cover') as HTMLElement
const ui = document.querySelector('#ui') as HTMLElement
const panel = document.querySelector('#panel') as HTMLDialogElement
const world = document.querySelector('#world') as HTMLCanvasElement
const sound = new Sound()
const art = new ArtLibrary()
const portable = import.meta.env.MODE === 'portable' ? portableFiles(location.href) : undefined
// 嵌入式试玩页明确使用临时游客。独立网页仍然读写本地档，存储故障照常提示。
function loadPlayers() {
  if (portable) return new PlayerHub(portable.port)
  if (import.meta.env.MODE === 'guest') {
    const data = new Map<string, string>()
    return new PlayerHub({
      keys: () => data.keys(),
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value)
      },
      removeItem: (key) => {
        data.delete(key)
      },
    })
  }
  return new PlayerHub(
    {
      keys: () => Object.keys(localStorage).filter((key) => key.startsWith('project10086.')),
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
      removeItem: (key) => localStorage.removeItem(key),
    },
    gameTransport(),
  )
}
const players = loadPlayers()
let { progress, checkpoints } = players.slot
const accounts = new AccountPanel(players, panel, show, () => {
  paintCamp()
  void recoverRewards()
})
const campPanel = new CampPanel(
  players,
  panel,
  sound,
  show,
  () => saved?.game,
  () => {
    // 玩家读完公告可以立即开战。排队的已读记录落盘后，不能再用营地替换战场。
    if (!session && !loading) paintCamp()
  },
  () => accounts.handle('account'),
)
let victory: Victory | undefined
let settlingGame: Session['game'] | undefined
let awards: MedalView[] = []
let shelf: GalleryState = { filter: 'all', openLevels: [] }
let shelfScroll = 0
let choice: { page: string; stage: number; track?: string; scroll: number } | undefined
let saved: ReturnType<Checkpoints['preview']>
let session: Session | undefined
let index = 0
let loading = false
let windowFocused = true
let modal = ''
let beforeDialog: HTMLElement | null = null
let forecastScroll = 0
let resetPractice: (() => void) | undefined

// 旧战报的星露还在写入时，新的战斗仍可重试。只等当前胜局的星级、奖章和小队结算。
function waitingForResult() {
  return players.slot.pendingWin || !!victory?.canRetry || (!!session && settlingGame === session.game)
}

function saveFeedback() {
  const paper = panel.querySelector('.paper')
  if (!paper) return
  const restart = paper.querySelector<HTMLButtonElement>('[data-act="retry-wave"]')
  if (restart) restart.disabled = waitingForResult()
  const current = paper.querySelector('.save-warning')
  const message = players.slot.warning || victory?.warning || players.slot.syncWarning
  if (!message) {
    current?.remove()
    return
  }
  const warning = current ?? document.createElement('p')
  warning.className = 'save-warning'
  warning.setAttribute('role', 'alert')
  warning.textContent = message
  if ((modal === 'result' && victory?.canRetry) || (modal === 'pause' && players.slot.canRetryWin)) {
    const retry = document.createElement('button')
    retry.dataset.act = 'retry-save'
    retry.className = 'wood'
    retry.textContent = '重试保存'
    warning.append(retry)
  }
  if (!current) paper.prepend(warning)
}

// 自动同步不阻塞营地、结算和战斗。旧请求结束时不能把内容画到另一个玩家的名片上。
async function syncPlayer() {
  const slot = players.slot
  if (!slot.user) return
  try {
    await slot.sync()
  } catch {
    // PlayerSlot 已区分本机保存与云端同步失败，给当前玩家保留离线成绩并展示原因。
    if (slot === players.slot && !panel.open && !session) notice(slot.syncWarning, true, 4500)
  }
  if (slot !== players.slot) return
  if (!session && !loading) paintCamp()
  if (modal === 'account' && panel.querySelector('[data-act="sync"]') && !accounts.busy)
    accounts.handle('account')
  // 迟到的同步回包也可能补齐本机奖章。即使此时已经暂停在下一关，仍要把新局存好。
  victory?.clearIfSaved()
  session?.saveDeferredRun()
  if (modal === 'pause') updatePauseSave()
  if (modal === 'medals' || modal === 'result' || modal === 'retry-goal') saveFeedback()
  if (modal === 'levels' && !session) show(stageSelect(progress.profile), 'levels')
}

function showOfflineStatus() {
  const message = panel.querySelector<HTMLElement>('#offline-status')
  if (!message) return
  message.textContent = document.documentElement.dataset.offline ?? ''
  message.hidden = !message.textContent
}
document.addEventListener('offline-status', showOfflineStatus)

// 同一时刻只显示一个场景。营地各页共用键盘焦点范围，战斗确认和设置仍按轻弹窗处理。
function campPage(kind: string) {
  if (kind === 'levels' || kind === 'chapter-trials') return kind
  if (kind === 'nobles' || kind.startsWith('noble-') || kind === 'frame-confirm') return 'nobles'
  if (kind === 'heroes' || kind === 'letters' || kind === 'guide') return kind
}

const slowLoadMs = 8000
let fieldBook: import('./ui/fieldbook').FieldBook | undefined

async function openGuide(tab?: string, renew = false) {
  if (fieldBook) return fieldBook.open(tab)
  show(
    `<section class="book-loading">
    <h2 id="panel-title" role="status">正在翻开森林图鉴…</h2>
    <button class="primary" data-act="retry-book" hidden>重新加载</button>
    <button class="wood close" data-act="close">回营地</button>
  </section>`,
    'guide',
  )
  const waiting = panel.firstElementChild
  const timer = window.setTimeout(() => {
    if (!waiting?.isConnected) return
    const retry = waiting.querySelector<HTMLElement>('[data-act=retry-book]')
    if (retry) retry.hidden = false
  }, slowLoadMs)
  const book = await loadBook(renew).catch(() => undefined)
  window.clearTimeout(timer)
  // 加载期间可能已返回或切换档案。旧请求只服务发起它的那次打开。
  if (!waiting?.isConnected) return
  if (!book) {
    show(
      frame('图鉴未能打开', '<button class="primary middle" data-act="guide">重新打开</button>'),
      'book-error',
    )
    return
  }
  fieldBook = new book.FieldBook(panel, show)
  fieldBook.open(tab)
}

function show(content: string, kind: string) {
  // 连续返回可由原生弹层先关闭再重开。即使营地在写档后重绘，也要保留最初入口的动作。
  if (!panel.open && !beforeDialog) beforeDialog = document.activeElement as HTMLElement
  const page = campPage(kind)
  if (page) panel.dataset.page = page
  else delete panel.dataset.page
  modal = kind
  panel.innerHTML = content
  if (kind === 'levels' || kind === 'chapter-trials') bindJourney(panel, progress.profile)
  if (['result', 'settings', 'pause', 'medals', 'retry-goal'].includes(kind)) saveFeedback()
  if (kind === 'settings') showOfflineStatus()
  if (!panel.open) panel.showModal()
  const initial = panel.querySelector<HTMLElement>(
    'button[aria-pressed="true"].tab, .menu-row .primary, .middle, .level.current, .close',
  )
  initial?.focus({ preventScroll: true })
  const paper = panel.querySelector('.paper')
  if (paper) paper.scrollTop = 0
  if (kind === 'levels') panel.querySelector<HTMLElement>('.level.current')?.focus({ preventScroll: true })
}

function openForecast() {
  if (!session) return
  if (modal !== 'forecast') forecastScroll = 0
  session.pause()
  const state = session.game
  if (session.offerRush) session.clearReminder()
  const first = state.phase === 'active' ? state.wave - 1 : state.wave
  show(
    forecast(
      state.level,
      Math.max(0, first),
      banner() === 'portrait',
      session.offerRush || session.canSetReminder || session.rushArmed || state.phase === 'break'
        ? state
        : undefined,
      session.rushArmed,
      session,
    ),
    'forecast',
  )
  const paper = panel.querySelector('.paper')
  if (!paper) return
  // resize 发生时旧容器也已经重排，必须在滚动时保留阅读位置。
  const width = innerWidth,
    height = innerHeight
  paper.scrollTop = forecastScroll * (paper.scrollHeight - paper.clientHeight)
  paper.addEventListener(
    'scroll',
    () => {
      if (width !== innerWidth || height !== innerHeight || !paper.isConnected) return
      const range = paper.scrollHeight - paper.clientHeight
      if (range > 0) forecastScroll = Math.min(1, Math.max(0, paper.scrollTop / range))
    },
    { passive: true },
  )
}

function clearModal() {
  resetPractice = undefined
  fieldPress = undefined
  ignorePointerClick = false
  pressCard = undefined
  previewOnly = false
  accounts.dispose()
  if (panel.open) panel.close()
  delete panel.dataset.page
  campPanel.resetNavigation()
  choice = undefined
  panel.replaceChildren()
  modal = ''
  // 更换英雄会重画营地，关闭弹窗时把焦点交给对应的新按钮。
  const previous = beforeDialog?.dataset.act
  const back = beforeDialog?.isConnected
    ? beforeDialog
    : previous
      ? ui.querySelector<HTMLElement>(`[data-act="${previous}"]`)
      : null
  back?.focus({ preventScroll: true })
  beforeDialog = null
}

function close() {
  if (accounts.busy) return
  if (modal === 'account' && accounts.back()) return
  if (modal === 'guide' && fieldBook?.back()) return
  if (modal === 'practice') {
    resetPractice = undefined
    show(pausePanel(), 'pause')
    panel.querySelector<HTMLButtonElement>('[data-act=replay-guide]')?.focus({ preventScroll: true })
    return
  }
  if (modal === 'chapter-trials') {
    show(stageSelect(progress.profile), 'levels')
    panel.querySelector<HTMLButtonElement>('.trials-link')?.focus({ preventScroll: true })
    return
  }
  if ((modal === 'levels' && session) || (modal === 'medals' && session?.game.phase === 'won')) {
    showResult(true)
    return
  }
  if (modal === 'result' || (modal === 'ending' && session)) {
    void home()
    return
  }
  if (modal === 'error') return
  if (!session && modal === 'switch') return returnToChoice()
  if (!session && campPanel.back(modal)) return
  const pin =
    modal === 'forecast'
      ? panel.querySelector<HTMLElement>('[data-act="scout-site"]')?.dataset.pin
      : undefined
  clearModal()
  session?.resume(pin === undefined ? undefined : Number(pin))
}

function unavailable(message: string) {
  loading = false
  ui.innerHTML =
    '<div class="loading" role="alert"><span></span><button class="primary" data-act="reload">重新加载</button></div>'
  const detail = ui.querySelector('span')
  if (detail) detail.textContent = message
}

const wideCamp = window.matchMedia('(min-aspect-ratio: 10/11)')
function banner() {
  return wideCamp.matches ? 'haven' : 'portrait'
}

// 弱网仍可等原图到达，只有玩家主动重试才重发本次场景尚未完成的请求。
async function loadSceneArt(names: string[], orientation?: MediaQueryList) {
  const status = ui.querySelector('.loading') as HTMLElement
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const waiting = status.textContent
  const offerRetry = () => {
    status.innerHTML =
      '<span>插画还在加载</span><button type="button" class="primary" data-act="retry-art">重试加载</button>'
    const button = status.querySelector('button') as HTMLButtonElement
    button.onclick = () => {
      status.textContent = waiting
      art.retry(names)
      timer = window.setTimeout(offerRetry, slowLoadMs)
    }
  }
  let timer = window.setTimeout(offerRetry, slowLoadMs)
  orientation?.addEventListener('change', cancel)
  try {
    await art.loadScene(names, controller.signal)
    return !controller.signal.aborted
  } finally {
    orientation?.removeEventListener('change', cancel)
    window.clearTimeout(timer)
    controller.abort()
    status.textContent = waiting
  }
}

async function loadCamp() {
  for (;;) {
    const bg = banner()
    try {
      const ready = await loadSceneArt([bg, 'title', 'tokens'], wideCamp)
      if (ready && bg === banner()) return bg
    } catch (error) {
      if (bg === banner()) throw error
    }
  }
}

let campTurn: AbortController | undefined

async function turnCamp() {
  if (loading || !game.classList.contains('camp')) return
  campTurn?.abort()
  const turn = new AbortController()
  campTurn = turn
  const bg = banner()
  try {
    // 新方向图片还没到时保留原画。反复旋转或进入关卡后，迟到的图不能覆盖新画面。
    await art.loadScene([bg], turn.signal)
    if (!turn.signal.aborted) cover.style.backgroundImage = `url("${artUrl(bg)}")`
  } catch (error) {
    console.warn(error instanceof Error ? error.message : error)
  }
}

function reset() {
  campTurn?.abort()
  campTurn = undefined
  if (victory?.canRetry) void saveVictory(victory, true)
  else victory?.clearIfSaved()
  victory = undefined
  awards = []
  clearModal()
  session?.dispose()
  session = undefined
  field.hidden = true
  ui.innerHTML = '<div class="loading" role="status">点亮星灯…</div>'
  game.className = ''
  notice('')
}

function paintCamp() {
  // 失败页还要等玩家重试。异步同步、跨页小队写入不能跳过插画加载直接展现营地。
  if (!game.classList.contains('camp')) return
  const slot = players.slot
  progress = slot.progress
  checkpoints = slot.checkpoints
  const previousRun = saved?.game
  const previousCamp = slot.camp.state
  slot.refresh()
  // 换局弹窗显示的是打开时的旧局。另一页更新小队时，不能把确认对象悄悄换成新断点。
  const stale = modal === 'switch' && (!saved || !checkpoints.isCurrent(saved.game))
  if (modal !== 'switch' || stale) {
    // 星露还在排队时先保留战报对本局的清理权，到账或失败后再更新营地入口。
    saved =
      settlingGame && checkpoints.isCurrent(settlingGame)
        ? undefined
        : checkpoints.preview((level) => unlocked(chapterIndex(level), progress.profile))
  }
  sound.configure(progress.profile.settings)
  const previousFocus = document.activeElement
  const trigger =
    previousFocus instanceof HTMLElement && ui.contains(previousFocus) ? previousFocus.dataset.act : null
  ui.innerHTML = titleScreen(
    progress.profile,
    saved?.game,
    campIdentity(slot, !!players.accounts),
    collectionButton(slot),
    slot.camp.state,
    LETTERS.filter(({ id }) => !slot.hasRead(id)).length,
  )
  if (trigger && !panel.open)
    ui.querySelector<HTMLElement>(`[data-act="${trigger}"]`)?.focus({ preventScroll: true })
  if (modal === 'letters') campPanel.letters.refresh()
  // 另一页也可能先领到星露。只刷新余额和可兑换状态，保留名片表单与焦点。
  if (panel.open) refreshDew(panel, slot.camp.state)
  if (stale) clearModal()
  else if (modal === 'switch') {
    // 仅小队换人时保留选中的关卡和挑战，让确认页显示最新出战者。
    const next = panel.querySelector<HTMLButtonElement>('[data-act=fresh]')
    if (next && next.dataset.hero !== slot.camp.state.hero)
      startSelected(Number(next.dataset.index), next.dataset.track)
  } else if (
    (modal === 'heroes' || modal === 'festival') &&
    ((modal === 'heroes' && previousCamp.revision !== slot.camp.state.revision) ||
      previousCamp.hero !== slot.camp.state.hero ||
      previousCamp.firstGift !== slot.camp.state.firstGift ||
      !!previousRun !== !!saved ||
      previousRun?.hero.id !== saved?.game.hero.id)
  ) {
    // 同一英雄也可能换了一局。所选角色、旧局守灯人和操作文案须与继续入口同时更新。
    campPanel.refreshHeroes()
  }
  const issue = slot.warning || players.message || slot.syncWarning || slot.camp.warning
  if (issue) notice(issue, true, 4500)
  else if (stale) notice('续局已在其他页面更新，请重新选择')
  else if (saved?.restartedFinale) notice('蛾王抵达古树将落败，旧续局已回到第 10 波开头', false, 5800)
  players.message = ''
}

// 旧战报写入结束时，玩家可能已经进了下一关或在看名片。只更新当前页面受影响的内容。
function previousRewardSettled(dew: number) {
  if (session) {
    session.saveDeferredRun()
    if (modal === 'pause') updatePauseSave()
    else if (modal === 'result' || modal === 'retry-goal') saveFeedback()
    return
  }
  if (loading || !game.classList.contains('camp')) return
  paintCamp()
  const slot = players.slot
  if (modal === 'heroes') campPanel.refreshHeroes()
  if (dew && !slot.warning) notice(`上次守护 · 星露 +${dew}`)
}

// 等待小队写锁期间仍可开战，换号后的旧回调不能重画新玩家的界面。
async function recoverRewards() {
  const slot = players.slot
  const dew = await slot.recoverRewards()
  if (slot !== players.slot || slot.isClosed) return
  // 同一胜局被别页先补发时，本页拿到 0，暂停期间未能写入的新局仍要补存。
  if (dew || session) previousRewardSettled(dew)
  else if (!session && !loading && slot.rewards.warning) notice(slot.rewards.warning, true, 4500)
}

async function saveVictory(result: Victory, retry = false) {
  const slot = players.slot
  const run = session?.game
  settlingGame = run
  await result.save(retry)
  if (settlingGame === run) settlingGame = undefined
  if (result !== victory || !session) {
    if (slot === players.slot && !slot.isClosed) previousRewardSettled(result.reward?.dew ?? 0)
    return
  }
  sound.configure(progress.profile.settings)
  if (modal !== 'result') return
  // 不替换战报和已聚焦的按钮，避免重播摘星动画或移动下一关的触点。
  const stats = panel.querySelector('.outcome .results')
  if (stats && !stats.querySelector('.squad-payout'))
    stats.insertAdjacentHTML('beforeend', payoutText(result.reward))
  saveFeedback()
  if (retry) panel.querySelector<HTMLButtonElement>('[data-act=retry-save], .outcome .primary')?.focus()
}

function showResult(revisit = false) {
  if (!session) return
  show(
    settlement(session.game, index, {
      prizes: prizeStrip(awards),
      tracking: session.tracking,
      leader: session.leader,
      reward: victory?.reward,
      scores: progress.profile.stars,
    }),
    'result',
  )
  if (revisit) panel.querySelector('.outcome')?.classList.add('reviewed')
}

function showGallery(selected?: string) {
  const album = players.slot.album
  shelf = {
    ...shelf,
    challengeLevel:
      (modal === 'medals' || modal === 'switch') && selected === shelf.selected
        ? shelf.challengeLevel
        : session && awards.some((item) => item.id === selected)
          ? session.game.level.id
          : undefined,
    selected,
    recent: session ? awards : undefined,
    equipped: album.equipped ?? undefined,
    stars: progress.profile.stars,
    openLevels: LEVELS.filter((_, i) => unlocked(i, progress.profile)).map((l) => l.id),
  }
  show(gallery(album.items(), shelf), 'medals')
}

function startSelected(i: number, track?: string) {
  if (!LEVELS[i] || !unlocked(i, progress.profile)) return
  if (track && !tracksLevel(track, LEVELS[i])) return
  if (!saved) return void play(i, undefined, track)
  // 别页换人会原地更新确认框，只有首次进入时才记录来源。
  if (modal !== 'switch') {
    choice = { page: modal, stage: i, track, scroll: panel.querySelector('.paper')?.scrollTop ?? 0 }
  }
  show(newBattlePrompt(saved.game, i, players.slot.camp.state.hero, track), 'switch')
}

function returnToChoice() {
  const from = choice
  choice = undefined
  let button: HTMLElement | null
  if (from?.page === 'medals') {
    showGallery(shelf.selected)
    button = panel.querySelector('.medal-actions [data-act=medal-play]')
  } else if (from?.page === 'chapter-trials') {
    show(chapterTrials(progress.profile, players.slot.album.items()), 'chapter-trials')
    button = panel.querySelector(`.trial [data-track="${from.track}"]`)
  } else {
    show(stageSelect(progress.profile), 'levels')
    button = panel.querySelector(`.level[data-index="${from?.stage}"]`)
  }
  const paper = panel.querySelector('.paper')
  if (paper && from) paper.scrollTop = from.scroll
  button?.focus({ preventScroll: true })
  // 旋转后原位置可能已经看不见该按钮。
  button?.scrollIntoView({ block: 'nearest' })
}

async function home(message?: string) {
  if (loading) return
  session?.saveDeferredRun()
  loading = true
  reset()
  try {
    // 先停下离场前的预读，已有图片等确定续玩关卡后再筛选。
    art.keep()
    const bg = await loadCamp()
    cover.style.backgroundImage = `url("${artUrl(bg)}")`
    game.className = 'camp'
    paintCamp()
    void recoverRewards()
    if (message && !players.slot.warning) notice(message)
    sound.music('menu')
    const { required, opening } = battleLayers(saved?.game.level ?? LEVELS[nextLevel(progress.profile)])
    art.keep([bg, 'title', ...required])
    void art.preload(saved ? required : [...opening, 'ranks'])
  } catch (e) {
    unavailable(e instanceof Error ? e.message : '营地加载失败')
  } finally {
    loading = false
  }
}

async function play(i: number, restore?: ReturnType<Checkpoints['load']>, track?: string) {
  if (loading || !LEVELS[i] || !unlocked(i, progress.profile)) return
  const changed = '续局已在其他页面更新，请重新选择'
  if (checkpoints.changedSinceLoad()) return home(changed)
  loading = true
  reset()
  index = i
  const level = restore?.game.level ?? LEVELS[i]
  const owner = players.slot
  owner.camp.refresh()
  try {
    const leader = restore?.game.hero.id ?? owner.camp.state.hero
    const pictures = battleLayers(level, leader)
    art.keep(pictures.all)
    await loadSceneArt(restore ? pictures.required : pictures.opening)
    if (owner !== players.slot || checkpoints.changedSinceLoad()) {
      loading = false
      return await home(owner === players.slot ? changed : undefined)
    }
    field.hidden = false
    game.className = 'playing'
    cover.style.backgroundImage = `url("${artUrl(level.map)}")`
    session = new Session(
      level,
      art.pictures,
      sound,
      owner,
      () => {
        if (!session) return
        notice('')
        const slot = players.slot
        if (session.game.phase === 'won') {
          victory = new Victory(slot, session.game, session.leader)
          void saveVictory(victory)
          awards = victory.awards
          const watched = session.tracking
          const target = awards.findIndex(({ id }) => id === watched)
          if (target > 0 && awards[0].tier !== 'prism') awards.unshift(...awards.splice(target, 1))
          if (slot.user) void syncPlayer()
        }
        showResult()
      },
      restore,
      track ?? restore?.tracking,
      leader,
      (signal) => art.loadRanks(signal),
    )
    void art.preload(['ranks', ...pictures.motion])
    saved = undefined
    // 等续局插画时窗口可能已失焦，首帧推进前先冻结，避免玩家回来时已经漏怪。
    if (document.hidden || (!windowFocused && session.game.phase !== 'ready')) pause()
  } catch (error) {
    field.hidden = true
    unavailable(error instanceof Error ? error.message : '战场加载失败')
  } finally {
    loading = false
  }
}

function canSaveRun() {
  return (
    !!session &&
    session.game.phase !== 'ready' &&
    !players.slot.pendingWin &&
    !checkpoints.warning &&
    checkpoints.isCurrent(session.game)
  )
}

function pausePanel() {
  return audioPanel(progress.profile.settings, true, canSaveRun(), session?.game, session?.tracking)
}

function pause() {
  if (!session || panel.open) return
  pressCard = undefined
  session.pause()
  show(pausePanel(), 'pause')
}

function updatePauseSave() {
  const label = panel.querySelector('[data-act="home"] span')
  if (label) label.textContent = canSaveRun() ? '保存回营' : '回营地'
  saveFeedback()
}

function saveOptions() {
  progress.save()
  sound.configure(progress.profile.settings)
  // 声音设置与星级同档，写入成功时可能同时补齐上一关。
  if (modal === 'pause' && session?.saveDeferredRun()) updatePauseSave()
  else saveFeedback()
}

function changeTrack(id: 'music' | 'sfx') {
  const settings = progress.profile.settings
  settings[id] = !settings[id]
  saveOptions()
  show(modal === 'pause' ? pausePanel() : audioPanel(settings, false), modal)
  panel.querySelector<HTMLButtonElement>(`[data-act="toggle-${id}"]`)?.focus({ preventScroll: true })
}

// 鼠标、笔和触屏都只把原位短按当成购买，长按看完松手不花金币。
let pressCard:
  | { id: number; button: HTMLButtonElement; at: number; x: number; y: number; dragged: boolean }
  | undefined
let previewOnly = false
// 拖动期间只接收发起手势的那根手指。第二个触点会撤销瞄准，不将它交给脚下的塔或弹窗。
game.addEventListener(
  'pointerdown',
  (event) => {
    if (modal === 'practice' && !event.isPrimary) {
      resetPractice?.()
      ignorePointerClick = true
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    if (!session?.aiming) return
    const held = session.dragging
    session.cancelSpark()
    if (held) {
      ignorePointerClick = true
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  },
  true,
)
ui.addEventListener('pointerdown', (event) => {
  previewOnly = false
  if (!event.isPrimary || !session) return
  if (!panel.open && event.button === 0 && (event.target as Element).closest('#wings')) {
    sound.unlock()
    session.beginSpark(event)
    return
  }
  const button = (event.target as Element).closest<HTMLButtonElement>('[data-cost]')
  if (!button) return
  // 按下时买不起，即使松手前刚好入账也要等下一次主动点选。
  if (button.getAttribute('aria-disabled') === 'true' || button.disabled) {
    previewOnly = true
    return
  }
  if (event.button === 0 && button.dataset.act === 'tower')
    pressCard = {
      id: event.pointerId,
      button,
      at: event.timeStamp,
      x: event.clientX,
      y: event.clientY,
      dragged: false,
    }
})
ui.addEventListener('pointermove', (event) => {
  if (session?.dragging) return session.moveSpark(event)
  if (!pressCard || event.pointerId !== pressCard.id || pressCard.dragged) return
  if (Math.hypot(event.clientX - pressCard.x, event.clientY - pressCard.y) > 16) {
    pressCard.dragged = true
    session?.previewTower()
  }
})
ui.addEventListener(
  'touchmove',
  (event) => {
    // 结束拖放后可以立即再点暂停、倍速或塔位，不能被浏览器当成惯性滑动的制动手势。
    if (session?.dragging && event.cancelable && (event.target as Element).closest('#wings')) {
      event.preventDefault()
      return
    }
    // 快速拖离塔卡取消时，避免浏览器把紧随其后的原位短按也当成滑动尾声。
    if (
      pressCard?.dragged &&
      event.cancelable &&
      (event.target as Element).closest('button[data-act="tower"]') === pressCard.button
    )
      event.preventDefault()
  },
  { passive: false },
)
window.addEventListener('pointercancel', (event) => {
  session?.cancelSpark(event.pointerId)
  if (pressCard?.id === event.pointerId) pressCard = undefined
  if (fieldPress?.id === event.pointerId) fieldPress = undefined
})
ui.addEventListener('lostpointercapture', (event) => session?.cancelSpark(event.pointerId))
ui.addEventListener('contextmenu', (event) => {
  if ((event.target as Element).closest('#wings')) event.preventDefault()
})
// 即使按住期间操作栏切换，抬手仍按原手势处理，不能把旧触摸交给新按钮。
window.addEventListener('pointerup', (event) => {
  if (session?.dragging) session.releaseSpark(event)
  if (fieldPress?.id === event.pointerId) {
    fieldPress = { at: event.timeStamp, x: event.clientX, y: event.clientY }
  }
  const press = pressCard
  if (!press || press.id !== event.pointerId) return
  pressCard = undefined
  const over = document.elementFromPoint(event.clientX, event.clientY)
  if (press.dragged || !press.button.contains(over) || event.timeStamp - press.at >= 340) {
    previewOnly = true
    session?.previewTower()
  }
})

// 鼠标移入、键盘聚焦或手指按住均可预看。
for (const name of ['pointerover', 'pointerdown', 'focusin', 'pointerout', 'pointercancel', 'focusout']) {
  ui.addEventListener(name, (event) => {
    const card = (event.target as Element).closest<HTMLButtonElement>('button[data-kind]')
    if (!card || !session) return
    const leaving = name === 'pointerout' || name === 'focusout' || name === 'pointercancel'
    if (
      leaving &&
      event instanceof PointerEvent &&
      event.relatedTarget instanceof Node &&
      card.contains(event.relatedTarget)
    )
      return
    session.previewTower(leaving ? undefined : (card.dataset.kind as TowerKind))
  })
}

// 从战场松手开始计算连点窗口，长按跨过结算也不能点到新面板。
let fieldPress: { id?: number; at: number; x: number; y: number } | undefined
let ignorePointerClick = false
game.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0) return
  // 防止触屏把萤火边缘的点击吸附到技能。出招必须始于头像触点内。
  const button = (event.target as Element).closest('button')
  const outside =
    button?.id === 'hero-skill' && !button.contains(document.elementFromPoint(event.clientX, event.clientY))
  // 按下时不可用的按钮，即使抬手前刚刚解锁，也要等下一次主动点击。
  ignorePointerClick = event.target === world || !!session?.dragging || !!button?.disabled || outside
  if (!session || panel.open) return
  fieldPress = { id: event.pointerId, at: event.timeStamp, x: event.clientX, y: event.clientY }
})

game.addEventListener('click', (event) => {
  // 点画布已在 pointerup 结算。触屏的合成 click 可能被投到刚显示的取消集火按钮。
  if (ignorePointerClick && event.detail > 0) return
  if (
    (modal === 'result' ||
      (modal === 'forecast' &&
        (event.target as Element).closest(
          '[data-act="rush"], [data-act="launch-next"], [data-act="rush-alert"], [data-act="rush-cancel"], [data-act="scout-site"]',
        ))) &&
    event.detail > 0 &&
    fieldPress &&
    event.timeStamp - fieldPress.at < 420 &&
    Math.hypot(event.clientX - fieldPress.x, event.clientY - fieldPress.y) <= 44
  )
    return
  const control = (event.target as Element).closest<HTMLButtonElement>('button[data-act]')
  if (!control || control.disabled || loading || (panel.open && !panel.contains(control))) return
  if (
    control.getAttribute('aria-disabled') === 'true' ||
    (previewOnly && control.hasAttribute('data-cost') && event.detail > 0)
  ) {
    previewOnly = false
    // 部分触摸浏览器在抬手与合成点击之间又会聚焦卡片。
    session?.previewTower()
    return
  }
  const { act, tab, kind, site } = control.dataset
  if (!act) return
  sound.unlock()
  if (!session || panel.open) sound.cue('tap')
  if (!session && !panel.open && control.closest('.home')) beforeDialog = control
  if (modal === 'guide' && fieldBook?.handle(act, control)) return
  if (!session && accounts.handle(act, kind)) return
  if (!session && campPanel.handle(act, control)) return
  switch (act) {
    case 'medals':
      shelf.filter = 'all'
      shelfScroll = 0
      return showGallery()
    case 'prizes':
      sound.music('menu')
      if (awards[0]?.tier === 'prism') sound.cue('prize')
      shelf.filter = 'earned'
      shelfScroll = 0
      return showGallery(control.dataset.medal)
    case 'medal-filter': {
      shelf.filter = control.dataset.filter as GalleryState['filter']
      shelfScroll = 0
      showGallery()
      panel.querySelector<HTMLElement>('.medal-filters [aria-pressed=true]')?.focus({ preventScroll: true })
      return
    }
    case 'prize-review':
      showGallery(control.dataset.medal)
      panel.querySelector<HTMLElement>('.prize-batch [aria-pressed="true"]')?.focus()
      return
    case 'medal-detail':
      shelfScroll = panel.querySelector('.paper')?.scrollTop ?? 0
      showGallery(control.dataset.medal)
      panel.querySelector<HTMLElement>('.medal-back')?.focus({ preventScroll: true })
      return
    case 'medal-back': {
      const id = shelf.selected
      showGallery()
      const paper = panel.querySelector('.paper')
      if (paper) paper.scrollTop = shelfScroll
      const button = panel.querySelector<HTMLElement>(`.medal-slot[data-medal="${id}"]`)
      button?.focus({ preventScroll: true })
      button?.scrollIntoView({ block: 'nearest' })
      return
    }
    case 'medal-equip': {
      const slot = players.slot
      const equip = control.getAttribute('aria-pressed') === 'false'
      if (!slot.album.wear(control.dataset.medal ?? '', equip)) return
      victory?.clearIfSaved()
      if (equip) sound.cue('wear')
      if (!session) paintCamp()
      showGallery(shelf.selected)
      panel.querySelector<HTMLElement>('[data-act=medal-equip]')?.focus()
      if (slot.user) void syncPlayer()
      if (slot.album.warning) saveFeedback()
      return
    }
    case 'medal-play': {
      const level = panel.querySelector<HTMLSelectElement>('#medal-stage')?.value ?? control.dataset.level
      return startSelected(
        LEVELS.findIndex((l) => l.id === level),
        control.dataset.track,
      )
    }
    case 'leader-play':
    case 'start': {
      if (!saved) return void play(nextLevel(progress.profile))
      // 营地可能已经打开很久。另一页只换奖章时，旧版兼容的战斗断点原文甚至不会改变。
      const current = checkpoints.load((level) => unlocked(chapterIndex(level), progress.profile))
      const leader = players.slot.camp.state.hero
      if (
        !current ||
        current.game.level !== saved.game.level ||
        (current.game.hero.id ?? leader) !== (saved.game.hero.id ?? leader)
      ) {
        clearModal()
        paintCamp()
        if (!players.slot.warning) notice('续局已在其他页面更新，请重新选择')
        return
      }
      if (act === 'leader-play' && current.game.hero.id && current.game.hero.id !== leader) {
        // load 已复演出新的战斗对象。选关时保留这份已核对的断点，供换局确认继续比对。
        saved = current
        campPanel.rememberHero(act)
        return show(stageSelect(progress.profile), 'levels')
      }
      return void play(chapterIndex(current.game.level), current)
    }
    case 'levels':
      return show(stageSelect(progress.profile), 'levels')
    case 'chapter-trials':
      show(chapterTrials(progress.profile, players.slot.album.items()), 'chapter-trials')
      panel.querySelector<HTMLButtonElement>('.trial [data-act=medal-play]')?.focus({ preventScroll: true })
      return
    case 'guide':
      return void openGuide(tab)
    case 'retry-book':
      return void openGuide(tab, true)
    case 'stage':
      return startSelected(Number(control.dataset.index))
    case 'fresh':
      players.slot.camp.refresh()
      if (
        !saved ||
        !checkpoints.isCurrent(saved.game) ||
        control.dataset.hero !== players.slot.camp.state.hero
      )
        return paintCamp()
      return void play(Number(control.dataset.index), undefined, control.dataset.track)
    case 'settings':
      return show(audioPanel(progress.profile.settings, false), 'settings')
    case 'toggle-music':
      return changeTrack('music')
    case 'toggle-sfx':
      return changeTrack('sfx')
    case 'home':
      return void home()
    case 'ending': {
      const last = LEVELS[LEVELS.length - 1]
      if (!progress.profile.stars[last.id]) return
      show(homecoming(progress.profile), 'ending')
      sound.music('menu')
      return
    }
    case 'keep-playing':
    case 'close':
      return close()
    case 'retry-goal': {
      if (!session?.tracking || panel.open) return
      const goal = medalStatus(session.game, session.tracking)
      if (goal?.state !== 'missed') return
      session.pause()
      show(challengeRetry(session.game, goal.name, goal.reason, session.tracking), 'retry-goal')
      panel.querySelector<HTMLButtonElement>('[data-act="keep-playing"]')?.focus({ preventScroll: true })
      return
    }
    case 'retry-wave': {
      if (!session || loading || (modal !== 'result' && modal !== 'retry-goal')) return
      if (waitingForResult()) return saveFeedback()
      const { game: run, tracking } = session
      const wave = tracking ? meadowRetryWave(run, tracking) : regroupWave(run)
      if (!wave) return
      const prefix = beforeWave(run, wave)
      if (!prefix || (tracking && medalStatus(prefix, tracking)?.state !== 'tracking')) {
        const reason = panel.querySelector('.medal-recap, .retry-goal p, .loss-recap')
        if (reason) reason.textContent = '无法还原前几波，请从头再试'
        return
      }
      // 先保存完整的合法前缀再离开战报，不先清档。其他页面换了战斗或写入失败时停留在原页。
      // 休整点可能早于最后一次开启或取消追踪。第一次落盘就要符合玩家当下的出战选择。
      const resting = !!tracking?.startsWith('prism-')
      if (prefix.hero.guard && prefix.hero.guard.resting !== resting)
        prefix.command({ op: 'guard', resting })
      players.slot.saveRun(prefix, 1, tracking)
      if (!checkpoints.isCurrent(prefix)) return saveFeedback()
      return void play(index, { game: prefix, speed: 1, tracking }).then(() => {
        // 战报回看要有时间读来路。原炫彩追踪仍按玩家选定的节奏直接开始。
        if (!tracking && session?.game === prefix && !panel.open) openForecast()
      })
    }
    case 'retry-save':
      if (modal === 'pause') {
        players.slot.retryWin()
        session?.saveDeferredRun()
        updatePauseSave()
        panel.querySelector<HTMLButtonElement>('[data-act=retry-save], .menu-row [data-act=home]')?.focus()
        return
      }
      if (modal !== 'result' || !victory?.canRetry) return
      void saveVictory(victory, true)
      return
    case 'reuse':
    case 'retry': {
      if (!session) return
      const run = session.game
      if (act === 'reuse' && run.phase !== 'lost' && modal !== 'retry-goal') return
      const layout = act === 'reuse' ? openingOf(run, players.slot.camp.state.hero) : undefined
      if (act === 'reuse' && !layout) return
      if (!players.slot.pendingWin && (run.phase === 'active' || run.phase === 'break'))
        checkpoints.clear(run)
      return void play(index, layout ? { game: layout, speed: 1 } : undefined, session.tracking)
    }
    case 'next':
      return void play(index + 1)
    case 'replay-guide':
      if (modal !== 'pause' || !session || session.tracking) return
      if (session.game.phase === 'ready' && session.game.level.id === 'meadow') {
        close()
        return session.replayGuide()
      }
      show(practicePanel(), 'practice')
      resetPractice = mountPractice(panel, () => sound.cue('focus'))
      return
    case 'practice-follow':
      if (modal !== 'practice' || !session) return
      clearModal()
      session.resume()
      return session.replayGuide()
    case 'pause':
      return pause()
    case 'reload':
      return location.reload()
    case 'forecast':
      return openForecast()
    case 'scout-site': {
      if (modal !== 'forecast' || !session) return
      const chosen = session.game.level.available.find((item) => item === control.dataset.pick)
      const pin = Number(control.dataset.pin)
      if (!chosen || !session.game.level.sites[pin]) return
      close()
      return session.inspectSite(pin, chosen)
    }
    case 'launch-next':
      if (modal !== 'forecast' || session?.game.phase !== 'break') return
      close()
      return session.action('launch')
    case 'rush-alert':
      if (modal !== 'forecast' || !session?.canSetReminder || session.rushArmed) return
      session.setReminder(
        () =>
          windowFocused &&
          !document.hidden &&
          !panel.open &&
          fieldPress?.id === undefined &&
          !pressCard &&
          !pointer,
        openForecast,
      )
      close()
      return notice('本波已设提醒，点波次牌可取消')
    case 'rush-cancel':
      if (modal !== 'forecast' || !session?.rushArmed) return
      session.clearReminder()
      close()
      return notice('已取消本波提醒')
    case 'rush':
      if (modal !== 'forecast' || !session?.offerRush) return
      clearModal()
      return session.rush()
    case 'site':
      return session?.site(Number(site))
    case 'spark':
      return session?.action(event.detail === 0 ? 'light' : 'spark')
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
  saveOptions()
})
panel.addEventListener('change', (event) => {
  sound.cue('focus')
  const select = event.target
  if (!(select instanceof HTMLSelectElement)) return
  if (modal === 'pause' && session && select.id === 'watch-choice') {
    session.trackMedal(select.value)
    show(pausePanel(), 'pause')
    panel.querySelector<HTMLSelectElement>('#watch-choice')?.focus({ preventScroll: true })
  }
  if (modal === 'medals' && select.id === 'medal-stage') {
    const level = LEVELS.find((l) => l.id === select.value)
    const picture = panel.querySelector<HTMLImageElement>('.medal-portrait img')
    if (level && picture) {
      shelf.challengeLevel = level.id
      picture.src = `./art/thumbs/${level.map}.webp`
      const button = panel.querySelector<HTMLButtonElement>('.medal-actions [data-act=medal-play]')
      const label = button?.querySelector('.track-at')
      if (button && label) {
        button.dataset.level = level.id
        const earned = button.closest('.medal-detail')?.getAttribute('data-earned') === 'true'
        label.textContent = trackAt(earned, LEVELS.indexOf(level) + 1)
      }
    }
  }
})
panel.addEventListener('cancel', (event) => {
  // 连续返回时浏览器可能要求先关闭原生弹层。此时等 close 后再回到上一级，避免刚画好的战报一起消失。
  if (!event.cancelable) return
  event.preventDefault()
  close()
})
panel.addEventListener('close', () => {
  // 主动关闭时 clearModal 已清空 modal，切换到其他弹层时也不再处理旧事件。
  if (!modal || panel.open) return
  if (accounts.busy || modal === 'error') return panel.showModal()
  close()
})
panel.addEventListener('click', (event) => {
  if (event.target === panel && modal !== 'result' && !panel.dataset.page) close()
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
  const button = e.target instanceof HTMLButtonElement ? e.target : null
  const modified = e.ctrlKey || e.metaKey || e.altKey
  // Enter 在按下时点击，Space 在松开时点击。长按期间焦点可能已经移到弹窗的关闭键。
  if (
    !e.isComposing &&
    ((e.repeat && panel.open && e.key === 'Escape') ||
      (button && (e.key === 'Enter' || e.code === 'Space') && (e.repeat || (session && modified))))
  ) {
    e.preventDefault()
    return
  }
  if (
    panel.open &&
    e.key === 'Enter' &&
    !e.isComposing &&
    !e.repeat &&
    e.target === panel.querySelector('#noble-code')
  ) {
    e.preventDefault()
    panel.querySelector<HTMLButtonElement>('[data-act=code-apply]')?.click()
  }
  if (modified || panel.open) return
  if (session?.aimKey(e)) return
  // 空格的原生点击在抬键时才产生。按下时不可买，途中进账也不能算这次确认。
  if (
    (e.code === 'Space' || e.key === 'Enter') &&
    button?.hasAttribute('data-cost') &&
    button.getAttribute('aria-disabled') === 'true'
  ) {
    e.preventDefault()
    return
  }
  if (e.repeat) return
  sound.unlock()
  if (!session) return
  if (e.shiftKey && e.key === 'Enter') {
    e.preventDefault()
    if (session.game.phase !== 'active') session.action('launch')
    return
  }
  if (e.key === 'Escape') {
    // 同一按键的浏览器默认动作会立即取消刚打开的原生 dialog。
    e.preventDefault()
    if (session.hasSelection()) {
      const site = button?.closest<HTMLElement>('#build-picker')?.dataset.anchor
      session.deselect()
      if (site !== undefined)
        document.querySelector<HTMLButtonElement>(`[data-site="${site}"]`)?.focus({ preventScroll: true })
    } else pause()
    return
  }
  if (
    e.key === 'Tab' &&
    !e.shiftKey &&
    button?.getAttribute('aria-expanded') === 'true' &&
    button.dataset.act === 'site'
  ) {
    e.preventDefault()
    document.querySelector<HTMLButtonElement>('#build-picker .build-card')?.focus({ preventScroll: true })
    return
  }
  if (e.key.startsWith('Arrow')) {
    e.preventDefault()
    session.navigate(e.key)
    return
  }
  if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault()
    pause()
  }
  if (e.key === 'x' || e.key === 'X') session.action('speed')
  if (e.code === 'KeyU') session.action('upgrade')
  if (e.code === 'KeyJ') session.action('hero')
  if (e.code === 'KeyQ') session.action('cycle')
  if (e.code === 'KeyL') session.action('light')
  if (e.code === 'KeyB') session.action('boss')
  if (e.code === 'KeyC') session.action('unfocus')
  if (e.code === 'KeyV') return openForecast()
  if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && session.game.phase !== 'active')
    session.action('launch')
  const kind = session.game.level.available[Number(e.key) - 1]
  if (kind) session.action('tower', kind)
})
function checkAccount() {
  if (!players.detachIfChanged()) return
  // 先终止旧战场，不能把它的暂停或结算再写入已经注销的账号。
  pointer = undefined
  session?.dispose()
  session = undefined
  victory = undefined
  saved = undefined
  clearModal()
  if (!loading) void home()
}

window.addEventListener('storage', (event) => {
  const change = portable ? portable.change(event) : event
  if (change.key === lastPlayer || change.key === null) checkAccount()
  // 只改状态和提示，保留玩家正在调节的音量与键盘焦点。
  if (session && modal === 'pause' && (change.key === players.slot.runKey || change.key === null))
    updatePauseSave()
  if (
    !loading &&
    !session &&
    (change.key === players.slot.campKey || change.key === players.slot.noticesKey || change.key === null)
  )
    paintCamp()
})
window.addEventListener('pageshow', checkAccount)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkAccount()
  if (document.hidden) {
    resetPractice?.()
    pointer = undefined
    pause()
    sound.suspend()
  }
})
window.addEventListener('pagehide', () => {
  pause()
  sound.suspend()
})
window.addEventListener('focus', () => {
  windowFocused = true
})
window.addEventListener('blur', () => {
  windowFocused = false
  resetPractice?.()
  pointer = undefined
  if (session?.game.phase === 'active' || session?.game.phase === 'break') pause()
  else session?.cancelWait()
})
window.addEventListener('resize', () => {
  resetPractice?.()
  if (session) {
    session.resize()
    if (modal === 'forecast') openForecast()
  }
})
// 部分浏览器先发 resize，随后才更新 MediaQueryList。背景与首屏预读使用同一方向判定。
wideCamp.addEventListener('change', turnCamp)

void players.restore().then(async () => {
  await home()
  if (players.slot.user) void syncPlayer()
})
