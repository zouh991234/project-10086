import {
  campDay,
  cardStatus,
  CHARGE_AMOUNTS,
  type Collection,
  dailyDew,
  FRAMES,
  type FrameId,
  hasFrame,
  nobleLevel,
  NOBLE_THRESHOLDS,
} from '../camp/collection'
import { icon, pic } from './icons'
import { closePanel, crown } from './squad'

export type NobleTab = 'nobles' | 'noble-card' | 'noble-frames' | 'noble-code'

const tabs = [
  ['nobles', '贵族'],
  ['noble-card', '月卡'],
  ['noble-frames', '名片框'],
  ['noble-code', '兑换码'],
] as const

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
      <h3>${n === 10 ? '星冠满阶' : `累计模拟 ${s.points} 元`}</h3>
      <div class="rank-track"><i style="width:${total}%"></i></div>
      <p>${next ? `V${n + 1} · ${next} 元解锁` : s.redeemed ? 'V10 · 兑换已生效' : 'V10 · 已达最高等级'}</p>
      <p>每升一级得 1 星露。${s.firstGift ? '魔王郭已入队。' : '模拟首充 6 元送魔王郭。'}</p>
      <div class="sim-options">${CHARGE_AMOUNTS.filter((a) => (s.firstGift ? !!next : a === 6))
        .map(
          (amount) =>
            `<button class="squad-primary" data-act="noble-pay" data-amount="${amount}">${s.firstGift ? '模拟' : '模拟首充'} ${amount} 元</button>`,
        )
        .join('')}</div>
      <small>全程模拟，不会扣款。双倍速对所有玩家开放。</small>
    </div>
    <div class="rank-list" tabindex="0" aria-label="贵族等级与权益">
      ${NOBLE_THRESHOLDS.map(
        (cost, i) => `<div class="rank-line ${n === i ? 'here' : ''}">
        <b>V${i}</b><span>${i ? `${cost} 元` : '起点'}</span><span>${levelBenefits(i)}</span>${i <= n ? icon('check') : icon('lock')}</div>`,
      ).join('')}
    </div>
  </div>`
}

function month(s: Collection, n: number) {
  const now = Date.now()
  const c = cardStatus(s, now)
  const today = s.lastWin === Math.max(campDay(now), s.lastDay)
  return `<div class="moon-columns">
    <article class="moon-card">
      <div class="moon-emblem">${pic('star')}</div>
      <h3>星露月卡</h3>
      <p>${c.active ? `还剩 ${c.remaining} 天 · 已领 ${c.claimed} / 30 份` : s.card ? '本期已结束' : '免费体验 30 天'}</p>
      ${c.available ? `<button data-act="card-claim" class="squad-primary">领取 ${c.available} 星露</button>` : ''}
      ${c.active ? (!c.available ? '<button class="squad-primary" disabled>今日已领</button>' : '') : `<button data-act="card-open" class="squad-primary">${s.card ? '免费再开一期' : '免费开通'}</button>`}
    </article>
    <div class="moon-guide">
      <h3>攒星露，换名片框</h3>
      <p>${today ? '今日首胜已领取' : `今天首次胜利得 ${dailyDew(n)} 星露`}。每位英雄第一次守住每一关，另得 1 星露。</p>
      <p>月卡从开通当天算起，每天 1 星露。可以补领，过期保留，再开时自动补发。按北京时间零点换日。</p>
      <p>试玩月卡不扣款，不自动续期。</p>
      <button class="squad-link" data-act="noble-frames">看看名片框 ${icon('arrow')}</button>
    </div>
  </div>`
}

function frames(s: Collection, portrait: string) {
  return `<div class="frame-grid">${FRAMES.map((f) => {
    const mine = hasFrame(s, f.id)
    const wearing = s.frame === f.id
    const disabled = wearing || (!mine && (!f.cost || f.cost > s.dew))
    const label = wearing ? '佩戴中' : mine ? '佩戴' : f.cost ? `${f.cost} 星露` : `V${f.level} 解锁`
    return `<button class="frame-card" data-act="frame-pick" data-frame="${f.id}" ${disabled ? 'disabled' : ''} aria-pressed="${wearing}">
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
    <div><input id="noble-code" type="text" autocomplete="off" spellcheck="false" maxlength="48" autocapitalize="characters" placeholder="请输入体验码" ${max ? 'disabled' : ''}>
      <button data-act="code-apply" class="squad-primary" ${max ? 'disabled' : ''}>${max ? '已满阶' : '兑换'}</button></div>
    <p>${s.redeemed ? '兑换成功，贵族 V10 已生效。' : '本机体验码可直升 V10。'}兑换不计首充，不影响魔王郭首礼。</p>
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
  const content =
    tab === 'nobles'
      ? ranks(s, n)
      : tab === 'noble-card'
        ? month(s, n)
        : tab === 'noble-code'
          ? voucher(s)
          : frame
            ? buyFrame(s, frame, portrait)
            : frames(s, portrait)
  return `<section class="squad-shell nobles">
    <header><h2 id="panel-title">${crown}贵族 V${n}</h2><span class="dew">星露 <b>${s.dew}</b></span>${closePanel}</header>
    <nav class="noble-tabs" aria-label="贵族权益">${tabs.map(([key, name]) => `<button data-act="${key}" aria-pressed="${tab === key}">${name}</button>`).join('')}</nav>
    <div class="noble-content">${content}</div>
    <div class="squad-note" role="status">${message || (import.meta.env.MODE === 'guest' ? '临时试玩 · 不会扣款，刷新清空小队' : '本机模拟体验 · 账号与游客分开记录，不会扣款')}</div>
  </section>`
}
