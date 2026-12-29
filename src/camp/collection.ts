import { LEVELS } from '../core/content'
import { HERO_IDS, type HeroId } from '../core/hero'

export { HERO_IDS, type HeroId }

export const CHARGE_AMOUNTS = [6, 30, 68, 128] as const
export const NOBLE_THRESHOLDS = [0, 6, 18, 36, 68, 108, 168, 258, 388, 518, 648] as const
export const V10_CODE = 'YADENG-V10'
export const FRAMES = [
  { id: 'plain', name: '原木', level: 0, cost: 0 },
  { id: 'leaf', name: '松叶', level: 1, cost: 0 },
  { id: 'honey', name: '蜜金', level: 3, cost: 0 },
  { id: 'moon', name: '月辉', level: 6, cost: 0 },
  { id: 'crown', name: '星冠', level: 10, cost: 0 },
  { id: 'dawn', name: '晨曦', level: 0, cost: 6 },
  { id: 'aurora', name: '极光', level: 0, cost: 15 },
  { id: 'galaxy', name: '银河', level: 0, cost: 30 },
] as const
export type FrameId = (typeof FRAMES)[number]['id']

export interface Collection {
  version: 1
  revision: number
  hero: HeroId
  firstGift: boolean
  points: number
  redeemed: boolean
  dew: number
  frame: FrameId
  owned: FrameId[]
  wins: Record<HeroId, string[]>
  card: { start: number; claimed: number } | null
  lastDay: number
  lastWin: number | null
  noticeRead: boolean
}

export type CollectionAction =
  | { type: 'charge'; amount: number; revision: number }
  | { type: 'redeem'; code: string }
  | { type: 'hero'; hero: HeroId }
  | { type: 'frame' | 'buy'; frame: FrameId }
  | { type: 'openCard' | 'claimCard' | 'readNotice' }
  | { type: 'win'; hero: HeroId; levelId: string }

export interface CollectionResult {
  ok: boolean
  state: Collection
  message: string
  dew: number
}

export function createCollection(): Collection {
  return {
    version: 1,
    revision: 0,
    hero: 'guo',
    firstGift: false,
    points: 0,
    redeemed: false,
    dew: 0,
    frame: 'plain',
    owned: [],
    wins: { guo: [], xu: [], wei: [], king: [] },
    card: null,
    lastDay: 0,
    lastWin: null,
    noticeRead: false,
  }
}

const maxLevel = NOBLE_THRESHOLDS.length - 1
const levelIds = new Set(LEVELS.map((level) => level.id))
const cardDays = 30
// 末笔模拟充值可能整档跨过 V10。兑换码从不向累计数写入虚构金额。
const totals = new Set([0])
for (const points of totals) {
  if (points < NOBLE_THRESHOLDS[maxLevel]) {
    for (const amount of CHARGE_AMOUNTS) totals.add(points + amount)
  }
}

export function nobleLevel(c: Collection) {
  if (c.redeemed) return maxLevel
  let level = 0
  while (level < maxLevel && c.points >= NOBLE_THRESHOLDS[level + 1]) level++
  return level
}

export function dailyDew(level: number) {
  return level >= 10 ? 5 : level >= 8 ? 4 : level >= 5 ? 3 : level >= 2 ? 2 : 1
}

export function hasHero(c: Collection, id: HeroId) {
  return HERO_IDS.includes(id) && (id !== 'king' || c.firstGift)
}

export function hasFrame(c: Collection, id: FrameId) {
  const frame = FRAMES.find((item) => item.id === id)
  return !!frame && (frame.cost ? c.owned.includes(id) : nobleLevel(c) >= frame.level)
}

function count(n: unknown, max = Number.MAX_SAFE_INTEGER): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max
}

// 宿主传入毫秒时间戳。固定在 UTC+8 零点换日，设备切换时区不改变已领天数。
export function campDay(nowMs: number) {
  if (!count(nowMs, 8_640_000_000_000_000)) throw new Error('设备日期无效')
  return Math.floor((nowMs + 8 * 3_600_000) / 86_400_000)
}

export function cardStatus(c: Collection, nowMs: number) {
  if (!c.card) return { active: false, remaining: 0, available: 0, claimed: 0 }
  const { start, claimed } = c.card
  const elapsed = Math.max(c.lastDay, campDay(nowMs)) - start
  const remaining = Math.max(0, cardDays - elapsed)
  const available = Math.min(cardDays, elapsed + 1) - claimed
  return { active: remaining > 0, remaining, available, claimed }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 仅缺档时创建。坏档和新版本交给宿主保留原文并停止写入。 */
export function decodeCollection(raw: string | null): Collection {
  if (raw === null) return createCollection()
  const data: unknown = JSON.parse(raw)
  if (!record(data) || data.version !== 1) throw new Error('小队存档版本不兼容')
  const { wins, owned, card, lastDay, lastWin } = data
  if (
    Object.keys(data).length !== Object.keys(createCollection()).length ||
    !count(data.revision) ||
    !count(data.points) ||
    !totals.has(data.points) ||
    data.firstGift !== Boolean(data.points) ||
    typeof data.redeemed !== 'boolean' ||
    (data.redeemed && data.points >= NOBLE_THRESHOLDS[maxLevel]) ||
    typeof data.noticeRead !== 'boolean' ||
    !count(data.dew) ||
    !count(lastDay, 100_000_000) ||
    (lastWin !== null && !count(lastWin, lastDay)) ||
    !Array.isArray(owned) ||
    new Set(owned).size !== owned.length ||
    !owned.every((id) => FRAMES.some((f) => f.id === id && f.cost > 0)) ||
    !record(wins) ||
    Object.keys(wins).length !== HERO_IDS.length
  )
    throw new Error('小队记录无效')
  if (
    card !== null &&
    (!record(card) ||
      Object.keys(card).length !== 2 ||
      !count(card.start, lastDay) ||
      !count(card.claimed, Math.min(cardDays, lastDay - card.start + 1)))
  )
    throw new Error('月卡记录无效')
  const result = data as unknown as Collection
  let hasWin = false
  for (const hero of HERO_IDS) {
    const levels = wins[hero]
    if (
      !Array.isArray(levels) ||
      levels.length !== new Set(levels).size ||
      !levels.every((id) => levelIds.has(id)) ||
      (levels.length && !hasHero(result, hero))
    )
      throw new Error('英雄亲守记录无效')
    if (levels.length) hasWin = true
  }
  if (hasWin !== (lastWin !== null)) throw new Error('首胜日期无效')
  if (!hasHero(result, result.hero) || !hasFrame(result, result.frame)) throw new Error('小队装配无效')
  return result
}

/** 只生成下一份档案，宿主将英雄、奖励、领取记录一起保存成功后再展示结果。 */
export function applyCollection(c: Collection, action: CollectionAction, nowMs: number): CollectionResult {
  const day = Math.max(c.lastDay, campDay(nowMs))
  const fail = (message: string): CollectionResult => ({ ok: false, state: c, message, dew: 0 })
  function commit(patch: Partial<Collection>, message: string, dew = 0): CollectionResult {
    const state = { ...c, ...patch, lastDay: day, revision: c.revision + 1, dew: c.dew + dew }
    if (!count(state.revision) || !count(state.dew)) return fail('小队记录超出上限')
    return { ok: true, state, message, dew }
  }

  const level = nobleLevel(c)
  switch (action.type) {
    case 'charge': {
      // 确认时携带弹窗打开前的档案版本。重复点击或别页已改档，必须重新确认。
      if (action.revision !== c.revision) return fail('小队记录已更新，请重新确认')
      if (!CHARGE_AMOUNTS.some((amount) => amount === action.amount)) return fail('请选择有效的模拟档位')
      if (c.firstGift && level === maxLevel) return fail('已达到贵族 V10')
      const points = c.points + action.amount
      const next = nobleLevel({ ...c, points })
      const gained = next - level
      const gift = c.firstGift ? '' : '，金色英雄魔王郭已加入小队'
      const bonus = gained ? `，升至 V${next}，星露 +${gained}` : ''
      return commit({ points, firstGift: true }, `模拟充值成功，不扣费${gift}${bonus}`, gained)
    }
    case 'redeem': {
      if (typeof action.code !== 'string' || action.code.trim().toUpperCase() !== V10_CODE)
        return fail('兑换码无效')
      if (c.redeemed) return fail('已使用此兑换码')
      if (level === maxLevel) return fail('已达到贵族 V10')
      const gained = maxLevel - level
      return commit({ redeemed: true }, `贵族升至 V10，星露 +${gained}`, gained)
    }
    case 'hero':
      if (!hasHero(c, action.hero)) return fail('英雄尚未加入小队')
      if (action.hero === c.hero) return fail('已出战')
      return commit({ hero: action.hero }, '出战英雄已更换')
    case 'frame':
    case 'buy': {
      const frame = FRAMES.find((item) => item.id === action.frame)
      if (!frame) return fail('名片框不存在')
      const unlocked = hasFrame(c, frame.id)
      if (action.type === 'frame') {
        if (!unlocked) return fail('名片框尚未解锁')
        if (c.frame === frame.id) return fail('已佩戴')
        return commit({ frame: frame.id }, `已佩戴「${frame.name}」名片框`)
      }
      if (unlocked) return fail('已拥有此名片框')
      if (!frame.cost) return fail(`贵族 V${frame.level} 解锁`)
      if (c.dew < frame.cost) return fail(`还差 ${frame.cost - c.dew} 星露`)
      return commit(
        { frame: frame.id, owned: [...c.owned, frame.id] },
        `已换取并佩戴「${frame.name}」名片框，星露 −${frame.cost}`,
        -frame.cost,
      )
    }
    case 'openCard': {
      const { active, available } = cardStatus(c, nowMs)
      if (active) return fail('月卡仍在生效中')
      const backfill = available ? `，补领上期星露 +${available}` : ''
      return commit({ card: { start: day, claimed: 0 } }, `模拟月卡已免费开通${backfill}`, available)
    }
    case 'claimCard': {
      if (!c.card) return fail('尚未开通月卡')
      const { available, claimed } = cardStatus(c, nowMs)
      if (!available) return fail('暂无可领取的星露')
      return commit(
        { card: { start: c.card.start, claimed: claimed + available } },
        `月卡星露 +${available}`,
        available,
      )
    }
    case 'win': {
      const { hero, levelId } = action
      if (!hasHero(c, hero) || !levelIds.has(levelId)) return fail('英雄或关卡无效')
      // 结算使用本局带队英雄，即使此时另一页面已更换出战人选。
      const firstGuard = !c.wins[hero].includes(levelId)
      // 跨日重试时按获胜时刻记账。其他页面已结算更新一天的首胜时不倒写。
      const wonOn = campDay(nowMs)
      const daily = c.lastWin !== null && c.lastWin >= wonOn ? 0 : dailyDew(level)
      if (!firstGuard && !daily) return fail('今日首胜和本关亲守奖励已领取')
      const wins = firstGuard ? { ...c.wins, [hero]: [...c.wins[hero], levelId] } : c.wins
      const labels = []
      if (daily) labels.push(`今日首胜 +${daily}`)
      if (firstGuard) labels.push('首次亲守 +1')
      return commit(
        { wins, lastWin: daily ? wonOn : c.lastWin },
        `星露 · ${labels.join('，')}`,
        daily + Number(firstGuard),
      )
    }
    case 'readNotice':
      if (c.noticeRead) return fail('本期公告已读')
      return commit({ noticeRead: true }, '本期公告已读')
  }
}
