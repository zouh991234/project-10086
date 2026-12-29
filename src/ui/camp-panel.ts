import type { Sound } from '../audio/sound'
import { type CollectionAction, FRAMES, hasFrame } from '../camp/collection'
import { HERO_NAMES } from '../camp/heroes'
import { isHeroId } from '../core/hero'
import type { PlayerHub } from '../player/hub'
import { bulletin, chargeAmount, chargeConfirm, festival, type Pose } from './festival'
import { type NobleTab, nobles } from './nobles'
import { heroes } from './squad'

// 所有确认都绑定渲染时的档案与版本。仅应用成功后才展示入队演出和收入。
export class CampPanel {
  private pose: Pose = 'm14'
  private owner?: PlayerHub['slot']

  constructor(
    private readonly players: PlayerHub,
    private readonly panel: HTMLDialogElement,
    private readonly sound: Sound,
    private readonly show: (content: string, kind: string) => void,
    private readonly paint: () => void,
  ) {}

  handle(act: string, button: HTMLButtonElement) {
    const slot = this.players.slot
    if (!this.panel.open) this.owner = slot
    else if (this.owner !== slot) return false
    const camp = slot.camp
    const show = this.show
    const apply = (action: CollectionAction) => {
      const result = camp.apply(action)
      if (result.ok) this.paint()
      return result
    }
    const openNobles = (tab: NobleTab, message = '') => {
      show(nobles(camp.state, tab, message || camp.warning), tab)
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
      case 'heroes':
      case 'leader-pick': {
        camp.refresh()
        const chosen = isHeroId(data.hero) ? data.hero : camp.state.hero
        show(heroes(camp.state, chosen, camp.warning), 'heroes')
        if (act === 'leader-pick')
          this.panel
            .querySelector<HTMLButtonElement>('.pick-leader[aria-pressed=true]')
            ?.focus({ preventScroll: true })
        break
      }
      case 'leader-equip':
      case 'king-equip': {
        const hero = act === 'king-equip' ? 'king' : button.closest<HTMLElement>('.roster')?.dataset.hero
        if (!isHeroId(hero)) break
        const result = apply({ type: 'hero', hero })
        show(
          heroes(
            result.state,
            hero,
            result.ok ? `${HERO_NAMES[hero]}将守在终点 · 已出过招的旧局保留原英雄` : result.message,
          ),
          'heroes',
        )
        break
      }
      case 'bulletin': {
        if (!camp.state.noticeRead) apply({ type: 'readNotice' })
        show(bulletin(camp.state), 'bulletin')
        break
      }
      case 'festival':
        camp.refresh()
        this.pose = 'm14'
        this.sound.cue('king-poster')
        show(festival(camp.state, this.pose, false, camp.warning), 'festival')
        break
      case 'king-pose':
        if (this.pose !== data.pose && (data.pose === 'awm' || data.pose === 'm14')) {
          this.pose = data.pose
          show(festival(camp.state, this.pose, false, camp.warning), 'festival')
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
          show(festival(camp.state, this.pose), 'festival')
        } else if (camp.state.firstGift && act === 'first-gift') {
          show(festival(camp.state, this.pose, false, '已在另一页领过首礼'), 'festival')
        } else show(chargeConfirm(camp.state, amount, camp.warning), 'charge-confirm')
        break
      }
      case 'charge-cancel':
        if (camp.state.firstGift) openNobles('nobles')
        else show(festival(camp.state, this.pose), 'festival')
        break
      case 'charge-confirm': {
        const amount = chargeAmount(data.amount)
        if (!amount) break
        const first = !camp.state.firstGift
        const result = apply({ type: 'charge', amount, revision: Number(data.revision) })
        if (result.ok && first) {
          this.sound.cue('king-crown')
          show(
            festival(
              result.state,
              this.pose,
              true,
              result.dew ? `星露 +${result.dew} · 首礼已领` : '首礼已领',
            ),
            'coronation',
          )
        } else if (first) show(festival(result.state, this.pose, false, result.message), 'festival')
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
          show(nobles(camp.state, 'noble-frames', '', f.id), 'frame-confirm')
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
