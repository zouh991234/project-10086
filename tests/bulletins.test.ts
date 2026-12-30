import { describe, expect, it, vi } from 'vitest'
import chapters from '../data/chapters.json'
import { version } from '../package.json'
import { LETTERS, type Letter } from '../src/camp/bulletins'
import { createCollection } from '../src/camp/collection'
import { CAMP_KEY } from '../src/camp/store'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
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
  it('本期公告、试玩说明都跟着运行包走，信封列表不显示版号', () => {
    expect(VERSION).toBe(version)
    for (const kind of ['update', 'trial'] as const) {
      const item = letter(kind)
      expect(item.id).toContain(VERSION)
      expect(item.version).toBe(VERSION)
      expect(words(message(item, 'device', false, false))).toContain(`测试版 ${VERSION}`)
    }
    expect(words(inbox(() => false))).not.toMatch(/\d+\.\d+\.\d+/)
    expect(letter('festival').id).toBe('star-crown')
  })

  it('首礼与旧公告跨包保留原 ID，开发时与当期同号的旧消息只列一次', async () => {
    for (const build of ['0.8.0', '0.7.2', '0.9.0', '0.9.0-rc.1+BUILD', `0.9.0-${'a'.repeat(100)}`]) {
      const rows = await lettersFor(build)
      const ids = rows.map(({ id }) => id)
      expect(new Set(ids).size).toBe(rows.length)
      for (const id of ids) expect(id).toMatch(/^[a-z0-9._-]{1,80}$/)
      expect(ids).toContain('star-crown')
      expect(ids).toContain('version-0.8.0')
      expect(ids).toContain('version-0.7.2')
      expect(rows.filter((row) => row.version === build && row.kind !== 'trial')).toHaveLength(1)
    }
  })

  it('测试版区分守灯候选和此前的塔阵轮换，历史例子能从三关配置查到', async () => {
    const rows = await lettersFor('0.9.0')
    expect(rows.map((row) => row.id)).toEqual([
      'version-0.9.0',
      'star-crown',
      'trial-0.9.0',
      'version-0.8.0',
      'version-0.7.2',
    ])
    const update = message(letter('update', rows), 'device', false, false)
    expect(update).toContain(LEVELS[3].name)
    expect(update).toContain('不消耗你的萤火')
    expect(update).toContain('AWM')
    const guard = message(letter('guard', rows), 'device', false, false)
    expect(guard).toContain('守灯候选版')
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
      expect(page).not.toMatch(/https?:\/\/|20\d\d[年/.-]|上架|上线|发布日|物抗|魔抗|双抗|地空|飞行单位/)
    }
  })

  it('试玩说明对应实际章节、波次、星数与当前入口的保存范围', () => {
    const item = letter('trial')
    const local = words(message(item, 'device', false, false))
    const chapter = chapters[0]
    expect(LEVELS.map((level) => level.id)).toEqual(chapter.stages.map((stage) => stage.id))
    expect(local).toContain(chapter.name)
    expect(local).toContain(`${chapter.stages.length} 关`)
    expect(local).toContain(`${LEVELS.reduce((total, level) => total + level.waves.length, 0)} 波`)
    expect(local).toContain(`${chapter.stages.length * 3} 颗星`)
    expect(local).toContain(`翻倍 ${LIGHT.ticks / HZ} 秒`)
    expect(local).toContain('本机试玩')
    expect(local).not.toContain('登录')
    const guest = words(message(item, 'guest', false, false))
    expect(guest).toContain('刷新或关闭页面后会清空')
    expect(guest).not.toContain('登录')
    const account = words(message(item, 'account', false, false))
    expect(account).toContain('同步星级和奖章')
    expect(account).toContain('未打完的对局和小队仍留在本机')
  })

  it('更新信中岩甲龟与铆钉螺的例子符合当前小兽配置', () => {
    const update = words(message(letter('update'), 'device', false, false))
    expect(update).toContain(`${ENEMIES.turtle.name}生命值高`)
    expect(update).toContain(`${ENEMIES.snail.name}有护甲`)
    expect(ENEMIES.turtle.armor ?? 0).toBe(0)
    expect(ENEMIES.snail.armor ?? 0).toBeGreaterThan(0)
    expect(ENEMIES.turtle.hp).toBeGreaterThan(ENEMIES.snail.hp)
  })
})

describe('信封与首礼', () => {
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
