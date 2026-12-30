import { tracksLevel } from '../achievements'
import { badge, escapeHtml, medalGap, medalRules, type MedalView, tiers } from '../collection/gallery'
import { ENEMIES, LEVELS } from '../core/content'
import { enemyProfile } from '../core/matchups'
import { type EnemyKind, type Level, type TowerKind, WORLD } from '../core/types'
import type { Profile } from '../storage/profile'
import { icon, pic, stars } from './icons'
import { resistanceText } from './matchup-ui'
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
  const segments = bends[layout].map((curve, i) =>
    profile.stars[chapter.stages[i].id] ? `M${stops[i]} ${curve} ${stops[i + 1]}` : '',
  )
  const next = chapter.stages.findIndex((s) => !profile.stars[s.id])
  const glow = segments[next - 1]
  return segments.some(Boolean)
    ? `<svg class="trail-lights ${layout}" aria-hidden="true" viewBox="0 0 ${width} ${height}">
        <path d="${segments.join('')}"/>
        ${glow ? `<path class="trail-spark" pathLength="100" d="${glow}"/>` : ''}
      </svg>`
    : ''
}

// 每站挑一次会改变布阵的遭遇。波次、来路和抗性随正式关配置读取。
type Landmark = { enemy: EnemyKind; tower: TowerKind; tip: string; path?: number }
const landmarks: Record<string, Landmark> = {
  meadow: { enemy: 'puff', tower: 'pod', tip: '先在回弯的 3 号台建豆荚连射' },
  mill: { enemy: 'seed', tower: 'quill', path: 1, tip: '第二扇门开了，棘羽矢穿长坡' },
  brook: { enemy: 'snail', tower: 'nut', tip: '双桥汇合处，用爆栗炮打硬壳' },
  hive: { enemy: 'turtle', tower: 'wax', tip: '外圈用蜜蜡炉烧龟，内圈补炮' },
  falls: { enemy: 'crown', tower: 'bell', tip: '溪弯放霜铃花，半血冲刺前点灯' },
  nocturne: { enemy: 'medic', tower: 'pod', tip: '折返处建豆荚连射，先点名医生' },
  grotto: { enemy: 'crab', tower: 'fan', tip: '双峰间放风车苔，加速邻塔破盾' },
  marsh: { enemy: 'mole', tower: 'prism', tip: '四路汇桥，点亮逐光盏接力远塔' },
  ruins: { enemy: 'medic', tower: 'pod', tip: '两路都有医生，交叉口架豆荚连射' },
  sanctum: { enemy: 'moth', tower: 'prism', tip: '逐光盏打蛾王，爆栗炮拦小菇' },
}

function terrain(level: Level, routes: Set<number>) {
  const roads = level.paths.map((path, index) => {
    const points = path.map(({ x, y }) => `${x},${y}`).join(' ')
    return `<polyline points="${points}" class="${routes.has(index) ? 'incoming' : 'branch'}"/>`
  })
  return `<svg class="guide-map" viewBox="0 0 ${WORLD.width} ${WORLD.height}" aria-hidden="true">
    <image width="100%" height="100%" preserveAspectRatio="none" href="./art/thumbs/${level.map}.webp"/>
    <rect width="100%" height="100%" fill="#17291e" opacity=".42"/>
    <g fill="none" stroke-linejoin="round" stroke-linecap="round">${roads.join('')}</g>
  </svg>`
}

function clue(profile: Profile, index: number) {
  const level = LEVELS[index]
  const { enemy, tower, tip, path } = landmarks[level.id]
  const wave = level.waves.findIndex(({ groups }) =>
    groups.some((g) => g.kind === enemy && (path === undefined || path === g.path)),
  )
  const routes = new Set(level.waves[wave].groups.filter((g) => g.kind === enemy).map((g) => g.path))
  const air = level.affinities && enemyProfile(enemy).layer === 'air'
  const resistance = level.affinities ? resistanceText(enemy) : ''
  const score = profile.stars[level.id] ?? 0
  const status = !unlocked(index, profile)
    ? `过第 ${index} 关解锁`
    : score === 3
      ? index === LEVELS.length - 1 ? '再战首领' : '已满星'
      : score ? `差 ${3 - score} 星<span class="guide-win"> · 满灯清晶</span>` : `新局 ${level.waves.length} 波`
  return `${terrain(level, routes)}
    <div class="guide-copy">
      <div class="guide-title"><b>第 ${index + 1} 关 ${level.name}</b><span>${status}</span></div>
      <div class="guide-threat">第 ${wave + 1} 波 · ${ENEMIES[enemy].name}${air ? ' 飞行' : ''}${resistance ? ` ${resistance}` : ''}</div>
      <div class="guide-tactic">${pic(tower)}${tip}</div>
    </div>`
}

// 翻路牌只看情报。锁定关也能预览，开局和换局确认仍只走原有的关卡按钮。
export function bindJourney(panel: HTMLElement, profile: Profile) {
  const jump = panel.querySelector<HTMLButtonElement>('.trial-jump')
  if (jump) {
    const action = panel.querySelector<HTMLButtonElement>('.trial.recommended [data-act="medal-play"]')
    jump.addEventListener('click', () => {
      action?.focus({ preventScroll: true })
      action?.closest('.trial')?.scrollIntoView({ block: 'center' })
      action?.scrollIntoView({ block: 'nearest' })
    })
    return
  }
  const map = panel.querySelector<HTMLElement>('.chapter-map')
  const board = map?.querySelector<HTMLElement>('.guide-readout')
  if (!map || !board) return
  const stops = Array.from(map.querySelectorAll<HTMLButtonElement>('.waypoint'))
  let selected = stops.findIndex((stop) => stop.classList.contains('current'))
  const preview = (pos: number) => {
    if (pos === selected) return
    stops[selected].classList.remove('inspecting')
    selected = pos
    const stop = stops[pos]
    stop.classList.add('inspecting')
    board.innerHTML = clue(profile, Number(stop.dataset.index))
  }
  stops.forEach((stop, pos) => {
    stop.addEventListener('focus', () => preview(pos))
    stop.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse' || stop.disabled) preview(pos)
    })
  })
  for (const turn of map.querySelectorAll<HTMLButtonElement>('[data-turn]')) {
    turn.addEventListener('click', () => {
      preview((selected + Number(turn.dataset.turn) + stops.length) % stops.length)
    })
  }
}

/** 章负责叙事、选关路线和首领位置。关卡的 theme 只决定景观与配乐。 */
export function stageSelect(profile: Profile) {
  const active = nextLevel(profile)
  const { chapter, title: chapterTitle } = stageInfo(LEVELS[active].id)
  const sum = chapter.stages.reduce((n, s) => n + (profile.stars[s.id] ?? 0), 0)
  const finished = chapter.stages.filter((s) => profile.stars[s.id]).length
  const count = chapter.stages.length
  const route = chapter.stages.map((s) => LEVELS.findIndex((level) => level.id === s.id))
  const morning = LEVELS[route[0]].theme
  const night = route.findIndex((index) => LEVELS[index].theme !== morning)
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
      return `<button class="level waypoint ${current ? 'current inspecting' : ''}" data-act="stage" data-index="${index}" data-rank="${s.rank}" data-region="${n < night ? 'morning' : 'moon'}"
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
      ${finished === count ? `<small class="trail-note">${pic('medalMoth', '', true)}全章通关</small>` : `<small>已过 ${finished}/${count} 关</small>`}
    </div>
    <h2 id="panel-title"><small>${chapterTitle}</small>${chapter.name}</h2>
    <button class="close medallion" data-act="close" aria-label="关闭">${icon('close')}</button>
    ${finished ? `<div class="journey-corner"><button class="wood trials-link" data-act="chapter-trials">${pic('medalMaple', '', true)}关卡挑战</button></div>` : ''}
    <section class="stage-guide" aria-label="关卡预览">
      <button type="button" data-turn="-1" aria-label="预览上一关">${icon('back')}</button>
      <div class="guide-readout" role="status" aria-atomic="true">${clue(profile, active)}</div>
      <button type="button" data-turn="1" aria-label="预览下一关">${icon('arrow')}</button>
    </section>
  </section>`
}

/** 按地图顺序列出已通关关卡的专属奖章。通用目标仍在收藏室选关。 */
export function chapterTrials(profile: Profile, items: readonly MedalView[]): string {
  const { chapter } = stageInfo(LEVELS[nextLevel(profile)].id)
  const catalog = chapter.stages.flatMap(({ id }, order) => {
    const level = LEVELS.find((entry) => entry.id === id)
    if (!level) return []
    return items
      .filter((item) => item.category !== 'journey' && item.levelId === id && tracksLevel(item.id, level))
      .map((item) => ({ item, level, order, score: profile.stars[id], earned: item.value >= item.target }))
  })
  const opened = catalog.filter(({ score }) => score)
  const missing = opened.filter(({ earned }) => !earned)
  const collected = opened.length - missing.length
  // 先找已有部分成绩的一局，其次让刚进森林的玩家先试精通，再试限塔或纯塔。
  const pick = missing.find(({ item }) => item.value > 0)
    ?? missing.find(({ item }) => item.category === 'mastery')
    ?? missing.find(({ item }) => item.category === 'challenge')
    ?? missing[0]
  const jump = pick && pick !== opened[0]
    ? `<button type="button" class="trial-jump">看推荐 · ${escapeHtml(pick.item.name)}${icon('arrow')}</button>`
    : ''
  const pages = opened.map((entry) => {
    const { item, level, score, order, earned } = entry
    const name = escapeHtml(item.name)
    const id = escapeHtml(item.id)
    const action = earned ? '再次挑战' : '挑战并追踪'
    const rules = medalRules(item).map((line) => `<p>${escapeHtml(line)}</p>`).join('')
    const needsStars = score < 3 && (item.category === 'prism' || item.category === 'challenge')
    const gap = medalGap(item) || (needsStars ? `本关最高 ${score} 星` : '未达成')
    const status = earned ? `${icon('check')}已获得` : escapeHtml(gap)
    return `<article class="trial${pick === entry ? ' recommended' : ''}" data-earned="${earned}" data-tier="${item.tier}">
      <div class="medal-portrait" aria-hidden="true">
        <img alt="" draggable="false" src="./art/thumbs/${level.map}.webp">${badge(item, true)}
      </div>
      <div class="trial-heading">
        第 ${order + 1} 关 · ${escapeHtml(level.name)}
        <h3>${name}<small>${tiers[item.tier].difficulty}</small></h3>
      </div>
      <div class="trial-rules">${rules}</div>
      <div class="trial-action">
        <span>${status}</span>
        <span id="rule-${id}" hidden>${escapeHtml(item.description)}${status}</span>
        <button type="button" class="mini" data-act="medal-play" data-level="${level.id}" data-track="${id}"
          aria-label="${action} · ${name}" aria-describedby="rule-${id}">${icon('play')}${action}</button>
      </div>
    </article>`
  })
  return `<section class="chapter-trials">
    ${horizon(chapter)}
    <header>
      <button class="medallion trial-back" data-act="close" aria-label="返回选关">${icon('back')}</button>
      <h2 id="panel-title">关卡挑战</h2>
      <button class="close medallion" data-act="close" aria-label="关闭">${icon('close')}</button>
    </header>
    <div class="paper">
      <div class="trial-progress">
        <b>已获 ${collected} / ${catalog.length} 枚</b>
        ${jump || (catalog.length > opened.length ? `<span>待解锁 ${catalog.length - opened.length} 枚</span>` : '')}
      </div>
      ${pages.join('')}
    </div>
  </section>`
}
