import { LEVELS } from '../core/content'
import { badge, type MedalView } from '../collection/gallery'
import type { PlayerHub } from '../player/hub'
import type { PlayerSlot } from '../player/slot'
import { type PrivacyTicket, requestKinds } from '../player/client'
import { frame } from './menu'
import { icon, pic } from './icons'

export type AccountPage =
  'account' | 'login' | 'register' | 'password' | 'delete' | 'adopt' | 'privacy' | 'contact' | 'withdraw'

function escapeText(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function numbers(slot: PlayerSlot) {
  const stars = LEVELS.reduce((n, l) => n + (slot.progress.profile.stars[l.id] ?? 0), 0)
  return { stars, total: LEVELS.length * 3, count: slot.album.size }
}

export function portraitContents(slot: PlayerSlot) {
  const equipped = slot.album.items().find((i) => i.id === slot.album.equipped)
  return equipped ? badge(equipped, true) : pic(slot.camp.state.hero, '', true)
}

export function campIdentity(slot: PlayerSlot, online: boolean) {
  const equipped = slot.album.items().find((i) => i.id === slot.album.equipped)
  const label = slot.user?.name ?? '游客'
  return `<button class="player-card wood" data-frame="${slot.camp.state.frame}" data-act="account" aria-label="游戏账号，${escapeText(label)}">
    <span class="player-portrait">${portraitContents(slot)}</span>
    <span class="player-name"><b>${escapeText(label)}</b><small>${equipped ? escapeText(equipped.name) : slot.user ? '我的账号' : online ? '登录 / 注册' : '我的名片'}</small></span>
  </button>`
}

export function collectionButton(slot: PlayerSlot) {
  return `<button class="wood medal-door" data-act="medals"><img class="pic" src="./art/thumbs/medal-lamp.webp" alt="" /><span>成就</span>${slot.album.size ? `<b class="medal-total">${slot.album.size}/${slot.album.items().length}</b>` : ''}</button>`
}

export function prizeStrip(items: MedalView[]) {
  if (!items.length) return ''
  const top = items[0]
  return `<button type="button" class="prize-strip" data-act="prizes" data-medal="${top.id}" data-tier="${top.tier}">
    ${badge(top, true)}<span><small>${top.tier === 'prism' ? '炫彩达成' : '新成就'}${items.length > 1 ? ` · 另获 ${items.length - 1} 枚` : ''}</small><b>${escapeText(top.name)}</b></span>${icon('arrow')}
  </button>`
}

function action(id: string, name: string, primary = false) {
  return `<button type="button" class="${primary ? 'primary' : 'wood'}" data-act="${id}">${name}</button>`
}

function heading(slot: PlayerSlot) {
  const stats = numbers(slot)
  const equipped = slot.album.items().find((m) => m.id === slot.album.equipped)
  return `<div class="identity" data-frame="${slot.camp.state.frame}">
    <div class="player-portrait">${portraitContents(slot)}</div>
    <div><h3 class="account-name">${escapeText(slot.user?.name ?? '游客')}</h3>
    <div class="player-stats"><span class="account-stars" role="img" aria-label="星星 ${stats.stars} / ${stats.total}">${pic('star')}${stats.stars}/${stats.total}</span>
    <span class="account-earned" role="img" aria-label="奖章 ${stats.count} / ${slot.album.items().length}">${pic('medalLeaf', '', true)}${stats.count}/${slot.album.items().length}</span></div>
    ${equipped ? `<b class="pinned-name">${escapeText(equipped.name)}</b>` : ''}</div></div>`
}

function saveScope(hub: PlayerHub) {
  if (import.meta.env.MODE === 'guest')
    return '<b>临时访客</b>进度、奖章和小队只留在当前页面。刷新或关闭页面后会清空。'
  if (import.meta.env.MODE === 'portable')
    return '<b>本机离线版</b>进度和小队存在当前浏览器里。下次用同一浏览器，从原目录打开。'
  if (!hub.accounts) return '<b>游客进度只存本机</b>清除本地数据会丢失<span>星级、奖章、续局和小队。</span>'
  if (!hub.slot.user)
    return '<b>游客进度只存本机</b>登录后可手动合并星级和奖章。<br>退出登录，就能回到原来的游客档。'
  return '<b>星级和普通奖章可同步</b>续局、小队和星露只存本机。<br>新炫彩先存本机，云端支持后同步。'
}

function account(hub: PlayerHub) {
  const slot = hub.slot
  const warning = slot.warning || slot.camp.warning
  const actions = slot.user
    ? `<div class="account-row">${action('sync', '同步进度', true)}${action('adopt', '合并游客进度')}</div>`
    : hub.accounts
      ? `<div class="account-row">${action('login', '登录', true)}${action('register', '注册账号')}</div>`
      : ''
  return frame(
    import.meta.env.MODE === 'portable' ? '本机档案' : '游戏账号',
    `<div class="account-body account-overview">
      ${heading(slot)}
      <div class="account-save">
        <p class="account-description">${saveScope(hub)}</p>
        ${warning ? `<p class="danger" role="alert">${escapeText(warning)}</p>` : ''}
        ${feedback(slot.user ? slot.state : '')}
      </div>
      ${actions}
      <div class="account-links">
        <button type="button" class="frame-link ${hub.accounts ? 'wood' : 'primary'}" data-act="noble-frames"><span>星露 <b data-dew>${slot.camp.state.dew}</b> · 换名片框</span>${icon('arrow')}</button>
        <button type="button" class="account-link" data-act="noble-code">兑换码</button>
        ${
          slot.user
            ? `<button type="button" class="account-link" data-act="password">修改口令</button>
        <button type="button" class="account-link" data-act="logout">退出登录</button>`
            : ''
        }
      </div>
      <div class="account-privacy">
        <button type="button" class="account-link" data-act="privacy">${icon('lock')}隐私说明</button>
        ${
          slot.user
            ? `<button type="button" class="account-link" data-act="contact">隐私请求</button>
        <button type="button" class="account-link danger" data-act="delete">注销账号</button>`
            : ''
        }
      </div>
    </div>`,
    'close',
    'account-sheet account-home',
  )
}

const privacyText =
  import.meta.env.MODE === 'portable'
    ? `<div class="privacy-text">
  <h3>进度留在这台设备上</h3>
  <p>便携版不连接账号服务。星级、奖章、战斗记录、小队、来信和声音设置只保存在当前浏览器里。星露未到账时会暂存获胜记录，补发后清理。</p>
  <h3>怎样接着玩</h3>
  <p>请用同一浏览器打开原目录的入口。不同解压目录分别存档，压缩包里没有你的进度。移动或改名后可能找不到旧局。</p>
  <p>清除浏览器的本地数据会丢失进度。无痕窗口关闭后也可能无法续玩。所有活动均免费，不收集支付信息。</p>
</div>`
    : import.meta.env.MODE === 'guest'
      ? `<div class="privacy-text">
  <h3>访客进度</h3>
  <p>这个入口只在当前页面保留游戏进度、奖章和小队，刷新或关闭后清空。无法注册、登录或同步。</p>
  <p>活动、月卡和兑换码均不收费，不收集支付信息。</p>
</div>`
      : `<div class="privacy-text">
  <h3>芽灯小队项目组</h3>
  <p>联络入口为「游戏账号」中的「隐私请求」。选好问题类型即可提交，回到同一入口查阅回复或撤回。我们不会向你索取口令。</p>
  <h3>你可以一直当游客</h3>
  <p>游戏在本机运行。游客的星级、奖章、对局和声音设置保存在本机。英雄、贵族、月卡、星露、名片框与来信已读按游客和账号分开存。获胜时本机会暂存关卡、英雄和时间，以便补发星露，补发后清理。这些记录不上传服务器。当前活动和月卡免费，不收集支付信息。打开网页版需要下载游戏文件，项目不接入广告或第三方行为统计。</p>
  <h3>自愿注册与同步</h3>
  <p>请用游戏昵称和专用口令。为登录和同步，服务器保存随机玩家编号、账号名、加盐口令哈希、会话摘要、各关最高星数、成就进度与日期、佩戴的徽章。不收集真实姓名、电话或邮箱。</p>
  <p>新的炫彩奖章会提交本局种子、步号和操作记录复算。通过后只保留结果。局中续玩和声音设置留在设备上。只有你主动选择合并时，才会将本机游客的星级与奖章并入账号。</p>
  <h3>存多久，如何删除</h3>
  <p>登录会话最长七天，退出即撤销。退出后，本机仍保留该账号的进度、奖章、续局、小队和设置，再次登录同一账号可用。账号资料存至注销。隐私请求只存一个问题类别、编号、时间、状态和回复，撤回或注销后清除。操作「注销账号」并验证口令会删除服务器的账号、进度、会话、隐私请求和此设备的账号存档，无法恢复。其他设备的离线副本可在对应设备上清理。</p>
  <p>请勿在共用设备上保留登录。游客无需授权账号服务即可继续游玩。未成年人请与监护人一起阅读本说明，未经监护人同意请勿注册。</p>
</div>`

function feedback(text = '') {
  return `<p id="account-notice" role="status" aria-live="polite">${escapeText(text)}</p>`
}

function field(name: string, label: string, placeholder: string, autocomplete: string) {
  const id = `player-${name}`
  return `<label class="account-field" for="${id}">${label}
    <input id="${id}" type="${name === 'name' ? 'text' : 'password'}" name="${name}" required
     autocapitalize="none" spellcheck="false" autocomplete="${autocomplete}" placeholder="${placeholder}" ${name === 'name' ? 'maxlength="20"' : ''}/>
  </label>`
}

function form(page: 'login' | 'register' | 'password' | 'delete') {
  const creating = page === 'register'
  const title = { register: '注册账号', login: '登录', delete: '注销账号', password: '修改口令' }[page]
  const fields = [
    page === 'login' ? '<p class="account-hint">登录后切换到账号档，游客进度不会自动合并。</p>' : '',
    page === 'delete'
      ? '<p class="account-description danger">注销会永久删除账号、云端进度、奖章、全部登录状态和这台设备的账号存档。游客存档不受影响。</p>'
      : '',
    creating || page === 'login'
      ? field('name', '游戏账号', '4–20 位英文字母、数字或下划线', 'username')
      : '',
    field(
      'password',
      page === 'password' ? '当前口令' : '口令',
      creating ? '10–128 个字符' : '输入口令',
      creating ? 'new-password' : 'current-password',
    ),
    page === 'password' ? field('newPassword', '新口令', '10–128 个字符', 'new-password') : '',
    creating || page === 'password'
      ? field('confirm', '再次输入', creating ? '再输入一次口令' : '再输入一次新口令', 'new-password')
      : '',
    creating
      ? `<p class="account-hint">请使用游戏昵称和专用口令。当前没有找回功能，请妥善保管。</p>
    <div class="consent"><label><input type="checkbox" required name="consent" />我已阅读并同意</label><button type="button" class="account-link" data-act="privacy">隐私说明</button></div>`
      : '',
    page === 'delete'
      ? '<label class="consent"><input type="checkbox" name="confirmDelete" required />我确认永久删除，无法恢复</label>'
      : '',
  ].join('')
  return frame(
    title,
    `<form class="account-body" data-form="${page}" novalidate>
    ${fields}${feedback()}
    <div class="account-row">${action('account', '返回')}<button type="submit" class="primary ${page === 'delete' ? 'delete-confirm' : ''}">${page === 'delete' ? '永久注销' : title}</button></div>
  </form>`,
    'account',
    'account-sheet',
  )
}

export function accountPanel(hub: PlayerHub, page: AccountPage, ticket?: PrivacyTicket | null) {
  if (page === 'account') return account(hub)
  if (page === 'privacy')
    return frame(
      '隐私说明',
      `${privacyText}<button class="primary middle" data-act="privacy-back">我知道了</button>`,
      'privacy-back',
      'wide account-sheet',
    )
  if (page === 'adopt')
    return frame(
      '合并游客进度',
      `<div class="account-body"><p>将本机游客的星级和奖章合并到 <strong>${escapeText(hub.slot.user?.name ?? '')}</strong>，每项取最好成绩。小队、贵族和活动权益不合并。游客原档和局中续玩保持不变，合并后无法拆分。</p>${feedback()}<div class="account-row">${action('account', '取消')}${action('adopt-now', '确认合并', true)}</div></div>`,
      'account',
      'account-sheet',
    )
  if (page === 'contact') {
    const status = ticket
      ? `<article class="request-view"><h3>${requestKinds[ticket.kind]}</h3><p>${ticket.status === 'open' ? '项目组待处理' : '已回复'} · ${new Date(ticket.createdAt).toLocaleDateString('zh-CN')}</p>
      ${ticket.answer ? `<p class="request-answer">${escapeText(ticket.answer)}</p>` : ''}
      <button type="button" class="account-link danger" data-act="withdraw">撤回并删除请求</button></article>`
      : `<p>选择要咨询的问题。只提交问题类别，请稍后在这里查看项目组回复。</p>
    <div class="request-kinds">${Object.entries(requestKinds)
      .map(
        ([id, label]) =>
          `<button type="button" class="wood" data-act="request" data-kind="${id}">${label}</button>`,
      )
      .join('')}</div>`
    return frame(
      '隐私请求',
      `<div class="account-body">${status}${feedback()}${action('account', '返回')}</div>`,
      'account',
      'account-sheet',
    )
  }
  if (page === 'withdraw')
    return frame(
      '撤回请求',
      `<div class="account-body"><p>本条请求和已有回复将一并删除。</p>${feedback()}<div class="account-row">${action('contact', '取消')}${action('request-cancel', '确认撤回', true)}</div></div>`,
      'contact',
      'account-sheet',
    )
  return form(page)
}
