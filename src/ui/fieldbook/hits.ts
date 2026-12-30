import { HERO_NAMES } from '../../camp/heroes'
import { ENEMIES, LEVELS, TOWERS } from '../../core/content'
import { AWM_SNIPE } from '../../core/hero'
import { enemyProfile, strikePower } from '../../core/matchups'
import { type EnemyKind, type Grade, type Level, TOWER_IDS, type TowerKind } from '../../core/types'
import { towerArt } from '../../rendering/atlas'
import { icon, pic } from '../icons'
import { damageName, sigil } from '../matchup-ui'
import { enemyMarks, type Entry, face, grades, heading, order, spread, to } from './book'
import { portrait } from './illustrations'
import { firstHabitat, fullHealth, habitats, sharedStages } from './stages'
import { firstHit, missReason, resistanceName } from './strike'

type Comparison = Extract<Entry, { section: 'hits' }>

/** 同列先看这一发扣掉的血或盾，再看少掉的点数。仅地和辅助不能当成一次零伤害。 */
export function hitSummary(tower: TowerKind, kind: EnemyKind, level?: Level) {
  const shot = firstHit(tower, kind, 1, level)
  if (!shot) return missReason(tower)
  const lines = []
  if (shot.shield) lines.push(`削盾 ${shot.shield}`)
  if (shot.damage) lines.push(`扣血 ${shot.damage}`)
  if (shot.armor) lines.push(`护甲挡 ${shot.armor} 点`)
  if (shot.resisted) lines.push(`${resistanceName(shot.type)}挡 ${shot.resisted} 点`)
  return lines.map((text) => `<span>${text}</span>`).join(' ')
}

function stagePicker(kind: EnemyKind, selected?: Level) {
  const places = habitats(kind).map(
    (level) =>
      `<option value="${level.id}"${level === selected ? ' selected' : ''}>第 ${order(level)} 关 · ${level.name}</option>`,
  )
  return `<label class="fb-scope">
    ${pic('map')}<select class="fb-habitat" aria-label="按出场关卡比较防御塔">
      <option value="">所有同关塔 · 基础生命</option>${places.join('')}
    </select>
  </label>`
}

// 所有色带共用一把尺。满格取本页最大单发威力，不能把伤害相差十倍的两发都画满。
function impact(kind: EnemyKind, attacker: TowerKind | 'king', grade: Grade, scale: number, level?: Level) {
  const hero = attacker === 'king'
  const name = hero ? `${HERO_NAMES.king} · AWM` : TOWERS[attacker].name
  const sprite = hero ? pic('king', '', true) : pic(towerArt(attacker, grade))
  const attrs = hero ? to('heroes', attacker) : to('towers', attacker)
  const stages = hero || level ? '' : `第 ${sharedStages(attacker, kind).map(order).join('、')} 关`
  const shot = firstHit(attacker, kind, grade, level)
  if (!shot) {
    if (hero) throw new Error('守灯英雄应当能对地空目标出招')
    return `<button type="button" class="fb-impact fb-miss" ${attrs}>
      ${sprite}<span><strong>${name}</strong> ${attacker === 'fan' ? '' : '仅地，'}${missReason(attacker)}${stages ? `<small>${stages}</small>` : ''}</span>
      ${icon('arrow')}
    </button>`
  }
  const { type, power, armor, rate, resisted, shield, damage, overflow } = shot
  const loss = rate ? `<span>${resistanceName(type)} ${rate}% 挡 ${resisted}</span>` : ''
  const burn = attacker === 'wax' ? TOWERS.wax.ranks[grade - 1].burn : undefined
  const burnNote = burn
    ? `<small>另有每秒 ${strikePower(burn, 'magic', kind, true, true)} 点灼伤，绕过护甲。</small>`
    : ''
  const parts = [armor, resisted, shield, damage, overflow].map(
    (value) => `<i style="width:${(value / scale) * 100}%"></i>`,
  )
  return `<button type="button" class="fb-impact" ${attrs}>
    ${sprite}<span>
      <span class="fb-impact-title"><strong>${name}</strong><b>扣血 ${damage}</b></span>
      <span class="fb-bar" aria-hidden="true">${parts.join('')}</span>
      <span class="fb-breakdown">
        <span>${sigil(type)}${damageName(type)}威力 ${power}</span>
        ${armor ? `<span>护甲挡 ${armor}</span>` : ''}${loss}
        ${shield ? `<span class="fb-shield">削盾 ${shield}</span>` : ''}
        ${overflow ? `<span>溢出 ${overflow}</span>` : ''}
      </span>
      ${burnNote}${stages ? `<small>${stages}</small>` : ''}
    </span>${icon('arrow')}
  </button>`
}

export function compare(entry: Comparison) {
  const { id, grade } = entry
  const level = LEVELS.find((item) => item.id === entry.stage)
  const { name, armor, shield } = ENEMIES[id]
  const places = level?.available ?? TOWER_IDS.filter((tower) => sharedStages(tower, id).length)
  const scale = Math.max(AWM_SNIPE.power, ...places.map((tower) => TOWERS[tower].ranks[grade - 1].damage))
  const stats = [`${level ? '本关' : '基础'}生命 ${fullHealth(id, level)}`]
  if (armor) stats.push(`护甲 ${armor}`)
  if (shield) stats.push(`护盾 ${shield}`)
  const cover = face(
    portrait(id, level ?? firstHabitat(id), undefined, enemyProfile(id).layer === 'air'),
    name,
    `${enemyMarks(id)}<br>${stats.join(' · ')}`,
    `<p class="fb-aside">先减护甲，再算对应抗性。${shield ? '蓝盾先吸收伤害，剩下才扣血。' : '超过剩余生命的部分算溢出。'}</p>`,
  )
  const choices = grades
    .map(
      (n) =>
        `<button type="button" data-act="fb-grade" data-choice="${n}" aria-pressed="${grade === n}">${n} 级塔</button>`,
    )
    .join('')
  const rows = places.map((tower) => impact(id, tower, grade, scale, level)).join('')
  const body = `<div class="fb-compare-head">${heading('首击对照')}${stagePicker(id, level)}</div>
    <div class="fb-choices fb-grades" role="group" aria-label="比较塔级">${choices}</div>
    <div aria-live="polite">${rows}</div>
    ${heading('英雄大招')}${impact(id, 'king', grade, scale, level)}
    <p class="fb-edition">满血${shield ? '满盾' : ''}、没有粉笔标记。只看第一发直击，不计攻速、群攻和后续灼伤。追踪炫彩时英雄休战。</p>`
  return spread('enemies', cover, body, entry)
}
