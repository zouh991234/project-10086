import type { PlayerHub } from '../player/hub'
import { type PrivacyKind, requestKinds } from '../player/client'
import { accountPanel, type AccountPage } from './identity'

const pages = [
  'account',
  'login',
  'register',
  'password',
  'delete',
  'adopt',
  'privacy',
  'withdraw',
] as const
type Present = (html: string, kind: string) => void

/** 账号操作均从营地发起。运行中不切游戏档，表单内容仅在当前弹窗中读取。 */
export class AccountPanel {
  busy = false
  private page: AccountPage = 'account'
  private parent?: { page: 'register' | 'contact'; body: HTMLElement }
  private accountTop = 0

  constructor(
    private readonly hub: PlayerHub,
    private readonly panel: HTMLDialogElement,
    private readonly show: Present,
    private readonly repaint: () => void,
  ) {
    panel.addEventListener('submit', (event) => {
      const form = event.target
      if (!(form instanceof HTMLFormElement) || !form.dataset.form) return
      event.preventDefault()
      if (!this.busy) this.submit(form)
    })
  }

  dispose() {
    this.parent = undefined
    this.page = 'account'
    this.accountTop = 0
  }

  // 系统返回和点遮罩沿用右上角的返回动作，不能越过注册表单或确认页。
  back(): boolean {
    if (this.page === 'account') return false
    const close = this.panel.querySelector<HTMLButtonElement>('.account-sheet > .close')
    return !!close?.dataset.act && this.handle(close.dataset.act)
  }

  private message(text: string, bad = false) {
    const label = this.panel.querySelector('#account-notice')
    if (label) {
      label.textContent = text
      label.classList.toggle('bad', bad)
      if (bad) label.scrollIntoView({ block: 'nearest' })
    }
  }

  private open(page: AccountPage = 'account', message = '', returnTo?: string) {
    this.page = page
    this.show(accountPanel(this.hub, page), 'account')
    if (message) this.message(message)
    if (this.parent?.page === page) {
      const { body } = this.parent
      this.parent = undefined
      this.panel.querySelector('.account-body')?.replaceWith(body)
      body
        .querySelector<HTMLElement>(page === 'register' ? '[name=consent]' : '[data-act=withdraw]')
        ?.focus()
    } else if (page === 'privacy') {
      const paper = this.panel.querySelector<HTMLElement>('.paper')
      if (paper) {
        paper.tabIndex = 0
        paper.focus({ preventScroll: true })
      }
    } else if (page === 'account' && returnTo) {
      const paper = this.panel.querySelector('.paper')
      if (paper) paper.scrollTop = this.accountTop
      this.panel.querySelector<HTMLElement>(`[data-act="${returnTo}"]`)?.focus()
    } else this.panel.querySelector('input')?.focus({ preventScroll: true })
  }

  private async perform(task: () => Promise<void>) {
    if (this.busy) return
    this.busy = true
    const body = this.panel.querySelector('.account-body')
    body?.setAttribute('aria-busy', 'true')
    this.message('请稍候…')
    try {
      await task()
    } catch (error) {
      this.message(error instanceof Error ? error.message : '操作未完成，请重试', true)
    } finally {
      this.busy = false
      body?.removeAttribute('aria-busy')
    }
  }

  private submit(form: HTMLFormElement) {
    const mode = this.page
    const data = new FormData(form)
    const field = (key: string) => String(data.get(key) ?? '')
    const password = field('password')
    const next = field('newPassword')
    if (!password) return this.message('请输入口令', true)
    if (mode === 'login' || mode === 'register') {
      if (!/^[A-Za-z0-9_]{4,20}$/.test(field('name').trim()))
        return this.message('请输入 4–20 位字母、数字或下划线', true)
    }
    if (mode === 'register' || mode === 'password') {
      const chosen = mode === 'register' ? password : next
      if ([...chosen].length < 10 || [...chosen].length > 128)
        return this.message('口令需为 10–128 个字符', true)
      if (field('confirm') !== chosen) return this.message('两次口令不一致', true)
      if (mode === 'register' && !data.has('consent')) return this.message('请先阅读并同意隐私说明', true)
    }
    if (mode === 'delete' && !data.has('confirmDelete')) return this.message('请勾选注销确认', true)
    void this.perform(async () => {
      if (mode === 'register' || mode === 'login') await this.hub.signIn(mode, field('name'), password)
      else if (mode === 'delete' || mode === 'password') await this.hub.change(mode, password, next)
      else return
      if (!this.panel.contains(form)) return
      form.reset()
      const warning = this.hub.message
      this.repaint()
      this.open(
        'account',
        mode === 'delete'
          ? (warning ? `云端账号已删除。${warning}` : '账号和关联数据已删除')
          : mode === 'password'
            ? '口令已更新，其他设备需重新登录'
            : warning,
      )
    })
  }

  private privacy(kind?: PrivacyKind | 'cancel') {
    const { accounts, slot } = this.hub
    if (!accounts || !slot.user) return
    const id = slot.user.id
    void this.perform(async () => {
      const request = await accounts.privacy(id, kind)
      if (slot !== this.hub.slot) return
      this.parent = undefined
      this.page = 'contact'
      this.show(accountPanel(this.hub, 'contact', request), 'account')
      if (kind) this.message(kind === 'cancel' ? '请求已撤回' : '已收到请求，请稍后在这里查看回复')
    })
  }

  handle(action: string, kind?: string): boolean {
    if (this.busy) return true
    const overview = this.page === 'account' ? this.panel.querySelector('.account-home .paper') : null
    if (overview) this.accountTop = overview.scrollTop
    if (pages.some((p) => p === action)) {
      // 返回时沿用原来的输入或回复。取消撤回不需要重新联网查询。
      if (
        (action === 'privacy' && this.page === 'register') ||
        (action === 'withdraw' && this.page === 'contact')
      ) {
        const body = this.panel.querySelector<HTMLElement>('.account-body')
        if (body) this.parent = { page: this.page, body }
      }
      const active = this.panel.ownerDocument.activeElement
      const entry =
        overview && active instanceof HTMLButtonElement && overview.contains(active)
          ? active.dataset.act
          : undefined
      this.open(action as AccountPage, '', this.page === 'account' ? entry : this.page)
    } else if (action === 'privacy-back') {
      if (this.parent?.page === 'register') this.open('register')
      else this.open('account', '', 'privacy')
    } else if (action === 'contact' && this.parent?.page === 'contact') this.open('contact')
    else if (action === 'contact') this.privacy()
    else if (action === 'request' && kind && Object.hasOwn(requestKinds, kind))
      this.privacy(kind as PrivacyKind)
    else if (action === 'request-cancel') this.privacy('cancel')
    else if (action === 'sync' || action === 'adopt-now' || action === 'logout') {
      const view = this.panel.querySelector('.account-body')
      void this.perform(async () => {
        let text = ''
        if (action === 'logout') {
          await this.hub.change('logout')
          text = this.hub.message || '已退出。本机续局和设置将在同一账号登录后恢复。'
        } else {
          text = (action === 'sync' ? await this.hub.refresh() : await this.hub.adopt()) ?? ''
        }
        if (!view?.isConnected) return
        this.repaint()
        this.open('account', text)
      })
    } else return false
    return true
  }
}
