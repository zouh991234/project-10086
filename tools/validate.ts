import { readFileSync, readdirSync } from 'node:fs'
import chapters from '../data/chapters.json'
import matchups from '../data/matchups.json'
import { CLASSIC_LEVELS, LEVELS } from '../src/core/content'
import { validateChapters, validateContent, validateMatchups } from '../src/core/validate'

const files = readdirSync('data/levels')
  .filter((name) => name.endsWith('.json'))
  .sort()
const levels: unknown[] = files.map((name) => {
  const file = `data/levels/${name}`
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file} 无法读取关卡 JSON`, { cause: error })
  }
})

const errors = validateMatchups(matchups)
if (!errors.length) errors.push(...validateContent(levels).map((message) =>
  message.replace(/^levels\[(\d+)\]/, (_, index) => `data/levels/${files[index]}`),
))
if (LEVELS.some((level) => level.affinities !== true)) errors.push('第一章新局需要启用地空与物魔规则')
if (CLASSIC_LEVELS.length !== LEVELS.length || CLASSIC_LEVELS.some((level, i) => level.id !== LEVELS[i].id || level.affinities !== undefined)) {
  errors.push('旧局与关卡顺序或规则不符，请检查 data/legacy/chapter-v4.json')
}
if (levels.length !== LEVELS.length) errors.push('data/levels 关卡数量与 LEVELS 解锁表不一致')
levels.forEach((level, i) => {
  if (JSON.stringify(level) !== JSON.stringify(LEVELS[i])) {
    errors.push(`data/levels/${files[i]} 未按文件顺序登记到 LEVELS[${i}]`)
  }
})
if (!errors.length) errors.push(...validateChapters(chapters, LEVELS))
if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else {
  console.log(
    `配置校验通过，${chapters.length} 章，${LEVELS.length} 关，共 ${LEVELS.reduce((sum, level) => sum + level.waves.length, 0)} 波。`,
  )
}
