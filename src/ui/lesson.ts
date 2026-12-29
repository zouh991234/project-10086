import { lightTargets } from '../core/abilities'
import { inRange } from '../core/combat'
import { TOWERS } from '../core/content'
import { within } from '../core/path'
import { type Combat, HZ, LIGHT } from '../core/types'
import type { Preview } from '../rendering/board'

export type LessonMode = 'off' | 'begin' | 'lamp'

export type LessonStep = {
  id: 'site' | 'seed' | 'built' | 'upgrade' | 'crystal' | 'start' | 'spark' | 'pick' | 'light' | 'reserve'
  anchor: string
  action: string
  benefit: string
}

const at = (index: number) => `#targets [data-site="${index}"]`
const seconds = LIGHT.ticks / HZ
const podPrice = TOWERS.pod.ranks[0].cost

/** 清障是下一个目标。升二级仍打不到蜜晶时，留钱让玩家补一座。 */
export function firstUpgrade(game: Combat, taught: boolean) {
  if (taught || game.level.id !== 'meadow' || game.phase !== 'ready' || game.towers.length !== 1) return
  const first = game.towers[0]
  const next = TOWERS.pod.ranks[1]
  if (
    first.kind === 'pod' &&
    first.grade === 1 &&
    game.gold >= next.cost &&
    game.crystals.some((crystal) => within(first, crystal, next.range))
  )
    return first.site
}

export function canClear(game: Combat) {
  return game.crystals.some((c) => game.towers.some((t) => inRange(t, c)))
}

// 没有目标时先留住萤火。波间仍可点名蜜晶，哪怕只剩一只小兽也可能需要加速。
export function reserveSpark(game: Combat) {
  return !game.focus && !game.enemies.length && (game.phase === 'break' || game.phase === 'active')
}

export function lampAdvice(game: Combat) {
  if (game.sparks)
    return game.towers.some((t) => t.kind !== 'fan')
      ? '选一座攻击塔，按「点灯」让射速翻倍'
      : '先建一座攻击塔，再点萤火'
  if (!game.crystals.length) return '本关的萤火已用完'
  if (game.focus?.type === 'crystal') return '塔正在清障 · 打碎后获得萤火'
  if (canClear(game)) return '点蜜晶，打碎后获得萤火 · 点灯让塔射速翻倍'
  if (game.level.id === 'meadow' && game.gold < podPrice) return `先攒到 ${podPrice} 金，在蜜晶旁补一座豆荚`
  return '靠近蜜晶建塔，打碎后获得萤火'
}

// 由当前局面求下一步。选别的塔、提前开波、卖塔或恢复旧局都不会卡在过去的步骤。
export function nextLesson(
  game: Combat,
  choice: Preview,
  mode: LessonMode,
  selling: boolean,
): LessonStep | undefined {
  if (mode === 'off' || selling || game.paused || game.phase === 'lost' || game.phase === 'won') return
  const ready = game.phase === 'ready'
  const { towers, sparks, focus, gold, level, crystals } = game
  const chosen = towers.find((tower) => tower.site === choice.site)
  const vacant = (site: number) =>
    !towers.some((tower) => tower.site === site) && !crystals.some((crystal) => crystal.site === site)
  const open = level.id === 'meadow' && vacant(2) ? 2 : level.sites.findIndex((_, i) => vacant(i))
  const attack = towers.filter((tower) => tower.kind !== 'fan')
  const needPod =
    level.id === 'meadow' &&
    open === 2 &&
    crystals.some((crystal) => within(level.sites[2], crystal, TOWERS.pod.ranks[0].range)) &&
    !canClear(game)

  if (choice.site !== null && !chosen) {
    if (
      (!attack.length || (needPod && choice.site === 2)) &&
      gold >= podPrice &&
      level.available.includes('pod') &&
      (!choice.hover || choice.hover === 'pod')
    )
      return {
        id: 'seed',
        anchor: '#build-picker [data-kind="pod"]',
        action: '选豆荚连射',
        benefit: `${podPrice} 金 · 快速拦住小兽`,
      }
    return
  }
  if (choice.kind) return
  if (!attack.length) {
    if (open < 0 || gold < podPrice || !level.available.includes('pod')) return
    return {
      id: 'site',
      anchor: at(open),
      action: '点木台上的加号',
      benefit: level.id === 'meadow' && open === 2 ? '守住弯道，保护星灯' : '选一座攻击塔守住路口',
    }
  }

  // 萤火不自动消费。准备和实战中都可以直接从已选塔进入最后一步。
  if (sparks) {
    if (chosen?.kind === 'fan') return
    if (reserveSpark(game))
      return {
        id: 'reserve',
        anchor: chosen ? '#shop [data-act="light"]' : '#wings',
        action: '萤火先留着',
        benefit: '等小兽来了再点灯',
      }
    if (chosen) {
      const count = lightTargets(towers, chosen.site, game.tick).filter((link) => !link.from).length
      return {
        id: 'light',
        anchor: '#shop [data-act="light"]',
        action: '点「点灯」确认加速',
        benefit: `${count} 座塔射速翻倍 ${seconds} 秒`,
      }
    }
    if (choice.lighting) {
      // 优先展示能照亮更多邻塔的位置，仍允许玩家点其他塔。
      const best = attack.reduce((a, b) => (game.links(a.site).length >= game.links(b.site).length ? a : b))
      const links = game.links(best.site).length
      return {
        id: 'pick',
        anchor: at(best.site),
        action: '先选塔，再点灯',
        benefit: links > 1 ? '顺着金线，一起加速' : '选中后再确认，不会误用',
      }
    }
    if (focus?.type === 'enemy' && mode !== 'lamp') return
    return {
      id: 'spark',
      anchor: '#wings',
      action: '点萤火，给塔加速',
      benefit: `射速翻倍 ${seconds} 秒 · 最多 ${LIGHT.limit} 塔`,
    }
  }
  if (focus && !(mode === 'lamp' && focus.type === 'enemy')) {
    if (ready && focus.type === 'crystal')
      return { id: 'start', anchor: '#launch', action: '开始战斗', benefit: '先打蜜晶，拿到萤火' }
    return
  }
  const upgrade = firstUpgrade(game, mode !== 'begin')
  if (upgrade !== undefined) {
    const next = TOWERS.pod.ranks[1]
    return chosen
      ? {
          id: 'upgrade',
          anchor: '#shop [data-act="upgrade"]',
          action: '点升级，升到二级',
          benefit: `花 ${next.cost} 金，射程更远`,
        }
      : { id: 'built', anchor: at(upgrade), action: '再点刚建好的塔', benefit: '看看它能怎么升级' }
  }
  // 单独一座控制塔清障太慢，先让它守路。只指向射程内确实能打的蜜晶。
  const reachable = crystals.filter((c) => attack.some((t) => inRange(t, c)))
  const crystal = reachable.sort((a, b) => a.hp - b.hp || a.site - b.site)[0]
  if (crystal && attack.some((t) => t.kind !== 'bell') && (!chosen || ready))
    return {
      id: 'crystal',
      anchor: at(crystal.site),
      action: '点蜜晶，让塔清障',
      benefit: `打碎得 ${crystal.gold} 金和 1 萤火`,
    }
  if (needPod && gold >= podPrice && (!chosen || ready))
    return { id: 'site', anchor: at(open), action: '在这里补座塔', benefit: '靠近蜜晶才能打到它' }
  if (ready)
    return { id: 'start', anchor: '#launch', action: '开始战斗', benefit: '保护星灯，别让小兽跑过去' }
}
