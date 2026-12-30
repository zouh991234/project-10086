import { parseArgs } from 'node:util'
import { version } from '../package.json'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { enemyHealth, enemyProfile, towerProfile } from '../src/core/matchups'
import { ENEMY_IDS, HZ, LIGHT, TOWER_IDS } from '../src/core/types'
import { validateContent } from '../src/core/validate'
import { compareLights, meadowPlans, rangeReport, simulate, waveBudget } from './strategies'

const errors = validateContent(LEVELS)
if (errors.length) throw new Error(errors.join('\n'))
const level = LEVELS.find((entry) => entry.id === 'meadow')
if (!level) throw new Error('未登记晴风草甸首关 meadow')

const { values } = parseArgs({
  options: { json: { type: 'boolean' }, seed: { type: 'string', default: '10086' } },
})
const seed = Number(values.seed)
if (!/^\d+$/.test(values.seed) || !Number.isInteger(seed) || seed > 0xffffffff) {
  throw new Error('请使用 --seed 指定 0 至 4294967295 之间的整数种子')
}
const plans = meadowPlans.map((plan) => simulate(level, plan, seed))
const lights = compareLights(level, seed)
const waves = waveBudget(level)
const ranges = rangeReport(level)
const reference = plans.find((plan) => plan.name === '混合防御')
if (!reference) throw new Error('缺少混合防御对照')

if (values.json) {
  // hp 与逐波总生命都按本关出场血量统计，抗性用百分数，塔的单发基础伤害仍在 ranks 中。
  const enemies = Object.fromEntries(
    ENEMY_IDS.map((kind) => {
      const { layer, physical, magic } = enemyProfile(kind)
      return [
        kind,
        {
          ...ENEMIES[kind],
          hp: enemyHealth(level, kind),
          layer,
          physicalResistancePercent: physical,
          magicResistancePercent: magic,
        },
      ]
    }),
  )
  const towers = Object.fromEntries(
    TOWER_IDS.map((kind) => {
      const { damage, targets } = towerProfile(kind)
      return [kind, { ...TOWERS[kind], damageType: damage, targets }]
    }),
  )
  const rules = { version, hz: HZ, light: LIGHT, level, towers, enemies }
  console.log(JSON.stringify({ seed, rules, waves, ranges, plans, lights }, null, 2))
} else {
  console.log(
    `${level.name} v${version} · 种子 ${seed} · ${HZ} 步/秒 · ${waves.length} 波 · ${waves.reduce((sum, row) => sum + row.enemies, 0)} 只`,
  )
  console.table(
    plans.map((run) => ({
      打法: run.name,
      终局: run.phase === 'won' ? `${run.stars} 星` : `第 ${run.waves.length} 波败`,
      生命: run.hearts,
      漏怪: run.stats.leaks,
      首漏波: run.stats.firstLeakWave || '—',
      清障: run.stats.cleared,
      全清波: run.stats.clearWave || '—',
      收入: run.stats.earned,
      花费: run.spent,
      余额: run.gold,
      秒: Math.round(run.ticks / HZ),
    })),
  )
  console.log('混合防御逐波压力。每发实伤按对敌扣血除以全部发射次数，含清障期间的开火。')
  console.table(
    reference.waves.map((wave, i) => ({
      波: wave.wave,
      敌人: waves[i].enemies,
      总生命: waves[i].hp,
      同屏峰值: wave.peakEnemies,
      最远进度: `${wave.farthestPercent}%`,
      射击: wave.shots,
      命中: wave.hits,
      每发实伤: wave.shots ? (wave.enemyDamage / wave.shots).toFixed(1) : '—',
      漏怪: wave.leaks,
      余额: wave.gold,
    })),
  )
  const spans = ranges.map(({ site, towers }) => {
    const pod = towers.find(({ kind }) => kind === 'pod')
    return `${site} 号 ${Math.round(pod?.ranks[0].paths[0].length ?? 0)}`
  })
  console.log(`一级豆荚覆盖主路长度（设计像素）  ${spans.join('，')}`)
  console.log(`固定 ${lights[0].spent} 金阵容，对比第十波第 11 至 17 秒。塔位从 0 编号。`)
  console.table(
    lights.map((run) => ({
      点灯时机: run.name,
      塔位: run.lights[0]?.sites.join('、') ?? '—',
      窗内命中: run.sample?.hits,
      窗内实伤: run.sample?.enemyDamage,
      窗内击杀: run.sample?.kills,
      整局漏怪: run.stats.leaks,
      生命: run.hearts,
      星级: run.stars,
    })),
  )
}
