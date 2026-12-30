import './letters.css'
import { LETTERS, type Letter } from '../../camp/bulletins'
import type { Collection } from '../../camp/collection'
import { gameTransport } from '../../player/client'
import { inbox, message, offerLabel, SAVE_WARNING, unreadCount } from './pages'

type Reading = {
  letter: Letter
  top: number
  action?: string
  failed: boolean
}

export class Letters {
  private reading?: Reading
  private listTop = 0
  private fromPoster = false

  constructor(
    private readonly panel: HTMLElement,
    private readonly show: (content: string, kind: string) => void,
    private readonly isRead: (id: string) => boolean,
    private readonly mark: (id: string) => Promise<boolean>,
    private readonly camp: () => Collection,
  ) {}

  open(id?: string): void {
    this.listTop = 0
    this.fromPoster = id === 'star-crown' && !!this.panel.querySelector('.poster')
    const letter = LETTERS.find((entry) => entry.id === id)
    if (letter) this.openLetter(letter)
    else this.list()
  }

  handle(act: string, button: HTMLButtonElement): boolean {
    if (act === 'letter-back') return this.back()
    if (act !== 'letter-open') return false
    const letter = LETTERS.find((entry) => entry.id === button.dataset.letter)
    if (letter) {
      this.listTop = button.closest('.mail-list')?.scrollTop ?? 0
      this.openLetter(letter)
    }
    return true
  }

  back(): boolean {
    if (!this.reading) return false
    this.list(this.reading.letter.id)
    return true
  }

  restore(): void {
    if (this.reading) this.detail(this.reading)
    else this.list()
  }

  // 别页读信、领首礼或本页写入完成时，只更新仍在眼前的文字，不能重新进信。
  refresh(): void {
    const root = this.panel.querySelector<HTMLElement>(':scope > .letters')
    if (!root) return
    if (this.reading) {
      if (this.reading.failed && this.isRead(this.reading.letter.id)) {
        this.reading.failed = false
        const status = root.querySelector('.read-only-letter')
        if (status) status.textContent = ''
      }
      const offer = root.querySelector('.mail-actions [data-act=festival] span')
      if (offer) offer.textContent = offerLabel(this.camp().firstGift)
      return
    }
    let unread = 0
    for (const row of root.querySelectorAll<HTMLButtonElement>('.mail-list button[data-letter]')) {
      const read = this.isRead(row.dataset.letter as string)
      if (!read) unread++
      if (row.dataset.read === String(read)) continue
      row.dataset.read = String(read)
      const state = row.querySelector('.mail-state')
      if (state) state.textContent = read ? '已读' : '未读'
    }
    const count = root.querySelector('.mail-count')
    const text = unreadCount(unread)
    if (count && count.textContent !== text) count.textContent = text
  }

  private list(selected?: string) {
    this.reading = undefined
    this.show(inbox(this.isRead, this.fromPoster), 'letters')
    const list = this.panel.querySelector<HTMLElement>('.mail-list')
    if (!list) return
    const rows = Array.from(list.querySelectorAll('button'))
    list.scrollTop = this.listTop
    const target = rows.find((row) => row.dataset.letter === selected) ?? rows[0]
    target.focus({ preventScroll: true })
    if (selected) {
      const box = list.getBoundingClientRect()
      const row = target.getBoundingClientRect()
      if (row.bottom <= box.top || row.top >= box.bottom) target.scrollIntoView({ block: 'nearest' })
    }
    list.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
      if (!(event.target instanceof HTMLButtonElement)) return
      const index = rows.indexOf(event.target)
      const next = {
        ArrowUp: Math.max(0, index - 1),
        ArrowDown: Math.min(rows.length - 1, index + 1),
        Home: 0,
        End: rows.length - 1,
      }[event.key]
      if (next === undefined) return
      event.preventDefault()
      rows[next].focus()
    })
  }

  private openLetter(letter: Letter) {
    const reading = { letter, top: 0, failed: false }
    this.reading = reading
    this.detail(reading)
    if (!this.isRead(letter.id)) void this.remember(reading)
  }

  private detail(reading: Reading) {
    const channel = import.meta.env.MODE === 'guest' ? 'guest' : gameTransport() ? 'account' : 'device'
    if (reading.failed && this.isRead(reading.letter.id)) reading.failed = false
    this.show(message(reading.letter, channel, this.camp().firstGift, reading.failed), 'letters')
    const body = this.panel.querySelector<HTMLElement>('.letters .letter-text')
    if (!body) return
    body.scrollTop = reading.top
    const actions = this.panel.querySelectorAll<HTMLButtonElement>('.mail-actions button')
    let focus: HTMLElement = body
    for (const button of actions) {
      if (reading.action === button.dataset.act) focus = button
      // 先记下离开的位置，传记和海报的打开、关闭仍由营地处理。
      button.addEventListener('click', () => {
        reading.top = body.scrollTop
        reading.action = button.dataset.act
      })
    }
    focus.focus({ preventScroll: true })
  }

  private async remember(reading: Reading) {
    const { id } = reading.letter
    try {
      reading.failed = !(await this.mark(id))
    } catch {
      reading.failed = true
    }
    if (this.reading === reading && reading.failed && !this.isRead(id)) {
      const status = this.panel.querySelector('.letters .read-only-letter')
      if (status) status.textContent = SAVE_WARNING
    }
    // 已退回列表时以此刻的小队为准。新打开的正文不接收上一封信的结果。
    if (!this.reading) this.refresh()
  }
}
