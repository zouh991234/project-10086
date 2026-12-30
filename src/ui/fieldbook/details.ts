import { HEROES, HERO_NAMES } from '../../camp/heroes'
import { ENEMIES, LEVELS, TOWERS } from '../../core/content'
import { AWM_SNIPE, GUARD_ATTACKS, guardDescription, HERO_COOLDOWN, HERO_IDS } from '../../core/hero'
import { canHit, enemyProfile, heroDamage } from '../../core/matchups'
import {
  ENEMY_IDS,
  type EnemyKind,
  HZ,
  type Level,
  type Rank,
  TOWER_IDS,
  type TowerKind,
} from '../../core/types'
import { towerArt } from '../../rendering/atlas'
import { icon, pic } from '../icons'
import { counterTowers, damageName, sigil } from '../matchup-ui'
import { battlefield, relayMap } from './battlefield'
import {
  type Entry,
  enemyMarks,
  face,
  grades,
  heading,
  link,
  order,
  paragraph,
  spread,
  targetLink,
  thumb,
  to,
  towerMarks,
} from './book'
import { counters, enemyNotes, heroNotes, heroTargets, towerNotes } from './counters'
import { compare, hitSummary } from './hits'
import { portrait } from './illustrations'
import { special } from './pages'
import { encounters, firstHabitat, fullHealth, sharedStages } from './stages'
import { firstHit } from './strike'
import { type Topic, topics } from './topics'

// 关卡决定谁能相遇，战斗规则决定能否出手。手写打法只补充时机，不能用来筛掉其余候选。
function pair(tower: TowerKind, enemy: EnemyKind, fromTower: boolean, level?: Level) {
  const stages = sharedStages(tower, enemy)
  if (!stages.length) return ''
  const id = fromTower ? enemy : tower
  const name = fromTower ? ENEMIES[enemy].name : TOWERS[tower].name
  const marks = fromTower ? enemyMarks(enemy) : towerMarks(tower)
  const reason = counters.find((item) => item.tower === tower && item.enemy === enemy)?.reason
  return `<button type="button" class="fb-match${canHit(tower, enemy) ? '' : ' fb-miss'}" ${to(fromTower ? 'enemies' : 'towers', id)}>
    ${pic(id)}<span><strong>${name}</strong> <span class="fb-info">${hitSummary(tower, enemy, level)}</span>
    <small>${marks}${level ? '' : `　第 ${stages.map(order).join('、')} 关`}</small>
    ${reason ? `<span class="fb-note">${reason}</span>` : ''}</span>${icon('arrow')}
  </button>`
}

function enemyChoices(id: EnemyKind, level?: Level) {
  const towers = level ? level.available : TOWER_IDS
  const attacks = level ? counterTowers(level, id) : towers.filter((tower) => canHit(tower, id))
  const others = towers.filter((tower) => !canHit(tower, id))
  return [...attacks, ...others].map((tower) => pair(tower, id, false, level)).join('')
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
    `${towerMarks(id)}<br>${role} · 建造 ${TOWERS[id].ranks[0].cost} 金`,
    `<p class="fb-aside">${technique}</p>`,
  )
  const targets = ENEMY_IDS.filter((kind) => sharedStages(id, kind).length)
  const blocked = targets.filter((kind) => !canHit(id, kind))
  const alert =
    id !== 'fan' && blocked.length
      ? `<p class="fb-warning">${sigil('air')}打不到${blocked.map((kind) => ENEMIES[kind].name).join('、')}，请补地空塔。</p>`
      : ''
  const body = `${alert}${paragraph('留心', pitfall)}
    ${id === 'prism' ? link('how', 'relay') : ''}
    ${heading('三级对照')}
    ${rankTable(id)}
    ${heading(id === 'fan' ? '靠邻塔拦截' : '同关小兽 · 一级塔首击')}
    ${targets.map((kind) => pair(id, kind, true)).join('')}
    ${heading('在哪关能建')}
    ${available.map((level) => location(level)).join('')}
    ${link('how', id === 'prism' || id === 'fan' ? 'light' : id === 'wax' ? 'armor' : 'focus')}`
  return spread('towers', cover, body, entry)
}

function enemyPage(entry: Extract<Entry, { section: 'enemies' }>) {
  const { id } = entry
  const { name, speed, leak, gold, shield, armor } = ENEMIES[id]
  const level = LEVELS.find((stage) => stage.id === entry.stage)
  const { threat, response } = enemyNotes[id]
  const helpers = HERO_IDS.filter((hero) => heroTargets[hero].includes(id))
  const cover = face(
    portrait(id, level ?? firstHabitat(id), undefined, enemyProfile(id).layer === 'air'),
    name,
    `${enemyMarks(id)}${armor ? ` · 护甲 ${armor}` : ''}${shield ? ` · 护盾 ${shield}` : ''}`,
    `<button type="button" class="fb-seal" ${targetLink('hits', id, level)}>${icon('crosshair')}首击对照${icon('arrow')}</button>
    <dl class="fb-facts">
      <div><dt>${level ? '本关' : '基础'}生命</dt><dd>${fullHealth(id, level)}</dd></div>
      <div><dt>基础速度</dt><dd>${speed}</dd></div>
      <div><dt>拦下得金</dt><dd>+${gold}</dd></div>
      <div><dt>越线扣灯</dt><dd>−${leak}</dd></div>
    </dl>`,
  )
  const related =
    id === 'bud' ? (['spore', 'moth'] as const) : id === 'moth' || id === 'spore' ? (['bud'] as const) : []
  const body = `${heading(level ? `第 ${order(level)} 关 · ${level.name}` : '怎么拦住它？')}
    <p class="fb-lead">${response}</p><p>${threat}</p>
    ${heading('选塔 · 一级塔首击')}
    ${enemyChoices(id, level)}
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
    `${title}<br>${sigil(heroDamage(id))}${damageName(heroDamage(id))}普攻　${sigil('both')}地空`,
    `<p class="fb-aside">${line}</p>`,
  )
  const crab = firstHit('king', 'crab', 1)
  const body = `${heading('守灯招式')}
    ${paragraph(`普攻 · ${GUARD_ATTACKS[id].name}`, guardDescription(id))}
    ${paragraph(`大招 · ${attack.name}`, attack.description)}
    <p>进攻时点底部头像或按 J，优先对点名的小兽出招。冷却 ${HERO_COOLDOWN / HZ} 秒。追踪炫彩时英雄休战。</p>
    ${id === 'king' && crab ? paragraph('这一枪扣了多少血', `AWM 的 ${AWM_SNIPE.power} 是理论单发。先减护甲和物抗，再削护盾。打满盾玻璃螯会削盾 ${crab.shield}、扣血 ${crab.damage}。`) : ''}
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
      return [link('towers', 'prism'), link('towers', 'fan'), link('how', 'relay')]
    case 'relay':
      return [link('towers', 'prism'), link('towers', 'pod'), link('enemies', 'moth')]
    case 'focus':
      return [link('enemies', 'medic'), link('enemies', 'moth'), link('how', 'crystal')]
    case 'armor':
      return [
        link('enemies', 'medic'),
        link('enemies', 'moth'),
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
      const cover = face(entry.id === 'relay' ? relayMap() : portrait(art), title, hint)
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
