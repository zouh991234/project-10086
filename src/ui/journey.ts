import { tracksLevel } from '../achievements'
import { badge, escapeHtml, type MedalView, tiers } from '../collection/gallery'
import { LEVELS } from '../core/content'
import type { Profile } from '../storage/profile'
import { icon, pic, stars } from './icons'
import { nextLevel, unlocked } from './menu'
import { stageInfo } from './route'

type Chapter = ReturnType<typeof stageInfo>['chapter']

function horizon(chapter: Chapter) {
  return `<div class="journey-horizon" aria-hidden="true"
    style="--panorama:url('./art/${chapter.map}.webp');--vertical:url('./art/${chapter.portrait}.webp');background-image:var(--view)"></div>`
}

// 按两幅原画的山路描出弯道。每段灯光都从关卡配置中的木台起止，过关后亮到下一站。
const bends = {
  wide: [
    'C351 706 386 594',
    'C244 362 321 286',
    'C529 277 578 325 577 405 Q573 442',
    'C603 575 689 611',
    'C915 619 941 577',
    'C1004 405 1065 407',
    'C1175 416 1236 454',
    'C1344 389 1256 328',
    'C1375 230 1484 251',
  ],
  tall: [
    'C497 1510 756 1575 779 1463 Q792 1389',
    'C516 1336 236 1383 115 1317 C20 1266 75 1194',
    'C397 1053 569 1091',
    'C917 1063 960 878 638 877 C510 876 379 920',
    'C-52 889 5 650',
    'C495 658 625 694',
    'C922 637 964 475 680 469 C535 457 335 531',
    'C-15 461 20 298 208 298 Q327 299',
    'C575 315 747 313',
  ],
}

function lightTrail(chapter: Chapter, profile: Profile, layout: 'wide' | 'tall') {
  const [width, height] = layout === 'wide' ? [1672, 941] : [941, 1672]
  const stops = chapter.stages.map((s) => {
    const [x, y] = s[layout]
    return `${Math.round((x * width) / 100)} ${Math.round((y * height) / 100)}`
  })
  const path = bends[layout]
    .map((curve, i) => (profile.stars[chapter.stages[i].id] ? `M${stops[i]} ${curve} ${stops[i + 1]}` : ''))
    .join('')
  return path
    ? `<svg class="trail-lights ${layout}" aria-hidden="true" viewBox="0 0 ${width} ${height}"><path d="${path}"/></svg>`
    : ''
}

/** 章负责叙事、选关路线和首领位置。关卡的 theme 只决定景观与配乐。 */
export function stageSelect(profile: Profile) {
  const active = nextLevel(profile)
  const { chapter, title: chapterTitle, order } = stageInfo(LEVELS[active].id)
  const sum = chapter.stages.reduce((n, s) => n + (profile.stars[s.id] ?? 0), 0)
  const finished = chapter.stages.filter((s) => profile.stars[s.id]).length
  const count = chapter.stages.length
  const route = chapter.stages.map((s) => LEVELS.findIndex((level) => level.id === s.id))
  const morning = LEVELS[route[0]].theme
  const night = route.findIndex((index) => LEVELS[index].theme !== morning)
  const destination = finished < count ? '前往' : sum < count * 3 ? '补星' : '再战'
  const nodes = chapter.stages
    .map((s, n) => {
      const index = route[n]
      const level = LEVELS[index]
      const unlockedHere = unlocked(index, profile)
      const score = profile.stars[s.id] ?? 0
      const title = s.rank === 'boss' ? '章末首领' : s.rank === 'elite' ? '精英战' : ''
      const state = score ? `${score} 星` : unlockedHere ? '可挑战' : '未解锁'
      const current = active === index
      const style = `--x:${s.wide[0]}%;--y:${s.wide[1]}%;--vx:${s.tall[0]}%;--vy:${s.tall[1]}%`
      const spirit = s.rank === 'boss' ? 'moth' : s.rank === 'elite' ? 'crown' : undefined
      return `<button class="level waypoint ${current ? 'current' : ''}" data-act="stage" data-index="${index}" data-rank="${s.rank}" data-region="${n < night ? 'morning' : 'moon'}"
        aria-label="第 ${n + 1} 关 ${level.name}${title ? ` ${title}` : ''} ${state}" ${current ? 'aria-current="step"' : ''} ${unlockedHere ? '' : 'disabled'} style="${style}">
      <span class="station">
        ${spirit ? pic(spirit, 'guardian') : ''}
        <b>${n + 1}</b>
        ${unlockedHere ? '' : `<i class="way-lock">${icon('lock')}</i>`}
        ${score ? stars(score) : ''}
        ${current && !score ? `<i class="choose-mark">${pic('pennant')}</i>` : ''}
      </span>
      <strong>${title ? `<em>${title}</em>` : ''}${current ? icon('play') : ''}${level.name}</strong>
    </button>`
    })
    .join('')
  return `<section class="chapter-map" data-chapter="${chapter.id}">
    ${horizon(chapter)}
    <div class="journey-land">
      <picture class="journey-paint">
        <source media="(max-aspect-ratio: 10/11)" srcset="./art/${chapter.portrait}.webp"/>
        <img src="./art/${chapter.map}.webp" draggable="false" alt="穿过草甸、风车、瀑布与月莲池，抵达星灯古树" />
      </picture>
      ${lightTrail(chapter, profile, 'wide')}${lightTrail(chapter, profile, 'tall')}
      <div class="region-name morning">${morning}<small>第 1–${night} 关</small></div>
      <div class="region-name moon">${LEVELS[route[night]].theme}<small>第 ${night + 1}–${count} 关</small></div>
      <nav class="journey-stages" aria-label="${chapterTitle}共 ${count} 关，已通过 ${finished} 关">${nodes}</nav>
    </div>
    <div class="journey-stars">${pic('star')}<b>${sum}</b><span>/ ${count * 3}</span>
      <small>${finished === count ? '全章通关' : `已过 ${finished}/${count} 关`}</small>
    </div>
    <h2 id="panel-title"><small>${chapterTitle}</small>${chapter.name}</h2>
    <div class="journey-target">${destination}第 ${order} 关 · ${LEVELS[active].name}</div>
    <button class="close medallion" data-act="close" aria-label="关闭">${icon('close')}</button>
    <div class="journey-corner">
      ${finished ? `<button class="wood trials-link" data-act="chapter-trials">${pic('medalMaple', '', true)}关卡挑战</button>` : ''}
      <div class="trail-note">${pic('medalMoth', '', true)}<div><small>${finished === count ? '全章通关' : '章末首领'}</small><b>月冠蛾王</b></div></div>
    </div>
  </section>`
}

/** 按地图顺序列出已通关关卡的专属奖章。通用目标仍在收藏室选关。 */
export function chapterTrials(profile: Profile, items: readonly MedalView[]): string {
  const { chapter } = stageInfo(LEVELS[nextLevel(profile)].id)
  let collected = 0
  const pages = LEVELS.flatMap((level, index) => {
    if (!profile.stars[level.id]) return []
    return items
      .filter(
        (item) => item.category !== 'journey' && item.levelId === level.id && tracksLevel(item.id, level),
      )
      .map((item) => {
        const name = escapeHtml(item.name)
        const earned = item.value >= item.target
        if (earned) collected++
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
  return `<section class="chapter-trials">
    ${horizon(chapter)}
    <header>
      <button class="medallion trial-back" data-act="close" aria-label="返回选关">${icon('back')}</button>
      <h2 id="panel-title">关卡挑战</h2>
      <button class="close medallion" data-act="close" aria-label="关闭">${icon('close')}</button>
    </header>
    <div class="paper">
      <div class="trial-progress"><b>${chapter.name}</b>已获得 ${collected} / ${pages.length} 枚</div>
      ${pages.join('')}
    </div>
  </section>`
}
