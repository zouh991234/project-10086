import { medalStatus, prismStatus } from '../achievements'
import { ENEMIES, TOWERS } from '../core/content'
import { type Combat, type EnemyKind, HZ, isBoss, type Level, type Wave } from '../core/types'
import { icon, pic } from './icons'
import { canClear } from './lesson'

// 区分有不同入口的道路和同一个入口的多条分支。竖屏顺时针旋转，上方入口移动到右侧。
export function gateNames(level: Level, vertical: boolean): string[] {
  const starts = level.paths.map((path) => path[0])
  const y = [...new Set(starts.map((p) => p.y))].sort((a, b) => a - b)
  const omit = starts.map(() => '')
  if (y.length < 2 || y.length > 3 || y.length !== starts.length) return omit
  const sides = vertical ? ['右路', '左路'] : ['上路', '下路']
  if (y.length === 3) sides.splice(1, 0, '中路')
  return starts.map((p) => sides[y.indexOf(p.y)])
}

export function waveCue(level: Level, wave: Wave, vertical: boolean) {
  const gates = gateNames(level, vertical)
  const boss = wave.groups.find((g) => isBoss(g.kind))
  if (boss && gates[boss.path]) return `${gates[boss.path]} · ${wave.title}`
  return wave.title
}

export function waveRoster(level: Level, wave: Wave, vertical: boolean) {
  const gates = gateNames(level, vertical)
  const rows = new Map<string, { kind: EnemyKind; gate: string; count: number }>()
  for (const g of wave.groups) {
    const gate = gates[g.path]
    const key = gate + g.kind
    const prev = rows.get(key)
    if (prev) prev.count += g.count
    else rows.set(key, { kind: g.kind, gate, count: g.count })
  }
  return [...rows.values()]
}

/** 各队第一只小兽的入场顺序。开波时同一刻出发的队伍并列，不能把先写进配置的当成先到。 */
export function waveBatches(wave: Wave) {
  const batches = new Map<number, Wave['groups']>()
  for (const group of wave.groups) {
    const batch = batches.get(group.at)
    if (batch) batch.push(group)
    else batches.set(group.at, [group])
  }
  return [...batches].sort(([a], [b]) => a - b)
}

// 第八波就能看到下波威胁。混编总数和岩甲龟只数分别取自配置。
export function nextSwarm(game: Combat) {
  if (game.level.id !== 'meadow' || game.wave !== 8) return
  const next = game.level.waves[game.wave]
  if (!next) return
  const armor = next.groups.reduce((sum, g) => sum + (g.kind === 'turtle' ? g.count : 0), 0)
  if (armor) return `下波共 ${waveSummary(next).count} 只 · ${armor} 只${ENEMIES.turtle.name}`
}

/** 第八波就给玩家留出攒钱的时间。追踪已失效时只提示如何守住本局。 */
export function meadowAdvice(game: Combat, tracking?: string): string {
  const { towers, gold, sparks } = game
  const goal = tracking && medalStatus(game, tracking)?.state === 'tracking' ? tracking : undefined
  if (goal === 'prism-meadow') {
    if (!game.stats.lights && sparks) return '把唯一一次点灯留给暮冠兽'
    if (!game.stats.lights && canClear(game)) return '波间打碎蜜晶，末波再点灯'
    return '下波龟群进弯时，手动集火'
  }

  const [build, upgrade] = TOWERS.nut.ranks
  const hasCannon = towers.some((t) => t.kind === 'nut')
  if (hasCannon && !towers.some((t) => t.kind === 'nut' && t.grade >= 2)) {
    return gold < upgrade.cost ? `攒够 ${upgrade.cost} 金，爆栗炮升二级` : '先把爆栗炮升到二级，拦住龟群'
  }
  const vacant = towers.length + game.crystals.length < game.level.sites.length
  if (!hasCannon && vacant && goal !== 'one-variety') {
    if (gold >= build.cost) return '下波龟群扎堆，在弯道补爆栗炮'
    if (game.phase === 'active' || !sparks || !towers.length) return `攒够 ${build.cost} 金，在弯道补爆栗炮`
  }

  if (sparks) {
    if (hasCannon) return '下波龟群进弯，拖萤火到爆栗炮'
    return sparks > 1 ? '龟群过两道弯，分两次拖萤火' : '龟群到后弯，拖萤火到塔上'
  }
  if (canClear(game)) return '波间打碎蜜晶，攒萤火拦龟群'
  return hasCannon ? '下波集火龟群中间那只' : '下波优先集火快到终点的岩甲龟'
}

/** 预告期间战斗冻结，按屏幕方向告知玩家接下来从哪里来、要同时守多少只。 */
export function waveActions(game: Combat, vertical: boolean, armed = false) {
  if (game.phase === 'break') {
    // 最后一只小兽可能在玩家点进预告前离场。明确改成普通开波，不写合波指令。
    const { kind, count } = waveSummary(game.level.waves[game.wave])
    return `<section class="rush-box" aria-label="波间准备">
      <div class="rush-line">${pic(kind)}<b>第 ${game.wave} 波已结束 · 下波 ${count} 只</b></div>
      <div class="rush-choices">
        <button class="wood" data-act="keep-playing">继续准备</button>
        <button class="primary" data-act="launch-next">开第 ${game.wave + 1} 波</button>
      </div>
    </section>`
  }
  const { level, wave, enemies } = game
  const next = level.waves[wave]
  if (game.phase !== 'active' || !next) return ''
  const { count, kind } = waveSummary(next)
  if (!game.canRush) {
    return `<section class="rush-box rush-plan" aria-label="提前迎战提醒">
      <div class="rush-line">${pic(kind)}<b>第 ${wave + 1} 波 · ${count} 只</b></div>
      <p>最后一批入场 1 秒后，若还有小兽，就能提前开下一波。</p>
      <div class="rush-choices">
        <button class="wood" data-act="keep-playing">继续守护</button>
        <button class="${armed ? 'wood' : 'primary'}" data-act="${armed ? 'rush-cancel' : 'rush-alert'}" aria-describedby="remind-effect">${armed ? '取消提醒' : '能合波时提醒我'}</button>
      </div>
      <small id="remind-effect">${armed ? '已设本波提醒' : '仅此一波'} · 有机会时先暂停，由你决定</small>
    </section>`
  }
  const rest = Math.max(0, Math.ceil(((game.hero?.readyAt ?? 0) - game.tick) / HZ))
  const front = enemies.reduce((a, b) => (a.remaining <= b.remaining ? a : b))
  const prism = prismStatus(game)
  const stars = game.hearts === level.hearts ? '仍可拿三星' : '星级照常结算'
  const rules =
    prism?.state === 'tracking'
      ? `${stars}，本局将无法获得炫彩奖章「${prism.name}」`
      : `${stars}，普通奖章照常计算`
  let risk = ''
  if (level.id === 'marsh' && wave === 5) risk = '四路会在红桥挤成一团，留好萤火'
  else if (kind === 'moth') risk = '蛾王半血召援，漏过就会失守'
  else if (front.remaining < 350) risk = '有小兽快到终点了'
  else if (isBoss(kind)) risk = '暮冠兽半血后加速'
  else if (level.id === 'mill' && wave === 4) risk = `${vertical ? '左路' : '下路'}的第二扇门也会开`
  else if (level.id === 'hive' && wave === 7 && game.sparks) {
    // 图鉴里的双炮布阵只有在两座炮真能同时点亮时才适用。
    const pair = [4, 8].every((site) => game.towers.some((tower) => tower.site === site && tower.kind === 'nut'))
    const turn = vertical ? '右下弯' : '右上弯'
    risk = pair && game.links(4).includes(8)
      ? `等领头龟到${turn}，点亮两座炮`
      : '两波一起守，等龟群进火力圈再点灯'
  } else if (nextSwarm(game)) risk = '龟群将至，留一枚萤火给爆栗炮'
  return `<section class="rush-box${risk ? ' risky' : ''}" aria-label="两波同守">
    <div class="rush-line">${pic(front.kind)}<b>场上 ${enemies.length} 只</b>${icon('speed')}${pic(kind)}<b>第 ${wave + 1} 波 · ${count} 只</b></div>
    <p id="rush-rule">下一波立即入场，两波一起守</p>
    <div class="rush-reserve">${pic('spark')}萤火 × ${game.sparks}<span>${rest ? `英雄还需 ${rest} 秒` : '英雄技能就绪'}</span></div>
    ${risk ? `<strong class="rush-risk">${risk}</strong>` : ''}
    <div class="rush-choices">
      <button class="wood" data-act="keep-playing">先守本波</button>
      <button class="primary" data-act="rush" aria-describedby="rush-rule rush-stars">提前迎战</button>
    </div>
    <small id="rush-stars">${rules}</small>
  </section>`
}

export function waveSummary(wave: Wave) {
  const first = wave.groups.find((g) => isBoss(g.kind)) ?? wave.groups[0]
  const mixed = wave.groups.some((g) => g.kind !== first.kind)
  const count = wave.groups.reduce((sum, g) => sum + g.count, 0)
  return { kind: first.kind, mixed, count }
}
