import { HEROES, HERO_NAMES } from '../../camp/heroes'
import { ENEMIES, LEVELS, TOWERS } from '../../core/content'
import { AWM_SNIPE, HERO_IDS, HERO_SKILLS, type HeroId } from '../../core/hero'
import { enemyProfile, heroDamage, towerProfile } from '../../core/matchups'
import { ENEMY_IDS, type EnemyKind, HZ, type Level, TOWER_IDS, type TowerKind } from '../../core/types'
import { towerArt } from '../../rendering/atlas'
import { icon, pic } from '../icons'
import { counterTowers, damageName, sigil } from '../matchup-ui'
import { stageInfo } from '../route'
import {
  enemyMarks,
  face,
  grades,
  heading,
  link,
  order,
  sectionFor,
  spread,
  targetLink,
  thumb,
  to,
  topicIds,
  towerMarks,
  trait,
} from './book'
import { hitSummary } from './hits'
import { portrait } from './illustrations'
import { example, firstFlight } from './stages'
import { topics } from './topics'

export function special(id: HeroId) {
  return id === 'king' ? AWM_SNIPE : HERO_SKILLS[HEROES[id].skill]
}

function study(level: Level) {
  const { enemy, wave, advice } = example(level)
  const [pick] = counterTowers(level, enemy)
  const name = ENEMIES[enemy].name
  const tower = TOWERS[pick]
  const flying = enemyProfile(enemy).layer === 'air'
  const cover = `<div class="fb-face fb-study">
    <button type="button" class="fb-folio" ${to('stages', level.id, wave)}>
      ${pic('map')}第 ${order(level)} 关 · ${level.name} · 第 ${wave} 波${icon('arrow')}
    </button>
    ${portrait(enemy, level, pick, flying)}
    <div class="fb-caption" aria-live="polite">
      <button type="button" class="fb-target" ${targetLink('enemies', enemy, level)}><strong>${name}</strong> ${enemyMarks(enemy)}${icon('arrow')}</button>
      <h3 id="fb-subject">先试${tower.name}</h3>
      <p>${towerMarks(pick)} <span class="fb-mark">${pic('coin')}${tower.ranks[0].cost} 金</span></p>
    </div>
    <button type="button" class="fb-seal" ${targetLink('hits', enemy, level)}>
      ${icon('crosshair')}首击对照${icon('arrow')}
    </button>
  </div>`
  const choices = LEVELS.map(
    (stage) => `<button type="button" data-act="fb-filter" data-choice="${stage.id}"
      aria-pressed="${stage === level}" aria-label="第 ${order(stage)} 关，${stage.name}，拦${ENEMIES[example(stage).enemy].name}">${order(stage)}</button>`,
  )
  const rows = level.available.map((kind) => {
    const { name } = TOWERS[kind]
    return `<button type="button" class="fb-suggestion" ${to('towers', kind)}>
      ${pic(kind)}<span><strong>${name}</strong><small>${towerMarks(kind)}</small></span>
      <b>${hitSummary(kind, enemy, level)}</b>${icon('arrow')}
    </button>`
  })
  const body = `<div class="fb-compare-head">${heading('这关建什么？')}<span>一级塔首击</span></div>
    <div class="fb-choices fb-waves" role="group" aria-label="换关看对策">${choices.join('')}</div>
    <div class="fb-trio" aria-label="一级塔打${name}" role="group">${rows.join('')}</div>
    <p class="fb-tip">${advice}</p>
    <p class="fb-edition">第一章新局每关可选三种塔。续玩旧局仍按原规则。</p>`
  return { cover, body }
}

function introduction(choice?: string) {
  const level = choice ? LEVELS.find((item) => item.id === choice) : LEVELS.find(firstFlight)
  const { cover, body } = study(level ?? LEVELS[0])
  const lessons = topicIds.map((id) => {
    const { title, hint, art } = topics[id]
    return `<article class="catalog"><button type="button" class="fb-lesson" ${to('how', id)}>
      ${pic(art)}<span><strong>${title}</strong><small>${hint}</small></span>${icon('arrow')}
    </button></article>`
  })
  return spread('how', cover, body + heading('栗栗的守灯笔记') + lessons.join(''))
}

const towerFilters = [
  ['全部', () => true],
  ['对空', (id) => towerProfile(id).targets === 'both'],
  ['仅地', (id) => towerProfile(id).targets === 'ground'],
  ['物理', (id) => towerProfile(id).damage === 'physical'],
  ['魔法', (id) => towerProfile(id).damage === 'magic'],
] as const satisfies ReadonlyArray<[string, (id: TowerKind) => boolean]>

const enemyFilters = [
  ['全部', () => true],
  ['飞行', (id) => enemyProfile(id).layer === 'air'],
  ['物抗', (id) => enemyProfile(id).physical > 0],
  ['魔抗', (id) => enemyProfile(id).magic > 0],
  ['甲盾', (id) => !!(ENEMIES[id].armor || ENEMIES[id].shield)],
] as const satisfies ReadonlyArray<[string, (id: EnemyKind) => boolean]>

function filterStrip<K extends string>(
  label: string,
  filters: ReadonlyArray<readonly [string, (id: K) => boolean]>,
  choice?: string,
) {
  const [active, accepts] = filters.find(([text]) => text === choice) ?? filters[0]
  const buttons = filters.map(
    ([text]) =>
      `<button type="button" data-act="fb-filter" data-choice="${text}" aria-pressed="${text === active}">${text}</button>`,
  )
  return {
    accepts,
    strip: `<div class="fb-choices fb-filters" role="group" aria-label="${label}">${buttons.join('')}</div>`,
  }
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
    <div class="fb-tower-traits">${towerMarks(id)}</div>
    <p class="tower-stages">出战关卡 ${stages.join('、')}</p>
    <p class="tower-costs"><span>${pic('coin')} 建造 ${ranks[0].cost}</span> · <span>升二级 ${ranks[1].cost}</span> · <span>升三级 ${ranks[2].cost}</span></p>
    <p class="tower-stats">${id === 'fan' ? `范围 ${range}` : `<span>伤害 ${damage}</span> · <span>射程 ${range}</span>`}</p>
    ${id === 'fan' ? '' : `<p>间隔 ${interval} 秒</p>`}
    <button type="button" class="fb-read" ${to('towers', id)} aria-label="查${name}的用法与克制"><span>看用法</span>${icon('arrow')}</button>
  </article>`
}

function towers(choice?: string) {
  const { strip, accepts } = filterStrip('按目标或伤害选塔', towerFilters, choice)
  const lesson = link('how', 'armor')
  const cover =
    choice === '对空' || choice === '物理'
      ? face(
          portrait('medic', LEVELS[5], 'pod', true),
          '追着露珠医打',
          '豆荚连射能对空，物理攻击绕开魔抗。',
          lesson,
        )
      : choice === '魔法'
        ? face(
            portrait('turtle', LEVELS[0], 'bell'),
            '对付物抗用魔法',
            '霜铃花先把龟队拖在弯道里，再让周围的塔一起打。',
            lesson,
          )
        : face(
            portrait('nut3', LEVELS[2], 'nut'),
            '先看炮口朝哪儿',
            '地空塔能拦飞行小兽。仅地塔就算炸到它脚下，也伤不到它。',
            lesson,
          )
  return spread(
    'towers',
    cover,
    heading('防御塔谱') + strip + TOWER_IDS.filter(accepts).map(towerRow).join(''),
  )
}

function enemies(choice?: string) {
  const { strip, accepts } = filterStrip('按飞行或防御找小兽', enemyFilters, choice)
  const lesson = link('how', 'armor')
  const cover =
    choice === '飞行' || choice === '魔抗'
      ? face(
          portrait('medic', LEVELS[5], 'pod', true),
          '认准羽毛再开火',
          '能打到才有伤害。露珠医有魔抗，优先用能对空的物理塔。',
          lesson,
        )
      : choice === '物抗'
        ? face(
            portrait('moth', LEVELS[9], 'prism', true),
            '蛾王也有物抗',
            '逐光盏能对空，又能避开物抗。点亮它还能帮远塔加速。',
            lesson,
          )
        : choice === '甲盾'
          ? face(
              portrait('crab', LEVELS[6], 'snail'),
              '先看蓝盾还剩多少',
              '护盾耗光才扣血。铆钉螺的护甲却能挡下每一发直击。',
              lesson,
            )
          : face(
              portrait('turtle', LEVELS[2], 'snail'),
              '两种硬壳，两种打法',
              '岩甲龟怕魔法，铆钉螺怕重击。点开小兽，看看每一发伤害去了哪儿。',
              lesson,
            )
  const specimens = ENEMY_IDS.filter(accepts)
    .map(
      (id) => `<article class="catalog">
    <button type="button" class="fb-specimen" ${to('enemies', id)}>
      ${pic(id)}<strong>${ENEMIES[id].name}</strong><small>${enemyMarks(id)}</small><small>${trait(id)}</small>
    </button>
  </article>`,
    )
    .join('')
  return spread(
    'enemies',
    cover,
    `${heading('林间小兽')}${strip}<div class="fb-specimens">${specimens}</div>`,
  )
}

function stages() {
  const { chapter, title } = stageInfo(LEVELS[0].id)
  const waves = LEVELS.reduce((n, level) => n + level.waves.length, 0)
  const cover = face(
    portrait('map', LEVELS[9], 'pennant'),
    chapter.name,
    `${title}共 ${LEVELS.length} 关、${waves} 波。羽毛标出第一次要防空的波次。`,
    link('how', 'waves'),
  )
  const stations = LEVELS.map((level) => {
    const air = firstFlight(level)
    return `<button type="button" class="fb-station" ${to('stages', level.id)}>
      ${thumb(level)}<b>${order(level)}</b>
      <strong>${level.name}</strong>
      <span>${level.available.map((kind) => pic(kind)).join('')}<small>${level.waves.length} 波</small></span>
      ${air ? `<small class="fb-flight">${sigil('air')}第 ${air} 波起防空</small>` : ''}
    </button>`
  }).join('')
  return spread('stages', cover, `${heading('从草甸到古树')}<div class="fb-stations">${stations}</div>`)
}

function heroes() {
  const cover = face(
    portrait('guo', LEVELS[4]),
    '守灯英雄',
    '普攻守终点，大招能支援全场。四人都能对空，追踪炫彩时都休战。',
    link('how', 'guard'),
  )
  const cast = HERO_IDS.map(
    (id) => `<button type="button" class="fb-hero" ${to('heroes', id)}>
    ${pic(id, '', true)}<strong>${HERO_NAMES[id]}</strong>
    <small>${sigil(heroDamage(id))}${damageName(heroDamage(id))}普攻 · ${special(id).name}</small>
  </button>`,
  ).join('')
  return spread('heroes', cover, `${heading('四位守灯人')}<div class="fb-cast">${cast}</div>`)
}

/** 只绘制当前书签。切换示例或筛选不增加返回层数。 */
export function guide(tab: string, choice?: string) {
  switch (sectionFor(tab)) {
    case 'how':
      return introduction(choice)
    case 'towers':
      return towers(choice)
    case 'enemies':
      return enemies(choice)
    case 'stages':
      return stages()
    case 'heroes':
      return heroes()
  }
}
