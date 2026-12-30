import type { Sound } from '../audio/sound'
import { type CollectionAction, FRAMES, hasFrame } from '../camp/collection'
import { HEROES } from '../camp/heroes'
import { type HeroId, isHeroId } from '../core/hero'
import { writeCamp } from '../platform/camp-write'
import type { PlayerHub } from '../player/hub'
import type { CampBattle } from '../storage/checkpoint'
import { chargeAmount, chargeConfirm, festival, type Pose } from './festival'
import { storySheet } from './hero-story'
import { portraitContents } from './identity'
import { Letters } from './letters'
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
    private readonly account: () => void,
  ) {
    this.letters = new Letters(
      panel,
      show,
      (id) => this.players.slot.hasRead(id),
      (id) => this.readLetter(id),
      () => this.players.slot.camp.state,
    )
  }

  readonly letters: Letters
  private parents: Array<{ page: string; restore: () => void }> = []

  resetNavigation() {
    this.parents.length = 0
  }

  back(kind: string) {
    if (kind === 'letters' && this.letters.back()) return true
    if (kind === 'frame-confirm') {
      const cancel = this.panel.querySelector<HTMLButtonElement>('.buy [data-act=noble-frames]')
      if (cancel) return this.dispatch('noble-frames', cancel)
    }
    const parent = this.parents.pop()
    if (!parent) return false
    parent.restore()
    return true
  }

  /** 只记页面内的位置。装备、关卡和奖励在返回时从当前玩家重新取。 */
  rememberHero(action: string) {
    const hero = this.panel.querySelector<HTMLElement>('.roster')?.dataset.hero
    if (!isHeroId(hero)) return
    const top = this.panel.querySelector('.dossier')?.scrollTop ?? 0
    this.parents.push({
      page: 'heroes',
      restore: () => {
        this.showHeroes(hero, 'heroes')
        const page = this.panel.querySelector('.dossier')
        if (page) page.scrollTop = top
        const control = this.panel.querySelector<HTMLElement>(`[data-act="${action}"]`)
          ?? this.panel.querySelector<HTMLElement>('.pick-leader[aria-pressed=true]')
        control?.focus({ preventScroll: true })
      },
    })
  }

  private async readLetter(id: string) {
    const owner = this.players.slot
    let read = false
    await writeCamp(() => {
      if (owner === this.players.slot) read = owner.readLetter(id)
    })
    if (owner !== this.players.slot) return false
    if (read) this.paint()
    return read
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
    const refresh = source === 'refresh'
    const top = refresh ? this.panel.querySelector('.dossier')?.scrollTop : undefined
    const active = refresh ? this.panel.ownerDocument.activeElement : null
    let focus: string | undefined
    if (active && this.panel.contains(active)) {
      // 别页招募或换人后，底部主按钮的动作会变。头像则要按原先聚焦的英雄查找。
      if (active.matches('.dossier')) focus = '.dossier'
      else if (active.matches('.squad-primary')) focus = '.squad-primary'
      else if (active instanceof HTMLButtonElement) {
        const { act, hero } = active.dataset
        focus = act === 'leader-pick' ? `.pick-leader[data-hero="${hero}"]` : `[data-act="${act}"]`
      }
    }
    // 别页领首礼也会刷新英雄馆。只有自动刷新才延续本页刚刚换人的反馈。
    const equipped = refresh && !!this.panel.querySelector('.squad-note[data-equipped]')
    this.show(heroes(camp.state, chosen, this.resume(), camp.warning, equipped), 'heroes')
    if (source === 'heroes') return
    if (top) this.panel.querySelector('.dossier')?.scrollTo(0, top)
    const restored = focus ? this.panel.querySelector<HTMLElement>(focus) : null
    const control = restored ?? this.panel.querySelector<HTMLElement>('.pick-leader[aria-pressed=true]')
    control?.focus({ preventScroll: true })
  }

  handle(act: string, button: HTMLButtonElement) {
    if (this.letters.handle(act, button)) return true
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
        if (act === 'hero-story') {
          if (button.closest('.letters'))
            this.parents.push({ page: 'letters', restore: () => this.letters.restore() })
          else this.rememberHero('hero-story')
        }
        this.show(storySheet(data.hero, story, page), 'hero-story')
        this.panel.querySelector<HTMLElement>('.story-prose')?.focus({ preventScroll: true })
        break
      }
      case 'heroes':
      case 'leader-pick': {
        camp.refresh()
        const chosen = isHeroId(data.hero) ? data.hero : camp.state.hero
        if (act === 'heroes' && button.closest('.royal')) this.resetNavigation()
        this.showHeroes(chosen, act)
        break
      }
      case 'leader-equip':
      case 'king-equip': {
        const hero = act === 'king-equip' ? 'king' : button.closest<HTMLElement>('.roster')?.dataset.hero
        if (!isHeroId(hero)) break
        if (act === 'king-equip') this.resetNavigation()
        const { state, ok, message } = apply({ type: 'hero', hero })
        show(heroes(state, hero, this.resume(), ok ? '' : message, ok), 'heroes')
        this.panel
          .querySelector<HTMLElement>(ok ? '.roster .squad-primary' : '.roster .pick-leader[aria-pressed=true]')
          ?.focus({ preventScroll: true })
        break
      }
      case 'bulletin': {
        const fromPoster = button.classList.contains('event-letter')
        if (fromPoster && this.parents.at(-1)?.page === 'letters') {
          this.parents.pop()?.restore()
          break
        }
        if (fromPoster) {
          this.parents.push({
            page: 'festival',
            restore: () => {
              this.openFestival()
              this.panel.querySelector<HTMLElement>('.event-letter')?.focus()
            },
          })
        }
        this.letters.open(fromPoster ? 'star-crown' : undefined)
        break
      }
      case 'festival':
        if (button.closest('.letters')) {
          if (this.parents.at(-1)?.page === 'festival') {
            this.parents.pop()?.restore()
            break
          }
          this.parents.push({ page: 'letters', restore: () => this.letters.restore() })
        } else this.rememberHero(act)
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
        if (act === 'noble-pay') {
          const top = this.panel.querySelector('.rank-list')?.scrollTop ?? 0
          this.parents.push({
            page: 'nobles',
            restore: () => {
              openNobles('nobles')
              const ranks = this.panel.querySelector('.rank-list')
              if (ranks) ranks.scrollTop = top
              this.panel.querySelector<HTMLElement>(`[data-act=noble-pay][data-amount="${amount}"]`)?.focus({ preventScroll: true })
            },
          })
          if (!camp.state.firstGift) {
            this.pose = 'm14'
            this.sound.cue('king-poster')
            this.openFestival()
            break
          }
        } else if (camp.state.firstGift) {
          this.openFestival('已在另一页领过首礼')
          break
        } else {
          this.parents.push({
            page: 'festival',
            restore: () => {
              this.openFestival()
              this.panel.querySelector<HTMLElement>('.royal-reward .royal-action')?.focus()
            },
          })
        }
        show(chargeConfirm(camp.state, amount, camp.warning), 'charge-confirm')
        break
      }
      case 'charge-cancel':
        this.back('charge-confirm')
        break
      case 'charge-confirm': {
        const amount = chargeAmount(data.amount)
        if (!amount) break
        // 确认后将用包含最新余额的页面取代弹窗来源。
        const fromPoster = this.parents.pop()?.page === 'festival'
        const first = !camp.state.firstGift
        const result = apply({ type: 'charge', amount, revision: Number(data.revision) })
        if (result.ok && first) {
          this.sound.cue('king-crown')
          this.openFestival(result.dew ? `星露 +${result.dew} · 首礼已领` : '首礼已领', true)
        } else if (fromPoster) this.openFestival(result.message)
        else openNobles('nobles', result.message)
        break
      }
      case 'nobles':
      case 'noble-card':
      case 'noble-code':
      case 'noble-frames': {
        if (button.closest('.account-sheet')) {
          this.parents.push({
            page: 'account',
            restore: () => {
              this.account()
              this.panel.querySelector<HTMLElement>(`[data-act="${act}"]`)?.focus()
            },
          })
        } else if (button.closest('.roster')) this.rememberHero(act)
        camp.refresh()
        const frame = button.closest<HTMLElement>('.buy')?.dataset.frame
        openNobles(act)
        if (button.matches('.frame-goal')) {
          const card = this.panel.querySelector<HTMLButtonElement>(`.frame-card[data-frame="${data.frame}"]`)
          card?.scrollIntoView({ block: 'nearest' })
          const focus = card?.disabled ? this.panel.querySelector<HTMLElement>('.noble-content') : card
          focus?.focus({ preventScroll: true })
        }
        if (frame) this.panel.querySelector<HTMLElement>(`.frame-card[data-frame="${frame}"]`)?.focus()
        break
      }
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
