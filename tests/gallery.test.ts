import { describe, expect, it } from 'vitest'
import { ACHIEVEMENTS } from '../src/achievements'
import { badge, type GalleryState, gallery, type MedalView } from '../src/collection/gallery'
import { LEVELS } from '../src/core/content'

const first: MedalView = {
  id: 'first',
  name: '第一盏灯',
  description: '守住晴风草甸的星灯。',
  category: 'journey',
  tier: 'leaf',
  target: 1,
  unit: '次',
  levelId: LEVELS[0].id,
  icon: 'sapling',
  value: 1,
}
const prism: MedalView = {
  id: 'prism',
  name: '星河长明',
  description: '在星灯古树无伤通关三次。',
  category: 'prism',
  tier: 'prism',
  target: 3,
  unit: '次',
  levelId: LEVELS[9].id,
  icon: 'moonCrystal',
  value: 2,
}
const collection: readonly MedalView[] = [
  first,
  { ...first, id: 'tower', category: 'mastery', tier: 'amber', value: 4, target: 3 },
  { ...first, id: 'moon', category: 'challenge', tier: 'moon', value: 0 },
  prism,
]
const state: GalleryState = { filter: 'all', openLevels: [LEVELS[0].id] }

function show(item: MedalView, changes: Partial<GalleryState> = {}) {
  return gallery([item], { ...state, selected: item.id, ...changes })
}

describe('成就收藏室', () => {
  it('沿用弹窗标题、关闭和纸页，按传入顺序展示奖章，保留旧档的佩戴状态', () => {
    const html = gallery(collection, { ...state, equipped: first.id })
    expect(html).toContain('id="panel-title"')
    expect(html).toContain('data-act="close"')
    expect(html).toContain('class="paper"')
    expect(html.match(/data-act="medal-filter"/g)).toHaveLength(6)
    expect(html).toContain('aria-label="第一盏灯，入门，已佩戴"')
    expect(html).toContain('aria-label="星河长明，极难，未达成，2/3 次"')
    expect(html).toContain('class="medal-lock"')
    expect(html).not.toContain('data-act="medal-equip"')
  })

  it.each([
    ['all', ['first', 'tower', 'moon', 'prism']],
    ['journey', ['first']],
    ['mastery', ['tower']],
    ['challenge', ['moon']],
    ['prism', ['prism']],
    ['earned', ['first', 'tower']],
  ] as const)('按 %s 筛选时总数不变，当前分类有且只有一个', (filter, expected) => {
    const html = gallery(collection, { ...state, filter })
    expect(html).toContain('已获得 2 枚，共 4 枚')
    expect(html).toContain(`data-filter="${filter}" aria-pressed="true"`)
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1)
    const ids = Array.from(html.matchAll(/data-act="medal-detail" data-medal="([^"]+)"/g), (m) => m[1])
    expect(ids).toEqual(expected)
  })

  it('失效的选择退回当前奖章架，空分类仍可切换和关闭', () => {
    const html = gallery([prism], { ...state, filter: 'earned', selected: 'removed' })
    expect(html).toContain('还没有获得奖章')
    expect(html).toContain('data-filter="all"')
    expect(html).toContain('data-act="close"')
    expect(html).not.toContain('data-act="medal-detail"')
    expect(gallery([], state)).toContain('这里暂时没有奖章')
  })

  it('只有进度达标才可佩戴，旧日期、验证标记和已佩戴 ID 都不能提前点亮奖章', () => {
    const stale = { ...prism, earnedAt: 1000, verified: true }
    const html = show(stale, { equipped: prism.id })
    expect(html).toContain('data-act="medal-back"')
    expect(html).toContain(prism.description)
    expect(html).toContain('难度 · 极难')
    expect(html).toContain('aria-valuetext="2 / 3 次"')
    expect(html).toContain('未达成')
    expect(html).not.toContain('data-act="medal-equip"')
    expect(html).not.toContain('<time')
    expect(html).not.toContain('服务器验证通过')
    expect(gallery([stale], { ...state, filter: 'earned' })).not.toContain('data-act="medal-detail"')
  })

  it('旧档没有日期也可佩戴，再按同一枚奖章可从名片卸下', () => {
    const html = show(first)
    expect(html).toContain('data-act="medal-equip" data-medal="first" aria-pressed="false"')
    expect(html).toContain('佩戴到名片')
    expect(html).not.toContain('<time')
    const wearing = show(first, { equipped: first.id })
    expect(wearing).toContain('data-act="medal-equip" data-medal="first" aria-pressed="true"')
    expect(wearing).toContain('从名片卸下')
  })

  it('按设备日历显示日期，进度条封顶，普通奖章即便误带标记也不展示验证', () => {
    const day = new Date(2026, 11, 29, 0, 15)
    const html = show({ ...first, earnedAt: day.getTime(), value: 8, verified: true })
    expect(html).toContain(`<time datetime="${day.toISOString()}">2026年12月29日达成</time>`)
    expect(html).toContain('max="1" value="1"')
    expect(html).not.toContain('服务器验证通过')
    expect(show({ ...first, earnedAt: Number.NaN })).not.toContain('<time')
  })

  it('炫彩达标就有星芒，服务器验证另看 verified', () => {
    const won = { ...prism, value: prism.target }
    expect(badge(prism)).not.toContain('medal-flares')
    expect(badge(won)).toContain('medal-flares')
    expect(show(won)).not.toContain('服务器验证通过')
    expect(show({ ...won, verified: true })).toContain('服务器验证通过')
  })

  it('从结算直接查看时不受旧分类限制，只能挑战已开放且存在的关卡', () => {
    const locked = show(prism, { filter: 'journey' })
    expect(locked).toContain(`通过「${LEVELS[8].name}」后解锁「${LEVELS[9].name}」`)
    expect(locked).not.toContain('data-act="medal-play"')
    const open = show({ ...prism, id: 'prism-sanctum' }, { openLevels: [LEVELS[9].id] })
    expect(open).toContain(`data-act="medal-play" data-level="${LEVELS[9].id}"`)
    expect(open).toContain('挑战并追踪')
    expect(open).toContain('data-track="prism-sanctum"')
    expect(show(first, { openLevels: [LEVELS[0].id] })).not.toContain('data-track=')
    expect(open).not.toContain('data-act="medal-equip"')
    expect(show({ ...first, levelId: undefined })).not.toContain('data-act="medal-play"')
    const removed = show({ ...first, levelId: 'removed' }, { openLevels: ['removed'] })
    expect(removed).not.toContain('data-act="medal-play"')
    expect(removed).toContain('对应关卡暂未开放')
  })

  it('单局奖章只列已经开放且满足条件的地图，旅程不设追踪', () => {
    function item(name: string) {
      const rule = ACHIEVEMENTS.find(({ id }) => id === name)
      if (!rule) throw new Error(name)
      return { ...rule, value: 0 }
    }
    const solo = item('one-variety')
    expect(show(solo)).toContain('data-track="one-variety"')
    expect(show(solo)).toContain('第 1 关 · 晴风草甸')
    expect(show(solo)).not.toContain('id="medal-stage"')
    const both = show(solo, { openLevels: ['meadow', 'mill'] })
    expect(both).toContain('id="medal-stage"')
    expect(both.match(/<option /g)).toHaveLength(2)
    expect(both).toContain('第 2 关 · 风车麦丘')
    expect(both).not.toContain('第 3 关')
    const selected = show(solo, { openLevels: ['meadow', 'mill'], challengeLevel: 'mill' })
    expect(selected).toContain('value="mill" selected')
    expect(selected).toContain('data-level="mill" data-track="one-variety"')
    expect(selected).toContain('追踪第 2 关')
    expect(selected).toContain('./art/thumbs/mill.webp')
    const replay = show(
      { ...solo, value: solo.target },
      { openLevels: ['meadow', 'mill'], challengeLevel: 'mill', equipped: solo.id },
    )
    expect(replay).toContain('从名片卸下')
    expect(replay).toContain('value="mill" selected')
    expect(replay).toContain('data-level="mill" data-track="one-variety"')
    expect(replay).toContain('<span class="track-at">再战第 2 关</span>')
    const locked = show(solo, { openLevels: ['meadow', 'mill'], challengeLevel: 'brook' })
    expect(locked).toContain('value="meadow" selected')
    expect(locked).not.toContain('value="brook"')
    const journey = item('first-light')
    expect(show(journey)).toContain('挑战晴风草甸')
    expect(show(journey)).not.toContain('data-track=')
    const earned = show({ ...journey, value: journey.target })
    expect(earned).toContain('再次挑战')
    expect(earned).not.toContain('data-track=')
    expect(show(item('first-trio'))).not.toContain('data-act="medal-play"')
    const relay = item('distant-glow')
    expect(show(relay)).toContain('通过「晶芽石窟」后解锁「月莲环池」')
    expect(show(relay)).not.toContain('data-act="medal-play"')
    const full = show(relay, { openLevels: LEVELS.map(({ id }) => id) })
    expect(full.match(/<option /g)).toHaveLength(2)
    expect(full).toContain('第 10 关 · 星灯古树')
    expect(full).not.toContain('第 9 关')
  })

  it('独立奖章复用图集，不与宿主抢事件或重复定义 SVG ID', () => {
    const html = badge(prism)
    expect(html).toContain('./art/relays.webp')
    expect(html).toContain('role="img"')
    expect(html).not.toMatch(/\sid=|data-act=|<button/)
    expect(badge({ ...first, icon: 'constructor' })).toContain('medal-missing')
  })

  it('名称、条件、单位与按钮参数按文本转义', () => {
    const input = `<芽灯 & "星辰" '双叶'>`
    const text = '&lt;芽灯 &amp; &quot;星辰&quot; &#39;双叶&#39;&gt;'
    const item = { ...first, id: input, name: input, description: input, unit: input }
    for (const html of [badge(item), gallery([item], state), show(item)]) {
      expect(html).not.toContain(input)
      expect(html).toContain(text)
    }
    expect(show(item)).toContain(`data-medal="${text}"`)
    expect(show(item)).toContain(`<p>${text}</p>`)
    expect(show(item)).toContain(`aria-valuetext="1 / 1 ${text}"`)
  })
})
