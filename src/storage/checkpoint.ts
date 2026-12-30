import { Battle } from '../core/battle'
import { chapterIndex, CLASSIC_LEVELS, LEVELS } from '../core/content'
import { isHeroId } from '../core/hero'
import { type Command, HZ, type Level } from '../core/types'
import type { StoragePort } from './profile'

export const RUN_KEY = 'project10086.run'
const WATCH_KEY = 'project10086.watch'
// v1 至 v4 始终使用原关卡和原战斗规则，续玩时仍按已执行的指令选择旧版格式。
const VERSION = 1
// 无守灯的旧局实际施放过技能后才写 v2。
const HERO_VERSION = 2
// 旧局成功提前迎战后写 v3，可同时包含技能。v1、v2 和炫彩证明不接受合波。
const RUSH_VERSION = 3
// 守灯对局按出战英雄从头模拟，普攻不逐枪写入。旧局首次提前点名用空 guardian 保持旧出招规则。
const GUARD_VERSION = 4
// 新关卡即使没有英雄或未出招，也需要按地空与双抗规则复演。
const AFFINITY_VERSION = 5
const MAX_TICKS = 30 * 60 * HZ
const MAX_COMMANDS = 4096
const MAX_CHARS = 256 * 1024

type Run = { game: Battle; speed: 1 | 2; restartedFinale?: boolean; tracking?: string }
export type CampBattle = Readonly<Pick<Battle, 'level' | 'wave' | 'phase' | 'hearts'>> & {
  readonly hero: Readonly<Pick<Battle['hero'], 'id' | 'guard' | 'casts'>>
}
type RunStorage = StoragePort & { removeItem(key: string): void }

function inProgress(game: Battle) {
  return game.phase === 'active' || game.phase === 'break'
}

function integer(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 默认为炫彩凭证与旧档指令集，只有本机英雄局允许技能。 */
export function isCommand(
  value: unknown,
  level: Level,
  withHero = false,
  withRush = false,
  withGuard = false,
): value is Command {
  if (!object(value)) return false
  const fields = Object.keys(value).length
  const last = level.sites.length - 1
  switch (value.op) {
    case 'guard':
      return withGuard && fields === 2 && typeof value.resting === 'boolean'
    case 'hero':
      return withHero && fields === 2 && isHeroId(value.hero)
    case 'rush':
      return withRush && fields === 1
    case 'launch':
    case 'pause':
    case 'resume':
      return fields === 1
    case 'build':
      return (
        fields === 3 && integer(value.site, last) && level.available.some((kind) => kind === value.kind)
      )
    case 'upgrade':
    case 'sell':
    case 'light':
      return fields === 2 && integer(value.site, last)
    case 'focus': {
      const target = value.target
      if (fields !== 2) return false
      if (target === null) return true
      if (!object(target) || Object.keys(target).length !== 2) return false
      if (target.type === 'crystal') return integer(target.site, last)
      return target.type === 'enemy' && integer(target.id, Number.MAX_SAFE_INTEGER) && target.id > 0
    }
    default:
      return false
  }
}

function advanceTo(game: Battle, tick: number) {
  for (let i = game.tick; i < tick; i++) {
    // 布阵、暂停和终局都不会增加步号，不能靠继续 step 等待下一条命令。
    if (game.paused || !inProgress(game)) return false
    game.step()
    if (game.tick % HZ === 0) game.drain()
  }
  return true
}

function replay(game: Battle, record: unknown[], tick: number, version = VERSION) {
  for (const entry of record) {
    if (!object(entry) || Object.keys(entry).length !== 2) return false
    if (!integer(entry.tick, tick) || entry.tick < game.tick) return false
    if (
      !isCommand(
        entry.command,
        game.level,
        version >= HERO_VERSION,
        version >= RUSH_VERSION,
        !!game.hero.guard,
      )
    )
      return false
    if (!advanceTo(game, entry.tick) || !game.command(entry.command).ok) return false
    if (version < GUARD_VERSION && game.preselected) return false
  }
  if (!advanceTo(game, tick) || !inProgress(game)) return false
  if (game.paused) game.command({ op: 'resume' })
  game.drain()
  return true
}

function restore(raw: string, allowed?: (level: Level) => boolean): Run | 'locked' | undefined {
  if (raw.length > MAX_CHARS) return
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return
  }
  if (!object(data)) return
  const { version } = data
  if (
    version !== VERSION &&
    version !== HERO_VERSION &&
    version !== RUSH_VERSION &&
    version !== GUARD_VERSION &&
    version !== AFFINITY_VERSION
  )
    return
  const withGuardian = version >= GUARD_VERSION
  if (Object.keys(data).length !== (withGuardian ? 7 : 6)) return
  const guardian = withGuardian ? data.guardian : null
  if (guardian !== null && !isHeroId(guardian)) return
  const { levelId, seed, tick, speed, record } = data
  const current = version === AFFINITY_VERSION
  const levels = current ? LEVELS : CLASSIC_LEVELS
  const level = levels.find((item) => item.id === levelId)
  if (!level || !integer(seed, 0xffffffff) || !integer(tick, MAX_TICKS)) return
  if (speed !== 1 && speed !== 2) return
  if (!Array.isArray(record) || !record.length || record.length > MAX_COMMANDS) return
  if (allowed && !allowed(level)) return 'locked'

  const game = new Battle(level, seed, current ? 'current' : 'classic', guardian ?? undefined)
  if (replay(game, record, tick, version)) {
    if (version === GUARD_VERSION && !guardian && !game.preselected) return
    if (version === HERO_VERSION && !game.hero.casts) return
    if (version === RUSH_VERSION && !game.lastRush) return
    return { game, speed }
  }
  if (version !== VERSION) return
  if (level.id !== 'sanctum' || game.phase !== 'lost' || game.stats.lastLeak !== 'moth') return

  // 0.4 可能在蛾王越线后、其余小兽离场前保存。先验证包括尾段在内的全部旧指令。
  // 只有当时确实还能继续的局才回到末波开头，读取本身不覆盖旧记录。
  const legacy = new Battle(level, seed, '0.4.0')
  if (!replay(legacy, record, tick)) return
  const start = legacy.launchedAt
  const restarted = new Battle(level, seed, 'classic')
  if (
    !replay(
      restarted,
      legacy.record.filter((entry) => entry.tick <= start),
      start,
    )
  )
    return
  return { game: restarted, speed, restartedFinale: true }
}

// v1 至 v3 只认六个断点字段，追踪另存。旧版重开同一关时可能留下上一局的目标。
// 用已保存的指令前缀识别续玩，不另存操作明细。这个短校验值不用于判奖或身份验证。
function watchMark(game: Battle, id: string, tick = game.tick, count = game.record.length) {
  // 同种子、同一步开波的两代对局不能继承彼此的追踪。旧标记的算法保持原样。
  const prefix = (game.level.affinities ? 'v5:' : '') + JSON.stringify(game.record.slice(0, count))
  let check = 2166136261
  for (let i = 0; i < prefix.length; i++) check = Math.imul(check ^ prefix.charCodeAt(i), 16777619)
  return `${game.level.id}:${id}:${game.seed}:${tick}:${count}:${check >>> 0}`
}

/** 每个页面只更新自己读到或写入的那一份战斗进度。 */
export class Checkpoints {
  warning = ''
  watchWarning = ''
  private previous: string | null | undefined = null
  private savedTracking?: string
  private savedMark: string | null = null
  // 原文用来发现别页改动。即使同关同种子，只有恢复或写入成功的那一局才能清理它。
  private owner?: Battle
  private prepared?: Run
  private failedReplacement?: Battle

  constructor(private readonly port: RunStorage) {}

  private read() {
    try {
      return this.port.getItem(RUN_KEY)
    } catch {
      this.warning = '无法读取战斗进度，请检查本机存储'
    }
  }

  // 营地展示波次、关卡、灯火与已经出招的英雄。读档时已复演过的战斗，可交给下一次续玩使用一次。
  preview(
    allowed?: (level: Level) => boolean,
  ): { game: CampBattle; restartedFinale?: boolean } | undefined {
    this.prepared = this.load(allowed)
    return this.prepared
  }

  load(allowed?: (level: Level) => boolean): Run | undefined {
    const prepared = this.prepared
    this.prepared = undefined
    this.failedReplacement = undefined
    this.owner = undefined
    this.savedMark = null
    const raw = this.read()
    if (raw === undefined) {
      // 营地没有展示续玩提示，存储恢复后只允许向空栏写入。
      this.previous = null
      return
    }
    // 战斗原文和解锁条件都要重新核对。追踪另存一份，即使战斗没变也需重读。
    let run: Run | 'locked' | undefined
    if (raw !== null) {
      if (prepared && raw === this.previous) {
        run = allowed && !allowed(prepared.game.level) ? 'locked' : { ...prepared, tracking: undefined }
      } else run = restore(raw, allowed)
    }
    if (run === 'locked' || (raw !== null && !run)) {
      this.previous = undefined
      this.warning =
        run === 'locked' ? '续玩关卡尚未解锁，已保留原档' : '战斗进度损坏或版本不兼容，已保留原档'
      return
    }
    this.previous = raw
    this.owner = run?.game
    this.warning = ''
    this.watchWarning = ''
    if (run) {
      try {
        const rawWatch = this.port.getItem(WATCH_KEY)
        this.savedMark = rawWatch
        if (rawWatch?.startsWith(`${run.game.level.id}:`)) {
          const marker =
            rawWatch.length <= 160 && /^[-a-z0-9]+:([-a-z0-9]{1,48}):\d+:(\d+):(\d+):\d+$/.exec(rawWatch)
          if (marker) {
            const [, id, at, length] = marker
            const tick = Number(at)
            const count = Number(length)
            if (
              count > 0 &&
              count <= run.game.record.length &&
              tick <= run.game.tick &&
              rawWatch === watchMark(run.game, id, tick, count)
            )
              run.tracking = id
          } else this.watchWarning = '追踪记录无效，可在暂停时重新选择奖章'
        }
      } catch {
        this.watchWarning = '无法读取追踪记录，可在暂停时重新选择奖章'
      }
    }
    // 炫彩休战会改变守灯伤害，判断以同一份战斗断点为准。追踪副本丢失或落后一页时，
    // 不能在续玩的第一步替玩家放出普攻，也不能把已经取消的休战重新打开。
    if (run?.game.hero.guard) {
      if (run.game.hero.guard.resting) run.tracking = `prism-${run.game.level.id}`
      else if (run.tracking?.startsWith('prism-')) run.tracking = undefined
    }
    this.savedTracking = run?.tracking
    return run
  }

  private unchanged(retry?: Battle) {
    if (this.previous === undefined) return false
    const raw = this.read()
    if (raw === undefined) return false
    if (raw === this.previous) return true
    // 换局首次落盘失败后，原页可能刚结算并清空旧栏。只让这场新战斗补写空栏，
    // 不复活已经结算的续局。发现别页接替过就停止重试，即使后来再次变空。
    if (raw === null && retry && retry === this.failedReplacement) {
      this.previous = null
      this.owner = undefined
      this.savedMark = null
      return true
    }
    this.failedReplacement = undefined
    this.warning = '其他页面已更新战斗进度，请回营地重新载入'
    return false
  }

  // 空营地也可能已经过期。只比较原文，不在这里接管新局或清理无法识别的旧档。
  changedSinceLoad() {
    if (this.previous === undefined) return false
    const raw = this.read()
    return raw !== undefined && raw !== this.previous
  }

  /** 营地确认更换旧局和战报清理断点时，都要核对玩家看到的那一局。 */
  isCurrent(game: CampBattle) {
    return this.owner === game && this.unchanged()
  }

  // 旧版会重写档案并严格核对断点字段。追踪只附在本机续局上，写失败不影响战斗恢复。
  private saveWatch(value?: string, automatic = false) {
    try {
      const current = this.port.getItem(WATCH_KEY)
      if (automatic && current !== this.savedMark) return
      if (current !== (value ?? null)) {
        if (value) this.port.setItem(WATCH_KEY, value)
        else this.port.removeItem(WATCH_KEY)
      }
      this.savedMark = value ?? null
      this.watchWarning = ''
    } catch {
      this.watchWarning = '无法保存奖章追踪，续玩时请核对目标'
    }
  }

  save(game: Battle, speed: 1 | 2, tracking?: string): void {
    if (!inProgress(game) || !this.unchanged(game)) return
    this.failedReplacement = undefined
    this.prepared = undefined
    const { level, tick, seed, record } = game
    if (chapterIndex(level) < 0 || !integer(seed, 0xffffffff) || (speed !== 1 && speed !== 2)) {
      this.warning = '当前战斗不支持续玩'
      return
    }
    if (!integer(tick, MAX_TICKS) || record.length > MAX_COMMANDS) {
      this.warning = '战斗记录过长，本次进度未保存'
      return
    }
    let version = VERSION
    if (level.affinities) version = AFFINITY_VERSION
    else if (game.hero.guard || game.preselected) version = GUARD_VERSION
    else if (game.lastRush) version = RUSH_VERSION
    else if (game.hero.casts) version = HERO_VERSION
    const guardian = version >= GUARD_VERSION ? (game.hero.guard?.leader ?? null) : undefined
    const raw = JSON.stringify({ version, levelId: level.id, seed, tick, speed, record, guardian })
    if (raw.length > MAX_CHARS) {
      this.warning = '战斗记录过长，本次进度未保存'
      return
    }
    try {
      const changed = raw !== this.previous
      if (changed) this.port.setItem(RUN_KEY, raw)
      const replaceWatch = game !== this.owner || tracking !== this.savedTracking || this.watchWarning
      this.previous = raw
      this.owner = game
      this.warning = ''
      // 其他标签只切换了追踪时，普通自动存档不能把它改回旧选择。
      if (replaceWatch || (changed && tracking)) {
        this.saveWatch(tracking && watchMark(game, tracking), !replaceWatch)
        if (!this.watchWarning) this.savedTracking = tracking
      }
    } catch {
      if (this.owner && this.owner !== game) this.failedReplacement = game
      this.warning = this.failedReplacement
        ? '无法保存新战斗，已保留上一局进度'
        : '无法保存战斗进度，请检查本机存储'
    }
  }

  clear(game: Battle): void {
    if (!this.isCurrent(game)) return
    this.prepared = undefined
    try {
      this.port.removeItem(RUN_KEY)
      this.failedReplacement = undefined
      this.previous = null
      this.owner = undefined
      this.warning = ''
      this.saveWatch()
      this.savedTracking = undefined
    } catch {
      this.warning = '无法清除战斗进度，请检查本机存储'
    }
  }
}
