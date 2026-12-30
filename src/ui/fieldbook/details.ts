import { HEROES, HERO_NAMES } from '../../camp/heroes'
import { ENEMIES, LEVELS, TOWERS } from '../../core/content'
import { AWM_SNIPE, GUARD_ATTACKS, guardDescription, HERO_COOLDOWN, HERO_IDS } from '../../core/hero'
import { type EnemyKind, HZ, type Level, type Rank, type TowerKind } from '../../core/types'
import { towerArt } from '../../rendering/atlas'
import { icon, pic } from '../icons'
import { battlefield } from './battlefield'
import {
  type Entry,
  face,
  grades,
  heading,
  link,
  order,
  paragraph,
  portrait,
  spread,
  thumb,
  to,
  trait,
} from './book'
import { counters, enemyNotes, heroNotes, heroTargets, towerNotes } from './counters'
import { compare, firstHit } from './hits'
import { special } from './pages'
import { encounters, firstHabitat, sharedStages } from './stages'
import { type Topic, topics } from './topics'

function recommended(entry: Extract<Entry, { section: 'towers' | 'enemies' }>) {
  const fromTower = entry.section === 'towers'
  return counters
    .filter((pair) => entry.id === (fromTower ? pair.tower : pair.enemy))
    .map(({ tower, enemy, reason }) => {
      const id = fromTower ? enemy : tower
      const name = fromTower ? ENEMIES[enemy].name : TOWERS[tower].name
      const stages = sharedStages(tower, enemy).map(order).join('、')
      return `<button type="button" class="fb-match" ${to(fromTower ? 'enemies' : 'towers', id)}>
        ${pic(id)}<span><strong>${name}</strong><small>第 ${stages} 关</small><span>${reason}</span></span>${icon('arrow')}
      </button>`
    })
    .join('')
}

function location(level: Level, enemy?: EnemyKind) {
  const encounter = enemy && encounters(level).find((e) => e.kind === enemy)
  if (enemy && !encounter) return ''
  const title = `第 ${order(level)} 关 · ${level.name}`
  const content = encounter
    ? `${encounter.sources.includes('wave') ? '' : '可能在'}第 ${encounter.waves.join('、')} 波`
    : level.available.map((kind) => TOWERS[kind].name).join('、')
  return `<button type="button" class="fb-location" ${to('stages', level.id, encounter?.waves[0])}>
    ${thumb(level)}<span><strong>${title}</strong><small>${content}</small></span>${icon('arrow')}
  </button>`
}

function rankTable(id: TowerKind) {
  const { name, ranks } = TOWERS[id]
  function stat(title: string, value: (rank: Rank, index: number) => string | number | undefined) {
    return `<tr><th scope="row">${title}</th>${ranks.map((r, i) => `<td>${value(r, i)}</td>`).join('')}</tr>`
  }
  const rows = [
    stat('本级花费', (r) => r.cost),
    stat('累计金币', (_, i) => ranks.slice(0, i + 1).reduce((sum, r) => sum + r.cost, 0)),
    stat(id === 'fan' ? '加速范围' : '射程', (r) => r.range),
  ]
  if (id !== 'fan') {
    rows.push(
      stat('直接伤害', (r) => r.damage),
      stat('间隔 / 秒', (r) => +(r.interval / HZ).toFixed(2)),
    )
  }
  if (ranks[0].radius) rows.push(stat('作用半径', (r) => r.radius))
  switch (id) {
    case 'bell':
      rows.push(stat('减速', (r) => `${Math.round(r.slow * 100)}%`))
      break
    case 'wax':
      rows.push(stat('每秒灼伤', (r) => r.burn))
      break
    case 'volt':
      rows.push(stat('最多命中', (r) => `${r.chain} 只`))
      break
    case 'quill':
      rows.push(stat('最多穿透', (r) => `${r.pierce} 只`))
      break
    case 'fan':
      rows.push(stat('邻塔加速', (r) => `${Math.round((r.boost ?? 0) * 100)}%`))
      break
    case 'prism':
      rows.push(stat('余光 / 秒', (r) => (r.relay ?? 0) / HZ))
      break
  }
  return `<table class="fb-ranks" aria-label="${name}三级对照">
    <thead><tr><th scope="col">塔级</th>
    ${grades.map((n) => `<th scope="col">${pic(towerArt(id, n))}${['建造', '升二级', '升三级'][n - 1]}</th>`).join('')}
    </tr></thead><tbody>${rows.join('')}</tbody></table>`
}

function towerPage(entry: Extract<Entry, { section: 'towers' }>) {
  const { id } = entry
  const available = LEVELS.filter((l) => l.available.includes(id))
  const { name, role } = TOWERS[id]
  const { technique, pitfall } = towerNotes[id]
  const cover = face(
    portrait(towerArt(id, 3), available[0]),
    name,
    role,
    `<p class="fb-aside">${technique}</p>`,
  )
  const body = `${paragraph('什么时候不合适', pitfall)}
    ${heading('三级对照')}
    ${rankTable(id)}
    ${heading(id === 'fan' ? '给邻塔加速，帮忙拦截' : '适合对付谁')}
    ${recommended(entry)}
    ${heading('在哪关能建')}
    ${available.map((level) => location(level)).join('')}
    ${link('how', id === 'prism' || id === 'fan' ? 'light' : id === 'wax' ? 'armor' : 'focus')}`
  return spread('towers', cover, body, entry)
}

function enemyPage(entry: Extract<Entry, { section: 'enemies' }>) {
  const { id } = entry
  const { name, hp, speed, leak, gold, shield, armor } = ENEMIES[id]
  const { threat, response } = enemyNotes[id]
  const helpers = HERO_IDS.filter((hero) => heroTargets[hero].includes(id))
  const cover = face(
    portrait(id, firstHabitat(id)),
    name,
    trait(id),
    `<dl class="fb-facts">
      <div><dt>基础生命</dt><dd>${hp}</dd></div>
      <div><dt>基础速度</dt><dd>${speed}</dd></div>
      <div><dt>护甲</dt><dd>${armor ?? 0}</dd></div>
      <div><dt>护盾</dt><dd>${shield ?? 0}</dd></div>
      <div><dt>拦下得金</dt><dd>+${gold}</dd></div>
      <div><dt>越线扣灯</dt><dd>−${leak}</dd></div>
    </dl>`,
  )
  const related =
    id === 'bud' ? (['spore', 'moth'] as const) : id === 'moth' || id === 'spore' ? (['bud'] as const) : []
  const body = `${heading('为什么难拦')}
    <p>${threat}</p>${paragraph('抓住时机', response)}
    <button type="button" class="fb-seal" ${to('hits', id)}>${icon('crosshair')}首击对照${icon('arrow')}</button>
    ${heading('用哪座塔拦')}
    ${recommended(entry)}
    ${heading('谁能帮忙')}
    <div class="fb-links">${helpers.map((hero) => link('heroes', hero)).join('')}</div>
    ${related.length ? `${heading(id === 'bud' ? '从哪里冒出来' : '还要拦住')}<div class="fb-links">${related.map((kind) => link('enemies', kind)).join('')}</div>` : ''}
    ${heading(id === 'bud' ? '可能在哪波出现' : '在哪波遇见')}
    ${LEVELS.map((level) => location(level, id)).join('')}
    ${link('how', 'armor')}`
  return spread('enemies', cover, body, entry)
}

function heroPage(entry: Extract<Entry, { section: 'heroes' }>) {
  const { id } = entry
  const { title, line } = HEROES[id]
  const { timing, pitfall } = heroNotes[id]
  const attack = special(id)
  const cover = face(
    portrait(id === 'king' ? 'king-awm' : `${id}Skill`, LEVELS[id === 'king' ? 9 : 4]),
    HERO_NAMES[id],
    title,
    `<p class="fb-aside">${line}</p>`,
  )
  const crab = firstHit('crab', AWM_SNIPE.power)
  const body = `${heading('守灯招式')}
    ${paragraph(`普攻 · ${GUARD_ATTACKS[id].name}`, guardDescription(id))}
    ${paragraph(`大招 · ${attack.name}`, attack.description)}
    <p>进攻时点底部头像或按 J，优先对点名的小兽出招。冷却 ${HERO_COOLDOWN / HZ} 秒。追踪炫彩时英雄休战。</p>
    ${id === 'king' ? paragraph('这一枪扣了多少血', `AWM 的 ${AWM_SNIPE.power} 是理论单发。先减护甲，再削护盾，剩下才扣血。打满盾玻璃螯会削盾 ${crab.shield}、扣血 ${crab.damage}。战场分开报削盾和实际扣血，扣血最多到剩余生命。`) : ''}
    ${heading('什么时候出招')}
    <p>${timing}</p>${paragraph('出招的限制', pitfall)}
    <div class="fb-links">${heroTargets[id].map((kind) => link('enemies', kind)).join('')}</div>
    ${paragraph('出战关卡', `${id === 'king' ? '从「星冠降临」免费招募后，' : ''}第一章各关都能出战。首次普攻或主动出招后，本局守灯人就固定了。`)}
    ${link('how', 'guard')}`
  return spread('heroes', cover, body, entry)
}

function relatedTo(id: Topic) {
  switch (id) {
    case 'build':
      return [link('towers', 'pod'), link('towers', 'nut'), link('towers', 'bell')]
    case 'crystal':
      return [link('how', 'focus'), link('how', 'light')]
    case 'light':
      return [link('towers', 'prism'), link('towers', 'fan')]
    case 'focus':
      return [link('enemies', 'medic'), link('enemies', 'moth'), link('how', 'crystal')]
    case 'armor':
      return [
        link('enemies', 'turtle'),
        link('enemies', 'snail'),
        link('enemies', 'crab'),
        link('towers', 'wax'),
      ]
    case 'guard':
      return HERO_IDS.map((hero) => link('heroes', hero))
    case 'waves':
      return [link('how', 'build'), link('how', 'guard')]
    case 'keys':
      return [link('how', 'focus'), link('how', 'light')]
  }
}

export function detail(entry: Entry) {
  switch (entry.section) {
    case 'towers':
      return towerPage(entry)
    case 'enemies':
      return enemyPage(entry)
    case 'heroes':
      return heroPage(entry)
    case 'hits':
      return compare(entry)
    case 'stages':
      return battlefield(entry)
    case 'how': {
      const { title, hint, art, notes } = topics[entry.id]
      const cover = face(portrait(art), title, hint)
      const body = notes.map(([key, copy]) => paragraph(key, copy)).join('')
      return spread(
        'how',
        cover,
        `${body}${heading('接着翻')}<div class="fb-links">${relatedTo(entry.id).join('')}</div>`,
        entry,
      )
    }
  }
}
