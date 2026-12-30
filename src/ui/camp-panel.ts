import type { Sound } from '../audio/sound'
import { type CollectionAction, FRAMES, hasFrame } from '../camp/collection'
import { HEROES } from '../camp/heroes'
import { type HeroId, isHeroId } from '../core/hero'
import { writeCamp } from '../platform/camp-write'
import type { PlayerHub } from '../player/hub'
import type { CampBattle } from '../storage/checkpoint'
import { bulletin, chargeAmount, chargeConfirm, festival, type Pose } from './festival'
import { storySheet } from './hero-story'
import { portraitContents } from './identity'
import { type NobleTab, nobles } from './nobles'
import { heroes } from './squad'

// 确认页之外的预览、换页不占锁。一次操作只进入一个写入队列。
const writing = new Set([
  'leader-equip',
  'king-equip',
  'charge-confirm',
  'code-apply',
  'card-open',
  'card-claim',
  'frame-pick',
  'frame-confirm',
])
export class CampPanel {
  private pose: Pose = 'm14'
  private saving = false

  constructor(
    private readonly players: PlayerHub,
    private readonly panel: HTMLDialogElement,
    private readonly sound: Sound,
    private readonly show: (content: string, kind: string) => void,
    private readonly resume: () => CampBattle | undefined,
    private readonly paint: () => void,
  ) {}

  private storyFrom: 'heroes' | 'bulletin' = 'heroes'

  closeStory() {
    const hero = this.panel.querySelector<HTMLElement>('.hero-story')?.dataset.hero
    if (!isHeroId(hero)) return
    const { state } = this.players.slot.camp
    this.show(
      this.storyFrom === 'heroes' ? heroes(state, hero, this.resume()) : bulletin(state),
      this.storyFrom,
    )
    this.panel.querySelector<HTMLButtonElement>('.story-button')?.focus()
  }

  refreshHeroes() {
    // 换人操作还在排队时保留原按钮，轮到本页写入后会按最新小队重画。
    if (this.saving) return
    if (this.panel.querySelector('.poster')) return this.openFestival(this.players.slot.camp.warning)
    const chosen = this.panel.querySelector<HTMLElement>('.roster')?.dataset.hero
    if (isHeroId(chosen)) this.showHeroes(chosen, 'refresh')
  }

  private showHeroes(chosen: HeroId, source: 'heroes' | 'leader-pick' | 'refresh') {
    const { camp } = this.players.slot
    // 别页领首礼也会刷新英雄馆。只有自动刷新才延续本页刚刚换人的反馈。
    const equipped = source === 'refresh' && !!this.panel.querySelector('.squad-note[data-equipped]')
    this.show(heroes(camp.state, chosen, this.resume(), camp.warning, equipped), 'heroes')
    if (source !== 'heroes')
      this.panel
        .querySelector<HTMLButtonElement>('.pick-leader[aria-pressed=true]')
        ?.focus({ preventScroll: true })
  }

  handle(act: string, button: HTMLButtonElement) {
    if (!writing.has(act)) return this.dispatch(act, button)
    if (this.saving) return true
    const owner = this.players.slot
    this.saving = true
    this.panel.setAttribute('aria-busy', 'true')
    void writeCamp(() => {
      if (owner !== this.players.slot || !button.isConnected) return
      this.dispatch(act, button)
    })
      .catch(() => {
        if (owner !== this.players.slot || !button.isConnected) return
        const warning = '暂时无法保存小队记录，请稍后重试'
        const status = this.panel.querySelector<HTMLElement>('[role=status]')
        if (status) status.textContent = warning
        else this.show(heroes(owner.camp.state, owner.camp.state.hero, this.resume(), warning), 'heroes')
      })
      .finally(() => {
        this.saving = false
        this.panel.removeAttribute('aria-busy')
      })
    return true
  }

  private openFestival(message = '', claimed = false) {
    const guard = this.resume()?.hero.id
    this.show(
      festival(this.players.slot.camp.state, this.pose, !!guard && guard !== 'king', claimed, message),
      claimed ? 'coronation' : 'festival',
    )
  }

  private dispatch(act: string, button: HTMLButtonElement) {
    const slot = this.players.slot
    const camp = slot.camp
    const show = this.show
    const apply = (action: CollectionAction) => {
      const result = camp.apply(action)
      if (result.ok) this.paint()
      return result
    }
    const openNobles = (tab: NobleTab, message = '') => {
      show(nobles(camp.state, tab, portraitContents(slot), message || camp.warning), tab)
      if (tab === 'noble-code')
        this.panel.querySelector<HTMLInputElement>('#noble-code')?.focus({ preventScroll: true })
      if (tab === 'nobles') {
        const rank = this.panel.querySelector<HTMLElement>('.rank-list')
        const selected = rank?.querySelector<HTMLElement>('.here')
        if (rank && selected) rank.scrollTop = selected.offsetTop - rank.clientHeight / 3
      }
    }
    const data = button.dataset
    switch (act) {
      case 'leader-play':
        // 别页的换人通知可能还没送达。先让玩家看到当前出战者，再选择是否出发。
        camp.refresh()
        if (button.closest<HTMLElement>('.roster')?.dataset.hero === camp.state.hero) return false
        this.refreshHeroes()
        break
      case 'hero-story':
      case 'story-page': {
        if (!isHeroId(data.hero)) break
        const story = HEROES[data.hero].story
        const page = Number(data.page ?? 0)
        if (!story?.pages[page]) break
        if (act === 'hero-story') this.storyFrom = button.closest('.bulletin') ? 'bulletin' : 'heroes'
        this.show(storySheet(data.hero, story, page), 'hero-story')
        this.panel.querySelector<HTMLElement>('.story-prose')?.focus({ preventScroll: true })
        break
      }
      case 'heroes':
      case 'leader-pick': {
        camp.refresh()
        const chosen = isHeroId(data.hero) ? data.hero : camp.state.hero
        this.showHeroes(chosen, act)
        break
      }
      case 'leader-equip':
      case 'king-equip': {
        const hero = act === 'king-equip' ? 'king' : button.closest<HTMLElement>('.roster')?.dataset.hero
        if (!isHeroId(hero)) break
        const { state, ok, message } = apply({ type: 'hero', hero })
        show(heroes(state, hero, this.resume(), ok ? '' : message, ok), 'heroes')
        break
      }
      case 'bulletin': {
        // 阅读不依赖存储权限。标记未能持久化时不清红点，也不打断正文。
        show(bulletin(camp.state), 'bulletin')
        if (camp.state.noticeRead) break
        const paper = this.panel.querySelector<HTMLElement>('.letter')
        const unavailable = () => {
          const status = paper?.querySelector<HTMLElement>('[role=status]')
          if (status) status.textContent = '本次已读状态未保存'
        }
        this.panel.setAttribute('aria-busy', 'true')
        void writeCamp(() => {
          if (slot !== this.players.slot) return
          const result = apply({ type: 'readNotice' })
          if (!result.state.noticeRead) unavailable()
        })
          .catch(unavailable)
          .finally(() => {
            if (!this.saving) this.panel.removeAttribute('aria-busy')
          })
        break
      }
      case 'festival':
        camp.refresh()
        this.pose = 'm14'
        this.sound.cue('king-poster')
        this.openFestival(camp.warning)
        break
      case 'king-pose':
        if (this.pose !== data.pose && (data.pose === 'awm' || data.pose === 'm14')) {
          this.pose = data.pose
          this.openFestival(camp.warning)
          this.panel
            .querySelector<HTMLButtonElement>('.skill-switch [aria-pressed=true]')
            ?.focus({ preventScroll: true })
        }
        break
      case 'first-gift':
      case 'noble-pay': {
        const amount = act === 'first-gift' ? 6 : chargeAmount(data.amount)
        if (!amount) break
        camp.refresh()
        if (!camp.state.firstGift && act === 'noble-pay') {
          this.pose = 'm14'
          this.sound.cue('king-poster')
          this.openFestival()
        } else if (camp.state.firstGift && act === 'first-gift') {
          this.openFestival('已在另一页领过首礼')
        } else show(chargeConfirm(camp.state, amount, camp.warning), 'charge-confirm')
        break
      }
      case 'charge-cancel':
        if (camp.state.firstGift) openNobles('nobles')
        else this.openFestival()
        break
      case 'charge-confirm': {
        const amount = chargeAmount(data.amount)
        if (!amount) break
        const first = !camp.state.firstGift
        const result = apply({ type: 'charge', amount, revision: Number(data.revision) })
        if (result.ok && first) {
          this.sound.cue('king-crown')
          this.openFestival(result.dew ? `星露 +${result.dew} · 首礼已领` : '首礼已领', true)
        } else if (first) this.openFestival(result.message)
        else openNobles('nobles', result.message)
        break
      }
      case 'nobles':
      case 'noble-card':
      case 'noble-code':
      case 'noble-frames':
        camp.refresh()
        openNobles(act)
        break
      case 'code-apply': {
        const code = this.panel.querySelector<HTMLInputElement>('#noble-code')?.value ?? ''
        const result = apply({ type: 'redeem', code })
        openNobles(result.ok ? 'nobles' : 'noble-code', result.message)
        break
      }
      case 'card-open':
      case 'card-claim':
        openNobles('noble-card', apply({ type: act === 'card-open' ? 'openCard' : 'claimCard' }).message)
        break
      case 'frame-pick':
      case 'frame-confirm': {
        const f = FRAMES.find((item) => item.id === data.frame)
        if (!f) break
        if (act === 'frame-pick' && !hasFrame(camp.state, f.id)) {
          show(nobles(camp.state, 'noble-frames', portraitContents(slot), '', f.id), 'frame-confirm')
          break
        }
        const result = apply({ type: act === 'frame-confirm' ? 'buy' : 'frame', frame: f.id })
        if (result.ok) this.sound.cue('wear')
        openNobles('noble-frames', result.message)
        break
      }
      default:
        return false
    }
    return true
  }
}
