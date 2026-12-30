import { describe, expect, it } from 'vitest'
import chapters from '../data/chapters.json'
import { LEVELS } from '../src/core/content'
import { readBook, renderBook } from '../tools/chapter-review/book'

describe('离线章节策划手册', () => {
  const book = readBook()

  it('依据章节顺序展示真实编队，分路数和入口数分别统计', () => {
    expect(book.levels.map((row) => row.id)).toEqual(chapters[0].stages.map((stage) => stage.id))
    expect(book.levels.flatMap((row) => row.waves)).toHaveLength(87)
    for (const [i, row] of book.levels.entries()) {
      const level = LEVELS[i]
      expect(row.freeSites + row.crystals.length).toBe(level.sites.length)
      expect(row.paths).toHaveLength(level.paths.length)
      expect(row.image).toMatch(/^data:image\/webp;base64,UklGR/)
      expect(row.waves.map((wave) => wave.groups.map(({ path, count }) => [path, count]))).toEqual(
        level.waves.map((wave) => wave.groups.map(({ path, count }) => [path, count])),
      )
    }
    const pool = book.levels[7]
    expect(pool.paths).toHaveLength(4)
    expect(pool.entrances).toHaveLength(1)
    expect(pool.towers.filter((tower) => tower.debut).map((tower) => tower.name)).toEqual(['逐光盏'])
    const tree = book.levels[9]
    expect(tree.entrances).toHaveLength(3)
    expect(tree.newcomers).toEqual([{ name: '月冠蛾王', wave: 10 }])
    expect(tree.waves[9].groups.some((group) => group.name === '绒芽菇')).toBe(false)
    expect(tree.detail).toContain('4 只绒芽菇')
  })

  it('四份材料只收录有编号的 40 组，提案的选题均能定位', () => {
    expect(book.groups).toHaveLength(40)
    const questions = book.groups.flatMap((group) => group.questions)
    const keys = new Set(questions.map((question) => question.key))
    expect(keys.size).toBe(1000)
    expect(new Set(questions.map((q) => q.text.normalize('NFKC').replace(/[\p{P}\s]/gu, ''))).size).toBe(
      1000,
    )
    for (const plan of book.proposals) {
      expect(book.levels.some((level) => level.id === plan.reference)).toBe(true)
      expect(plan.picks.every((key) => keys.has(key))).toBe(true)
    }
  })

  it('样式、图像和交互均嵌入单页，题文中的 HTML 字样只能作为数据', () => {
    const sample = structuredClone(book)
    sample.groups[0].questions[0].text = '</script><strong>文字</strong>'
    const html = renderBook(sample)
    expect(html).toContain('<title>保卫郭郭 · 章节策划手册</title>')
    expect(html).toContain('保卫郭郭-章节评审选题.md')
    expect(html).not.toMatch(/<(script|img|link)\b[^>]*\b(src|href)=/i)
    expect(html).not.toContain('</script><strong>')
    expect(html).toContain('data:image/webp;base64,')
    expect(html).toMatch(/<style>\s*:root\s*\{/)
    expect(html).not.toContain('/* review */')
    const data = html.match(/<script type="application\/json" id="source">([^<]+)<\/script>/)
    expect(JSON.parse(data?.[1] ?? '{}')).toEqual(sample)
  })
})
