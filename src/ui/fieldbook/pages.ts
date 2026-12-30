import { HEROES, HERO_NAMES } from '../../camp/heroes'
import { ENEMIES, LEVELS, TOWERS } from '../../core/content'
import { AWM_SNIPE, HERO_IDS, HERO_SKILLS, type HeroId } from '../../core/hero'
import { ENEMY_IDS, HZ, TOWER_IDS, type TowerKind } from '../../core/types'
import { towerArt } from '../../rendering/atlas'
import { icon, pic } from '../icons'
import { stageInfo } from '../route'
import {
  face,
  grades,
  heading,
  link,
  order,
  portrait,
  sectionFor,
  spread,
  thumb,
  to,
  topicIds,
  trait,
} from './book'
import { topics } from './topics'

export function special(id: HeroId) {
  return id === 'king' ? AWM_SNIPE : HERO_SKILLS[HEROES[id].skill]
}

function introduction() {
  const cover = face(
    portrait('hero', LEVELS[0], 'pod'),
    '守住第一盏星灯',
    '第一章每关可选三种塔。看看木台旁的路能绕几回，先把火力留在弯道。',
    `<button type="button" class="fb-seal" ${to('stages', LEVELS[0].id)}>${pic('map')}翻到晴风草甸${icon('arrow')}</button>`,
  )
  const lessons = topicIds.map((id) => {
    const { title, hint, art } = topics[id]
    return `<article class="catalog"><button type="button" class="fb-lesson" ${to('how', id)}>
      ${pic(art)}<span><strong>${title}</strong><small>${hint}</small></span>${icon('arrow')}
    </button></article>`
  })
  return spread('how', cover, heading('栗栗的守灯笔记') + lessons.join(''))
}

function towerRow(id: TowerKind) {
  const { name, role, ranks } = TOWERS[id]
  const stages = LEVELS.filter((level) => level.available.includes(id)).map(order)
  const range = ranks.map((r) => r.range).join('/')
  const damage = ranks.map((r) => r.damage).join('/')
  const interval = ranks.map((r) => +(r.interval / HZ).toFixed(2)).join(' / ')
  return `<article class="catalog">
    <div class="fb-evolution">${grades.map((g) => pic(towerArt(id, g))).join('')}</div>
    <h3>${name} <span>${role}</span></h3>
    <p class="tower-stages">出战关卡 ${stages.join('、')}</p>
    <p class="tower-costs"><span>${pic('coin')} 建造 ${ranks[0].cost}</span> · <span>升二级 ${ranks[1].cost}</span> · <span>升三级 ${ranks[2].cost}</span></p>
    <p class="tower-stats">${id === 'fan' ? `范围 ${range}` : `<span>伤害 ${damage}</span> · <span>射程 ${range}</span>`}</p>
    ${id === 'fan' ? '' : `<p>间隔 ${interval} 秒</p>`}
    <button type="button" class="fb-read" ${to('towers', id)} aria-label="查${name}的用法与克制">看用法${icon('arrow')}</button>
  </article>`
}

function towers() {
  const cover = face(
    portrait('nut3', LEVELS[2], 'nut'),
    '三次投入，三级塔形',
    '每项数值从左到右对应一级、二级、三级。翻开任一座塔，查它适合守哪段路、对付谁。',
    link('how', 'build'),
  )
  return spread('towers', cover, heading('防御塔谱') + TOWER_IDS.map(towerRow).join(''))
}

function enemies() {
  const cover = face(
    portrait('turtle', LEVELS[2], 'snail'),
    '硬壳也有分别',
    '岩甲龟靠生命扛打，铆钉螺才有护甲。现在不分物抗和魔抗，也不分地面和飞行目标。',
    link('how', 'armor'),
  )
  const cards = ENEMY_IDS.map(
    (id) => `<article class="catalog">
    <button type="button" class="fb-specimen" ${to('enemies', id)}>
      ${pic(id)}<strong>${ENEMIES[id].name}</strong><small>${trait(id)}</small>
    </button>
  </article>`,
  ).join('')
  return spread('enemies', cover, `${heading('林间小兽')}<div class="fb-specimens">${cards}</div>`)
}

function stages() {
  const { chapter, title } = stageInfo(LEVELS[0].id)
  const waves = LEVELS.reduce((n, level) => n + level.waves.length, 0)
  const cover = face(
    portrait('map', LEVELS[9], 'pennant'),
    chapter.name,
    `${title}共 ${LEVELS.length} 关、${waves} 波。翻到一关，按波次查编队、来路和能用的塔。`,
    link('how', 'waves'),
  )
  const stations = LEVELS.map(
    (level) => `<button type="button" class="fb-station" ${to('stages', level.id)}>
    ${thumb(level)}<b>${order(level)}</b>
    <strong>${level.name}</strong>
    <span>${level.available.map((kind) => pic(kind)).join('')}<small>${level.waves.length} 波</small></span>
  </button>`,
  ).join('')
  return spread('stages', cover, `${heading('从草甸到古树')}<div class="fb-stations">${stations}</div>`)
}

function heroes() {
  const cover = face(
    portrait('guo', LEVELS[4]),
    '守灯英雄',
    '每局选一位英雄。普攻看守终点，主动出招能支援全场。点名后出招，能把大招留给最难拦的那一只。',
    link('how', 'guard'),
  )
  const cast = HERO_IDS.map(
    (id) => `<button type="button" class="fb-hero" ${to('heroes', id)}>
    ${pic(id, '', true)}<strong>${HERO_NAMES[id]}</strong>
    <small>${special(id).name}</small>
  </button>`,
  ).join('')
  return spread('heroes', cover, `${heading('四位守灯人')}<div class="fb-cast">${cast}</div>`)
}

/** 营地入口和分类切换共用；只渲染当前一册。 */
export function guide(tab: string) {
  switch (sectionFor(tab)) {
    case 'how':
      return introduction()
    case 'towers':
      return towers()
    case 'enemies':
      return enemies()
    case 'stages':
      return stages()
    case 'heroes':
      return heroes()
  }
}
