const PROFILE_KEY = 'project10086.profile'

export interface Settings {
  music: boolean
  sfx: boolean
  musicVolume: number
  sfxVolume: number
  /** 本机追踪哪一关的炫彩。省略或空串表示关闭，不随星数同步。 */
  prismLevel?: string
}

export interface Profile {
  version: 2
  stars: Record<string, number>
  settings: Settings
  taught: boolean
}

export interface StoragePort {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function createProfile(): Profile {
  return {
    version: 2,
    stars: Object.create(null),
    settings: { music: true, sfx: true, musicVolume: 0.55, sfxVolume: 0.75 },
    taught: false,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isVolume(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1
}

function isScore(id: string, value: unknown): value is number {
  return (
    id.trim().length > 0 && typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 3
  )
}

/** v1 将 music、sfx 和 stars 放在顶层。音量与教学标记采用新玩家默认值，首次保存才写入 v2。 */
export function decodeProfile(raw: string | null): Profile {
  const profile = createProfile()
  if (raw === null) return profile

  const data: unknown = JSON.parse(raw)
  if (!isRecord(data) || (data.version !== 1 && data.version !== 2)) throw new Error('存档版本不兼容')
  if (!isRecord(data.stars)) throw new Error('缺少关卡记录')
  for (const [id, stars] of Object.entries(data.stars)) {
    if (!isScore(id, stars)) throw new Error('关卡星数无效')
    profile.stars[id] = stars
  }

  const options = data.version === 1 ? data : data.settings
  if (!isRecord(options) || typeof options.music !== 'boolean' || typeof options.sfx !== 'boolean') {
    throw new Error('声音开关无效')
  }
  profile.settings.music = options.music
  profile.settings.sfx = options.sfx
  if (data.version === 2) {
    if (
      !isVolume(options.musicVolume) ||
      !isVolume(options.sfxVolume) ||
      typeof data.taught !== 'boolean'
    ) {
      throw new Error('音量或教学记录无效')
    }
    profile.settings.musicVolume = options.musicVolume
    profile.settings.sfxVolume = options.sfxVolume
    profile.taught = data.taught
    if (options.prismLevel !== undefined) {
      if (typeof options.prismLevel !== 'string' || !/^[a-z0-9-]{0,48}$/.test(options.prismLevel))
        throw new Error('炫彩追踪关卡无效')
      profile.settings.prismLevel = options.prismLevel
    }
  }
  return profile
}

export class Progress {
  profile = createProfile()
  warning = ''
  private readonly store?: StoragePort
  private previous = { ...this.profile.settings }
  private unsavedWin = false

  constructor(store: StoragePort) {
    const saved = this.read(store)
    if (saved) {
      this.profile = saved
      this.store = store
      this.previous = { ...saved.settings }
    }
  }

  private read(store: StoragePort) {
    let raw: string | null
    try {
      raw = store.getItem(PROFILE_KEY)
    } catch {
      this.warning = '无法读取存档，进度仅本次有效'
      return
    }
    try {
      return decodeProfile(raw)
    } catch {
      this.warning = '存档损坏或版本不兼容，已保留原档'
    }
  }

  private keepBest(levelId: string, stars: number) {
    if (stars > (this.profile.stars[levelId] ?? 0)) this.profile.stars[levelId] = stars
  }

  get pendingWin() {
    return this.unsavedWin
  }

  get canRetryWin() {
    return this.unsavedWin && !!this.store
  }

  private mergeProgress(latest: Profile) {
    for (const [id, stars] of Object.entries(latest.stars)) this.keepBest(id, stars)
    this.profile.taught ||= latest.taught
  }

  /** 回营时先同步另一页的解锁记录，不能覆盖本页尚未写入的成绩与声音设置。 */
  refreshScores() {
    if (!this.store) return
    const latest = this.read(this.store)
    if (latest) this.mergeProgress(latest)
  }

  save(): void {
    if (!this.store) return
    // 另一页面可能已通关或升级了存档版本。写前再读一次，保留更高星数，遇到未知格式停止写入。
    const latest = this.read(this.store)
    if (!latest) return
    this.mergeProgress(latest)
    // 在最新存档的副本上合并。写入失败时，不能把另一页的音量当成本页的改动带到下次重试。
    const choices = this.profile.settings
    const merged = latest.settings
    for (const key of Object.keys(choices) as (keyof Settings)[]) {
      if (choices[key] !== this.previous[key]) Object.assign(merged, { [key]: choices[key] })
    }
    try {
      this.store.setItem(PROFILE_KEY, JSON.stringify({ ...this.profile, settings: merged }))
    } catch {
      this.warning = '无法保存进度，请检查本机存储'
      return
    }
    Object.assign(choices, merged)
    this.previous = merged
    this.unsavedWin = false
    this.warning = ''
  }

  award(levelId: string, stars: number): void {
    if (!isScore(levelId, stars)) throw new RangeError('关卡或星数无效')
    this.keepBest(levelId, stars)
    this.unsavedWin = true
    this.save()
  }
}
