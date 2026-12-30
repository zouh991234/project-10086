import { HERO_NAMES } from '../../camp/heroes'
import { ENEMIES, TOWERS } from '../../core/content'
import { AWM_SNIPE } from '../../core/hero'
import { type EnemyKind, TOWER_IDS, type TowerKind } from '../../core/types'
import { towerArt } from '../../rendering/atlas'
import { icon, pic } from '../icons'
import { type Entry, face, grades, heading, order, portrait, spread, to } from './book'
import { firstHabitat, sharedStages } from './stages'

/** 仅对照满状态、未标记目标的单次直接命中。范围、持续效果和攻速不计在这一发里。 */
export function firstHit(kind: EnemyKind, power: number) {
  const enemy = ENEMIES[kind]
  const direct = Math.max(1, power - (enemy.armor ?? 0))
  const shield = Math.min(direct, enemy.shield ?? 0)
  const damage = Math.min(enemy.hp, direct - shield)
  return { armor: power - direct, shield, damage }
}

type Comparison = Extract<Entry, { section: 'hits' }>

function impact({ id, grade }: Comparison, attacker: TowerKind | 'king') {
  const hero = attacker === 'king'
  const power = hero ? AWM_SNIPE.power : TOWERS[attacker].ranks[grade - 1].damage
  const { armor, shield, damage } = firstHit(id, power)
  const unused = power - armor - shield - damage
  const name = hero ? `${HERO_NAMES.king} · AWM` : TOWERS[attacker].name
  const sprite = hero ? pic('king', '', true) : pic(towerArt(attacker, grade))
  const source = hero ? '全场单发' : `第 ${sharedStages(attacker, id).map(order).join('、')} 关`
  return `<button type="button" class="fb-impact" ${to(hero ? 'heroes' : 'towers', attacker)}>
    ${sprite}<span><strong>${name}</strong><small>${source}</small>
      <span class="fb-bar" aria-hidden="true">
        <i style="flex:${armor}"></i><i style="flex:${shield}"></i><i style="flex:${damage}"></i><i style="flex:${unused}"></i>
      </span>
      <span class="fb-breakdown"><span>威力 ${power}</span>${armor ? `<span>护甲挡 ${armor}</span>` : ''}${shield ? `<span>削盾 ${shield}</span>` : ''}<b>扣血 ${damage}</b>${unused ? `<span>溢出 ${unused}</span>` : ''}</span>
    </span>${icon('arrow')}
  </button>`
}

export function compare(entry: Comparison) {
  const { id, grade } = entry
  const { name, hp, armor, shield } = ENEMIES[id]
  const cover = face(
    portrait(id, firstHabitat(id)),
    name,
    `基础生命 ${hp} · 护甲 ${armor ?? 0} · 护盾 ${shield ?? 0}`,
    `<p class="fb-aside">${armor ? '每次直接命中都要减护甲，至少打出 1 点。' : shield ? '蓝条没打空前，只削盾，不扣血。' : '没有护甲或护盾，直接命中就能扣血。'}每条代表这一发的全部威力，灰白段是超过剩余生命的部分。</p>`,
  )
  const choices = grades
    .map(
      (n) =>
        `<button type="button" data-act="fb-grade" data-choice="${n}" aria-pressed="${grade === n}">${n} 级塔</button>`,
    )
    .join('')
  const rows = TOWER_IDS.filter((kind) => kind !== 'fan' && sharedStages(kind, id).length)
    .map((kind) => impact(entry, kind))
    .join('')
  const body = `${heading('首击对照')}
    <p>${shield ? '满血满盾' : '满血'}时，只看第一发直击。未加粉笔标记，不计后续灼伤、跳电或攻速。</p>
    <div class="fb-choices" role="group" aria-label="比较塔级">${choices}</div>
    <div aria-live="polite">${rows}</div>
    ${heading('英雄大招')}
    ${impact(entry, 'king')}
    <p>AWM 的 ${AWM_SNIPE.power} 是理论单发。出招后分开报削盾与实际扣血，扣血不会超过剩余生命。</p>`
  return spread('enemies', cover, body, entry)
}
