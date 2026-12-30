import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { AWM_SNIPE, GUARD_ATTACKS, HERO_IDS } from '../src/core/hero'
import { canHit, enemyHealth, enemyProfile, towerProfile } from '../src/core/matchups'
import { ENEMY_IDS, HZ, type Level, TOWER_IDS } from '../src/core/types'
import { battlefield } from '../src/ui/fieldbook/battlefield'
import { grades, readEntry, topicIds } from '../src/ui/fieldbook/book'
import { counters, enemyNotes, heroNotes, heroTargets, towerNotes } from '../src/ui/fieldbook/counters'
import { detail } from '../src/ui/fieldbook/details'
import { hiveTimings } from '../src/ui/fieldbook/hive'
import { guide, special } from '../src/ui/fieldbook/pages'
import {
  encounters,
  example,
  firstFlight,
  fullHealth,
  sharedStages,
  stageTip,
} from '../src/ui/fieldbook/stages'
import { firstHit } from '../src/ui/fieldbook/strike'
import { counterTowers } from '../src/ui/matchup-ui'

// 直接按每波编队验算可见敌种，独立于图鉴按小兽汇总的索引。
function waveKinds(level: Level) {
  return level.waves.map(({ groups }) => {
    const kinds = new Set(groups.map(({ kind }) => kind))
    if (kinds.has('spore') || kinds.has('moth')) kinds.add('bud')
    return kinds
  })
}

describe('森林图鉴的关卡和出场条件', () => {
  it('十关 87 波逐一核对，同波多队和同种小菇只占一个波号', () => {
    expect(LEVELS).toHaveLength(10)
    expect(LEVELS.flatMap((level) => level.waves)).toHaveLength(87)
    for (const level of LEVELS) {
      const waves = waveKinds(level)
      const entries = encounters(level)
      const first = entries.map(({ waves }) => waves[0])
      expect(first).toEqual([...first].sort((a, b) => a - b))
      expect(entries).toHaveLength(new Set(entries.map(({ kind }) => kind)).size)
      for (const kind of ENEMY_IDS) {
        const expected = waves.flatMap((kinds, i) => (kinds.has(kind) ? [i + 1] : []))
        const entry = entries.find((item) => item.kind === kind)
        expect(entry?.waves ?? [], level.name + ENEMIES[kind].name).toEqual(expected)
        if (entry && kind !== 'bud') expect(entry.sources).toEqual(['wave'])
      }
    }
  })

  it('绒芽菇不占预告编队，第四关起可由分裂产生，终关第十波还能由蛾王召来', () => {
    const buds = LEVELS.map((level) => encounters(level).find(({ kind }) => kind === 'bud'))
    expect(buds.slice(0, 3)).toEqual([undefined, undefined, undefined])
    for (const entry of buds.slice(3, 9)) expect(entry?.sources).toEqual(['split'])
    expect(buds[9]).toEqual({ kind: 'bud', waves: [3, 7, 9, 10], sources: ['split', 'summon'] })
    expect(sharedStages('fan', 'bud').map(({ id }) => id)).toEqual(['grotto'])
    expect(sharedStages('quill', 'moth')).toEqual([])
  })

  it.each([0.001, 1, 1.5])('生命倍率 %s 时对照实战出生值，护盾另计', (hpScale) => {
    const groups = ENEMY_IDS.map((kind) => ({ kind, count: 1, at: 0, gap: 1, path: 0 }))
    const level = { ...LEVELS[0], hpScale, waves: [{ title: '入场', groups }] }
    const game = new Battle(level)
    expect(game.command({ op: 'launch' }).ok).toBe(true)
    game.step()
    expect(game.enemies.map(({ kind, maxHp, shield }) => [kind, maxHp, shield])).toEqual(
      ENEMY_IDS.map((kind) => [kind, enemyHealth(level, kind), ENEMIES[kind].shield]),
    )
  })

  it.each([
    { kind: 'spore', hpScale: 0.3, count: 2, source: 'split' },
    { kind: 'moth', hpScale: 0.015, count: 4, source: 'summon' },
    { kind: 'moth', hpScale: 0.005, count: 0, source: 'summon' },
  ] as const)('$kind 倍率 $hpScale 时，可能出现与实际生成有别', ({ kind, hpScale, count, source }) => {
    // 地面双生菇由爆栗炮击倒。飞行蛾王由逐光盏打穿半血线或直接击倒。
    const groups = [{ kind, count: 1, at: 0, gap: 1, path: 0 }]
    const level = {
      ...LEVELS[9],
      hpScale,
      sites: [LEVELS[9].paths[0][0]],
      waves: [{ title: '小菇的来路', groups }],
    }
    expect(encounters(level).find((item) => item.kind === 'bud')?.sources).toEqual([source])
    const game = new Battle(level)
    expect(game.command({ op: 'build', site: 0, kind: kind === 'moth' ? 'prism' : 'nut' }).ok).toBe(true)
    expect(game.command({ op: 'launch' }).ok).toBe(true)
    game.step()
    const buds = game.enemies.filter((enemy) => enemy.kind === 'bud')
    expect(buds).toHaveLength(count)
    for (const bud of buds) expect(bud.hp).toBe(enemyHealth(level, 'bud'))
  })

  it('每关的战术都有可建的塔，提到的小兽确实可能在指定波次出现', () => {
    for (const level of LEVELS) {
      const tip = stageTip(level)
      const wave = Number(/第\s*(\d+)\s*波/.exec(tip)?.[1])
      const present = waveKinds(level)[wave - 1]
      expect(present, level.name).toBeDefined()
      const towers = TOWER_IDS.filter((kind) => tip.includes(TOWERS[kind].name))
      const enemies = ENEMY_IDS.filter((kind) => tip.includes(ENEMIES[kind].name))
      expect(towers.length, level.name).toBeGreaterThan(0)
      expect(enemies.length, level.name).toBeGreaterThan(0)
      for (const kind of towers) expect(level.available, tip).toContain(kind)
      for (const kind of enemies) expect(present.has(kind), tip).toBe(true)
    }
  })
})

describe('森林图鉴的双向反制', () => {
  it('八塔十二敌逐对查关，不把未开放的塔推荐到该关', () => {
    const chapter = LEVELS.map((level) => ({ level, waves: waveKinds(level) }))
    for (const tower of TOWER_IDS) {
      for (const enemy of ENEMY_IDS) {
        const expected = chapter.flatMap(({ level, waves }) =>
          level.available.includes(tower) && waves.some((wave) => wave.has(enemy)) ? [level.id] : [],
        )
        expect(sharedStages(tower, enemy).map(({ id }) => id)).toEqual(expected)
      }
    }
    expect(new Set(counters.map(({ tower, enemy }) => `${tower}/${enemy}`)).size).toBe(counters.length)
    for (const { tower, enemy, reason } of counters) {
      expect(sharedStages(tower, enemy).length, reason).toBeGreaterThan(0)
      expect(tower === 'fan' || canHit(tower, enemy), reason).toBe(true)
      expect(reason.trim()).not.toBe('')
    }
  })

  it('逐关查塔或小兽都能找到当关可用的搭配', () => {
    for (const level of LEVELS) {
      const kinds = new Set(waveKinds(level).flatMap((wave) => [...wave]))
      const here = counters.filter(
        ({ tower, enemy }) => level.available.includes(tower) && kinds.has(enemy),
      )
      expect(new Set(here.map(({ tower }) => tower)), level.name).toEqual(new Set(level.available))
      expect(
        new Set(here.filter(({ tower }) => tower !== 'fan').map(({ enemy }) => enemy)),
        level.name,
      ).toEqual(kinds)
    }
  })

  it('每种塔和小兽有多种应对，英雄有明确出招时机和局限', () => {
    expect(new Set(HERO_IDS.flatMap((id) => heroTargets[id]))).toEqual(new Set(ENEMY_IDS))
    for (const kind of TOWER_IDS) {
      expect(counters.filter(({ tower }) => tower === kind).length, kind).toBeGreaterThanOrEqual(2)
      expect(towerNotes[kind].technique.trim()).not.toBe('')
      expect(towerNotes[kind].pitfall.trim()).not.toBe('')
    }
    for (const kind of ENEMY_IDS) {
      expect(counters.filter(({ enemy }) => enemy === kind).length, kind).toBeGreaterThanOrEqual(2)
      expect(enemyNotes[kind].threat.trim()).not.toBe('')
      expect(enemyNotes[kind].response.trim()).not.toBe('')
    }
    for (const id of HERO_IDS) {
      expect(heroNotes[id].timing.trim()).not.toBe('')
      expect(heroNotes[id].pitfall.trim()).not.toBe('')
      expect(heroTargets[id].length).toBeGreaterThan(0)
      expect(new Set(heroTargets[id]).size).toBe(heroTargets[id].length)
      for (const kind of heroTargets[id]) expect(ENEMY_IDS).toContain(kind)
    }
  })
})

describe('实际翻页内容', () => {
  it('十个实战例子直达指定波次，首个防空示例能选出推荐、减伤与打不到的三座塔', () => {
    const first = LEVELS.find(firstFlight)
    expect(first?.id).toBe('nocturne')
    expect(guide('how')).toEqual(guide('how', first?.id))
    for (const level of LEVELS) {
      const { enemy, wave } = example(level)
      const page = guide('how', level.id)
      const targets = waveKinds(level)[wave - 1]
      expect(targets.has(enemy), level.id).toBe(true)
      expect(page).toContain(`data-id="${level.id}" data-wave="${wave}"`)
      expect(page).toContain(`data-section="hits" data-id="${enemy}" data-stage="${level.id}"`)
      const [best] = counterTowers(level, enemy)
      expect(page).toContain(`先试${TOWERS[best].name}`)
      expect(canHit(best, enemy)).toBe(true)
      for (const kind of TOWER_IDS) {
        expect(page.includes(`data-section="towers" data-id="${kind}"`)).toBe(
          level.available.includes(kind),
        )
      }
      const air = waveKinds(level).findIndex((wave) =>
        [...wave].some((kind) => enemyProfile(kind).layer === 'air'),
      )
      expect(firstFlight(level)).toBe(air + 1)
    }
    const home = guide('how')
    for (const text of [
      '先试豆荚连射',
      '魔抗 30%',
      '扣血 22',
      '魔抗挡 10 点',
      '打不到飞行目标',
      '扣血 16',
    ]) {
      expect(home).toContain(text)
    }
  })

  it('塔与小兽的每个筛选结果都按战斗配置取值，名字带“飞”不代表会飞', () => {
    for (const kind of TOWER_IDS) {
      const { targets, damage } = towerProfile(kind)
      const needle = `data-section="towers" data-id="${kind}"`
      for (const [filter, selected] of [
        ['对空', targets === 'both'],
        ['仅地', targets === 'ground'],
        ['物理', damage === 'physical'],
        ['魔法', damage === 'magic'],
      ] as const)
        expect(guide('towers', filter).includes(needle), filter + kind).toBe(selected)
    }
    for (const kind of ENEMY_IDS) {
      const { layer, physical, magic } = enemyProfile(kind)
      const needle = `data-section="enemies" data-id="${kind}"`
      for (const [filter, selected] of [
        ['飞行', layer === 'air'],
        ['物抗', physical > 0],
        ['魔抗', magic > 0],
        ['甲盾', !!(ENEMIES[kind].armor || ENEMIES[kind].shield)],
      ] as const)
        expect(guide('enemies', filter).includes(needle), filter + kind).toBe(selected)
    }
    expect(guide('enemies', '飞行')).not.toContain('飞耳狐')
  })

  it('双向词条列齐同关对象，不能出手的塔有明确原因，不捏造一次伤害', () => {
    for (const tower of TOWER_IDS) {
      const towerPage = detail({ section: 'towers', id: tower })
      for (const enemy of ENEMY_IDS) {
        const common = sharedStages(tower, enemy).length > 0
        expect(towerPage.includes(`data-section="enemies" data-id="${enemy}"`)).toBe(common)
        const enemyPage = detail({ section: 'enemies', id: enemy })
        expect(enemyPage.includes(`data-section="towers" data-id="${tower}"`)).toBe(common)
        if (!common || canHit(tower, enemy)) continue
        const row = detail({ section: 'hits', id: enemy, grade: 1 })
          .split(`data-id="${tower}"`)[1]
          .split('</button>')[0]
        expect(row).toContain(tower === 'fan' ? '只给邻塔加速' : '打不到飞行目标')
        expect(row).not.toContain('扣血')
      }
    }
  })

  it('从单关查到首击只保留该关三塔。分裂、召援可以查，陌生关卡或异关目标不能伪造', () => {
    for (const level of LEVELS) {
      for (const { kind, waves } of encounters(level)) {
        const stage = level.id
        const entry = readEntry({ section: 'hits', id: kind, stage })
        if (entry?.section !== 'hits') throw new Error(stage + kind)
        const wave = battlefield({ section: 'stages', id: stage, wave: waves[0] })
        expect(wave).toContain(`data-section="enemies" data-id="${kind}" data-stage="${stage}"`)
        const page = detail({ section: 'enemies', id: kind, stage })
        expect(page).toContain(`data-section="hits" data-id="${kind}" data-stage="${stage}"`)
        const hits = detail(entry)
        expect(hits).toContain(`本关生命 ${enemyHealth(level, kind)}`)
        for (const tower of TOWER_IDS) {
          const needle = `data-section="towers" data-id="${tower}"`
          expect(hits.includes(needle)).toBe(level.available.includes(tower))
          expect(page.includes(needle)).toBe(level.available.includes(tower))
        }
      }
    }
    expect(readEntry({ section: 'hits', id: 'moth', stage: 'meadow' })).toBeUndefined()
    expect(readEntry({ section: 'enemies', id: 'medic', stage: 'unlisted' })).toBeUndefined()
    expect(fullHealth('turtle')).toBe(248)
    expect(firstHit('pod', 'turtle', 1, { ...LEVELS[0], hpScale: 0.01 })).toMatchObject({
      power: 16,
      resisted: 3,
      damage: 2,
      overflow: 11,
    })
  })

  it('根目录和详情页保持独立，未选分类不带整册插画', () => {
    const home = guide('how')
    expect(home).toContain('每关可选三种塔')
    expect(home).toContain('点名小兽会停下清障')
    expect(home).toContain('用萤火')
    expect(home).not.toMatch(/guardians-cast\.webp|stride\.webp|ranks\.webp|wings\.webp|relays\.webp/)
    expect(guide('monsters')).toBe(guide('enemies'))
    expect(guide('<invalid>')).toBe(home)
    expect(readEntry({ section: 'heroes', id: '__proto__' })).toBeUndefined()
    expect(readEntry({ section: 'stages', id: 'meadow', wave: '-1' })).toBeUndefined()
    const roots = ['how', 'towers', 'enemies', 'stages', 'heroes'].map((tab) => guide(tab))
    const inner = [
      ...topicIds.map((id) => detail({ section: 'how', id })),
      ...TOWER_IDS.map((id) => detail({ section: 'towers', id })),
      ...ENEMY_IDS.map((id) => detail({ section: 'enemies', id })),
      ...HERO_IDS.map((id) => detail({ section: 'heroes', id })),
      ...LEVELS.map(({ id }) => detail({ section: 'stages', id, wave: 1 })),
      ...ENEMY_IDS.map((id) => detail({ section: 'hits', id, grade: 1 })),
    ]
    const art = new Set<string>()
    for (const page of [...roots, ...inner]) {
      expect(page.match(/id="panel-title"/g)).toHaveLength(1)
      expect(page).not.toMatch(/undefined|NaN|<dialog/)
      for (const image of page.matchAll(/\.\/art\/([\w/-]+\.webp)/g)) art.add(image[1])
      for (const match of page.matchAll(/data-act="([^"]+)"/g)) expect(match[1]).toMatch(/^(?:fb-|close$)/)
      for (const match of page.matchAll(
        /data-act="fb-entry" data-section="([^"]+)" data-id="([^"]+)"(?: data-wave="(\d+)")?/g,
      )) {
        const [, section, id, wave] = match
        expect(readEntry({ section, id, wave }), match[0]).toBeDefined()
      }
    }
    for (const level of LEVELS) {
      expect(art.has(`thumbs/${level.map}.webp`)).toBe(true)
      expect(art.has(`${level.map}.webp`)).toBe(false)
    }
    expect(art.has('thumbs/king-awm.webp')).toBe(true)
    for (const path of art)
      expect(existsSync(new URL(`../public/art/${path}`, import.meta.url)), path).toBe(true)
    for (const page of roots) expect(page).toContain('data-act="close"')
    for (const page of inner) {
      expect(page).toContain('data-act="fb-back"')
      expect(page).not.toContain('data-act="close"')
    }
  })

  it('八塔目录列出实际费用和关次，详情与小兽页共用同一套反制理由', () => {
    const rows = guide('towers').split('<article class="catalog">').slice(1)
    expect(rows).toHaveLength(TOWER_IDS.length)
    for (const id of TOWER_IDS) {
      const { name, ranks } = TOWERS[id]
      const stages = LEVELS.flatMap((level, i) => (level.available.includes(id) ? [i + 1] : []))
      const row = rows.find((s) => s.includes(`<h3>${name} `))
      expect(row).toContain(`出战关卡 ${stages.join('、')}</p>`)
      expect(row?.replace(/<[^>]+>/g, '')).toContain(
        `建造 ${ranks[0].cost} · 升二级 ${ranks[1].cost} · 升三级 ${ranks[2].cost}`,
      )
      const page = detail({ section: 'towers', id })
      expect(page).toContain(`<td>${ranks.reduce((sum, rank) => sum + rank.cost, 0)}</td>`)
      expect(page.includes('直接伤害')).toBe(id !== 'fan')
    }
    for (const { tower, enemy, reason } of counters) {
      expect(detail({ section: 'towers', id: tower })).toContain(reason)
      expect(detail({ section: 'enemies', id: enemy })).toContain(reason)
    }
  })

  it('逐波只列本关推荐，编队数排除临时生成的小菇', () => {
    for (const { id, available, waves } of LEVELS) {
      for (const [i, wave] of waves.entries()) {
        const page = detail({ section: 'stages', id, wave: i + 1 })
        const lesson = page.match(/<button\b[^>]*data-act="fb-hive"[^>]*>[\s\S]*?<\/button>/g) ?? []
        expect(lesson, id).toHaveLength(id === 'hive' ? 1 : 0)
        if (id === 'hive') expect(lesson[0]).toContain('一枚萤火')
        expect(page).toContain(`第 ${i + 1} 波 · ${wave.title}`)
        expect(page).toContain(`编队 ${wave.groups.reduce((sum, g) => sum + g.count, 0)} 只`)
        expect(page).not.toContain('本关可用')
        expect(page).toContain('本关推荐')
        for (const kind of TOWER_IDS)
          expect(page.includes(TOWERS[kind].name)).toBe(available.includes(kind))
        const buds = wave.groups.some(({ kind }) => kind === 'moth' || kind === 'spore')
        expect(page.includes('还可能遇到')).toBe(buds)
      }
    }
    const moth = detail({ section: 'enemies', id: 'moth' })
    expect(moth).toContain('data-id="sanctum" data-wave="10"')
    expect(moth).toContain('越线扣 10 点灯火')
  })

  it('明确区分外形和减伤，显示新局实际大招及可选守灯人', () => {
    const rules = detail({ section: 'how', id: 'armor' })
    expect(rules).toContain('物抗挡物理，魔抗挡魔法')
    expect(rules).toContain('仅地塔打不到')
    expect(rules).toContain('飞耳狐跑在地面上')
    expect(rules).toContain('续玩旧局')
    expect(rules).toContain('削去了多少护盾')
    expect(guide('enemies')).not.toContain('厚甲耐打')
    expect(detail({ section: 'enemies', id: 'turtle' })).toContain('没有护甲')
    for (const id of HERO_IDS) {
      const page = detail({ section: 'heroes', id })
      expect(page).toContain(GUARD_ATTACKS[id].name)
      expect(page).toContain(special(id).description)
      for (const kind of heroTargets[id]) {
        expect(detail({ section: 'enemies', id: kind })).toContain(`data-section="heroes" data-id="${id}"`)
      }
    }
    const king = detail({ section: 'heroes', id: 'king' })
    expect(king).toContain('160 是理论单发')
    expect(king).toContain('削盾 80、扣血 80')
    expect(king).not.toContain('红弹追击')
  })
})

describe('首击对照与战斗内核逐项核对', () => {
  it('八塔三个等级逐对比实战，打不到不出手，能命中才计算首击及盾、血和溢出', () => {
    for (const kind of ENEMY_IDS) {
      for (const tower of TOWER_IDS) {
        for (const grade of grades) {
          const level: Level = {
            ...LEVELS[0],
            gold: 999,
            available: [tower],
            sites: [LEVELS[0].paths[0][0]],
            waves: [{ title: '单个目标', groups: [{ kind, count: 1, at: 0, path: 0, gap: 1 }] }],
          }
          const game = new Battle(level)
          expect(game.command({ op: 'build', site: 0, kind: tower }).ok).toBe(true)
          for (let i = 1; i < grade; i++) expect(game.command({ op: 'upgrade', site: 0 }).ok).toBe(true)
          game.command({ op: 'launch' })
          game.step()
          const hit = firstHit(tower, kind, grade, level)
          const fired = game.stats.shots === 1
          expect(!!hit, `${tower} ${grade} 级 / ${kind}`).toBe(fired)
          expect(fired).toBe(canHit(tower, kind))
          if (!hit) {
            expect(game.stats.damage).toBe(0)
            expect(game.stats.hits).toBe(0)
            continue
          }
          const raw = TOWERS[tower].ranks[grade - 1].damage
          expect(hit.armor + hit.resisted + hit.shield + hit.damage + hit.overflow).toBe(raw)
          expect(hit.type).toBe(towerProfile(tower).damage)
          expect(hit.rate).toBe(enemyProfile(kind)[hit.type])
          const shield = game.drain().find((event) => event.type === 'shield')?.amount ?? 0
          expect([hit.damage, hit.shield], `${tower} ${grade} 级 / ${kind}`).toEqual([
            game.stats.damage,
            shield,
          ])
        }
      }
      const page = detail({ section: 'hits', id: kind, grade: 2 })
      for (const tower of TOWER_IDS) {
        expect(page.includes(`data-id="${tower}"`)).toBe(sharedStages(tower, kind).length > 0)
      }
    }
  })

  it('AWM 按新局单发结算，扣血有上限，护甲与护盾分别计算', () => {
    for (const kind of ENEMY_IDS) {
      const level: Level = {
        ...LEVELS[0],
        waves: [{ title: '首击', groups: [{ kind, count: 1, at: 0, path: 0, gap: 1 }] }],
      }
      const game = new Battle(level, 10086, 'current', 'king')
      game.command({ op: 'launch' })
      game.step()
      expect(game.command({ op: 'hero', hero: 'king' }).ok).toBe(true)
      game.step()
      const shot = firstHit('king', kind, 1, level)
      expect(shot?.power).toBe(AWM_SNIPE.power)
      expect(game.hero.last?.impact, kind).toMatchObject({ damage: shot?.damage, shield: shot?.shield })
    }
    expect(firstHit('king', 'snail', 1)).toMatchObject({ armor: 7, shield: 0, damage: 153 })
    expect(firstHit('king', 'crab', 1)).toMatchObject({ armor: 0, shield: 80, damage: 80 })
    expect(firstHit('king', 'puff', 1)).toMatchObject({ damage: ENEMIES.puff.hp, overflow: 95 })
    expect(firstHit('king', 'moth', 1)).toMatchObject({ resisted: 32, damage: 128 })
  })
})

it('蜂蜜回廊在原关卡页试选，先不揭晓答案，查波与反制入口仍可用', () => {
  const entry = { section: 'stages', id: 'hive', wave: 7 } as const
  const closed = detail(entry)
  expect(closed).toContain('data-act="fb-hive" aria-expanded="false"')
  expect(closed).not.toContain('data-act="fb-timing"')
  const open = battlefield(entry, { top: 0 })
  expect(open).not.toContain('fb-hive-turtle')
  expect(open).not.toContain('失守')
  expect(open).not.toContain('满灯三星')
  expect(open.match(/data-act="fb-timing"/g)).toHaveLength(2)
  expect(open).toContain('670 金')
  expect(open).toContain('不扣资源')
  for (const pick of hiveTimings) {
    const result = battlefield(entry, { top: 0, pick })
    expect(result).toContain(`data-choice="${pick.second}" aria-pressed="true"`)
    expect(result).toContain(pick.second === 10 ? '下方直道' : '右上弯道')
    expect(result.includes('竖屏战场的右下弯')).toBe(pick.second === 20)
    expect(result).toContain(pick.hearts ? '满灯三星 · 10 灯' : '失守 · 0 灯')
    expect(result).toContain(`5 号 ${pick.shots[0]} 发 · 9 号 ${pick.shots[1]} 发`)
    expect(result).toContain(`9 号炮有 ${pick.targets[1]} 只`)
    expect(result).toContain('data-gun="5"')
    expect(result).toContain('data-gun="9"')
    expect(result).toContain('data-section="towers" data-id="nut"')
    expect(result).toContain('data-act="fb-wave" data-choice="7"')
    expect(result).not.toMatch(/<dialog|data-act="(?:light|rush|launch)"/)
  }
})

// 蜂蜜回廊研究中种子 10086 的共同指令。只改变第八波点灯时刻，木台下标从 0 开始。
it.each([10, 20])('蜂蜜回廊合波后第 %i 秒点灯，首龟、双炮和结算与图鉴一致', (second) => {
  const opening = [
    [0, { op: 'build', site: 0, kind: 'wax' }],
    [0, { op: 'build', site: 2, kind: 'pod' }],
    [0, { op: 'launch' }],
    [916, { op: 'focus', target: { type: 'crystal', site: 6 } }],
    [1246, { op: 'upgrade', site: 2 }],
    [2120, { op: 'focus', target: { type: 'crystal', site: 7 } }],
    [2540, { op: 'build', site: 4, kind: 'nut' }],
    [2810, { op: 'upgrade', site: 0 }],
    [3240, { op: 'focus', target: { type: 'crystal', site: 8 } }],
    [3350, { op: 'focus', target: { type: 'crystal', site: 9 } }],
    [3540, { op: 'build', site: 8, kind: 'nut' }],
  ] as const
  const game = new Battle(LEVELS[3], 10086, 'current', 'guo')
  function step() {
    game.step()
    return game.drain()
  }
  for (const [tick, command] of opening) {
    for (let i = game.tick; i < tick; i++) step()
    expect(game.command(command)).toEqual({ ok: true })
  }
  for (let i = game.tick; i <= 6298 && !(game.wave === 7 && game.canRush); i++) step()
  expect([game.tick, game.wave, game.enemies.length, game.sparks]).toEqual([6298, 7, 26, 4])
  expect(game.towers.reduce((total, tower) => total + tower.spent, 0)).toBe(670)
  expect(game.command({ op: 'rush' })).toEqual({ ok: true })
  expect(game.lastRush).toBe(8)
  for (let i = 0; i < second * HZ; i++) step()
  const first = game.enemies.find((e) => e.kind === 'turtle' && e.born === game.launchedAt + 1)
  const turtle = first && { x: Math.round(first.x), y: Math.round(first.y) }
  const guns = game.towers.filter((tower) => tower.kind === 'nut')
  expect(guns.map((gun) => gun.site)).toEqual([4, 8])
  const targets = guns.map(
    (gun) => game.enemies.filter((e) => e.hp > 0 && inRange(gun, e, game.level.affinities === true)).length,
  )
  expect(game.links(4)).toEqual([4, 8])
  expect(game.command({ op: 'light', site: 4 })).toEqual({ ok: true })
  expect(guns.map((gun) => gun.litUntil - game.tick)).toEqual([6 * HZ, 6 * HZ])
  const shots = [0, 0]
  for (let i = 0; i < 6 * HZ; i++) {
    for (const event of step()) {
      if (event.type === 'fire' && event.site === 4) shots[0]++
      if (event.type === 'fire' && event.site === 8) shots[1]++
    }
  }
  for (let i = game.tick; i < 8000 && game.phase === 'active'; i++) step()
  expect(game.phase).toBe(second === 10 ? 'lost' : 'won')
  expect(game.stats.lights).toBe(1)
  const { hearts, stars } = game
  expect(hiveTimings.find((row) => row.second === second)).toEqual({
    second,
    turtle,
    targets,
    shots,
    hearts,
    stars,
  })
})
