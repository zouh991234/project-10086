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
  private returnForm?: HTMLFormElement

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
    this.returnForm = undefined
  }

  private message(text: string, bad = false) {
    const label = this.panel.querySelector('#account-notice')
    if (label) {
      label.textContent = text
      label.classList.toggle('bad', bad)
    }
  }

  private open(page: AccountPage = 'account', message = '') {
    this.page = page
    this.show(accountPanel(this.hub, page), 'account')
    if (message) this.message(message)
    this.panel.querySelector('input')?.focus({ preventScroll: true })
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
      this.page = 'contact'
      this.show(accountPanel(this.hub, 'contact', request), 'account')
      if (kind) this.message(kind === 'cancel' ? '请求已撤回' : '已收到请求，请稍后在这里查看回复')
    })
  }

  handle(action: string, kind?: string): boolean {
    if (this.busy) return true
    if (pages.some((p) => p === action)) {
      if (action === 'privacy' && this.page === 'register')
        this.returnForm = this.panel.querySelector('form') ?? undefined
      this.open(action as AccountPage)
    } else if (action === 'privacy-back') {
      if (this.returnForm) {
        this.open('register')
        this.panel.querySelector('form')?.replaceWith(this.returnForm)
        this.returnForm.querySelector<HTMLInputElement>('[name=consent]')?.focus()
        this.returnForm = undefined
      } else this.open()
    } else if (action === 'contact') this.privacy()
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
