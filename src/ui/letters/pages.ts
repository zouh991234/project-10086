import { LETTERS, type Letter } from '../../camp/bulletins'
import { artUrl } from '../../platform/images'
import { icon, pic } from '../icons'
import { storyButton } from '../squad'

export type Channel = 'guest' | 'account' | 'device'

const scope = {
  guest: ['临时访客试玩', '进度、奖章和小队只留在这个页面。刷新或关闭页面后会清空。'],
  account: ['可登录试玩', '游客进度留在本机。登录后可以同步星级和奖章，未打完的对局和小队仍留在本机。'],
  device: ['本机试玩', '进度、奖章和小队保存在这台设备上。清除本地游戏数据后，记录也会一起清空。'],
} as const

const stamps = { update: 'pennant', trial: 'map', festival: 'king', guard: 'guo', lineup: 'book' } as const
export const SAVE_WARNING = '本次已读状态未保存'

export function unreadCount(count: number) {
  return count ? `${count} 封未读` : '全部已读'
}

export function offerLabel(claimed: boolean) {
  return claimed ? '回看活动' : '查看首礼'
}

// 图集与插画都在翻到对应信件时才挂到页面上。文字和操作不依赖图片加载。
function illustration(kind?: Letter['kind']) {
  switch (kind) {
    case 'festival':
      return `<img class="mail-king" src="${artUrl('king-awm')}" alt="魔王郭披着红披风，单膝架起瞄准镜" draggable="false">`
    case 'guard':
      return `<img class="mail-photo" src="${artUrl('paper-crown')}" alt="徐教授为唐王郭扶正纸冠" draggable="false">`
    case 'lineup':
      return `<div class="mail-towers" aria-hidden="true">${pic('quill')}<b>替下</b>${pic('nut')}</div>`
    default:
      return `<div class="mail-flight" aria-hidden="true">${pic('spark')}<span class="mail-seal">${pic('star')}</span></div>`
  }
}

function scene(content: string, letter?: Letter, fromPoster = false) {
  const attributes = letter ? `data-letter="${letter.id}" data-kind="${letter.kind}"` : ''
  const button = letter
    ? `<button type="button" class="wood mail-return" data-act="letter-back">${icon('back')}回信箱</button>`
    : `<button type="button" class="wood mail-return close" data-act="close">${icon('back')}${fromPoster ? '回海报' : '回营地'}</button>`
  return `<section class="letters${letter?.kind === 'festival' ? ' bulletin' : ''}" ${attributes}>
    ${button}
    <div class="mail-art">${illustration(letter?.kind)}</div>
    <div class="mail-sheet">${content}</div>
  </section>`
}

export function inbox(isRead: (id: string) => boolean, fromPoster = false) {
  let unread = 0
  const rows = LETTERS.map((letter) => {
    const read = isRead(letter.id)
    if (!read) unread++
    return `<li><button type="button" data-act="letter-open" data-letter="${letter.id}" data-read="${read}">
      <span class="mail-stamp">${pic(stamps[letter.kind], '', letter.kind === 'guard' || letter.kind === 'festival')}</span>
      <span class="mail-subject"><strong>${letter.title}</strong><span>${letter.summary}</span></span>
      <span class="mail-state">${read ? '已读' : '未读'}</span>${icon('arrow')}
    </button></li>`
  })
  return scene(
    `
    <header><h2 id="panel-title">森林邮局</h2>
      <span class="mail-count" aria-live="polite">${unreadCount(unread)}</span>
    </header>
    <ul class="mail-list" aria-label="公告与活动">${rows.join('')}</ul>`,
    undefined,
    fromPoster,
  )
}

export function message(letter: Letter, channel: Channel, claimed: boolean, failed: boolean) {
  const event = letter.kind === 'festival'
  const current = letter.kind === 'update' || letter.kind === 'trial'
  const [name, saving] = scope[channel]
  const subtitle = event ? '首期活动' : `${current ? '测试版' : '往期'} ${letter.version}`
  const copy = letter.sections.map(
    ([heading, ...lines]) => `<h4>${heading}</h4>${lines.map((line) => `<p>${line}</p>`).join('')}`,
  )
  if (letter.kind === 'trial') copy.push(`<h4>${name}</h4><p>${saving}</p>`)
  if (letter.kind === 'update')
    copy.unshift(`<p class="mail-range">《保卫郭郭》${name} · 第一章「星灯归林」</p>`)
  if (event)
    copy.push(
      `<p>${channel === 'guest' ? '当前为临时访客，刷新或关闭页面后小队会清空。' : '首礼只保存在本机的当前小队。'}</p>`,
    )
  const actions = event
    ? `<nav class="mail-actions" aria-label="星冠降临">
        ${storyButton('king')}
        <button type="button" class="primary" data-act="festival"><span>${offerLabel(claimed)}</span>${icon('arrow')}</button>
      </nav>`
    : ''
  return scene(
    `
    <header><h2 id="panel-title">${letter.title}</h2><h3 class="mail-edition" id="mail-edition">${subtitle}</h3></header>
    <p class="read-only-letter" role="status">${failed ? SAVE_WARNING : ''}</p>
    <article class="letter-text" tabindex="0" aria-labelledby="panel-title mail-edition">
      ${copy.join('')}
      <footer>芽灯小队项目组${pic('sapling')}</footer>
    </article>
    ${actions}`,
    letter,
  )
}
