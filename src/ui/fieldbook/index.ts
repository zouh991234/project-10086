import './fieldbook.css'
import { LEVELS } from '../../core/content'
import { battlefield } from './battlefield'
import { grades, type Page, readEntry, type Section, sectionFor } from './book'
import { detail } from './details'
import { hiveTimings, type HiveTrial } from './hive'
import { guide } from './pages'
import { habitats } from './stages'

interface Bookmark {
  page: Page
  top: number
  button: number
  trial?: HiveTrial
}

/** 分类是同一层目录。只有翻入词条才留书签，换波或换塔级不增加返回层数。 */
export class FieldBook {
  private page: Page = 'how'
  private trial?: HiveTrial
  private trail: Bookmark[] = []
  private positions = new Map<Section, number>()
  private filters = new Map<Section, string>()

  constructor(
    private panel: HTMLElement,
    private show: (content: string, kind: string) => void,
  ) {}

  open(tab = 'how'): void {
    this.trail = []
    this.filters.clear()
    this.render(sectionFor(tab))
    this.positions.clear()
  }

  handle(act: string, button: HTMLButtonElement): boolean {
    if (!act.startsWith('fb-') || !this.panel.contains(button)) return false
    const { tab, choice } = button.dataset
    switch (act) {
      case 'fb-tab': {
        const next = sectionFor(tab ?? 'how')
        if (this.page === next) break
        this.trail = []
        this.render(next, this.positions.get(next))
        break
      }
      case 'fb-entry': {
        const entry = readEntry(button.dataset)
        if (entry) {
          this.trail.push(this.mark(button))
          this.render(entry)
        }
        break
      }
      case 'fb-filter': {
        if (typeof this.page !== 'string' || !choice) return false
        this.filters.set(this.page, choice)
        this.render(this.page, 0, this.mark(button).button)
        break
      }
      case 'fb-back':
        this.back()
        break
      case 'fb-hive':
      case 'fb-timing': {
        const page = this.page
        if (typeof page === 'string' || page.section !== 'stages' || page.id !== 'hive') return false
        const mark = this.mark(button)
        if (act === 'fb-hive') {
          // 收起时回到原波次和翻阅位置。试选本身不增加返回层数。
          this.render(page, this.trial?.top ?? 0, mark.button, this.trial ? undefined : { top: mark.top })
        } else {
          const pick = hiveTimings.find((item) => item.second === Number(choice))
          if (this.trial && pick) this.render(page, 0, mark.button, { ...this.trial, pick })
        }
        break
      }
      case 'fb-wave':
      case 'fb-grade': {
        const page = this.page
        if (typeof page === 'string') break
        const { top, button: index } = this.mark(button)
        if (act === 'fb-wave' && page.section === 'stages') {
          const wave = Number(choice)
          const level = LEVELS.find((l) => l.id === page.id)
          if (level?.waves[wave - 1]) {
            if (this.trial) {
              // 查别的波次要还原来路图，收起题目后按钮序号会变化。
              this.render({ ...page, wave })
              this.panel
                .querySelector<HTMLButtonElement>('[data-act="fb-wave"][aria-pressed="true"]')
                ?.focus()
            } else this.render({ ...page, wave }, top, index)
          }
        } else if (act === 'fb-grade' && page.section === 'hits') {
          const grade = grades.find((n) => n === Number(choice))
          if (grade) this.render({ ...page, grade }, top, index)
        }
        break
      }
      default:
        return false
    }
    return true
  }

  back(): boolean {
    const mark = this.trail.pop()
    if (!mark) return false
    this.render(mark.page, mark.top, mark.button, mark.trial)
    return true
  }

  private mark(button: HTMLButtonElement): Bookmark {
    const paper = this.panel.querySelector<HTMLElement>('.fieldbook .paper')
    const controls = paper?.querySelectorAll('button') ?? []
    return {
      page: this.page,
      top: paper?.scrollTop ?? 0,
      button: [...controls].indexOf(button),
      trial: this.trial,
    }
  }

  private render(next: Page, top = 0, index?: number, trial?: HiveTrial) {
    if (typeof this.page === 'string') {
      const current = this.panel.querySelector('.fieldbook .paper')
      if (current) this.positions.set(this.page, current.scrollTop)
    }
    this.page = next
    this.trial = trial
    const root = typeof next === 'string'
    this.show(
      root
        ? guide(next, this.filters.get(next))
        : trial && next.section === 'stages'
          ? battlefield(next, trial)
          : detail(next),
      'guide',
    )
    const paper = this.panel.querySelector<HTMLElement>('.fieldbook .paper')
    if (!paper) return
    paper.scrollTop = top
    for (const group of this.panel.querySelectorAll<HTMLElement>('.fieldbook :is(.fb-tabs, .fb-choices)')) {
      group.addEventListener('keydown', followKeys)
    }
    const place = paper.querySelector<HTMLSelectElement>('.fb-habitat')
    if (place && !root && next.section === 'hits') {
      place.addEventListener('change', () => {
        const stage = place.value || undefined
        if (stage && !habitats(next.id).some((level) => level.id === stage)) return
        this.render({ ...next, stage }, paper.scrollTop)
        this.panel.querySelector<HTMLSelectElement>('.fb-habitat')?.focus()
      })
    }
    const saved = index === undefined ? null : paper.querySelectorAll('button')[index]
    if (saved) {
      saved.focus({ preventScroll: true })
      // 转屏会改变行数。原坐标已看不到入口时，只将该入口移回可视范围。
      const bounds = paper.getBoundingClientRect()
      const rect = saved.getBoundingClientRect()
      if (rect.top < bounds.top || rect.bottom > bounds.bottom) saved.scrollIntoView({ block: 'nearest' })
    } else if (root) {
      this.panel
        .querySelector<HTMLButtonElement>('.fb-tabs [aria-pressed=true]')
        ?.focus({ preventScroll: true })
    } else {
      paper.focus({ preventScroll: true })
    }
  }
}

function followKeys(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
  const button = event.target
  const group = event.currentTarget
  if (!(button instanceof HTMLButtonElement) || !(group instanceof HTMLElement)) return
  const items = [...group.querySelectorAll('button')]
  const pos = items.indexOf(button)
  let next: number
  switch (event.key) {
    case 'ArrowLeft':
      next = (pos + items.length - 1) % items.length
      break
    case 'ArrowRight':
      next = (pos + 1) % items.length
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = items.length - 1
      break
    default:
      return
  }
  event.preventDefault()
  items[next].click()
}
