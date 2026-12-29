import { Accounts, AccountError, type Transport } from './client'
import type { PlayerId } from './schema'
import { type LocalPort, PlayerSlot } from './slot'

const lastPlayer = 'project10086.current'

/** 一个页面只显示一个玩家。切换时重建档案与续玩读写器，原来的会话不能复用新玩家的存储。 */
export class PlayerHub {
  slot: PlayerSlot
  readonly accounts?: Accounts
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
      if (user && user.id === marker) return await this.select(user)
      this.remember(undefined, marker)
      this.message = '登录已过期，当前使用游客进度'
    } catch {
      this.message = '未连接账号，当前使用游客进度'
    }
  }

  private async select(user: PlayerId) {
    this.slot.close()
    this.slot = new PlayerSlot(this.local, user, this.accounts)
    this.remember(user.id)
    await this.refresh()
  }

  async signIn(mode: 'login' | 'register', name: string, password: string) {
    if (!this.accounts || this.slot.user) return
    const user = await this.accounts.signIn(mode, name, password)
    await this.select(user)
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
    const guest = new PlayerSlot(this.local)
    this.slot.adopt(guest)
    return this.refresh()
  }

  async change(mode: 'password' | 'logout' | 'delete', password?: string, newPassword?: string) {
    const id = this.slot.user?.id
    if (!this.accounts || !id) return
    await this.accounts.change(mode, id, password, newPassword)
    if (mode !== 'password') this.switchToGuest(true)
  }

  private switchToGuest(remove: boolean) {
    const previous = this.slot
    this.slot = new PlayerSlot(this.local)
    this.remember(undefined, previous.user?.id)
    try {
      previous.close(remove)
    } catch {
      this.message = '已退出，当前设备未能清理原账号的离线记录'
    }
  }
}
