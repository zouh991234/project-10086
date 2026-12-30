import {
  CHARGE_AMOUNTS,
  type Collection,
  campDay,
  cardStatus,
  dailyDew,
  FRAMES,
  type FrameId,
  hasFrame,
  NOBLE_THRESHOLDS,
  nobleLevel,
} from '../camp/collection'
import { artUrl } from '../platform/images'
import { icon, pic } from './icons'
import { crown, hallHeader } from './squad'

export type NobleTab = 'nobles' | 'noble-card' | 'noble-frames' | 'noble-code'

function levelBenefits(i: number) {
  const gift = FRAMES.find((f) => i > 0 && !f.cost && f.level === i)
  const perk = gift ? ` · ${gift.name}框` : ''
  return `首胜 ${dailyDew(i)} 星露${perk}`
}

function ranks(s: Collection, n: number) {
  const next = NOBLE_THRESHOLDS[n + 1]
  const total = next ? Math.floor((100 * s.points) / next) : 100
  return `<div class="rank-columns">
    <div class="rank-current">
      <h3>${crown}${n === 10 ? '星冠满阶' : `成长值 ${s.points}`}</h3>
      <div class="rank-track"><i style="width:${total}%"></i></div>
      <p>${next ? `再得 ${next - s.points} 点成长值升至 V${n + 1}` : s.redeemed ? 'V10 · 兑换已生效' : 'V10 · 已达最高等级'}</p>
      <p>每升一级得 1 星露。${s.firstGift ? '魔王郭已入队。' : '首礼免费送魔王郭。'}</p>
      <div class="sim-options">${CHARGE_AMOUNTS.filter((a) => (s.firstGift ? !!next : a === 6))
        .map(
          (amount) =>
            `<button class="squad-primary" data-act="noble-pay" data-amount="${amount}">${s.firstGift ? `+${amount} 成长值` : '免费领首礼'}</button>`,
        )
        .join('')}</div>
      <small>${s.firstGift ? (next ? '成长礼包可免费领取' : '星冠名片框已解锁') : '首礼每支小队限领一次'}</small>
    </div>
    <div class="rank-list" role="list" tabindex="0" aria-label="贵族等级与权益">
      ${NOBLE_THRESHOLDS.map((cost, i) => {
        const current = n === i
        return `<div class="rank-line${current ? ' here' : ''}" role="listitem" aria-current="${current}">
          <b>V${i}</b><span>${i ? `${cost} 点` : '起点'}</span><span>${levelBenefits(i)}</span>${i <= n ? icon('check') : icon('lock')}
        </div>`
      }).join('')}
    </div>
  </div>`
}

function month(s: Collection, n: number, now: number, c: ReturnType<typeof cardStatus>) {
  const today = s.lastWin === Math.max(campDay(now), s.lastDay)
  return `<div class="moon-columns">
    <article class="moon-card">
      <div class="moon-emblem">${pic('star')}</div>
      <h3>星露月卡</h3>
      <p>${s.card ? `${c.active ? `还剩 ${c.remaining} 天` : '本期已结束'} · 已领 ${c.claimed} / 30 份` : '每日 1 星露 · 30 天'}</p>
      ${c.available ? `<button data-act="card-claim" class="squad-primary">领取 ${c.available} 星露</button>` : ''}
      ${c.active ? (!c.available ? '<button class="squad-primary" disabled>今日已领</button>' : '') : `<button data-act="card-open" class="squad-primary">${s.card ? '免费再开一期' : '免费开通'}</button>`}
    </article>
    <div class="moon-guide">
      <h3>攒星露，换名片框</h3>
      <p><span data-daily>${today ? '今日首胜已领取' : `今天首次胜利得 ${dailyDew(n)} 星露`}</span>。每位英雄第一次守住每一关，另得 1 星露。</p>
      <p>月卡从开通当天起，每天可领 1 星露，北京时间零点更新。漏领可补，到期后手动再开会自动补发。</p>
      <button class="squad-link" data-act="noble-frames">看看名片框 ${icon('arrow')}</button>
    </div>
  </div>`
}

// 补发星露可能晚于玩家打开名片或成长页。只更新受影响的读数和兑换按钮，保留输入与焦点。
export function refreshDew(panel: HTMLElement, state: Collection) {
  const amount = panel.querySelector('[data-dew]')
  if (!amount) return
  amount.textContent = String(state.dew)
  const daily = panel.querySelector('[data-daily]')
  if (daily && state.lastWin === Math.max(campDay(Date.now()), state.lastDay))
    daily.textContent = '今日首胜已领取'
  for (const choice of panel.querySelectorAll<HTMLButtonElement>('.frame-card[data-price]'))
    choice.disabled = state.dew < Number(choice.dataset.price)
}

function frames(s: Collection, portrait: string) {
  return `<div class="frame-grid">${FRAMES.map((f) => {
    const mine = hasFrame(s, f.id)
    const wearing = s.frame === f.id
    const disabled = wearing || (!mine && (!f.cost || f.cost > s.dew))
    const price = !mine && f.cost ? ` data-price="${f.cost}"` : ''
    const label = wearing ? '佩戴中' : mine ? '佩戴' : f.cost ? `${f.cost} 星露` : `V${f.level} 解锁`
    return `<button class="frame-card" data-act="frame-pick" data-frame="${f.id}"${price} ${disabled ? 'disabled' : ''} aria-pressed="${wearing}">
        <span class="player-portrait">${portrait}</span>
        <span>${f.name}<small>${label}</small></span>
      </button>`
  }).join('')}</div>`
}

function voucher(s: Collection) {
  const max = nobleLevel(s) === 10
  return `<div class="redeem">
    ${crown}
    <label for="noble-code">贵族兑换码</label>
    <div><input id="noble-code" type="text" autocomplete="off" spellcheck="false" maxlength="48" autocapitalize="characters" placeholder="请输入兑换码" ${max ? 'disabled' : ''}>
      <button data-act="code-apply" class="squad-primary" ${max ? 'disabled' : ''}>${max ? '已满阶' : '兑换'}</button></div>
    <p>${s.redeemed ? '兑换成功，贵族 V10 已生效。' : '使用星冠兑换码可直升 V10。'}兑换不影响魔王郭首礼。</p>
  </div>`
}

function buyFrame(s: Collection, id: FrameId, portrait: string) {
  const f = FRAMES.find((item) => item.id === id)
  if (!f) return frames(s, portrait)
  return `<div class="redeem buy" data-frame="${id}">
    <span class="player-portrait">${portrait}</span>
    <h3>用 ${f.cost} 星露换取「${f.name}」？</h3>
    <p>兑换完成后会直接戴上，可随时更换。</p>
    <div><button class="squad-link" data-act="noble-frames">取消</button>
    <button data-act="frame-confirm" data-frame="${id}" class="squad-primary">确认兑换</button></div>
  </div>`
}

export function nobles(s: Collection, tab: NobleTab, portrait: string, message = '', frame?: FrameId) {
  const n = nobleLevel(s)
  const now = Date.now()
  const card = cardStatus(s, now)
  const tabs = [
    ['nobles', '贵族', crown],
    ['noble-card', '月卡', pic('star')],
    ['noble-frames', '名片框', `<span class="hall-frame">${pic(s.hero, '', true)}</span>`],
    ['noble-code', '兑换码', pic('map')],
  ] as const
  const content =
    tab === 'nobles'
      ? ranks(s, n)
      : tab === 'noble-card'
        ? month(s, n, now, card)
        : tab === 'noble-code'
          ? voucher(s)
          : frame
            ? buyFrame(s, frame, portrait)
            : frames(s, portrait)
  return `<section class="squad-shell guardhall nobles" data-tab="${tab}" style="background-image:url('${artUrl('lodge')}')">
    ${hallHeader(`<span class="hall-title">小队成长</span>${crown}贵族 V${n}`, `<span class="dew">星露 <b data-dew>${s.dew}</b></span>`)}
    <nav class="noble-tabs" aria-label="小队成长">${tabs
      .map(([key, name, mark]) => {
        const claim = key === 'noble-card' && card.available
        return `<button data-act="${key}" aria-pressed="${tab === key}"${claim ? ` aria-label="月卡，可领 ${card.available} 星露"` : ''}>
          ${mark}${name}${claim ? '<i class="unread" aria-hidden="true"></i>' : ''}
        </button>`
      })
      .join('')}</nav>
    <div class="hall-book">
      <div class="noble-content" tabindex="0" role="region" aria-label="${tabs.find(([key]) => key === tab)?.[1]}">${content}</div>
    </div>
    <div class="squad-note" role="status">${message}</div>
  </section>`
}
