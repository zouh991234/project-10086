import { HERO_NAMES } from '../../camp/heroes'
import { ENEMIES, LEVELS, TOWERS } from '../../core/content'
import { HERO_IDS, type HeroId } from '../../core/hero'
import { enemyProfile, towerProfile } from '../../core/matchups'
import {
  ENEMY_IDS,
  type EnemyKind,
  type Grade,
  type Level,
  TOWER_IDS,
  type TowerKind,
} from '../../core/types'
import { artUrl } from '../../platform/images'
import { icon, pic } from '../icons'
import { damageName, resistanceText, scopeName, sigil } from '../matchup-ui'
import { stageInfo } from '../route'
import { binding } from './illustrations'
import { habitats } from './stages'
import { type Topic, topics } from './topics'

const sections = [
  ['how', '玩法', 'spark'],
  ['towers', '防御塔', 'pod'],
  ['enemies', '小兽', 'puff'],
  ['stages', '关卡', 'map'],
  ['heroes', '英雄', 'guo'],
] as const
export type Section = (typeof sections)[number][0]
export type Entry =
  | { section: 'how'; id: Topic }
  | { section: 'towers'; id: TowerKind }
  | { section: 'enemies'; id: EnemyKind; stage?: string }
  | { section: 'stages'; id: string; wave: number }
  | { section: 'heroes'; id: HeroId }
  | { section: 'hits'; id: EnemyKind; grade: Grade; stage?: string }
export type Page = Section | Entry

export const topicIds = Object.keys(topics) as Topic[]
export const grades = [1, 2, 3] as const

export function sectionFor(tab: string): Section {
  if (tab === 'monsters') return 'enemies'
  return sections.find(([key]) => key === tab)?.[0] ?? 'how'
}

/** DOM 只携带索引，插画、词条、波号一律从本包已有内容中选取。 */
export function readEntry(data: DOMStringMap): Entry | undefined {
  const { section, id } = data
  switch (section) {
    case 'how': {
      const topic = topicIds.find((item) => item === id)
      if (topic) return { section, id: topic }
      break
    }
    case 'towers': {
      const tower = TOWER_IDS.find((item) => item === id)
      if (tower) return { section, id: tower }
      break
    }
    case 'hits':
    case 'enemies': {
      const enemy = ENEMY_IDS.find((item) => item === id)
      if (!enemy) return
      const stage = data.stage
      if (stage !== undefined && !habitats(enemy).some((level) => level.id === stage)) return
      return section === 'hits' ? { section, id: enemy, grade: 1, stage } : { section, id: enemy, stage }
    }
    case 'heroes': {
      const hero = HERO_IDS.find((item) => item === id)
      if (hero) return { section, id: hero }
      break
    }
    case 'stages': {
      const level = LEVELS.find((l) => l.id === id)
      const wave = Number(data.wave ?? 1)
      if (level?.waves[wave - 1]) return { section, id: level.id, wave }
    }
  }
}

export function to<S extends Entry['section']>(
  section: S,
  id: Extract<Entry, { section: S }>['id'],
  wave?: number,
) {
  return `data-act="fb-entry" data-section="${section}" data-id="${id}"${wave ? ` data-wave="${wave}"` : ''}`
}

export function thumb(level: Level) {
  return `<img class="fb-thumb" src="${artUrl(`thumbs/${level.map}`)}" loading="lazy" width="320" height="180" alt="" draggable="false">`
}

export function targetLink(section: 'enemies' | 'hits', kind: EnemyKind, level?: Level) {
  return to(section, kind) + (level ? ` data-stage="${level.id}"` : '')
}

export function towerMarks(kind: TowerKind) {
  const { damage, targets } = towerProfile(kind)
  if (damage === 'support') return `<span class="fb-mark">${sigil(damage)}辅助 · 邻塔加速</span>`
  return `<span class="fb-mark">${sigil(damage)}${damageName(damage)}</span> <span class="fb-mark">${sigil(targets === 'both' ? 'both' : 'ground')}${scopeName(kind)}</span>`
}

export function enemyMarks(kind: EnemyKind) {
  const { layer } = enemyProfile(kind)
  const resist = resistanceText(kind)
  return `<span class="fb-mark">${sigil(layer)}${layer === 'air' ? '飞行' : '地面'}</span>${resist ? ` <span class="fb-resist">${resist}</span>` : ''}`
}

export function order(level: Level) {
  return stageInfo(level.id).order
}

export function trait(id: EnemyKind) {
  switch (id) {
    case 'turtle':
      return '成群慢行'
    case 'snail':
      return `护甲挡 ${ENEMIES.snail.armor} 点`
    case 'crab':
      return `护盾 ${ENEMIES.crab.shield} 点`
    case 'bud':
      return '分裂或召援'
    case 'moth':
      return '半血召援'
    default:
      return ENEMIES[id].trait
  }
}

type Link = ['heroes', HeroId] | ['enemies', EnemyKind] | ['towers', TowerKind] | ['how', Topic]

export function link(...[section, id]: Link) {
  if (section === 'how') {
    const { title, art } = topics[id]
    return `<button type="button" class="fb-shortcut" ${to(section, id)}>${pic(art)}${title}${icon('arrow')}</button>`
  }
  const name =
    section === 'heroes' ? HERO_NAMES[id] : section === 'towers' ? TOWERS[id].name : ENEMIES[id].name
  return `<button type="button" class="fb-link" ${to(section, id)}>${pic(id, '', section === 'heroes')}${name}</button>`
}

export function heading(title: string) {
  return `<h3 class="fb-heading">${title}</h3>`
}

export function paragraph(title: string, copy: string) {
  return `<section class="fb-text"><h4>${title}</h4><p>${copy}</p></section>`
}

export function face(illustration: string, title: string, intro: string, extra = '') {
  return `<div class="fb-face">${illustration}<div class="fb-caption"><h3 id="fb-subject">${title}</h3><p>${intro}</p></div>${extra}</div>`
}

export function spread(tab: Section, cover: string, body: string, entry?: Entry) {
  const tabs = sections
    .map(
      ([key, name, art]) =>
        `<button type="button" data-act="fb-tab" data-tab="${key}" aria-pressed="${key === tab}">${pic(art, '', art === 'guo')}${name}</button>`,
    )
    .join('')
  const back = entry
    ? `<button type="button" class="fb-return" data-act="fb-back">${icon('back')}返回</button>`
    : `<button type="button" class="fb-return close" data-act="close">${icon('home')}回营地</button>`
  const label = entry?.section === 'hits' ? '首击对照' : sections.find(([key]) => key === tab)?.[1]
  return `<section class="fieldbook guide" data-view="${entry?.section ?? tab}"${entry ? ` data-entry="${entry.id}"` : ''}>
    ${binding}
    <div class="fb-volume">
      <header class="fb-top">
        <h2 id="panel-title">${pic('book')}森林图鉴</h2>
        <nav class="fb-tabs" aria-label="图鉴分类">${tabs}</nav>
        ${back}
      </header>
      <div class="fb-binding">
        <div class="paper" role="region" aria-label="${label}${entry ? '详情' : '目录'}" aria-describedby="fb-subject" tabindex="0">
          ${cover}<div class="fb-notes">${body}</div>
        </div>
      </div>
    </div>
  </section>`
}
