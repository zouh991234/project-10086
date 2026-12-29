import { ACHIEVEMENTS, evaluateAchievements } from '../src/achievements'
import { isPlayerSave, type MedalEntry, newSave, object, type PlayerSave } from '../src/player/schema'
import { readMedalProof, verifyMedal } from './verify-medal'

// 排除设备时钟归零和把 Unix 秒数当作毫秒的记录。旧档缺少日期时保留空白。
const earliestDate = Date.UTC(2000, 0, 1)

function confirmPrism(proof: unknown, previous: PlayerSave) {
  const item = object(proof) && ACHIEVEMENTS.find((a) => a.id === proof.id && a.tier === 'prism')
  if (!item) throw new Error('没有这项炫彩挑战')
  const accepted = previous.medals[item.id]?.verified
    ? readMedalProof(proof, item)
    : verifyMedal(proof, item, evaluateAchievements)
  if (!accepted) throw new Error('炫彩挑战记录未通过复算')
  return item.id
}

/** 合并一份玩家进度。只有已验证的云端旧值和本次复算结果可以授予炫彩。 */
export function validateSave(input: unknown, previous: unknown): PlayerSave {
  if (!object(input)) throw new Error('进度格式不正确')
  const { proof, ...save } = input
  if (!isPlayerSave(save)) throw new Error('进度格式不正确')
  if (previous !== null && !isPlayerSave(previous)) throw new Error('云端存档不兼容，已保留原档')
  const history = previous ?? newSave()
  const confirmed = Object.hasOwn(input, 'proof') ? confirmPrism(proof, history) : undefined
  const result = newSave()
  result.stars = { ...history.stars }
  for (const [id, stars] of Object.entries(save.stars))
    result.stars[id] = Math.max(result.stars[id] ?? 0, stars)

  const journey = evaluateAchievements(result.stars)
  const now = Date.now()
  for (const { id, target, category, tier } of ACHIEVEMENTS) {
    const old = history.medals[id]
    const next = save.medals[id]
    let value: number
    if (tier === 'prism') {
      if (!old?.verified && id !== confirmed) continue
      value = target
    } else if (category === 'journey') value = journey[id]
    else value = Math.max(old?.value ?? 0, next?.value ?? 0)
    if (!value) continue

    const entry: MedalEntry = { value }
    if (tier === 'prism') entry.verified = true
    if (value === target) {
      const dates = old?.verified ? [old.earnedAt] : [old?.earnedAt, next?.earnedAt]
      for (const date of dates) {
        if (date !== undefined && date >= earliestDate && date <= now)
          entry.earnedAt = Math.min(entry.earnedAt ?? date, date)
      }
      if (save.equipped === id) result.equipped = id
    }
    result.medals[id] = entry
  }
  return result
}
