import { evaluateAchievements, tracksLevel } from '../achievements'
import { ENEMIES, LEVELS, TOWERS } from '../core/content'
import { enemyProfile } from '../core/matchups'
import { isBoss, type Level } from '../core/types'
import { frames, type SpriteId } from '../rendering/atlas'
import { icon, pic } from '../ui/icons'
import { counterTowers } from '../ui/matchup-ui'
import { frame } from '../ui/menu'

export type MedalView = {
  id: string
  name: string
  description: string
  category: 'journey' | 'mastery' | 'challenge' | 'prism'
  tier: 'leaf' | 'amber' | 'moon' | 'prism'
  target: number
  unit: string
  levelId?: string
  icon: string
  value: number
  earnedAt?: number
  verified?: boolean
}

export type GalleryState = {
  filter: 'all' | MedalView['category'] | 'earned'
  selected?: string
  recent?: readonly MedalView[]
  equipped?: string
  openLevels: readonly string[]
  stars?: Readonly<Record<string, number>>
  challengeLevel?: string
}

const filters: Record<GalleryState['filter'], string> = {
  all: '全部',
  journey: '旅程',
  mastery: '精通',
  challenge: '挑战',
  prism: '炫彩',
  earned: '已获得',
}

export const tiers = {
  leaf: { name: '新叶', difficulty: '入门' },
  amber: { name: '琥珀', difficulty: '进阶' },
  moon: { name: '月辉', difficulty: '困难' },
  prism: { name: '炫彩', difficulty: '极难' },
}

export function escapeHtml(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function earned(item: MedalView) {
  return item.value >= item.target
}

/** 关名由地图或详情的关卡入口显示。限制和具体数值仍取自判奖说明。 */
export function medalRules(item: MedalView): string[] {
  const level = LEVELS.find((entry) => entry.id === item.levelId)
  if (!level || !tracksLevel(item.id, level)) return [item.description]
  const rule = item.description.replace(level.name, '')
  if (item.category === 'prism') {
    const common = '，开战后不卖塔，英雄不参战，不提前迎战，三星通关。'
    if (rule.endsWith(common)) {
      const goal = rule.slice(0, -common.length).replace('（消耗 1 枚萤火）', '')
      return [goal, '三星通关 · 开战后不卖塔 · 英雄不参战 · 不提前迎战']
    }
  }
  if (item.id === 'bridge-watch') return rule.split('。').filter(Boolean)
  return [rule]
}

/** 存档保留单场胜局的最高数值，不能把上局的塔、萤火或蜜晶算进下一局。 */
export function medalGap(item: MedalView) {
  return item.category !== 'journey' && item.target > 1 && item.value > 0 && !earned(item)
    ? `单局最佳 ${item.value}/${item.target} ${item.unit}`
    : ''
}

// 章托与绶带共用 100 × 100 坐标。每枚独立嵌入，不依赖页面内唯一的 SVG 渐变或裁剪 ID。
const mounts = {
  leaf: `<path d="M33 24Q6 25 6 10Q24 3 33 19Q29 1 59 2Q57 21 33 24Z"/>
    <path fill="var(--glint)" stroke="none" d="M9 12Q19 8 29 17Q18 12 9 12M36 17Q39 6 54 5Q43 10 36 17Z"/>`,
  amber: `<path d="M50 3 81 16 94 48 81 80 50 91 19 80 6 48 19 16Z"/>
    <path fill="var(--glint)" stroke="none" d="M50 5 63 21 21 18ZM9 48 20 20 27 47ZM91 48 80 76 73 47ZM50 89 37 74 77 78Z"/>`,
  moon: `<path d="M68 5Q23 15 25 51Q29 85 73 84Q39 98 14 72Q-3 49 14 24Q31 0 68 5Z" fill="var(--glint)"/>
    <path d="M16 32Q5 72 49 85Q26 86 12 63Q6 49 16 32Z" stroke="none"/>
    <path d="M82 9Q84 22 96 24Q84 26 82 39Q80 26 68 24Q80 22 82 9Z" fill="var(--glint)"/>`,
  prism: `<path d="M50 2 62 20 78 7 76 28 98 18 90 44 97 42 85 65 90 65 67 81 50 96 33 81 10 65 15 65 3 42 10 44 2 18 24 28 22 7 38 20Z"/>
    <path fill="var(--glint)" stroke="none" d="M6 23 28 35 12 42ZM94 23 72 35 88 42ZM50 5 50 27 40 20ZM24 11 36 21 26 29ZM76 11 64 21 74 29Z"/>
    <path fill="var(--facet)" stroke="none" d="M6 23 20 38 12 42ZM94 23 80 38 88 42ZM50 5 60 20 50 27ZM7 45 22 52 17 62ZM93 45 78 52 83 62Z"/>`,
}

const flares = `<svg class="medal-flares" viewBox="0 0 100 100" aria-hidden="true">
  <path d="M80 6Q82 18 92 19Q82 21 80 33Q78 21 68 19Q78 18 80 6ZM17 52Q18 61 26 62Q18 63 17 72Q16 63 8 62Q16 61 17 52Z"/>
</svg>`

const enamel: Partial<Record<string, SpriteId>> = {
  'first-light': 'medalLeaf',
  'first-trio': 'medalHero',
  'two-crowns': 'medalMoth',
  'prism-meadow': 'medalLamp',
  'prism-falls': 'medalMaple',
  'prism-grotto': 'medalIce',
  'prism-marsh': 'medalLotus',
  'prism-ruins': 'medalDial',
  'prism-sanctum': 'medalTree',
}

/** 外层字号就是整枚奖章的边长，名片和结算可直接嵌入。 */
export function badge(item: MedalView, thumbnail = false): string {
  const won = earned(item)
  const custom = Object.hasOwn(enamel, item.id) && enamel[item.id]
  if (custom)
    return `<span class="medal-badge enamel" data-tier="${item.tier}" data-earned="${won}" role="img"
    aria-label="${escapeHtml(item.name)}，${tiers[item.tier].name}奖章，${won ? '已获得' : '未达成'}">
    ${pic(custom, 'enamel-art', thumbnail)}${won ? (item.tier === 'prism' ? flares : '') : `<span class="medal-lock">${icon('lock')}</span>`}
  </span>`
  const symbol = Object.hasOwn(frames, item.icon)
    ? pic(item.icon as SpriteId, 'medal-symbol')
    : '<span class="medal-missing">?</span>'
  return `<span class="medal-badge" data-tier="${item.tier}" data-earned="${won}" role="img"
      aria-label="${escapeHtml(item.name)}，${tiers[item.tier].name}奖章，${won ? '已获得' : '未达成'}">
    <svg class="medal-mount" viewBox="0 0 100 100" aria-hidden="true" stroke-width="2.6" stroke-linejoin="round">
      <path d="M30 55 14 91 29 87 36 98 50 64 64 98 71 87 86 91 70 55Z"/>
      <path stroke="var(--glint)" fill="none" d="M35 59 24 83M65 59 76 83"/>
      ${mounts[item.tier]}
    </svg>
    <span class="medal-face">${symbol}</span>
    ${won ? (item.tier === 'prism' ? flares : '') : `<span class="medal-lock">${icon('lock')}</span>`}
  </span>`
}

function slot(item: MedalView, equipped?: string) {
  const won = earned(item)
  const wearing = won && item.id === equipped
  const status = wearing ? '已佩戴' : won ? '已获得' : '未达成'
  const difficulty = tiers[item.tier].difficulty
  const number = `${item.value}/${item.target}`
  const order = LEVELS.findIndex((level) => level.id === item.levelId) + 1
  const location = item.target === 1 && order ? `第 ${order} 关` : ''
  const preview = location || `${number} ${escapeHtml(item.unit)}`
  const name = escapeHtml(item.name)
  return `<li><button type="button" class="medal-slot" data-act="medal-detail" data-medal="${escapeHtml(item.id)}"
    data-earned="${won}" data-equipped="${wearing}" aria-label="${name}，${difficulty}，${status}${won ? '' : `，${number} ${escapeHtml(item.unit)}`}"${location && !won ? ` aria-description="${location}"` : ''}>
    ${badge(item)}
    <strong>${name}</strong>
    <span class="medal-caption"><span>${difficulty}</span><b>${won ? status : preview}</b></span>
  </button></li>`
}

function rack(items: readonly MedalView[], state: GalleryState) {
  const choices = Object.entries(filters)
    .map(
      ([id, label]) =>
        `<button type="button" class="tab" data-act="medal-filter" data-filter="${id}" aria-pressed="${state.filter === id}">${label}</button>`,
    )
    .join('')
  const visible = items.filter((item) =>
    state.filter === 'earned' ? earned(item) : state.filter === 'all' || state.filter === item.category,
  )
  const shelf = visible.length
    ? `<ul class="medal-rack" aria-label="${filters[state.filter]}奖章">${visible.map((item) => slot(item, state.equipped)).join('')}</ul>`
    : `<p class="medal-empty">${pic('hero')}${state.filter === 'earned' ? '还没有获得奖章' : '这里暂时没有奖章'}</p>`
  return `<nav class="medal-filters" aria-label="成就分类">${choices}</nav>${shelf}`
}

function earnedDate(timestamp?: number) {
  if (timestamp === undefined) return ''
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) return ''
  return `<time datetime="${date.toISOString()}">${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日达成</time>`
}

export function trackAt(won: boolean, order: number) {
  return `${won ? '再战' : '追踪'}第 ${order} 关`
}

// 用原旅程判据试算哪一关补星有效，避免把全章总星数误当成指定地图的星数。
function journeyGoal(item: MedalView, { stars, openLevels }: GalleryState) {
  if (item.category !== 'journey' || item.levelId || !stars || earned(item)) return
  if (evaluateAchievements(stars)[item.id] !== item.value) return
  const missing = LEVELS.filter(
    ({ id }) => stars[id] !== 3 && evaluateAchievements({ ...stars, [id]: 3 })[item.id] > item.value,
  )
  const playable = missing.filter(({ id }) => openLevels.includes(id))
  if (item.id === 'first-trio') playable.sort((a, b) => (stars[b.id] ?? 0) - (stars[a.id] ?? 0))
  return playable[0] ?? missing[0]
}

// 战报可能来自旧战斗。只预告新开挑战的敌情，不用当前关卡表解释旧局。
function airTip(level: Level) {
  if (!level.affinities) return ''
  const flyers = level.waves.flatMap(({ groups }, i) =>
    groups.filter(({ kind }) => enemyProfile(kind).layer === 'air').map(({ kind }) => ({ kind, wave: i + 1 })),
  )
  const target = flyers.find(({ kind }) => isBoss(kind)) ?? flyers[0]
  if (!target) return ''
  const tower = counterTowers(level, target.kind)[0]
  return `<p class="medal-tip">${icon('crosshair')}新局第 ${target.wave} 波，用${escapeHtml(TOWERS[tower].name)}拦截空中的${escapeHtml(ENEMIES[target.kind].name)}</p>`
}

function detail(item: MedalView, state: GalleryState) {
  const won = earned(item)
  const wearing = won && state.equipped === item.id
  const tier = tiers[item.tier]
  const value = Math.min(item.value, item.target)
  const count = `${value} / ${item.target} ${escapeHtml(item.unit)}`
  const gap = medalGap(item)
  let status = gap ? '未达成' : '单局挑战 · 未达成'
  if (won) status = `${icon('check')}已获得`
  else if (item.category === 'journey') status = `还差 ${item.target - value} ${escapeHtml(item.unit)}`
  const eligible = LEVELS.filter((level) => tracksLevel(item.id, level))
  const choices = eligible.filter((level) => state.openLevels.includes(level.id))
  const targeted = choices.length > 0
  const level =
    choices.find((l) => l.id === state.challengeLevel) ??
    choices[0] ??
    eligible[0] ??
    LEVELS.find((l) => l.id === item.levelId) ??
    journeyGoal(item, state)
  const open = level && state.openLevels.includes(level.id)
  const stage =
    level && choices.length <= 1
      ? `<div class="medal-stage-name">${pic('map')}第 ${LEVELS.indexOf(level) + 1} 关 · ${escapeHtml(level.name)}</div>`
      : ''
  const picker =
    choices.length > 1
      ? `<label class="medal-stage">挑战关卡<select id="medal-stage" aria-label="挑战关卡">${choices
          .map(
            (l) =>
              `<option value="${l.id}"${l === level ? ' selected' : ''}>第 ${LEVELS.indexOf(l) + 1} 关 · ${escapeHtml(l.name)}</option>`,
          )
          .join('')}</select></label>`
      : ''
  const equip = won
    ? `<button type="button" class="${open || wearing ? 'wood' : 'primary'}" data-act="medal-equip" data-medal="${escapeHtml(item.id)}" aria-pressed="${wearing}">${wearing ? '从名片卸下' : '佩戴到名片'}</button>`
    : ''
  let play = ''
  if (open) {
    const track = targeted ? ` data-track="${escapeHtml(item.id)}"` : ''
    let label = targeted ? '挑战并追踪' : `挑战${escapeHtml(level.name)}`
    if (choices.length > 1)
      label = `<span class="track-at">${trackAt(won, LEVELS.indexOf(level) + 1)}</span>`
    else if (won) label = '再次挑战'
    play = `<button type="button" class="primary" data-act="medal-play" data-level="${escapeHtml(level.id)}"${track} aria-describedby="medal-goal">${icon('play')}${label}</button>`
  }
  let gate = ''
  if ((item.levelId || level) && !open) {
    const index = LEVELS.indexOf(level)
    const reason =
      index > 0
        ? `通过「${escapeHtml(LEVELS[index - 1].name)}」后解锁「${escapeHtml(level.name)}」`
        : '对应关卡暂未开放'
    gate = `<p class="medal-gate">${icon('lock')}${reason}</p>`
  }
  const rules = medalRules(item)
    .map((line) => {
      const parts = line.split(' · ')
      if (parts.length === 1) return `<p>${escapeHtml(line)}</p>`
      return `<ul class="medal-limits">${parts.map((part) => `<li>${escapeHtml(part)}</li>`).join('')}</ul>`
    })
    .join('')
  const verified = won && item.tier === 'prism' && item.verified === true
  return `<button type="button" class="medallion medal-back" data-act="medal-back" aria-label="返回奖章架">${icon('back')}</button>
    <article class="medal-detail" data-tier="${item.tier}" data-earned="${won}">
      <div class="medal-story" role="region" aria-labelledby="medal-name" tabindex="0">
        <div class="medal-portrait" aria-hidden="true">
          ${level ? `<img alt="" draggable="false" src="./art/thumbs/${escapeHtml(level.map)}.webp">` : ''}
          ${badge(item)}
        </div>
        <div class="medal-heading">
          <div class="medal-rank">${tier.name}奖章 <span>难度 · ${tier.difficulty}</span></div>
          <h3 id="medal-name">${escapeHtml(item.name)}</h3>
          ${stage}
        </div>
        <div class="medal-inscription">
          <div id="medal-goal">${rules}</div>
          <div class="medal-progress"><span>${status}</span><b>${gap ? escapeHtml(gap) : count}</b></div>
          <progress aria-label="达成进度" aria-valuetext="${count}" max="${item.target}" value="${value}"></progress>
          ${won ? earnedDate(item.earnedAt) : ''}
          ${verified ? '<span class="medal-verified">服务器验证通过</span>' : ''}
          ${gate || (targeted && item.levelId && !won ? airTip(level) : '')}
        </div>
      </div>
      ${equip || play ? `<div class="medal-route">${picker}<div class="medal-actions">${equip}${play}</div></div>` : ''}
    </article>`
}

function newAwards(item: MedalView, batch?: readonly MedalView[]) {
  if (!batch || batch.length < 2 || !batch.some((m) => m.id === item.id)) return ''
  const buttons = batch.map(
    (m) =>
      `<button data-act="prize-review" data-medal="${escapeHtml(m.id)}" aria-pressed="${m.id === item.id}" aria-label="本局获得 · ${escapeHtml(m.name)}">${badge(m)}</button>`,
  )
  return `<nav class="prize-batch" aria-label="本局新成就"><strong>本局获得</strong>${buttons.join('')}</nav>`
}

export function gallery(items: readonly MedalView[], state: GalleryState): string {
  const selected = items.find((item) => item.id === state.selected)
  const count = items.filter(earned).length
  const tally = `<span class="medal-tally" role="img" aria-label="已获得 ${count} 枚，共 ${items.length} 枚">${count}/${items.length}</span>`
  const body = selected ? newAwards(selected, state.recent) + detail(selected, state) : rack(items, state)
  return frame(`${pic('book')}成就收藏室${tally}`, body, 'close', 'medal-gallery')
}
