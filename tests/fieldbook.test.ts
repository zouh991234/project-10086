import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { AWM_SNIPE, GUARD_ATTACKS, HERO_IDS } from '../src/core/hero'
import { ENEMY_IDS, HZ, type Level, TOWER_IDS } from '../src/core/types'
import { battlefield } from '../src/ui/fieldbook/battlefield'
import { grades, readEntry, topicIds } from '../src/ui/fieldbook/book'
import { counters, enemyNotes, heroNotes, heroTargets, towerNotes } from '../src/ui/fieldbook/counters'
import { detail } from '../src/ui/fieldbook/details'
import { firstHit } from '../src/ui/fieldbook/hits'
import { hiveTimings } from '../src/ui/fieldbook/hive'
import { guide, special } from '../src/ui/fieldbook/pages'
import { encounters, enemyHealth, sharedStages, stageTip } from '../src/ui/fieldbook/stages'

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
    { kind: 'moth', hpScale: 0.03, count: 4, source: 'summon' },
    { kind: 'moth', hpScale: 0.01, count: 0, source: 'summon' },
  ] as const)('$kind 倍率 $hpScale 时，可能出现与实际生成有别', ({ kind, hpScale, count, source }) => {
    // 同一发爆栗炮分别击倒双生菇、打穿蛾王半血线、直接击倒蛾王。
    const groups = [{ kind, count: 1, at: 0, gap: 1, path: 0 }]
    const level = {
      ...LEVELS[9],
      hpScale,
      sites: [LEVELS[9].paths[0][0]],
      waves: [{ title: '小菇的来路', groups }],
    }
    expect(encounters(level).find((item) => item.kind === 'bud')?.sources).toEqual([source])
    const game = new Battle(level)
    expect(game.command({ op: 'build', site: 0, kind: 'nut' }).ok).toBe(true)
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
      expect(new Set(here.map(({ enemy }) => enemy)), level.name).toEqual(kinds)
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
  it('根目录和详情页保持独立，未选分类不带整册插画', () => {
    const home = guide('how')
    expect(home).toContain('每关可选三种塔')
    expect(home).toContain('点名小兽会停下清障')
    expect(home).toContain('用萤火')
    expect(home).not.toMatch(/branches\.webp|visitors\.webp|guardians-cast\.webp|stride\.webp/)
    expect(guide('monsters')).toBe(guide('enemies'))
    expect(guide('<invalid>')).toBe(home)
    expect(readEntry({ section: 'heroes', id: '__proto__' })).toBeUndefined()
    expect(readEntry({ section: 'stages', id: 'meadow', wave: '-1' })).toBeUndefined()
    const roots = ['how', 'towers', 'enemies', 'stages', 'heroes'].map(guide)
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
    expect(rules).toContain('没有物抗、魔抗')
    expect(rules).toContain('不分地面和飞行')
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
  it('所有攻击塔三个等级命中单只满状态小兽，首发直接伤害与护盾分账', () => {
    for (const kind of ENEMY_IDS) {
      for (const tower of TOWER_IDS) {
        if (tower === 'fan') continue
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
          const hit = firstHit(kind, TOWERS[tower].ranks[grade - 1].damage)
          const shield = game.drain().find((event) => event.type === 'shield')?.amount ?? 0
          expect([hit.damage, hit.shield], `${tower} ${grade} 级 / ${kind}`).toEqual([
            game.stats.damage,
            shield,
          ])
        }
      }
      const page = detail({ section: 'hits', id: kind, grade: 2 })
      for (const tower of TOWER_IDS) {
        expect(page.includes(`data-id="${tower}"`)).toBe(
          tower !== 'fan' && sharedStages(tower, kind).length > 0,
        )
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
      const { damage, shield } = firstHit(kind, AWM_SNIPE.power)
      expect(game.hero.last?.impact, kind).toMatchObject({ damage, shield })
    }
    expect(firstHit('snail', 160)).toEqual({ armor: 7, shield: 0, damage: 153 })
    expect(firstHit('crab', 160)).toEqual({ armor: 0, shield: 80, damage: 80 })
    expect(firstHit('puff', 160).damage).toBe(ENEMIES.puff.hp)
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
  for (let i = game.tick; i <= 6309 && !(game.wave === 7 && game.canRush); i++) step()
  expect([game.tick, game.wave, game.enemies.length, game.sparks]).toEqual([6309, 7, 26, 4])
  expect(game.towers.reduce((total, tower) => total + tower.spent, 0)).toBe(670)
  expect(game.command({ op: 'rush' })).toEqual({ ok: true })
  expect(game.lastRush).toBe(8)
  for (let i = 0; i < second * HZ; i++) step()
  const first = game.enemies.find((e) => e.kind === 'turtle' && e.born === game.launchedAt + 1)
  const turtle = first && { x: Math.round(first.x), y: Math.round(first.y) }
  const guns = game.towers.filter((tower) => tower.kind === 'nut')
  expect(guns.map((gun) => gun.site)).toEqual([4, 8])
  const targets = guns.map((gun) => game.enemies.filter((e) => e.hp > 0 && inRange(gun, e)).length)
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
