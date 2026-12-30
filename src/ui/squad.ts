import { type Collection, cardStatus, hasHero, nobleLevel } from '../camp/collection'
import { HERO_NAMES, HEROES } from '../camp/heroes'
import { LEVELS } from '../core/content'
import {
  AWM_SNIPE,
  GUARD_ATTACKS,
  guardDescription,
  HERO_COOLDOWN,
  HERO_IDS,
  HERO_SKILLS,
  type HeroId,
} from '../core/hero'
import { HZ } from '../core/types'
import type { CampBattle } from '../storage/checkpoint'
import { icon, pic } from './icons'

export const crown = `<svg class="royal-gem" viewBox="0 0 88 75" aria-hidden="true">
  <g stroke="#632812" stroke-width="4" stroke-linejoin="round">
    <path d="M7 20 28 35 44 8 60 35 81 20 70 61Q44 73 18 61Z" fill="#ffb02a"/>
    <path d="M18 55Q44 62 70 55L68 66Q44 73 20 66Z" fill="#f58912"/>
    <g fill="#ffe775"><circle cx="8" cy="19" r="6"/><circle cx="44" cy="9" r="6"/><circle cx="80" cy="19" r="6"/></g>
  </g>
  <path fill="#ffea71" d="M8 21 28 35 44 11 60 35 79 21 73 44 57 52 32 52 14 44Z"/>
  <path d="M18 50Q44 59 70 50" stroke="#fff9a8" stroke-width="4" fill="none"/>
  <path d="M43 22 50 33 61 36 53 45 53 55 43 51 32 55 33 45 25 36 37 33Z" stroke="#8b3517" stroke-width="3.2" fill="#d73343" stroke-linejoin="round"/>
  <path d="M43 26 43 41 31 38 39 35Z" fill="#ffe5da"/>
  <path d="M43 41 51 46 52 52 43 48Z" fill="#ff8279"/>
</svg>`

export function squadDoors(s: Collection, changed: boolean) {
  const card = cardStatus(s, Date.now())
  return `<nav class="squad-doors" aria-label="小队与活动">
    <button class="door-leader" data-act="heroes" data-hero="${s.hero}" aria-label="英雄，${changed ? '下局' : '当前'}出战${HERO_NAMES[s.hero]}">
      ${pic(s.hero, '', true)}<span>英雄</span>
    </button>
    <button class="door-noble" data-act="nobles" aria-label="贵族 V${nobleLevel(s)}" aria-description="星露 ${s.dew}，可兑换名片框">
      ${crown}<span>贵族</span>
      ${s.dew ? `<b class="camp-dew" title="星露 ${s.dew} · 可换名片框">星露 ${s.dew > 999 ? '999+' : s.dew}</b>` : ''}
      ${card.available ? '<i class="unread"></i>' : ''}
    </button>
    <button class="door-festival" data-act="festival" aria-label="首期超级活动，魔王郭，${s.firstGift ? '已加入小队' : '金色英雄，免费领取'}">
      ${pic('king', '', true)}<span><b>魔王郭</b><small>${s.firstGift ? '星冠降临' : '免费领取'}</small></span>
    </button>
  </nav>`
}

export function bulletinButton(s: Collection) {
  return `<button class="medallion bulletin-button" data-act="bulletin" aria-label="活动公告${s.noticeRead ? '' : '，未读'}">
    <svg viewBox="0 0 40 36" aria-hidden="true"><g stroke="#6e341a" stroke-width="2.6" stroke-linejoin="round">
      <rect x="3" y="6" width="34" height="25" rx="4" fill="#fff1bc"/>
      <path fill="#ffce72" d="m4 29 16-12 16 12Z"/><path fill="#fffadf" d="M3 9Q5 5 8 6H32Q35 6 37 9L20 22Z"/>
      <circle cx="20" cy="21" r="6.3" fill="#eb5735"/></g><path fill="#ffdc58" d="M20 16 21.6 19 25 19.6 22.3 22 23 25.5 20 23.8 17 25.5 17.7 22 15 19.6 18.4 19Z"/></svg>
    <span>公告</span>${s.noticeRead ? '' : '<i class="unread"></i>'}
  </button>`
}

export const closePanel = `<button type="button" class="close squad-close" data-act="close" aria-label="关闭">${icon('close')}</button>`

export function storyButton(id: HeroId) {
  return `<button data-act="hero-story" data-hero="${id}" class="story-button">${pic('book')}英雄传记</button>`
}

export function heroes(s: Collection, chosen: HeroId, run?: CampBattle, message = '', equipped = false) {
  const selected = s.hero === chosen
  const locked = !hasHero(s, chosen)
  const detail = HEROES[chosen]
  const guard = run?.hero.id
  const changed = !!guard && guard !== s.hero
  const later = !!guard && guard !== chosen
  const play = changed ? '选关开局' : run ? '继续本局' : '开始守护'
  const equip = later ? '下局出战' : '出战'
  const confirmed = equipped && selected && !changed && !message
  const note =
    changed && selected
      ? `本局${HERO_NAMES[guard]}${run?.hero.casts ? '已出招' : '已普攻'}，${HERO_NAMES[s.hero]}下局出战`
      : confirmed
        ? `${HERO_NAMES[chosen]}将守在终点`
        : ''
  const special = chosen === 'king' ? AWM_SNIPE : HERO_SKILLS[detail.skill]
  const legacy = run && !run.hero.guard && !later
  return `<section class="squad-shell roster" data-hero="${chosen}">
    <header><h2 id="panel-title">守灯英雄</h2>${detail.story ? storyButton(chosen) : ''}${closePanel}</header>
    <div class="roster-body">
      <div class="roster-art">${pic(chosen, 'standee')}<strong>${HERO_NAMES[chosen]}</strong></div>
      <div class="dossier" tabindex="0">
        <div class="hero-tag">${detail.title}</div>
        <h3>${HERO_NAMES[chosen]}</h3><q>${detail.line}</q>
        <article><b>普攻 · ${GUARD_ATTACKS[chosen].name}</b><p>${guardDescription(chosen)}</p></article>
        <article><b>大招 · ${special.name}</b><p>${special.description}</p></article>
        <p class="skill-use">点底部头像或按 J 放大招，冷却 ${HERO_COOLDOWN / HZ} 秒。开局追踪炫彩，英雄会休战。</p>
        ${legacy ? `<p class="skill-use">上一局仍按旧规则继续，无自动普攻${chosen === 'king' ? '，M14 与 AWM 交替出招' : ''}。</p>` : ''}
        <p class="guard-progress">${locked ? '星冠降临 · 首礼免费领' : `守过 ${s.wins[chosen].length} / ${LEVELS.length} 关 · 新关首次守住得 1 星露`}</p>
      </div>
    </div>
    <footer class="roster-choices">
      ${HERO_IDS.map(
        (
          id,
        ) => `<button class="pick-leader" data-act="leader-pick" data-hero="${id}" aria-pressed="${id === chosen}" aria-label="${HERO_NAMES[id]}${id === s.hero ? (changed ? '，下局出战' : '，出战中') : !hasHero(s, id) ? '，未招募' : ''}">
        ${pic(id, '', true)}${id === s.hero ? icon('check') : !hasHero(s, id) ? icon('lock') : ''}
        <span>${HERO_NAMES[id]}</span></button>`,
      ).join('')}
      <button class="squad-primary" data-act="${locked ? 'festival' : selected ? 'leader-play' : 'leader-equip'}">${locked ? '看首礼' : selected ? play : equip}</button>
    </footer>
    <div class="squad-note" role="status"${confirmed ? ' data-equipped' : ''}>${message || note}</div>
  </section>`
}
