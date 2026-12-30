import { describe, expect, it, vi } from 'vitest'
import chapters from '../data/chapters.json'
import { version } from '../package.json'
import { LETTERS, type Letter } from '../src/camp/bulletins'
import { createCollection } from '../src/camp/collection'
import { CAMP_KEY } from '../src/camp/store'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { canHit, enemyProfile, towerProfile } from '../src/core/matchups'
import { HZ, LIGHT } from '../src/core/types'
import { PlayerSlot } from '../src/player/slot'
import { inbox, message } from '../src/ui/letters/pages'
import { VERSION } from '../src/version'

// 在模块边界替换版号，不改 package.json，也不依赖工作区是否已经升版。
async function lettersFor(build: string) {
  vi.resetModules()
  vi.doMock('../src/version', () => ({ VERSION: build }))
  try {
    return (await import('../src/camp/bulletins')).LETTERS
  } finally {
    vi.doUnmock('../src/version')
    vi.resetModules()
  }
}

function letter(kind: Letter['kind'], rows = LETTERS) {
  const entry = rows.find((item) => item.kind === kind)
  if (!entry) throw new Error(`缺少来信 ${kind}`)
  return entry
}

const words = (html: string) => html.replace(/<[^>]*>/g, '')

describe('森林邮局的版本与历史', () => {
  it('本期公告、守灯指南都跟着运行包走，信封列表不显示版号', () => {
    expect(VERSION).toBe(version)
    for (const kind of ['update', 'trial'] as const) {
      const item = letter(kind)
      expect(item.id).toContain(VERSION)
      expect(item.version).toBe(VERSION)
      expect(words(message(item, 'device', false, false))).toContain(`本期 ${VERSION}`)
    }
    expect(words(inbox(() => false))).not.toMatch(/\d+\.\d+\.\d+/)
    expect(letter('festival').id).toBe('star-crown')
  })

  it('首礼与旧公告跨包保留原 ID，开发时与当期同号的旧消息只列一次', async () => {
    for (const build of [
      '0.8.0',
      '0.7.2',
      '0.9.0',
      '0.10.0',
      '0.10.0-rc.1+BUILD',
      `0.10.0-${'a'.repeat(100)}`,
    ]) {
      const rows = await lettersFor(build)
      const ids = rows.map(({ id }) => id)
      expect(new Set(ids).size).toBe(rows.length)
      for (const id of ids) expect(id).toMatch(/^[a-z0-9._-]{1,80}$/)
      expect(ids).toContain('star-crown')
      expect(ids).toContain('version-0.9.0')
      expect(ids).toContain('version-0.8.0')
      expect(ids).toContain('version-0.7.2')
      expect(rows.filter((row) => row.version === build && row.kind !== 'trial')).toHaveLength(1)
    }
  })

  it('新信先到，往期保留原标识与当时的营地、守灯和塔阵轮换说明', async () => {
    const rows = await lettersFor('0.10.0')
    expect(rows.map((row) => row.id)).toEqual([
      'version-0.10.0',
      'star-crown',
      'trial-0.10.0',
      'version-0.9.0',
      'version-0.8.0',
      'version-0.7.2',
    ])
    const camp = message(letter('camp', rows), 'device', false, false)
    expect(camp).toContain(LEVELS[3].name)
    expect(camp).toContain('不消耗你的萤火')
    expect(camp).toContain('AWM')
    const guard = message(letter('guard', rows), 'device', false, false)
    expect(guard).toContain('守住最后一段路')
    expect(guard).toContain('点名小兽会停下清障')
    expect(guard).toContain('英雄会休战')
    const lineup = message(letter('lineup', rows), 'device', false, false)
    expect(lineup).toContain(`${TOWERS.quill.name}替下${TOWERS.nut.name}`)
    expect(LEVELS.slice(0, 3).map((level) => level.available.includes('nut'))).toEqual([true, false, true])
    expect(LEVELS.slice(0, 2).map((level) => level.available.includes('quill'))).toEqual([false, true])
    for (const level of LEVELS.slice(0, 3)) expect(lineup).toContain(level.name)
    for (const item of rows) {
      const page = message(item, 'device', false, false)
      expect(page.match(/id="panel-title"/g)).toHaveLength(1)
      expect(page).toContain('芽灯小队项目组')
      expect(page).not.toMatch(/https?:\/\/|20\d\d[年/.-]|上架|上线|发布日|测试|试玩|候选版|调试|开发版/)
    }
  })

  it('指南对应实际章节、波次、星数与当前入口的保存范围', () => {
    const item = letter('trial')
    const local = words(message(item, 'device', false, false))
    const chapter = chapters[0]
    expect(LEVELS.map((level) => level.id)).toEqual(chapter.stages.map((stage) => stage.id))
    expect(local).toContain(chapter.name)
    expect(local).toContain(`${chapter.stages.length} 关`)
    expect(local).toContain(`${LEVELS.reduce((total, level) => total + level.waves.length, 0)} 波`)
    expect(local).toContain(`${chapter.stages.length * 3} 颗星`)
    expect(local).toContain(`翻倍 ${LIGHT.ticks / HZ} 秒`)
    expect(local).toContain('本机存档')
    expect(local).not.toContain('登录')
    const guest = words(message(item, 'guest', false, false))
    expect(guest).toContain('刷新或关闭页面后会清空')
    expect(guest).not.toContain('登录')
    const account = words(message(item, 'account', false, false))
    expect(account).toContain('同步星级和普通奖章')
    expect(account).toContain('新炫彩先存本机，待支持后再同步')
    expect(account).toContain('未打完的对局和小队仍留在本机')
  })

  it('信封标出首次飞行预警，三条换塔建议与新局波次、塔种及抗性相符', () => {
    const update = letter('update')
    const advice = update.sections
    const firstFlight = LEVELS.findIndex((level) =>
      level.waves.some((wave) => wave.groups.some(({ kind }) => enemyProfile(kind).layer === 'air')),
    )
    expect(firstFlight).toBe(5)
    expect(update.summary).toContain(`第 ${firstFlight + 1} 关第 3 波前补${TOWERS.pod.name}`)
    const examples = [
      [firstFlight, 3, 'medic', 'pod', 'quill', 'magic'],
      [0, 5, 'turtle', 'bell', 'pod', 'physical'],
      [9, 10, 'moth', 'prism', 'nut', 'physical'],
    ] as const
    examples.forEach(([index, wave, enemy, better, other, resisted], i) => {
      const level = LEVELS[index]
      const [heading, paragraph] = advice[i]
      expect(level.affinities).toBe(true)
      expect(level.waves.findIndex((w) => w.groups.some((group) => group.kind === enemy))).toBe(wave - 1)
      expect(heading).toContain(level.name)
      expect(heading).toContain(wave === level.waves.length ? '末波前' : `第 ${wave} 波前`)
      expect(heading).toContain(TOWERS[better].name)
      expect(paragraph).toContain(ENEMIES[enemy].name)
      expect(paragraph).toContain(resisted === 'magic' ? '魔抗' : '物抗')
      expect(enemyProfile(enemy)[resisted]).toBeGreaterThan(0)
      expect(level.available).toEqual(expect.arrayContaining([better, other]))
      expect(canHit(better, enemy)).toBe(true)
      expect(towerProfile(better).damage).toBe(resisted === 'magic' ? 'physical' : 'magic')
      if (enemyProfile(enemy).layer === 'air') {
        expect(paragraph).toContain(TOWERS[other].name)
        expect(canHit(other, enemy)).toBe(false)
      }
    })
    expect(TOWERS.bell.ranks[0].slow).toBeGreaterThan(0)
    const copy = words(message(update, 'device', false, false))
    expect(copy).toContain('「地空」')
    expect(copy).toContain('「仅地」')
    expect(copy).toContain('旧局')
  })
})

describe('信封与首礼', () => {
  it('上期公告沿用已读状态，旧指南不会提前点掉本期红点', async () => {
    const previous = await lettersFor('0.9.0')
    const next = await lettersFor('0.10.0')
    const read = new Set([letter('update', previous).id, letter('trial', previous).id])
    expect(next.filter(({ id }) => read.has(id)).map(({ kind }) => kind)).toEqual(['camp'])
    expect(read.has(letter('update', next).id)).toBe(false)
    expect(read.has(letter('trial', next).id)).toBe(false)
  })

  it('把实际来信交给游客档，旧首礼不重写，其他信读完后重开列表仍全部已读', () => {
    const legacy = JSON.stringify({ ...createCollection(), noticeRead: true })
    const data = new Map([[CAMP_KEY, legacy]])
    const port = {
      keys: () => data.keys(),
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    }
    const slot = new PlayerSlot(port)
    expect(LETTERS.filter((item) => slot.hasRead(item.id)).map((item) => item.id)).toEqual(['star-crown'])
    for (const { id } of LETTERS) expect(slot.readLetter(id)).toBe(true)
    expect(data.get(CAMP_KEY)).toBe(legacy)
    const next = new PlayerSlot(port)
    expect(inbox((id) => next.hasRead(id))).toContain('全部已读')
  })

  it('旧档只读过首礼时，其余来信仍各自未读，列表不加载正文插画', () => {
    const calls: string[] = []
    const list = inbox((id) => {
      calls.push(id)
      return id === 'star-crown'
    })
    expect(calls).toEqual(LETTERS.map((row) => row.id))
    expect(list).toContain('data-letter="star-crown" data-read="true"')
    expect(list.match(/data-read="false"/g)).toHaveLength(LETTERS.length - 1)
    expect(list).toContain(`${LETTERS.length - 1} 封未读`)
    expect(list.match(/id="panel-title"/g)).toHaveLength(1)
    expect(list).toContain('data-act="close"')
    expect(list).toContain('回营地')
    expect(inbox(() => false, true)).toContain('回海报')
    expect(list).not.toMatch(/paper-crown|king-awm|data-act="festival"|data-act="hero-story"/)
    expect(inbox(() => true)).toContain('全部已读')
  })

  it('已读写失败仍能看活动和传记，领取前后只改变海报入口', () => {
    const item = letter('festival')
    const offer = message(item, 'device', false, true)
    expect(offer).toContain('class="letters bulletin"')
    expect(offer).toContain('本次已读状态未保存')
    expect(offer).toContain('data-act="letter-retry">重试保存')
    expect(offer).toContain('首充 6 元礼 · 本期免费领取')
    expect(offer).toContain('无需付款')
    expect(offer).toContain('每支小队限领一次')
    expect(offer).toContain('data-act="hero-story" data-hero="king"')
    expect(offer).toContain('data-act="festival"><span>查看首礼</span>')
    expect(offer).not.toContain('data-act="charge-confirm"')
    expect(message(item, 'device', true, true)).toEqual(offer.replace('查看首礼', '回看活动'))
    const temporary = message(item, 'guest', false, false)
    expect(temporary).toContain('刷新或关闭页面后小队会清空')
    expect(temporary).not.toContain('本次已读状态未保存')
  })
})
