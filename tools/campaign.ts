import { mkdirSync, writeFileSync } from 'node:fs'
import { LEVELS } from '../src/core/content'
import { HZ } from '../src/core/types'
import { campaign } from './campaign-plans'
import { simulate } from './strategies'

// 每关的主方案用于浏览器按键回放，备选和空场保留给平衡对照。
const runs = LEVELS.map((level) => {
  const strategies = campaign[level.id]
  if (!strategies?.length) throw new Error(`${level.name} 缺少通关方案`)
  const attempts = strategies.map((s) => simulate(level, s))
  const main = attempts[0]
  if (main.stars !== 3 || attempts.at(-1)?.phase !== 'lost')
    throw new Error(`${level.name} 未满足三星方案和无操作失败对照`)
  return { id: level.id, name: level.name, attempts }
})
const plans = runs.map(({ id, attempts }) => {
  const { seed, record, stars } = attempts[0]
  return { id, seed, record, stars }
})
mkdirSync('test-results', { recursive: true })
writeFileSync('test-results/campaign.json', `${JSON.stringify({ plans, runs }, null, 2)}\n`)
console.table(
  runs.map(({ name, attempts }) => {
    const [a, b, empty] = attempts
    return {
      关卡: name,
      波数: a.waves.length,
      战斗秒数: Math.round(a.ticks / HZ),
      拦截: a.stats.kills,
      清障: a.stats.cleared,
      点灯: a.stats.lights,
      末波最远进度: `${a.waves.at(-1)?.farthestPercent}%`,
      花费: a.spent,
      剩余: a.gold,
      星级: a.stars,
      备选星级: b.stars,
      空场败于: empty.waves.at(-1)?.wave,
    }
  }),
)
console.log('输入记录及逐波结果已写入 test-results/campaign.json')
