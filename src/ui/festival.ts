import { CHARGE_AMOUNTS, type Collection, nobleLevel } from '../camp/collection'
import { AWM_SNIPE, GUARD_ATTACKS, guardDescription, HERO_COOLDOWN } from '../core/hero'
import { HZ } from '../core/types'
import { icon, pic } from './icons'
import { closePanel, crown, storyButton } from './squad'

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
  const CTA = !firstGift
    ? '<button class="royal-action" data-act="first-gift" aria-describedby="first-gift-details">免费领取</button>'
    : hero === 'king'
      ? '<button class="royal-action" data-act="heroes" data-hero="king">查看我的英雄</button>'
      : `<button class="royal-action" data-act="king-equip">${nextGame ? '下局出战' : '设为出战'}</button>`
  return royalScene(
    `
    <div class="royal-brow"><span>${claimed ? '星冠加冕' : '首期超级活动'}</span>${claimed ? '金色英雄入队' : '星冠降临'}</div>
    <button class="event-letter" data-act="bulletin">活动公告${icon('arrow')}</button>
    ${poseArt(pose)}
    ${claimed ? `<div aria-hidden="true" class="crown-burst">${crown}</div>` : ''}
    <div class="royal-copy">
      <span class="gilded">${firstGift ? '金色英雄' : '星冠首礼 · 金色英雄'}</span>
      ${headline()}
      <p class="royal-saying">${claimed ? '王冠落定，魔王郭加入小队！' : '“一半已是魔王？今夜，我要加冕！”'}</p>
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

export function bulletin(s: Collection) {
  return royalScene(
    `
    <div class="royal-brow"><span>营地公告</span>第一期</div>
    ${poseArt('awm')}
    <div class="letter">
      <div class="letter-seal">${crown}超级活动第一期</div>
      <h3>星冠降临</h3>
      <div class="letter-text" tabindex="0">
        <p class="read-only-letter" role="status"></p>
        <p>徐教授的粉笔还没落下，歪歪的纸王冠就亮了。玫瑰从星灯里开出来，唐王郭把披风一甩。</p>
        <blockquote>“这回，谁也别把魔字改成唐！”</blockquote>
        <h4>首充 6 元礼 · 本期免费领取</h4>
        <p>金色英雄魔王郭，每个小队限领一次。M14 自动守灯，点底部英雄头像释放 AWM 大招。</p>
        <p><b>M14 步枪</b> ${guardDescription('king')}<br><b>AWM 狙击</b> ${AWM_SNIPE.description}冷却 ${HERO_COOLDOWN / HZ} 秒。</p>
        <p>贵族兑换不占用首礼名额。${import.meta.env.MODE === 'guest' ? '关闭页面后访客进度将清空。' : '小队仅保存在本机，游客和账号各自领取。'}</p>
      </div>
      <div class="letter-actions">
        ${storyButton('king')}
        <button data-act="festival" class="royal-action">${s.firstGift ? '回看活动' : '查看首礼'}${icon('arrow')}</button>
      </div>
    </div>`,
    'bulletin pose-awm',
    '活动公告 · 星冠降临',
  )
}

export function chargeConfirm(s: Collection, amount: number, message = '') {
  const first = !s.firstGift
  const next = nobleLevel({ ...s, points: s.points + amount })
  const earn = next - nobleLevel(s)
  const info = earn ? `升至 V${next}，星露 +${earn}` : `贵族 V${next} · 成长值 +${amount}`
  return royalScene(
    `<div class="royal-prompt">
    ${first ? pic('king', 'gift-hero', true) : crown}
    <h3>${first ? '免费招募魔王郭' : `贵族礼包 · ${amount} 成长值`}</h3>
    ${first ? '<p class="gift-name">金色英雄 · M14 普攻与 AWM 大招</p>' : ''}
    <p>${first && earn ? `成长值 +${amount} · ` : ''}${info}</p>
    <p class="gift-cost" id="gift-terms">无需付款 <strong>¥0.00</strong><small>${import.meta.env.MODE === 'guest' ? '当前为访客，刷新后进度清空' : '奖励仅保存在本机的当前小队'}</small></p>
    <div class="royal-answers">
      <button data-act="charge-cancel" class="royal-back">取消</button>
      <button data-act="charge-confirm" class="royal-action" aria-describedby="gift-terms" data-amount="${amount}" data-revision="${s.revision}">免费领取</button>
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
