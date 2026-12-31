import { describe, expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { enemyProfile } from '../src/core/matchups'
import type { Command } from '../src/core/types'
import { scouting } from '../src/ui/scouting'
import { waveBatches, waveRoster, waveSummary } from '../src/ui/waves'

function issue(game: Battle, command: Command) {
  expect(game.command(command)).toEqual({ ok: true })
}

function note(game: Battle, tracking?: string) {
  const first = game.phase === 'active' ? game.wave - 1 : game.wave
  return scouting(game.level, first, false, game, tracking)
    .split('<div class="forecasts">')[0]
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
}

function advance(game: Battle, until: () => boolean) {
  for (let i = 0; !until() && i < 3000; i++) game.step()
  expect(until()).toBe(true)
}

describe('来袭预告', () => {
  it('同刻并列，按真实队首入场步排列，不改配置顺序', () => {
    const wave = LEVELS[8].waves[8]
    const before = structuredClone(wave)
    const times = waveBatches(wave).map(([at]) => at)
    expect(times).toEqual([...new Set(wave.groups.map((g) => g.at))].sort((a, b) => a - b))
    expect(wave).toEqual(before)
    const bridge = LEVELS[2].waves[5]
    expect(waveBatches(bridge)[0][1].map((g) => g.kind)).toEqual(['snail', 'turtle'])
    expect(scouting(LEVELS[2], 5, false)).toContain('＋')
  })

  it('十关逐波核对编队数量，合计不多算分裂、召援，转屏不虚构入口', () => {
    for (const level of LEVELS) {
      for (const vertical of [false, true]) {
        const page = scouting(level, 0, vertical, new Battle(level))
        const articles = page.match(/<article\b[\s\S]*?<\/article>/g) ?? []
        expect(articles).toHaveLength(level.waves.length)
        for (const [i, wave] of level.waves.entries()) {
          const article = articles[i]
          const amounts = [...article.matchAll(/× (\d+)/g)].map((m) => Number(m[1]))
          expect(amounts.reduce((sum, n) => sum + n, 0)).toEqual(waveSummary(wave).count)
          const rows = waveRoster(level, wave, vertical)
          expect(amounts).toHaveLength(rows.length)
          for (const { kind, count, gate } of rows) {
            expect(article).toContain(`${ENEMIES[kind].name} × ${count}`)
            if (gate) expect(article).toContain(`<b>${gate}</b>`)
          }
          const air = rows.reduce(
            (sum, { kind, count }) => sum + (enemyProfile(kind).layer === 'air' ? count : 0),
            0,
          )
          if (air) expect(article).toContain(`飞行 ${air}`)
          else expect(article).not.toContain('飞行')
          if (level.id === 'marsh') expect(article).not.toMatch(/<b>[^<]+路<\/b>/)
        }
      }
    }
  })

  it('古树末波保留 25 只名册与致命提示，蛾王和露珠医分两路', () => {
    const level = LEVELS[9]
    const game = new Battle(level)
    const wide = scouting(level, 9, false, game)
    const tall = scouting(level, 9, true, game)
    expect(wide).toContain('共 25 只')
    expect(wide).toContain('月冠蛾王 × 1')
    expect(wide).toContain('上路</b> · 半血召援，抵达古树即落败')
    expect(tall).toContain('右路</b> · 半血召援，抵达古树即落败')
    expect(tall).toContain('左路</b> · 治疗身边伙伴')
    expect(tall).toContain('物抗 20%')
    expect(tall).toContain('魔抗 30%')
    expect(tall).toContain('逐光盏')
    expect(tall).not.toContain('随后')
    expect(tall.match(/data-act="[^"]+"/g)).toEqual(['data-act="scout-site"'])
    expect(tall).toContain('data-pick="prism"')
    expect(game.record).toEqual([])
  })

  it('旧档依旧按当时的编队预览，不把翅膀、双抗和对空建议带进旧局', () => {
    const game = new Battle(LEVELS[9], 10086, 'classic')
    const page = scouting(game.level, 9, true, game)
    expect(page).toContain('月冠蛾王 × 1')
    expect(page).not.toMatch(/飞行|物抗|魔抗|对空|布防建议/)
  })
})

describe('阵容与来路', () => {
  it('草甸首波沿用指引，首批空中小兽提前给出关内可用的对空塔', () => {
    expect(note(new Battle(LEVELS[0]))).toContain('3 号木台建豆荚连射')
    for (const level of LEVELS.slice(5)) {
      const game = new Battle(level)
      const air = level.waves.findIndex((wave) =>
        wave.groups.some((g) => enemyProfile(g.kind).layer === 'air'),
      )
      const advice = note(game)
      expect(advice).toContain(`第 ${air + 1} 波`)
      expect(advice).toContain('还没建对空塔')
      expect(advice).toContain(TOWERS.pod.name)
      const site = Number(advice.match(/(\d+) 号木台/)?.[1]) - 1
      issue(game, { op: 'build', kind: 'pod', site })
      expect(note(game)).not.toContain('还没建对空塔')
    }
  })

  it('古树第 5 波，三级豆荚只守住上路，仍须为下路首医补塔', () => {
    const game = new Battle(LEVELS[9])
    issue(game, { op: 'build', kind: 'pod', site: 0 })
    issue(game, { op: 'upgrade', site: 0 })
    issue(game, { op: 'upgrade', site: 0 })
    game.wave = 4
    game.phase = 'break'
    expect(note(game)).toContain('前方缺对空火力')
    expect(note(game)).toContain('2 号木台建豆荚连射')
  })

  it('草甸第 8 波的建议指向第 9 波龟群，不误标本波领头龟', () => {
    const game = new Battle(LEVELS[0])
    issue(game, { op: 'build', kind: 'pod', site: 2 })
    issue(game, { op: 'launch' })
    game.wave = 8
    expect(note(game)).toContain('第 9 波 · 岩甲龟')
    expect(note(game)).toContain('下波龟群压阵')
  })

  it('已经点名且前方有塔可接应时，不提示再点同一只取消集火', () => {
    const level = LEVELS[5]
    const game = new Battle({ ...level, waves: [level.waves[2]] })
    issue(game, { op: 'build', kind: 'pod', site: 2 })
    issue(game, { op: 'launch' })
    advance(game, () => game.enemies.some((enemy) => enemy.kind === 'medic'))
    const medic = game.enemies.find((enemy) => enemy.kind === 'medic')
    if (!medic) throw new Error('首医未出现')
    expect(note(game)).toContain('点名露珠医')
    issue(game, { op: 'focus', target: { type: 'enemy', id: medic.id } })
    expect(note(game)).toContain('已点名，保持集火')
    expect(note(game)).not.toContain('点名露珠医')
  })

  it('仅地、辅助塔不算对空，已建魔法塔时优先用物理打露珠医', () => {
    const game = new Battle(LEVELS[5])
    issue(game, { op: 'build', kind: 'quill', site: 2 })
    issue(game, { op: 'build', kind: 'quill', site: 4 })
    const limited = scouting(game.level, 0, false, game)
    expect(limited).toContain('scout-tip saving')
    expect(limited).toContain('豆荚连射<span class="scout-price">90 金</span>')
    expect(limited).not.toContain('还差')
    expect(note(game, 'one-variety')).not.toMatch(/号木台建/)
    const cave = new Battle(LEVELS[6])
    issue(cave, { op: 'build', kind: 'fan', site: 0 })
    expect(note(cave)).toContain('还没建对空塔')
    const guarded = new Battle(LEVELS[5])
    issue(guarded, { op: 'build', kind: 'volt', site: 2 })
    guarded.phase = 'break'
    guarded.wave = 2
    expect(note(guarded)).toContain('可补物理火力')
    expect(note(guarded)).toContain('豆荚连射')
    issue(guarded, { op: 'build', kind: 'pod', site: 1 })
    expect(note(guarded)).toContain('豆荚连射可对空')
  })

  it('实际步进至第 6 关首医，清出木台后按点名目标剩余路线选址，读预告不改变本局', () => {
    const game = new Battle(LEVELS[5])
    issue(game, { op: 'build', kind: 'quill', site: 2 })
    issue(game, { op: 'build', kind: 'quill', site: 4 })
    issue(game, { op: 'launch' })
    for (const site of [7, 10]) {
      issue(game, { op: 'focus', target: { type: 'crystal', site } })
      advance(game, () => !game.crystals.some((crystal) => crystal.site === site))
    }
    advance(game, () => game.enemies.some((enemy) => enemy.kind === 'medic'))
    const medic = game.enemies.find((enemy) => enemy.kind === 'medic')
    if (!medic) throw new Error('首医未出现')
    issue(game, { op: 'focus', target: { type: 'enemy', id: medic.id } })
    issue(game, { op: 'pause' })
    const before = JSON.stringify(game)
    expect(note(game)).toContain('8 号木台建豆荚连射')
    expect(JSON.stringify(game)).toBe(before)
    issue(game, { op: 'resume' })
    advance(game, () => medic.remaining < 430)
    expect(note(game)).not.toContain('8 号木台建豆荚连射')
    expect(note(game)).toContain('豆荚连射')
  })
})
