import { CHARGE_AMOUNTS, type Collection, FRAMES, nobleLevel } from '../camp/collection'
import { HERO_NAMES } from '../camp/heroes'
import { AWM_SNIPE, GUARD_ATTACKS, HERO_COOLDOWN } from '../core/hero'
import { heroDamage } from '../core/matchups'
import { HZ } from '../core/types'
import { icon, pic } from './icons'
import { damageName, sigil } from './matchup-ui'
import { closePanel, crown } from './squad'

export type Pose = 'm14' | 'awm'

const embers = Array.from(
  { length: 15 },
  (_, i) =>
    `<i style="--delay:-${(i * 0.43).toFixed(2)}s;left:${(i * 37 + 23) % 95}%;top:${((i * 29 + 7) % 89) + 4}%"></i>`,
).join('')

function royalScene(body: string, variant: string, title: string) {
  return `<section class="royal ${variant}">
    <div class="rose-light" aria-hidden="true">${embers}</div>
    <div class="filigree" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <h2 class="sr-title" id="panel-title">${title}</h2>
    ${body}${closePanel}
  </section>`
}

function poseArt(pose: Pose) {
  return `<div class="hero-flight"><img alt="${pose === 'm14' ? '魔王郭举起白金玫瑰炮，跃身发射金蛋' : '魔王郭披着绣金披风，单膝架镜瞄准红弹'}" src="./art/${pose === 'm14' ? 'king' : 'king-awm'}.webp" draggable="false"/></div>`
}

function swap(pose: Pose) {
  return `<div class="skill-switch" role="group" aria-label="招式预览，M14 自动射击，AWM 手动狙击">
    <div><span>预览</span>${(['m14', 'awm'] as const)
      .map(
        (id) =>
          `<button type="button" data-act="king-pose" data-pose="${id}" aria-pressed="${pose === id}">
        <i aria-hidden="true"></i>${id === 'm14' ? 'M14 普攻' : 'AWM 大招'}
      </button>`,
      )
      .join('')}</div>
    <p aria-live="polite">${pose === 'm14' ? '自动守灯' : '手动狙击'}<span> · ${pose === 'm14' ? `每 ${GUARD_ATTACKS.king.interval / HZ} 秒射击一次` : `单发 ${AWM_SNIPE.power}，冷却 ${HERO_COOLDOWN / HZ} 秒`}</span></p>
  </div>`
}

function headline() {
  return `<img class="king-title" src="./art/royal-title.webp" alt="魔王郭" draggable="false" />`
}

export function festival(s: Collection, pose: Pose, nextGame: boolean, claimed: boolean, message: string) {
  const { firstGift, hero } = s
  const type = heroDamage('king')
  const cue = claimed
    ? nextGame
      ? '本局守灯人不变，可安排下局出战。'
      : `出战人选仍是${HERO_NAMES[hero]}，可在这里换人。`
    : pose === 'm14'
      ? '自动拦截靠近终点的小兽。'
      : '先点名露珠医，再用大招抢在治疗前开枪。'
  const CTA = !firstGift
    ? '<button class="royal-action" data-act="first-gift" aria-describedby="first-gift-details">免费招募</button>'
    : hero === 'king'
      ? '<button class="royal-action" data-act="heroes" data-hero="king">查看我的英雄</button>'
      : `<button class="royal-action" data-act="king-equip">${nextGame ? '下局出战' : '设为出战'}</button>`
  return royalScene(
    `
    <div class="royal-brow"><span>${claimed ? '星冠加冕' : firstGift ? '已招募' : '免费首礼'}</span>${claimed ? '金色英雄入队' : '星冠降临'}</div>
    <button class="event-letter" data-act="bulletin">活动公告${icon('arrow')}</button>
    ${poseArt(pose)}
    ${claimed ? `<div aria-hidden="true" class="crown-burst">${crown}</div>` : ''}
    <div class="royal-copy">
      <span class="gilded">${sigil(type)}${damageName(type)} ${sigil('both')}地空 <b>${pose === 'm14' ? `每发 ${GUARD_ATTACKS.king.power} 点` : `单发 ${AWM_SNIPE.power} 点`}</b></span>
      ${headline()}
      <p class="royal-saying">${cue}</p>
    </div>
    <div class="royal-reward">
      ${CTA}
      <p id="first-gift-details" role="status">${message || (firstGift ? `${hero === 'king' ? (nextGame ? '下局出战' : '正在出战') : '已招募'} · 贵族 V${nobleLevel(s)}` : '无需支付 · 每队限领一次')}</p>
    </div>
    ${swap(pose)}
  `,
    `poster pose-${pose} ${claimed ? 'coronated' : ''}`,
    claimed ? '魔王郭加入小队' : '星冠降临 · 魔王郭',
  )
}

export function chargeConfirm(s: Collection, amount: number, message = '') {
  const first = !s.firstGift
  const current = nobleLevel(s)
  const next = nobleLevel({ ...s, points: s.points + amount })
  const earn = next - current
  const frames = FRAMES.filter((f) => !f.cost && f.level > current && f.level <= next)
  const info = first
    ? `小队成长值 +${amount}${earn ? ` · 星露 +${earn}` : ''}`
    : earn
      ? `升至 V${next}，星露 +${earn}`
      : `贵族 V${next} · 成长值 +${amount}`
  return royalScene(
    `<div class="royal-prompt">
    ${first ? pic('king', 'gift-hero', true) : crown}
    <h3>${first ? '免费招募魔王郭' : `贵族礼包 · ${amount} 成长值`}</h3>
    ${first ? '<p class="gift-name">金色英雄 · M14 普攻与 AWM 大招</p>' : ''}
    <p class="gift-gain">${info}</p>
    ${frames.length ? `<p class="gift-unlock">解锁${frames.map((f) => f.name).join('、')}名片框</p>` : ''}
    <p class="gift-cost" id="gift-terms"><strong>无需付款</strong>${first ? ' · 每队限领一次' : ''}<small>${import.meta.env.MODE === 'guest' ? '当前为访客，刷新后进度清空' : '奖励仅保存在本机的当前小队'}</small></p>
    <div class="royal-answers">
      <button data-act="charge-cancel" class="royal-back">取消</button>
      <button data-act="charge-confirm" class="royal-action" aria-describedby="gift-terms" data-amount="${amount}" data-revision="${s.revision}">${first ? '确认入队' : '免费领取'}</button>
    </div>
    <small role="status">${message}</small>
  </div>`,
    'charge-prompt',
    first ? '免费招募魔王郭' : `领取 ${amount} 成长值`,
  )
}

export function chargeAmount(value?: string) {
  return CHARGE_AMOUNTS.find((n) => String(n) === value)
}
