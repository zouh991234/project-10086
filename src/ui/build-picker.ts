import { TOWERS } from '../core/content'
import { enemyProfile, towerProfile } from '../core/matchups'
import type { Level, TowerKind } from '../core/types'
import { pickerLayout } from '../rendering/build-positions'
import type { Viewport } from '../rendering/viewport'
import { pic } from './icons'
import { damageName, scopeName, sigil } from './matchup-ui'

const specialties: Record<TowerKind, string> = {
  pod: '连射',
  nut: '爆破',
  bell: '减速',
  quill: '穿透',
  volt: '连锁',
  wax: '灼烧',
  fan: '加速',
  prism: '接力',
}

export function showPicker(menu: HTMLElement, view: Viewport, level: Level, site: number) {
  // 位置只在换台或转屏时求一次。按住期间开波、入账和提示切换都不挪动按钮。
  const occupied = document.querySelectorAll<HTMLElement>(
    '.hud .resource-bar, .hud .controls, .hud .wave-plaque, .hud .wave-actions, #wings, #hero-skill, #threat, #target-card, #tip, #medal-watch, #announcements.bad',
  )
  const controls = Array.from(occupied)
    .filter((node) => !node.hidden)
    .map((node) => node.getBoundingClientRect())
  const points = level.sites.map((spot) => view.project(spot))
  const boxes = pickerLayout(view, points, site, level.available.length, controls)
  const left = Math.min(...boxes.map((b) => b.left))
  const top = Math.min(...boxes.map((b) => b.top))
  menu.setAttribute('aria-label', `${site + 1} 号木台，选择炮塔`)
  menu.style.left = `${left}px`
  menu.style.top = `${top}px`
  menu.style.width = `${Math.max(...boxes.map((b) => b.left + b.width)) - left}px`
  menu.style.height = `${Math.max(...boxes.map((b) => b.top + b.height)) - top}px`
  menu.style.setProperty('--tile', `${boxes[0].width}px`)
  menu.style.setProperty('--tile-height', `${boxes[0].height}px`)
  menu.toggleAttribute('data-compact', level.affinities === true && boxes[0].width < 54)
  const anchor = points[site]
  // 只重排同一木台的按钮。转屏不能丢掉键盘焦点，把原本的确认误认成开波。
  if (!menu.childElementCount || menu.dataset.anchor !== String(site)) {
    menu.dataset.anchor = String(site)
    // 纯地面关先告诉玩家每座塔能做什么。出现飞行编队后，再让出一栏给对空能力。
    const air =
      level.affinities &&
      level.waves.some((wave) => wave.groups.some(({ kind }) => enemyProfile(kind).layer === 'air'))
    menu.innerHTML = level.available
      .map((kind) => {
        const { name, role, ranks } = TOWERS[kind]
        const cost = ranks[0].cost
        const profile = level.affinities === true ? towerProfile(kind) : undefined
        let traits = ''
        let label = role
        if (profile) {
          const support = profile.targets === 'none'
          const scope = support ? damageName(profile.damage) : scopeName(kind)
          const effect = support ? specialties[kind] : damageName(profile.damage)
          traits = `<span class="build-traits"><span>${air || support ? scope : specialties[kind]}</span> <span>${effect}</span></span>`
          label = `${scope}，${support ? '不攻击' : effect}，${role}`
        }
        return `<button type="button" class="build-card ${kind}" data-act="tower" data-kind="${kind}" data-cost="${cost}"
          ${profile ? `data-targets="${profile.targets}" data-damage="${profile.damage}"` : ''}
          aria-label="${name} ${cost} 金，${label}">
          <span class="seed-rim">${pic(kind, 'turret')}${profile ? sigil(profile.damage) : ''}</span>
          ${traits}<span class="tag">${pic('coin')}<span class="price">${cost}</span></span></button>`
      })
      .join('')
  }
  for (const [i, box] of boxes.entries()) {
    const card = menu.children[i] as HTMLButtonElement
    card.style.left = `${box.left - left}px`
    card.style.top = `${box.top - top}px`
    card.style.setProperty('--dx', `${(anchor.x - box.left - box.width / 2) * 0.32}px`)
    card.style.setProperty('--dy', `${(anchor.y - box.top - box.height / 2) * 0.32}px`)
  }
  menu.hidden = false
}
