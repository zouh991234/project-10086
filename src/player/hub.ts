import { Accounts, AccountError, type Transport } from './client'
import type { PlayerId } from './schema'
import { type LocalPort, PlayerSlot } from './slot'

export const lastPlayer = 'project10086.current'

/** 一个页面只显示一个玩家。切换时重建档案与续玩读写器，原来的会话不能复用新玩家的存储。 */
export class PlayerHub {
  slot: PlayerSlot
  readonly accounts?: Accounts
  private marked = false
  message = ''
  constructor(
    private readonly local: LocalPort,
    transport?: Transport,
  ) {
    this.slot = new PlayerSlot(local)
    if (transport) this.accounts = new Accounts(transport)
  }

  private remember(id?: string, expected?: string) {
    try {
      if (expected !== undefined && this.local.getItem(lastPlayer) !== expected) return
      if (id) this.local.setItem(lastPlayer, id)
      else this.local.removeItem(lastPlayer)
      this.marked = !!id
    } catch {
      this.message = '本机存储不可用，关闭后可能需要重新登录'
    }
  }

  async restore() {
    if (!this.accounts) return
    let marker: string | null
    try {
      marker = this.local.getItem(lastPlayer)
    } catch {
      return
    }
    if (!marker) return
    try {
      const user = await this.accounts.current()
      // 等候服务回复时，另一标签可能已更换了当前玩家。
      if (this.local.getItem(lastPlayer) !== marker) return
      if (user && user.id === marker) return this.select(user)
      this.remember(undefined, marker)
      this.message = '登录已过期，当前使用游客进度'
    } catch {
      this.message = '未连接账号，当前使用游客进度'
    }
  }

  private select(user: PlayerId) {
    this.slot.close()
    this.marked = false
    this.remember(user.id)
    // storage 事件被派发前，旧页面的帧或请求仍可能结束。先核对登录标记再写本机档。
    const guarded: LocalPort = {
      getItem: (key) => this.local.getItem(key),
      setItem: (key, value) => {
        if (this.slot.user?.id !== user.id || (this.marked && this.local.getItem(lastPlayer) !== user.id))
          throw new Error('账号已切换，请重新登录')
        this.local.setItem(key, value)
      },
      removeItem: (key) => this.local.removeItem(key),
    }
    this.slot = new PlayerSlot(guarded, user, this.accounts)
  }

  detachIfChanged() {
    const id = this.slot.user?.id
    if (!id || !this.marked) return false
    try {
      if (this.local.getItem(lastPlayer) === id) return false
    } catch {
      this.message = '无法读取本机登录状态，请重新登录'
      return false
    }
    this.switchToGuest(false)
    this.message = '其他页面已退出或切换账号，当前使用游客进度'
    return true
  }

  async signIn(mode: 'login' | 'register', name: string, password: string) {
    if (!this.accounts || this.slot.user) return
    const user = await this.accounts.signIn(mode, name, password)
    this.select(user)
    await this.refresh()
  }

  async refresh() {
    const slot = this.slot
    if (!slot.user) return
    try {
      await slot.sync()
      return slot.state
    } catch (error) {
      if (slot !== this.slot) return
      if (error instanceof AccountError && ['login_required', 'player_mismatch'].includes(error.code)) {
        this.switchToGuest(false)
        return '账号已切换或过期，请重新登录'
      }
      return slot.state
    }
  }

  async adopt() {
    const slot = this.slot
    if (!this.accounts || !slot.user) return
    // 先确认会话，过期的账号不能先收到不可撤销的本机合并。
    const user = await this.accounts.current()
    if (slot !== this.slot || this.detachIfChanged()) return '账号已切换，请重新登录'
    if (user?.id !== slot.user.id) {
      this.switchToGuest(false)
      return '账号已切换或过期，请重新登录'
    }
    slot.adopt(new PlayerSlot(this.local))
    return this.refresh()
  }

  async change(mode: 'password' | 'logout' | 'delete', password?: string, newPassword?: string) {
    const id = this.slot.user?.id
    if (!this.accounts || !id) return
    await this.accounts.change(mode, id, password, newPassword)
    if (mode !== 'password' && id === this.slot.user?.id) this.switchToGuest(mode === 'delete')
  }

  private switchToGuest(remove: boolean) {
    const previous = this.slot
    this.slot = new PlayerSlot(this.local)
    try {
      previous.close(remove)
    } catch {
      this.message = '已退出，当前设备未能清理原账号的离线记录'
    }
    this.remember(undefined, previous.user?.id)
    this.marked = false
  }
}
