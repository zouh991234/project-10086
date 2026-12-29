import { fanBoost, lightTargets } from '../core/abilities'
import { TOWERS } from '../core/content'
import { type Combat, HZ, type Tower, type TowerKind } from '../core/types'

export interface LinkPreview {
  /** 风车苔只列建造后加速提高的攻击塔。逐光盏列直接点亮的塔，首项为自身。 */
  direct: number[]
  /** 余光接收塔位，按实际传递顺序排列。 */
  relay: number[]
  /** relayFrom[i] 是向 relay[i] 传递余光的逐光盏塔位。 */
  relayFrom: number[]
}

/** 按空台放置一级塔推算连线。即使金币或萤火不足，也可预先查看效果。 */
export function previewLinks(game: Combat, site: number, kind: TowerKind): LinkPreview | undefined {
  if (kind !== 'fan' && kind !== 'prism') return
  const spot = game.level.sites[site]
  if (
    !spot ||
    !game.level.available.includes(kind) ||
    game.paused ||
    game.phase === 'won' ||
    game.phase === 'lost' ||
    game.crystals.some((crystal) => crystal.site === site) ||
    game.towers.some((tower) => tower.site === site)
  )
    return

  const candidate: Tower = {
    site,
    kind,
    x: spot.x,
    y: spot.y,
    grade: 1,
    spent: TOWERS[kind].ranks[0].cost,
    cooldown: 0,
    litUntil: 0,
    lastShot: -HZ,
    aim: null,
    born: game.tick,
  }
  const links: LinkPreview = { direct: [], relay: [], relayFrom: [] }
  if (kind === 'fan') {
    const existing = game.towers.filter((tower) => tower.kind === 'fan')
    const proposed = [candidate]
    for (const tower of game.towers) {
      if (tower.kind === 'fan') continue
      const boost = fanBoost(tower, proposed)
      if (boost && boost > fanBoost(tower, existing)) links.direct.push(tower.site)
    }
  } else {
    for (const { tower, from } of lightTargets([...game.towers, candidate], site, game.tick)) {
      if (from) {
        links.relay.push(tower.site)
        links.relayFrom.push(from.site)
      } else links.direct.push(tower.site)
    }
  }
  return links
}
