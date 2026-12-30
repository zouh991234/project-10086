import { type Collection, cardStatus, hasHero, nobleLevel } from '../camp/collection'
import { HERO_NAMES, HEROES } from '../camp/heroes'
import { ENEMIES, LEVELS } from '../core/content'
import { AWM_SNIPE, GUARD_ATTACKS, HERO_COOLDOWN, HERO_IDS, HERO_SKILLS, type HeroId } from '../core/hero'
import { heroDamage } from '../core/matchups'
import { type EnemyKind, HZ } from '../core/types'
import { artUrl } from '../platform/images'
import type { CampBattle } from '../storage/checkpoint'
import { icon, pic } from './icons'
import { damageName, sigil } from './matchup-ui'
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

// 用小兽首次登场的波次示范出招时机。推荐只说明打法，不表示该关已经解锁。
const specialties = {
  guo: { role: '击退', title: '击退救急', stage: 'meadow', enemy: 'fox', tip: '快越线时弹回去。' },
  xu: { role: '增伤', title: '标记增伤', stage: 'falls', enemy: 'crown', tip: '进塔群后标记集火。' },
  wei: { role: '减速', title: '群体减速', stage: 'mill', enemy: 'seed', tip: '扎堆时瞄准中间。' },
  king: { role: '狙击', title: '全场狙击', stage: 'nocturne', enemy: 'medic', tip: '刚露面就点名狙击。' },
} satisfies Record<HeroId, { role: string; title: string; stage: string; enemy: EnemyKind; tip: string }>

function fieldTip(id: HeroId) {
  const { stage, enemy, tip } = specialties[id]
  const level = LEVELS.find((item) => item.id === stage)
  if (!level) return ''
  const wave = level.waves.findIndex(({ groups }) => groups.some((group) => group.kind === enemy))
  if (wave < 0) return ''
  return `<div class="field-tip" data-stage="${stage}">
    <div class="tip-scene" style="background-image:url('${artUrl(`thumbs/${level.map}`)}')">${pic(enemy)}</div>
    <div><strong>适合第 ${stageInfo(stage).order} 关 · ${level.name}</strong>
      <p>第 ${wave + 1} 波，${ENEMIES[enemy].name}${tip}</p>
    </div>
  </div>`
}

function moveType(id: HeroId, special = false) {
  const control = special && id === 'wei'
  const type = control ? 'support' : heroDamage(id)
  return `<span class="move-type" data-damage="${type}">${sigil(type)}${control ? '纯减速' : damageName(type)}
    <span>${sigil('both')}地空</span></span>`
}

function guardRecord(wins: string[], levelId: string, locked: boolean) {
  if (locked) return `<div class="guard-progress gift-hint">${crown}首礼免费招募，入队后可出战</div>`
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
  const attack = GUARD_ATTACKS[chosen]
  const special = chosen === 'king' ? AWM_SNIPE : HERO_SKILLS[detail.skill]
  const legacy = run && !run.level.affinities && !later
  const status = locked
    ? '未招募'
    : guard === chosen
      ? '本局守灯'
      : selected
        ? changed
          ? '下局出战'
          : '出战中'
        : '待出战'
  return `<section class="squad-shell guardhall roster" data-hero="${chosen}" style="background-image:url('${artUrl('lodge')}')">
    ${hallHeader('守灯小队', growthDoor(s, chosen))}
    <div class="hall-stage">
      ${pic(chosen, 'standee')}
      <span class="guard-banner" data-active="${selected}" id="guard-intent">
        ${locked ? icon('lock') : selected ? icon('check') : ''}${HERO_NAMES[chosen]}<b>${status}</b>
      </span>
    </div>
    <div class="hall-book">
      <div class="dossier" tabindex="0" role="region" aria-label="${HERO_NAMES[chosen]}的战技与亲守记录">
        <div class="hall-name">
          <h3>${specialties[chosen].title}</h3><span class="hero-tag">${detail.title}</span>
          ${detail.story ? storyButton(chosen) : ''}
        </div>
        ${legacy ? `<p class="classic-note">续局不区分地空与物魔抗性。${run.hero.guard ? '' : `本局没有自动普攻${chosen === 'king' ? '，M14 与 AWM 交替出招' : ''}。`}以下为新局战技。</p>` : ''}
        ${fieldTip(chosen)}
        <article>
          <div class="move-name"><b><span>普攻</span> ${attack.name}</b>${moveType(chosen)}</div>
          <p>终点自动拦截，每 <strong>${attack.interval / HZ} 秒</strong>打出 <strong>${attack.power} 点</strong>伤害。</p>
        </article>
        <article>
          <div class="move-name"><b><span>大招</span> ${special.name}</b>${moveType(chosen, true)}</div>
          <p>${special.description}${chosen === 'xu' ? '塔属性不变。' : chosen === 'king' ? '命中后显示实际扣除的血量和护盾。' : ''}</p>
        </article>
        <p class="skill-use">点头像或按 <kbd>J</kbd> 放大招，冷却 ${HERO_COOLDOWN / HZ} 秒。</p>
        <details class="guard-rules"><summary>英雄什么时候会停手？</summary>
          <p>双生菇被打破会分成两只小菇。附近没有塔能拦小菇时，英雄会先打别的目标。点一下双生菇就能让英雄优先打它。</p>
          <p>挑战炫彩奖章要靠塔独自过关。开始追踪后，英雄暂停普攻和大招。</p>
        </details>
        ${guardRecord(s.wins[chosen], run?.level.id ?? LEVELS[0].id, locked)}
      </div>
    </div>
    <div class="squad-note" role="status"${confirmed ? ' data-equipped' : ''}>${message || note}</div>
    <footer class="roster-choices" aria-label="选择守灯英雄">
      ${HERO_IDS.map((id) => {
        const mine = hasHero(s, id)
        const status = id === s.hero ? (changed ? '，下局出战' : '，出战中') : mine ? '' : '，未招募'
        return `<button class="pick-leader" data-act="leader-pick" data-hero="${id}" aria-pressed="${id === chosen}" aria-label="${HERO_NAMES[id]}${status}" aria-describedby="role-${id}"${mine ? '' : ' data-locked'}>
          <span class="hall-face">${pic(id, '', true)}</span>${id === s.hero ? icon('check') : mine ? '' : icon('lock')}
          <span>${HERO_NAMES[id]}<small id="role-${id}">${specialties[id].role}</small></span>
        </button>`
      }).join('')}
      <button class="squad-primary primary" aria-describedby="guard-intent" data-act="${locked ? 'festival' : selected ? 'leader-play' : 'leader-equip'}">${locked ? '看首礼' : selected ? play : equip}${icon(selected ? 'play' : 'arrow')}</button>
    </footer>
  </section>`
}
