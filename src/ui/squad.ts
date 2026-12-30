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
import { artUrl } from '../platform/images'
import type { CampBattle } from '../storage/checkpoint'
import { icon, pic } from './icons'
import { stageInfo } from './route'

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

export function bulletinButton(unread: number) {
  return `<button class="medallion bulletin-button" data-act="bulletin" aria-label="营地公告${unread > 0 ? `，${unread} 封未读` : ''}">
    <svg viewBox="0 0 40 36" aria-hidden="true"><g stroke="#6e341a" stroke-width="2.6" stroke-linejoin="round">
      <rect x="3" y="6" width="34" height="25" rx="4" fill="#fff1bc"/>
      <path fill="#ffce72" d="m4 29 16-12 16 12Z"/><path fill="#fffadf" d="M3 9Q5 5 8 6H32Q35 6 37 9L20 22Z"/>
      <circle cx="20" cy="21" r="6.3" fill="#eb5735"/></g><path fill="#ffdc58" d="M20 16 21.6 19 25 19.6 22.3 22 23 25.5 20 23.8 17 25.5 17.7 22 15 19.6 18.4 19Z"/></svg>
    <span>公告</span>${unread > 0 ? '<i class="unread"></i>' : ''}
  </button>`
}

export const closePanel = `<button type="button" class="close squad-close" data-act="close" aria-label="关闭">${icon('close')}</button>`

export function storyButton(id: HeroId) {
  return `<button data-act="hero-story" data-hero="${id}" class="story-button">${pic('book')}英雄传记</button>`
}

export function hallHeader(title: string, extra: string) {
  return `<header class="hall-head">
    <button class="close medallion" data-act="close" aria-label="返回">${icon('back')}</button>
    <h2 id="panel-title">${title}</h2>${extra}
  </header>`
}

function growthDoor(s: Collection, chosen: HeroId) {
  const n = nobleLevel(s)
  const { available } = cardStatus(s, Date.now())
  return `<button class="hall-growth wood" data-act="nobles" data-hero="${chosen}"
    aria-label="成长，贵族 V${n}，星露 ${s.dew}${available ? `，月卡可领 ${available} 星露` : ''}">
    ${crown}<span>成长 <b>V${n}</b></span>
    <span class="dew">星露 ${s.dew > 999 ? '999+' : s.dew}</span>${icon('arrow')}
    ${available ? '<i class="unread" aria-hidden="true"></i>' : ''}
  </button>`
}

function guardRecord(wins: string[], levelId: string, locked: boolean) {
  if (locked) return `<div class="guard-progress gift-hint">${crown}星冠降临 · 首礼免费领</div>`
  const { chapter } = stageInfo(levelId)
  const count = chapter.stages.filter((stage) => wins.includes(stage.id)).length
  const total = chapter.stages.length
  return `<div class="guard-progress">
    <div><b>本章亲守 ${count} / ${total}</b><span>${count === total ? '亲守奖励已领齐' : '每关首次守住 +1 星露'}</span></div>
    <ol aria-label="${chapter.name}亲守记录">${chapter.stages
      .map(({ id }, i) => {
        const won = wins.includes(id)
        const label = `第 ${i + 1} 关 ${LEVELS.find((level) => level.id === id)?.name}，${won ? '已守住' : '未守住'}`
        return `<li data-won="${won}" title="${label}" aria-label="${label}">${i + 1}${won ? icon('check') : ''}</li>`
      })
      .join('')}</ol>
  </div>`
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
  return `<section class="squad-shell guardhall roster" data-hero="${chosen}" style="background-image:url('${artUrl('lodge')}')">
    ${hallHeader('守灯小队', growthDoor(s, chosen))}
    <div class="hall-stage" aria-hidden="true">${pic(chosen, 'standee')}</div>
    <div class="hall-book">
      <div class="dossier" tabindex="0" role="region" aria-label="${HERO_NAMES[chosen]}的战技与亲守记录">
        <div class="hall-name">
          <h3>${HERO_NAMES[chosen]}</h3><span class="hero-tag">${detail.title}</span>
          ${detail.story ? storyButton(chosen) : ''}
        </div>
        <q>${detail.line}</q>
        <article><b><span>普攻</span> ${GUARD_ATTACKS[chosen].name}</b>
          <p>${guardDescription(chosen)}塔接不住分出的小菇时，会避开未点名的双生菇。</p>
        </article>
        <article><b><span>大招</span> ${special.name}</b>
          <p>${special.description}${chosen === 'king' ? '战场只播报实际扣除的生命和护盾。' : ''}</p>
        </article>
        <p class="skill-use">点底部头像或按 J 放大招，冷却 ${HERO_COOLDOWN / HZ} 秒。追踪炫彩时英雄休战。</p>
        ${legacy ? `<p class="skill-use">上一局仍按旧规则继续，无自动普攻${chosen === 'king' ? '，M14 与 AWM 交替出招' : ''}。</p>` : ''}
        ${guardRecord(s.wins[chosen], run?.level.id ?? LEVELS[0].id, locked)}
      </div>
    </div>
    <div class="squad-note" role="status"${confirmed ? ' data-equipped' : ''}>${message || note}</div>
    <footer class="roster-choices" aria-label="选择守灯英雄">
      ${HERO_IDS.map((id) => {
        const mine = hasHero(s, id)
        const status = id === s.hero ? (changed ? '，下局出战' : '，出战中') : mine ? '' : '，未招募'
        return `<button class="pick-leader" data-act="leader-pick" data-hero="${id}" aria-pressed="${id === chosen}" aria-label="${HERO_NAMES[id]}${status}"${mine ? '' : ' data-locked'}>
          <span class="hall-face">${pic(id, '', true)}</span>${id === s.hero ? icon('check') : mine ? '' : icon('lock')}
          <span>${HERO_NAMES[id]}</span>
        </button>`
      }).join('')}
      <button class="squad-primary primary" data-act="${locked ? 'festival' : selected ? 'leader-play' : 'leader-equip'}">${locked ? '看首礼' : selected ? play : equip}${icon(selected ? 'play' : 'arrow')}</button>
    </footer>
  </section>`
}
