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

function frameGoal(s: Collection) {
  const missing = FRAMES.filter((f) => !hasFrame(s, f.id))
  // 名片框按价格从低到高登记。星露款都集齐后，才提示下一件等级奖励。
  const frame = missing.find((f) => f.cost) ?? missing[0]
  if (!frame) return { id: s.frame, title: '名片框已集齐', hint: `共 ${FRAMES.length} 款` }
  const hint = !frame.cost
    ? `贵族 V${frame.level} 解锁`
    : s.dew < frame.cost
      ? `还差 ${frame.cost - s.dew} 星露`
      : `可用 ${frame.cost} 星露兑换`
  return { id: frame.id, title: `${frame.name}名片框`, hint }
}

function framePreview(s: Collection, portrait: string) {
  const goal = frameGoal(s)
  return `<button class="frame-goal" data-act="noble-frames" data-frame="${goal.id}">
    <span class="player-portrait">${portrait}</span>
    <span><strong>${goal.title}</strong><small>${goal.hint}</small></span>${icon('arrow')}
  </button>`
}

function ranks(s: Collection, n: number, portrait: string) {
  const next = NOBLE_THRESHOLDS[n + 1]
  const total = next ? Math.floor((100 * s.points) / next) : 100
  const offers = CHARGE_AMOUNTS.filter((amount) => (s.firstGift ? !!next : amount === 6))
  return `<div class="rank-columns">
    <div class="rank-current">
      <h3>${crown}${n === 10 ? '星冠满阶' : `成长值 ${s.points}`}</h3>
      <div class="rank-track"><i style="width:${total}%"></i></div>
      <p>${next ? `再得 ${next - s.points} 点升至 <b>V${n + 1}</b>，每升一级送 1 星露` : `每日首胜可得 ${dailyDew(n)} 星露，星冠框已解锁`}</p>
      ${s.firstGift && next ? '<p class="offer-title">免费成长礼包</p>' : ''}
      <div class="sim-options">${offers
        .map(
          (amount) =>
            `<button class="squad-primary" data-act="noble-pay" data-amount="${amount}">${s.firstGift ? `+${amount} 成长值` : `${pic('king', '', true)}免费领首礼 · 魔王郭`}</button>`,
        )
        .join('')}</div>
      ${framePreview(s, portrait)}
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

function month(s: Collection, n: number, now: number, c: ReturnType<typeof cardStatus>, portrait: string) {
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
      <p><b data-daily>${today ? '今日首胜已领取' : `今日首胜 +${dailyDew(n)} 星露`}</b>。每位英雄首次守住一关，另得 1 星露。</p>
      <p>月卡每天 1 星露，北京时间零点更新。漏领可补，到期后开通下一期会补发上期漏领的星露。</p>
      ${framePreview(s, portrait)}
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
  const goal = panel.querySelector<HTMLElement>('.frame-goal')
  if (goal) {
    const { id, title, hint } = frameGoal(state)
    goal.dataset.frame = id
    const name = goal.querySelector('strong')
    const note = goal.querySelector('small')
    if (name) name.textContent = title
    if (note) note.textContent = hint
  }
  const count = panel.querySelector('[data-frame-count]')
  if (count) count.textContent = frameCount(state)
  for (const choice of panel.querySelectorAll<HTMLButtonElement>('.frame-card')) {
    const frame = FRAMES.find((item) => item.id === choice.dataset.frame)
    if (!frame) continue
    const { label, wearing, disabled, mine } = frameState(state, frame)
    choice.disabled = disabled
    choice.setAttribute('aria-pressed', String(wearing))
    if (mine) delete choice.dataset.price
    const caption = choice.querySelector('small')
    if (caption) caption.textContent = label
  }
  const rest = panel.querySelector<HTMLElement>('[data-balance-after]')
  if (rest) rest.textContent = balanceAfter(state.dew, Number(rest.dataset.balanceAfter))
}

function frameCount(s: Collection) {
  return `已收藏 ${FRAMES.filter((f) => hasFrame(s, f.id)).length} / ${FRAMES.length}`
}

function frameState(s: Collection, f: (typeof FRAMES)[number]) {
  const mine = hasFrame(s, f.id)
  const wearing = s.frame === f.id
  const disabled = wearing || (!mine && (!f.cost || f.cost > s.dew))
  const label = wearing ? '佩戴中' : mine ? '佩戴' : !f.cost ? `V${f.level} 解锁` : `${f.cost} 星露`
  return { wearing, disabled, mine, label }
}

function frames(s: Collection, portrait: string) {
  return `<div class="frame-closet">
    <div class="frame-summary"><h3>名片框</h3><b data-frame-count>${frameCount(s)}</b></div>
    <div class="frame-grid">${FRAMES.map((f) => {
      const { mine, wearing, disabled, label } = frameState(s, f)
      const price = !mine && f.cost ? ` data-price="${f.cost}"` : ''
      return `<button class="frame-card" data-act="frame-pick" data-frame="${f.id}"${price} ${disabled ? 'disabled' : ''} aria-pressed="${wearing}">
        <span class="player-portrait">${portrait}</span>
        <span>${f.name}<small>${label}</small></span>
      </button>`
    }).join('')}</div></div>`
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

function balanceAfter(dew: number, cost: number) {
  return dew >= cost ? `兑换后剩余 ${dew - cost} 星露` : `还差 ${cost - dew} 星露`
}

function buyFrame(s: Collection, id: FrameId, portrait: string) {
  const f = FRAMES.find((item) => item.id === id)
  if (!f) return frames(s, portrait)
  return `<div class="redeem buy" data-frame="${id}">
    <span class="player-portrait">${portrait}</span>
    <h3>用 ${f.cost} 星露换取「${f.name}」？</h3>
    <p><b data-balance-after="${f.cost}">${balanceAfter(s.dew, f.cost)}</b>。换取后直接佩戴，可随时更换。</p>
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
      ? ranks(s, n, portrait)
      : tab === 'noble-card'
        ? month(s, n, now, card, portrait)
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
