import { describe, expect, it } from 'vitest'
import chapters from '../data/chapters.json'
import { ACHIEVEMENTS } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { LEVELS, TOWERS } from '../src/core/content'
import { HZ } from '../src/core/types'
import { validateChapters } from '../src/core/validate'
import { createProfile } from '../src/storage/profile'
import { guide } from '../src/ui/fieldbook/pages'
import { chapterTrials, stageSelect } from '../src/ui/journey'
import { settlement } from '../src/ui/menu'
import { stageInfo } from '../src/ui/route'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

describe('第一章世界地图与章末条件', () => {
  it('十关连成一条路线，过瀑布不需要重解锁，既有星级照常显示', () => {
    expect(validateChapters(chapters, LEVELS)).toEqual([])
    expect(chapters).toHaveLength(1)
    const profile = createProfile()
    for (const level of LEVELS.slice(0, 5)) profile.stars[level.id] = 2
    const map = stageSelect(profile)
    expect(map.match(/data-act="stage"/g)).toHaveLength(10)
    expect(map.match(/data-rank="boss"/g)).toHaveLength(1)
    expect(map).toContain('data-index="4" data-rank="elite"')
    expect(map).toContain('第 6 关 蓝伞夜径 可挑战')
    expect(map).toContain('第 10 关 星灯古树 章末首领 未解锁')
    expect(stageInfo('nocturne')).toMatchObject({ order: 6, title: '第一章' })
  })

  it('战报按实际换入和换出预告轮换，保留新敌、精英与战术提示', () => {
    const clues = [
      ['棘羽矢替下爆栗炮', '换下爆栗炮，换上棘羽矢'],
      ['新敌 · 铆钉螺'],
      ['蜜蜡炉替下棘羽矢', '换下棘羽矢，换上蜜蜡炉'],
      ['迎战暮冠兽'],
      ['全换 · 电萤枝', '换下蜜蜡炉、爆栗炮、霜铃花，换上电萤枝、棘羽矢、豆荚连射'],
      ['风车苔替下棘羽矢', '换下棘羽矢，换上风车苔'],
      ['换2种 · 逐光盏', '换下电萤枝、风车苔，换上逐光盏、爆栗炮'],
      ['双路拦冲刺'],
      ['决战蛾王'],
    ]
    for (const [i, [visible, spoken = visible]] of clues.entries()) {
      const game = new Battle(LEVELS[i])
      game.phase = 'won'
      const result = settlement(game, i)
      expect(result).toContain(`下一关，${LEVELS[i + 1].name}，${spoken}`)
      expect(result).toContain(`下一关<small>${visible}</small>`)
    }
  })

  it('图鉴的每个塔都列出对应关卡，包含中途离开又回归的塔', () => {
    const rows = guide('towers').split('<article class="catalog">').slice(1)
    expect(rows).toHaveLength(Object.keys(TOWERS).length)
    for (const [key, tower] of Object.entries(TOWERS)) {
      const row = rows.find((entry) => entry.includes(`<h3>${tower.name} `))
      const stages = LEVELS.flatMap((level, i) =>
        level.available.some((kind) => kind === key) ? [i + 1] : [],
      )
      expect(row).toContain(`出战关卡 ${stages.join('、')}</p>`)
    }
    expect(guide('how')).toContain('每关可选三种塔')
  })

  it('前两关三星才给出双桥可选挑战，普通下一关不自动追踪，通关过双桥后不再邀请', () => {
    const game = new Battle(LEVELS[1])
    game.phase = 'won'
    game.stars = 3
    const options = { scores: { meadow: 3, mill: 3 } }
    const report = settlement(game, 1, options)
    expect(report).toContain('data-act="medal-detail" data-medal="bridge-watch"')
    expect(report).toContain('data-act="next" aria-label="下一关，莓溪双桥，换下霜铃花，换上爆栗炮"')
    expect(report).toContain('下一关<small>爆栗炮替下霜铃花</small>')
    expect(report).not.toContain('过桥解锁')
    expect(report).not.toContain('data-act="medal-play"')
    expect(settlement(game, 1, { scores: { meadow: 2 } })).not.toContain('bridge-invite')
    expect(settlement(game, 1, { scores: { meadow: 3, brook: 1 } })).not.toContain('bridge-invite')
    expect(settlement(game, 1, { ...options, tracking: 'one-variety' })).not.toContain('bridge-invite')
    game.stars = 2
    expect(settlement(game, 1, options)).not.toContain('bridge-invite')
  })

  it('双桥三星后可转入清晶升炉，也保留不带条件的普通第四关', () => {
    const game = new Battle(LEVELS[2])
    game.phase = 'won'
    game.stars = 3
    const first = settlement(game, 2, { tracking: 'bridge-watch', scores: { brook: 3 } })
    expect(first).toContain('data-act="medal-detail" data-medal="wax-hive"')
    expect(first).toContain('蜂房暖炉')
    expect(first).toContain('data-act="next"')
    expect(first).not.toContain('data-act="medal-play"')
    expect(settlement(game, 2, { scores: { brook: 3, hive: 1 } })).not.toContain('bridge-invite')
  })

  it('拒绝缺关、重复关、非法坐标和提前标注的首领', () => {
    const data = structuredClone(chapters)
    const stages = data[0].stages
    stages[0].id = stages[1].id
    stages[1].tall = [0, 101]
    stages[2].rank = 'boss'
    stages.pop()
    const errors = validateChapters(data, LEVELS).join(' ')
    for (const text of ['解锁顺序', '百分比', '章末首领', '完整覆盖', '必须拦截'])
      expect(errors).toContain(text)
  })

  it('一星通关就能从地图挑战，未通关的下一关仍可直接游玩', () => {
    const profile = createProfile()
    expect(stageSelect(profile)).not.toContain('data-act="chapter-trials"')
    profile.stars.meadow = 1
    const map = stageSelect(profile)
    expect(map.match(/data-act="chapter-trials"/g)).toHaveLength(1)
    expect(map).toContain('第 2 关 风车麦丘 可挑战')
    const items = ACHIEVEMENTS.map((item) => ({ ...item, value: 0 }))
    const book = chapterTrials(profile, items)
    expect(book.match(/data-act="medal-play"/g)).toHaveLength(1)
    expect(book).toContain('data-level="meadow" data-track="prism-meadow"')
    expect(book).toContain('一萤守草甸')
    expect(book).toContain('未达成')
    expect(book).not.toContain('长坡箭雨')
  })

  it('按关次列出 11 枚专属奖章，已获得仍可追踪，通用、旅程与关卡不符的目标不出现', () => {
    const profile = createProfile()
    for (const level of LEVELS) profile.stars[level.id] = 3
    const items = ACHIEVEMENTS.map((item) => ({ ...item, value: item.id === 'bridge-watch' ? 1 : 0 }))
    const falls = items.find((item) => item.id === 'prism-falls')
    if (!falls) throw new Error('缺少瀑下三响')
    const book = chapterTrials(profile, [
      ...items,
      { ...falls, levelId: 'meadow' },
      { ...falls, category: 'journey' },
    ])
    const links = [...book.matchAll(/data-level="([^"]+)" data-track="([^"]+)"/g)]
    expect(links.map(([, level, id]) => [level, id])).toEqual([
      ['meadow', 'prism-meadow'],
      ['mill', 'quill-row'],
      ['brook', 'bridge-watch'],
      ['hive', 'wax-hive'],
      ['falls', 'prism-falls'],
      ['nocturne', 'volt-pair'],
      ['grotto', 'prism-grotto'],
      ['marsh', 'prism-marsh'],
      ['ruins', 'prism-ruins'],
      ['sanctum', 'ember-reserve'],
      ['sanctum', 'prism-sanctum'],
    ])
    expect(book).toContain('第 3 关 · 莓溪双桥')
    expect(book).toContain('三哨守双桥')
    expect(book).toContain('困难')
    expect(book).toContain('已获得')
    expect(book).toContain(falls.description)
    expect(book).toContain('极难')
    expect(book).not.toContain('一枝成林')
  })

  it('古树末波同阵点亮 3 号塔，第 8 秒漏王失守，第 14 秒接力防空满灯通关', () => {
    const level = LEVELS[9]
    const [route] = campaign.sanctum
    const lights = route.lights?.filter((light) => light.wave < 10) ?? []
    const dark = simulate(level, { ...route, lights })
    const once = (seconds: number) =>
      simulate(level, { ...route, lights: [...lights, { wave: 10, site: 2, offset: seconds * HZ }] })
    const early = once(8)
    const late = once(14)
    for (const run of [early, late]) {
      expect(run.record.slice(0, -1)).toEqual(dark.record)
      expect(run.lights.at(-1)?.sites).toEqual([2, 8, 4, 9])
      expect(run.sparks).toBe(1)
    }
    for (const run of [dark, early]) {
      expect(run.stats).toMatchObject({ firstLeakWave: 10, lastLeak: 'moth', leaks: 1 })
      expect([run.phase, run.hearts, run.stars]).toEqual(['lost', 0, 0])
    }
    expect([late.phase, late.hearts, late.stars, late.stats.leaks]).toEqual(['won', 10, 3, 0])
  })
})
