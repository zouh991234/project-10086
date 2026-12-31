import { NOTICES_KEY, NoticeBook } from '../camp/notice-book'
import { CAMP_KEY, CampStore } from '../camp/store'
import type { Battle } from '../core/battle'
import { Checkpoints, RUN_KEY } from '../storage/checkpoint'
import { Progress, type StoragePort } from '../storage/profile'
import { Album, validEarnedAt } from './album'
import { AccountError, type CloudPort } from './client'
import { PENDING_REWARDS_PREFIX, PendingRewards } from './pending-rewards'
import type { PlayerId, PlayerSave, Proof } from './schema'

export type LocalPort = StoragePort & { keys(): Iterable<string>; removeItem(key: string): void }

// 游客保留旧键。账号数据用不可变的随机标识分开，显示名相同的重建账号不会读到注销前的进度。
export function personalStore(local: LocalPort, id: string): LocalPort {
  const prefix = `project10086.player.${id}.`
  const scoped = (key: string) => prefix + key.slice('project10086.'.length)
  return {
    *keys() {
      for (const key of local.keys())
        if (key.startsWith(prefix)) yield `project10086.${key.slice(prefix.length)}`
    },
    getItem: (key) => local.getItem(scoped(key)),
    setItem: (key, value) => local.setItem(scoped(key), value),
    removeItem: (key) => local.removeItem(scoped(key)),
  }
}

function higherStars(progress: Progress, stars: PlayerSave['stars']) {
  let changed = false
  for (const [id, n] of Object.entries(stars)) {
    if (n > (progress.profile.stars[id] ?? 0)) {
      progress.profile.stars[id] = n
      changed = true
    }
  }
  if (changed) progress.save()
}

function pending(local: PlayerSave, remote: PlayerSave | null) {
  const now = Date.now()
  return (
    Object.entries(local.stars).some(([id, n]) => n > (remote?.stars[id] ?? 0)) ||
    Object.entries(local.medals).some(([id, { value, earnedAt }]) => {
      const old = remote?.medals[id]
      if (value > (old?.value ?? 0)) return true
      // 合并游客档可能只提前了达成日期。已验证的炫彩日期和服务不接受的日期不能触发空写。
      const date = validEarnedAt(earnedAt, now)
      return !old?.verified && date !== undefined && date < (validEarnedAt(old?.earnedAt, now) ?? Infinity)
    }) ||
    local.equipped !== (remote?.equipped ?? null)
  )
}

export class PlayerSlot {
  readonly progress: Progress
  readonly checkpoints: Checkpoints
  readonly album: Album
  readonly camp: CampStore
  readonly notices: NoticeBook
  readonly rewards: PendingRewards
  private readonly port: LocalPort
  private pending?: Promise<void>
  private changed = false
  private closed = false
  state = ''
  syncWarning = ''

  constructor(
    local: LocalPort,
    readonly user?: PlayerId,
    private readonly cloud?: CloudPort,
  ) {
    this.port = user ? personalStore(local, user.id) : local
    this.camp = new CampStore(this.port)
    this.rewards = new PendingRewards(this.port, this)
    this.notices = new NoticeBook(this.port)
    this.progress = new Progress(this.port)
    this.checkpoints = new Checkpoints(this.port)
    this.album = new Album(this.port, this.progress.profile.stars)
    if (user) this.state = '尚未同步'
  }

  get campKey() {
    return this.user ? `project10086.player.${this.user.id}.camp` : CAMP_KEY
  }

  get noticesKey() {
    return this.user ? `project10086.player.${this.user.id}.notices` : NOTICES_KEY
  }

  hasRead(id: string) {
    return id === 'star-crown' ? this.camp.state.noticeRead : this.notices.has(id)
  }

  // 由 writeCamp 串行提交。首期活动仍读写原标记，旧客户端不需要认识信箱格式。
  readLetter(id: string) {
    if (this.closed) return false
    if (id !== 'star-crown') return this.notices.mark(id)
    this.camp.refresh()
    return this.camp.state.noticeRead || this.camp.apply({ type: 'readNotice' }).ok
  }

  get runKey() {
    return this.user ? `project10086.player.${this.user.id}.run` : RUN_KEY
  }

  get isClosed() {
    return this.closed
  }

  get pendingWin() {
    return this.progress.pendingWin || this.album.pendingWin || this.rewards.blocked
  }

  get canRetryWin() {
    return !this.closed && (this.progress.canRetryWin || this.album.pendingWin || this.rewards.blocked)
  }

  retryWin() {
    if (this.closed) return
    if (this.progress.canRetryWin) this.progress.save()
    this.album.retryWin()
    if (this.rewards.blocked) this.rewards.protect()
  }

  saveRun(game: Battle, speed: 1 | 2, tracking?: string): void {
    if (!this.closed && !this.pendingWin) this.checkpoints.save(game, speed, tracking)
  }

  recoverRewards(): Promise<number> {
    return this.rewards.recover()
  }

  get warning() {
    return (
      this.progress.warning ||
      this.album.warning ||
      this.rewards.warning ||
      this.checkpoints.warning ||
      this.checkpoints.watchWarning
    )
  }

  refresh() {
    this.camp.refresh()
    this.notices.refresh()
    this.progress.refreshScores()
    this.album.refresh(this.progress.profile.stars)
  }

  adopt(guest: PlayerSlot) {
    if (!this.user || guest.user || guest.progress.warning || guest.album.warning)
      throw new Error('无法安全合并游客进度')
    guest.refresh()
    if (guest.warning) throw new Error('游客记录无法完整读取，请先检查本机存档')
    this.album.importGuest(guest.album)
    higherStars(this.progress, guest.progress.profile.stars)
    this.album.refresh(this.progress.profile.stars)
  }

  // 对局中断点与音量属于单个设备，跨设备只传通关星数、奖章、佩戴及待验证的炫彩记录。
  private apply(snapshot: PlayerSave | null, pin?: string | null) {
    if (!snapshot || this.closed) return
    higherStars(this.progress, snapshot.stars)
    this.album.receive(snapshot, pin)
    this.album.refresh(this.progress.profile.stars)
  }

  sync(): Promise<void> {
    if (!this.user || !this.cloud || this.closed) return Promise.resolve()
    if (this.pending) {
      this.changed = true
      return this.pending
    }
    this.state = '同步中…'
    this.syncWarning = ''
    this.pending = this.exchange(this.cloud, this.user.id)
      .catch((error: unknown) => {
        this.state = error instanceof AccountError ? error.message : '同步中断，请稍后重试'
        this.syncWarning = this.state
        throw error
      })
      .finally(() => {
        this.pending = undefined
      })
    return this.pending
  }

  private async exchange(cloud: CloudPort, id: string) {
    let retried = false
    let rejected: Proof | undefined
    const deferred = new Map<string, Proof | null>()
    let observedPin = this.album.equipped
    let remote = await cloud.read(id)
    while (!this.closed) {
      this.changed = false
      this.refresh()
      // 请求返回前，另一页可能已经同步了新的名片。重读最新版本，避免旧回包覆盖新选择或反向上传旧值。
      if (
        !this.album.pinChanged &&
        this.album.equipped !== observedPin &&
        this.album.equipped !== (remote.save?.equipped ?? null)
      ) {
        observedPin = this.album.equipped
        remote = await cloud.read(id)
        continue
      }
      this.apply(remote.save)
      const proof = rejected ? undefined : this.album.proofFor(remote.proofVersion, deferred)
      const save = this.album.upload(this.progress.profile.stars, remote.save, proof)
      if (!proof && !pending(save, remote.save)) {
        if (!rejected) break
        this.album.reject(rejected, remote.proofVersion)
        rejected = undefined
        continue
      }
      try {
        const reply = await cloud.write(id, remote.revision, save, proof)
        if (this.closed) return
        if (rejected) this.album.reject(rejected, reply.proofVersion)
        if (proof && !reply.save?.medals[proof.id]?.verified) {
          // 已换过一局仍未确认时，用空值暂停这枚奖章到下一轮，其他奖章继续同步。
          deferred.set(proof.id, deferred.has(proof.id) ? null : proof)
          this.album.reject(proof, reply.proofVersion)
        }
        rejected = undefined
        observedPin = save.equipped
        this.apply(reply.save, observedPin)
        remote = reply
        if (!this.changed && !this.album.proofFor(remote.proofVersion, deferred)) break
      } catch (error) {
        if (this.closed) return
        if (!(error instanceof AccountError)) throw error
        if (proof && error.code === 'invalid_save') {
          // 两代证明都按内容跳过被拒的这一局。途中换了新局可再提交一次，连续拒绝则上报错误。
          if (deferred.has(proof.id)) throw error
          deferred.set(proof.id, proof)
          // 读写可能落到不同版本。失败回包没有版本，另一次读取不能证明这次写入支持新版。
          if (proof.version !== undefined) {
            remote = await cloud.read(id)
            continue
          }
          // 经典证明两代服务都支持。先确认普通成绩可写，再撤下被拒的证明。
          rejected = proof
          continue
        }
        if (error.code !== 'revision_conflict' || retried) throw error
        retried = true
        observedPin = this.album.equipped
        remote = await cloud.read(id)
      }
    }
    if (this.closed) return
    this.syncWarning = this.album.localOnly(remote.save, remote.proofVersion)
    this.state = this.syncWarning || (this.warning ? '云端已更新，请检查本机存储' : '已同步')
  }

  close(remove = false) {
    this.closed = true
    this.camp.close()
    this.notices.close()
    this.rewards.close()
    if (!remove || !this.user) return
    // 注销时即使某一项清不掉，也要继续清理该账号的其余本机记录。
    const failures: unknown[] = []
    const keys = [
      CAMP_KEY,
      NOTICES_KEY,
      'project10086.profile',
      RUN_KEY,
      'project10086.medals',
      'project10086.watch',
    ]
    try {
      for (const key of this.port.keys()) if (key.startsWith(PENDING_REWARDS_PREFIX)) keys.push(key)
    } catch (error) {
      failures.push(error)
    }
    for (const key of keys) {
      try {
        this.port.removeItem(key)
      } catch (error) {
        failures.push(error)
      }
    }
    if (failures.length) throw new AggregateError(failures, '未能完整清除本机账号记录')
  }
}
