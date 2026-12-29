import { expect, it } from 'vitest'
import { ACHIEVEMENTS } from '../src/achievements'
import { gallery } from '../src/collection/gallery'
import { createProfile } from '../src/storage/profile'
import { chapterTrials } from '../src/ui/journey'

it.each([
  [0, '未达成', '挑战并追踪'],
  [1, '已获得', '再次挑战'],
] as const)('三哨守双桥进度为 %i 时，收藏室与关卡挑战均显示「%s」和「%s」', (value, status, action) => {
  const rule = ACHIEVEMENTS.find((item) => item.id === 'bridge-watch')
  if (!rule) throw new Error('缺少三哨守双桥')
  const item = { ...rule, value }
  const profile = createProfile()
  profile.stars.brook = 3
  const detail = gallery([item], { filter: 'all', selected: item.id, openLevels: ['brook'] })
  const trials = chapterTrials(profile, [item])
  for (const page of [detail, trials]) {
    expect(page).toContain(status)
    expect(page).toContain('data-act="medal-play" data-level="brook" data-track="bridge-watch"')
    expect(page).toContain(`>${action}</button>`)
  }
  expect(trials).toContain(`aria-label="${action} · 三哨守双桥" aria-describedby="rule-bridge-watch"`)
})

it('本机获得的炫彩可佩戴和再次挑战，未收到验证结果不显示服务器通过', () => {
  const rule = ACHIEVEMENTS.find((item) => item.id === 'prism-meadow')
  if (!rule) throw new Error('缺少一萤守草甸')
  const item = { ...rule, value: rule.target }
  const local = gallery([item], { filter: 'earned', selected: item.id, openLevels: ['meadow'] })
  expect(local).toContain('佩戴到名片')
  expect(local).toContain('再次挑战')
  expect(local).toContain('data-level="meadow" data-track="prism-meadow"')
  expect(local).not.toContain('服务器验证通过')
})
