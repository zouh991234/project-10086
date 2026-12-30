import { tracksLevel } from '../achievements'
import { badge, escapeHtml, type MedalView, tiers } from '../collection/gallery'
import { LEVELS } from '../core/content'
import type { Profile } from '../storage/profile'
import { icon, pic, stars } from './icons'
import { frame, nextLevel, unlocked } from './menu'
import { stageInfo } from './route'

/** 章负责叙事、选关路线和首领位置。关卡的 theme 只决定景观与配乐。 */
export function stageSelect(profile: Profile) {
  const active = nextLevel(profile)
  const { chapter, title: chapterTitle } = stageInfo(LEVELS[active].id)
  const sum = chapter.stages.reduce((n, s) => n + (profile.stars[s.id] ?? 0), 0)
  const finished = chapter.stages.filter((s) => profile.stars[s.id]).length
  const count = chapter.stages.length
  const nodes = chapter.stages
    .map((s, n) => {
      const index = LEVELS.findIndex((l) => l.id === s.id)
      const level = LEVELS[index]
      const unlockedHere = unlocked(index, profile)
      const score = profile.stars[s.id] ?? 0
      const title = s.rank === 'boss' ? '章末首领' : s.rank === 'elite' ? '精英战' : ''
      const state = score ? `${score} 星` : unlockedHere ? '可挑战' : '未解锁'
      const current = active === index
      const style = `--x:${s.wide[0]}%;--y:${s.wide[1]}%;--vx:${s.tall[0]}%;--vy:${s.tall[1]}%`
      const spirit = s.rank === 'boss' ? 'moth' : s.rank === 'elite' ? 'crown' : undefined
      return `<button class="level waypoint ${current ? 'current' : ''}" data-act="stage" data-index="${index}" data-rank="${s.rank}" aria-label="第 ${n + 1} 关 ${level.name}${title ? ` ${title}` : ''} ${state}" ${current ? 'aria-current="step"' : ''} ${unlockedHere ? '' : 'disabled'} style="${style}">
      <span class="station">
        ${spirit ? pic(spirit, 'guardian') : ''}
        <b>${n + 1}</b>
        ${unlockedHere ? '' : `<i class="way-lock">${icon('lock')}</i>`}
        ${score ? stars(score) : ''}
        ${current && !score ? `<i class="choose-mark">${pic('pennant')}</i>` : ''}
      </span>
      <strong><em>${title}</em>${level.name}</strong>
    </button>`
    })
    .join('')
  return `<section class="chapter-map" data-chapter="${chapter.id}">
    <picture class="journey-paint"><source media="(max-aspect-ratio: 10/11)" srcset="./art/${chapter.portrait}.webp"/>
      <img src="./art/${chapter.map}.webp" draggable="false" alt="穿过草甸、风车、瀑布与月莲池，抵达星灯古树" /></picture>
    <div class="journey-stars">${pic('star')}<b>${sum}</b><span>/ ${count * 3}</span></div>
    <h2 id="panel-title"><small>${chapterTitle}</small>${chapter.name}</h2>
    <button class="close medallion" data-act="close" aria-label="关闭">${icon('close')}</button>
    <nav class="journey-stages" aria-label="${chapterTitle}共 ${count} 关，已通过 ${finished} 关">${nodes}</nav>
    <div class="journey-corner">
      ${finished ? `<button class="wood trials-link" data-act="chapter-trials">${pic('medalMaple', '', true)}关卡挑战</button>` : ''}
      <div class="trail-note">${pic('medalMoth', '', true)}<div><small>${finished === count ? '全章通关' : '章末首领'}</small><b>月冠蛾王</b></div></div>
    </div>
  </section>`
}

/** 按地图顺序列出已通关关卡的专属奖章。通用目标仍在收藏室选关。 */
export function chapterTrials(profile: Profile, items: readonly MedalView[]): string {
  const pages = LEVELS.flatMap((level, index) => {
    if (!profile.stars[level.id]) return []
    return items
      .filter(
        (item) => item.category !== 'journey' && item.levelId === level.id && tracksLevel(item.id, level),
      )
      .map((item) => {
        const name = escapeHtml(item.name)
        const earned = item.value >= item.target
        const action = earned ? '再次挑战' : '挑战并追踪'
        return `<article class="trial" data-earned="${earned}" data-tier="${item.tier}">
          <div class="medal-portrait" aria-hidden="true">
            <img alt="" draggable="false" src="./art/thumbs/${level.map}.webp">${badge(item, true)}
          </div>
          <div class="trial-heading">
            第 ${index + 1} 关 · ${escapeHtml(level.name)}
            <h3>${name}<small>${tiers[item.tier].difficulty}</small></h3>
          </div>
          <p id="rule-${item.id}">${escapeHtml(item.description)}</p>
          <div class="trial-action">
            <span>${earned ? `${icon('check')}已获得` : '未达成'}</span>
            <button type="button" class="mini" data-act="medal-play" data-level="${level.id}" data-track="${item.id}"
              aria-label="${action} · ${name}" aria-describedby="rule-${item.id}">${icon('play')}${action}</button>
          </div>
        </article>`
      })
  })
  const back = `<button class="medallion trial-back" data-act="close" aria-label="返回选关">${icon('back')}</button>`
  return frame('关卡挑战', back + pages.join(''), 'close', 'chapter-trials')
}
