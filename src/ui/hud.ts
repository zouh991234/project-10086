import { lampLimit, medalStatus, purchaseRule } from '../achievements'
import { coveredByTower } from '../core/combat'
import { ENEMIES, TOWERS } from '../core/content'
import type { HeroId } from '../core/hero'
import { enemyProfile, heroDamage, towerProfile } from '../core/matchups'
import { within } from '../core/path'
import { type Combat, type Grade, HZ, isBoss, type Rank, type TowerKind } from '../core/types'
import { towerArt } from '../rendering/atlas'
import type { Preview } from '../rendering/board'
import { previewLinks } from '../rendering/link-preview'
import type { Viewport } from '../rendering/viewport'
import { showPicker } from './build-picker'
import { glove, lessonLayer } from './field-guide'
import { icon, pic } from './icons'
import { canClear, firstUpgrade } from './lesson'
import { damageName, scopeName, sigil } from './matchup-ui'
import { nextFlight, shotPreview, targetReadout } from './target-readout'
import { meadowAdvice, nextSwarm, waveSummary } from './waves'
import './tower-comparison.css'

type Field =
  | 'life'
  | 'hero-skill'
  | 'cash'
  | 'charge'
  | 'medal-watch'
  | 'medal-text'
  | 'retry-goal'
  | 'crystal-goal'
  | 'crystal-count'
  | 'wave'
  | 'mini-wave'
  | 'speed'
  | 'wave-progress'
  | 'launch'
  | 'shop'
  | 'build-picker'
  | 'tip'
  | 'threat'
  | 'forecast'
  | 'cycle'
  | 'wings'
  | 'shop-wrap'
  | 'target-card'
const element = (name: Field) => document.getElementById(name) as HTMLElement
const upgradeArrow =
  '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 27"><path d="M5 2L18 7L31 2Q36 2 33 8L21 23Q18 27 15 23L3 8Q0 2 5 2" fill="#ffcd30" stroke="#794211" stroke-width="2.2"/><path d="M6 6L18 11L30 6" stroke="#fffaab" stroke-linecap="round" stroke-width="3" fill="none"/></svg>'

export function hud(levelName: string, night = false, leader: HeroId = 'guo') {
  return `<div class="hud enter">
    <div class="resource-bar">
      <div class="resource life lamp-count" title="星灯生命">${pic('heart')}<strong id="life"></strong></div>
      <div class="resource cash" aria-label="金币">${pic('coin')}${icon('lock')}<strong id="cash"></strong></div>
      <button id="crystal-goal" class="resource" data-act="locate" title="清光蜜晶，通关多一星">
        ${pic(night ? 'moonCrystal' : 'crystal')}<strong id="crystal-count"></strong>${pic('star', 'bonus-star')}
      </button>
    </div>
    <div id="medal-watch" hidden>${pic('star')}<span id="medal-text"></span>
      <button id="retry-goal" data-act="retry-goal" aria-label="重试挑战" aria-describedby="medal-text" aria-haspopup="dialog" hidden><span>重试</span></button>
    </div>
    <div class="controls">
      <button class="medallion" data-act="speed" aria-label="切换倍速"><strong id="speed">1×</strong></button>
      <button class="medallion" data-act="pause" aria-label="暂停">${icon('pause')}</button>
    </div>
    <button id="threat" data-act="boss" hidden>${icon('crosshair')}<span></span></button>
    <button id="target-card" data-act="unfocus" aria-label="取消集火" hidden>
      <span class="aim-layer" hidden></span>
      <span class="aim-copy"><b class="aim-state" hidden></b><small></small></span>
      <span class="aim-match" hidden><strong></strong><span id="aim-advice"></span></span>
      ${icon('close')}
    </button>
    <div id="build-picker" role="group" hidden></div>
    <div class="dock">
      <div class="abilities" role="group" aria-label="英雄与萤火">
        <button id="hero-skill" data-act="hero" data-hero="${leader}" aria-keyshortcuts="J">
          <span class="skill-portrait">${pic(leader, 'guard-face', true)}<b id="skill-charge"></b></span>
          ${glove}
        </button>
        <button id="wings" class="spark-action wood" data-act="spark" aria-label="拖动萤火点灯" aria-keyshortcuts="L" title="拖到攻击塔上松手，射速翻倍 6 秒。拖回红圈取消。" aria-pressed="false">
          ${pic('spark')}<b id="charge"></b><span class="spark-label">萤火</span><span class="drag-label">拖萤火</span>
          <span id="spark-cancel" hidden aria-hidden="true">${icon('close')}<span>取消</span></span>
          <small id="light-time" hidden></small>
        </button>
      </div>
      <button class="wave-plaque wood" data-act="forecast" aria-label="查看来袭预告" aria-describedby="wave">
        ${pic('pennant')}<span id="wave"></span><span id="mini-wave"></span><span class="wave-track"><i id="wave-progress"></i></span>
      </button>
      <div id="shop-wrap"><div id="tip" hidden></div><div id="shop"></div></div>
      <div class="wave-actions">
        <button data-act="forecast" id="forecast" class="foe-hint"></button>
        <button class="wood" id="cycle" data-act="cycle" aria-label="切换集火目标，优先点名露珠医" title="切换集火目标（Q）" hidden>${icon('crosshair')}<span>切换目标</span></button>
        <button id="launch" class="primary" data-act="launch">${icon('play')}<span>开始战斗</span></button>
      </div>
    </div>
    <div class="location" id="location">${levelName}</div>
    <div id="spark-drag" hidden>
      <div class="spark-boosts" aria-hidden="true"></div>
      <div class="spark-tag">${pic('spark')}<span role="status" aria-atomic="true"><b></b><small></small></span></div>
      <i aria-hidden="true">${pic('spark')}</i>
    </div>
    ${lessonLayer()}
  </div>`
}

function setText(el: Element, value: number | string) {
  const text = String(value)
  if (el.textContent !== text) el.textContent = text
}

function towerTraits(kind: TowerKind) {
  const { damage, targets } = towerProfile(kind)
  const scope = targets === 'none' ? '' : scopeName(kind)
  const title = targets === 'none' ? '辅助，给邻塔加速' : `${damageName(damage)}，${scope}`
  return `<span class="tower-traits" role="img" aria-label="${title}" title="${title}">
    <span data-name="${damageName(damage)}">${sigil(damage)}</span>
    ${targets === 'none' ? '' : `<span data-name="${scope}">${sigil(targets)}</span>`}
  </span>`
}

/** 和图鉴一样按塔级比较基础值，不把点灯、风车和目标身上的效果算进升级收益。 */
export function towerComparison(kind: TowerKind, grade: Grade, showUpgrade = true) {
  const { ranks } = TOWERS[kind]
  const current = ranks[grade - 1]
  const next = showUpgrade ? ranks[grade] : undefined
  const rows: [string, string][] = []
  function stat(label: string, value: (rank: Rank) => number | string | undefined, unit = '') {
    rows.push([label, `${value(current)}${next ? `→${value(next)}` : ''}${unit}`])
  }
  if (kind === 'fan') {
    stat('邻塔加速', (r) => `${Math.round((r.boost ?? 0) * 100)}%`)
    stat('加速范围', (r) => r.range)
    return rows
  }
  stat('单发威力', (r) => r.damage)
  stat('基础间隔', (r) => +(r.interval / HZ).toFixed(2), '秒')
  switch (kind) {
    case 'bell':
      stat('减速', (r) => `${Math.round(r.slow * 100)}%`)
      break
    case 'nut':
      stat('爆炸半径', (r) => r.radius)
      break
    case 'quill':
      stat('穿透', (r) => r.pierce)
      break
    case 'volt':
      stat('连锁', (r) => r.chain)
      break
    case 'wax':
      stat('每秒灼伤', (r) => r.burn)
      break
    case 'prism':
      stat('余光', (r) => (r.relay ?? 0) / HZ, '秒')
      break
  }
  return rows
}

function offer(game: Combat, selection: Preview, sell: boolean, upgradeAllowed: boolean) {
  const tower = game.towers.find((t) => t.site === selection.site)
  if (tower) {
    const spec = TOWERS[tower.kind]
    const next = spec.ranks[tower.grade]
    const amount = game.refund(tower.site)
    if (sell)
      return `<div class="sell-prompt wood">
      <span>卖出${spec.name}，收回 ${amount} 金？</span>
      <button class="mini" data-act="cancel-sell">取消</button><button class="primary" data-act="sell-now">确认出售</button>
    </div>`
    const stats = towerComparison(tower.kind, tower.grade, upgradeAllowed)
      .map(([label, value]) => {
        const [base, upgraded] = value.split('→')
        const comparison =
          game.level.affinities && upgraded ? `${base}→<strong>${upgraded}</strong>` : value
        return `<span class="tower-stat">${label} <span>${comparison}</span></span>`
      })
      .join('')
    return `<div class="manage wood">
        <div class="tower-name">${pic(towerArt(tower.kind, tower.grade))}<div id="tower-comparison">
          <span class="tower-heading"><b>${spec.name}</b>${game.level.affinities ? towerTraits(tower.kind) : ''} <small>${tower.grade} 级</small></span>${stats}
        </div></div>
        <button class="mini" data-act="upgrade" ${next ? `data-cost="${next.cost}"` : ''} aria-label="${next ? `升级 ${next.cost} 金` : '已满级'}" aria-describedby="tower-comparison" ${next ? '' : 'disabled'}>${icon('up')}<span>${next ? '升级' : '满级'}${next ? `<small>${pic('coin')} ${next.cost}</small>` : ''}</span></button>
        <button class="mini" data-act="sell" aria-label="出售，收回 ${amount} 金"><span>出售<small>${pic('coin')} ${amount}</small></span></button>
        <button class="dismiss" aria-label="取消选择" data-act="deselect">${icon('close')}</button>
    </div>`
  }
  return ''
}

const firstSkill: Record<HeroId, string> = {
  guo: '金蛋弹退领头小兽',
  xu: '标记领头小兽，让炮塔打得更疼',
  wei: '给一群小兽减速',
  king: 'AWM 一枪狙击点名目标',
}

export function hint(
  game: Combat,
  selection: Preview,
  taught: boolean,
  sell: boolean,
  tracking?: string,
  leader: HeroId = 'guo',
) {
  if (sell || selection.lighting) return ''
  const tower = game.towers.find((t) => t.site === selection.site)
  if (tower) {
    if (tower.site === firstUpgrade(game, taught)) return '点「升级」，让豆荚连射升到二级'
    if (game.phase === 'ready' && game.level.id === 'meadow' && !taught && tower.grade === 2)
      return '可以开始战斗了 · 清光蜜晶多一星'
    if (tower.kind === 'fan') {
      const reach = TOWERS.fan.ranks[tower.grade - 1].range
      const n = game.towers.filter(
        (t) => t.kind !== 'fan' && Math.hypot(t.x - tower.x, t.y - tower.y) <= reach,
      ).length
      return n ? `正在为 ${n} 座邻塔加速 · 同类取最高` : '圈内建攻击塔，风车才会生效'
    }
    const limit = game.sparks && lampLimit(game, tracking)
    if (limit) return limit
    if (tower.grade === 3 && game.sparks && !game.stats.lights && !tracking)
      return '已满级 · 拖萤火到塔上加速'
    return tower.grade === 3
      ? '已满级'
      : `升级 · 射程 ${TOWERS[tower.kind].ranks[tower.grade - 1].range} → ${TOWERS[tower.kind].ranks[tower.grade].range}`
  }
  if (selection.kind) {
    const kind = selection.kind
    const traits = game.level.affinities
      ? ` · ${kind === 'fan' ? TOWERS.fan.role : scopeName(kind) + damageName(towerProfile(kind).damage)}`
      : ''
    return `已选${TOWERS[kind].name}${traits} · 点 ＋ 建造`
  }
  if (selection.site !== null) {
    if (selection.hover) {
      const spec = TOWERS[selection.hover]
      const price = `${spec.ranks[0].cost} 金`
      if (tracking === 'bridge-watch' && game.crystals.length) {
        const spot = game.level.sites[selection.site]
        const covered = (range: number) => game.crystals.filter((c) => within(spot, c, range)).length
        const now = covered(spec.ranks[0].range)
        const full = covered(spec.ranks[2].range)
        return `${spec.name} · 能打 ${now} 颗蜜晶${full > now ? `，满级 ${full} 颗` : ''}`
      }
      const links = previewLinks(game, selection.site, selection.hover)
      if (links && selection.hover === 'fan') {
        const center = game.level.sites[selection.site]
        const inReach = game.towers.some(
          (ally) =>
            ally.kind !== 'fan' && Math.hypot(ally.x - center.x, ally.y - center.y) <= spec.ranks[0].range,
        )
        const effect = links.direct.length
          ? `新增加速 ${links.direct.length} 座`
          : inReach
            ? '邻塔已有加速'
            : '范围内没有攻击塔'
        return `${spec.name} · ${effect} · ${price}`
      }
      if (links) {
        const effect =
          links.direct.length === 1 && !links.relay.length
            ? '只亮自己'
            : `点亮 ${links.direct.length} 座 · 余光 ${links.relay.length} 座`
        return `${spec.name} · ${effect} · ${price}`
      }
      return `${spec.name} · ${spec.role} · ${price}`
    }
    if (tracking === 'bridge-watch' && game.crystals.length) return '长按塔牌，看看能打到几颗蜜晶'
    if (!taught && game.level.id === 'meadow' && selection.site === 2 && !game.towers.length)
      return '选一种塔 · 也可以长按预览射程'
    return '选一种塔 · 点按建造，长按预览'
  }
  if (game.focus?.type === 'crystal')
    return game.phase === 'ready' ? '开波后开始清障' : '正在清障 · 再点一次取消'
  if (game.focus) {
    const id = game.focus.id
    const enemy = game.enemies.find((unit) => unit.id === id)
    const active = enemy && coveredByTower(game, enemy)
    if (enemy && game.level.affinities && (active || enemyProfile(enemy.kind).layer === 'air')) return ''
    if (enemy && !active)
      return game.towers.some((t) => t.kind !== 'fan')
        ? '塔会照常拦敌 · 再点取消'
        : '还没有攻击塔 · 再点取消'
    // 蛾王牌已高亮，另有可取消的目标卡，避免下路再叠一层重复提示。
    return enemy?.kind === 'moth' ? '' : '已集火 · 再点一次取消'
  }
  if (game.phase === 'ready' && tracking === 'bridge-watch') return '两路汇合前，找能打到两颗蜜晶的木台'
  if (game.phase === 'ready' && game.level.id !== 'meadow' && !game.towers.length)
    return game.level.objective
  if (game.phase === 'ready' && game.towers.length && game.towers.every((t) => t.kind === 'fan'))
    return '风车负责加速，还要建一座攻击塔'
  if (nextSwarm(game)) return meadowAdvice(game, tracking)
  if (game.phase === 'break' && nextFlight(game) === 'uncovered')
    return '下波有飞行小兽 · 点波次牌看补塔位置'
  if (game.phase === 'ready' && game.level.id === 'meadow') {
    if (firstUpgrade(game, taught) !== undefined) return '点场上刚建好的塔，再点「升级」'
    if (!game.towers.length) return `点 ＋ 建塔 · 无伤、清光 ${game.crystals.length} 颗蜜晶各加一星`
    return '守住星灯过关，无伤和清光蜜晶各加一星'
  }
  if (game.level.id === 'marsh' && game.phase === 'break' && game.wave === 1)
    return '下波绕外圈，两队在红桥前会合'
  if (game.phase === 'break' && game.wave === game.level.waves.length - 1 && game.crystals.length)
    return `还剩 ${game.crystals.length} 颗蜜晶，点左上角蜜晶找位置`
  if (offerSkill(game, tracking)) {
    const skill = leader === 'king' && !game.hero?.guard ? 'M14 跳射最多命中 4 只' : firstSkill[leader]
    return `点底部头像 · ${skill}`
  }
  if (!tracking && !game.lastRush && game.canRush) return '点「提前迎战」看预告，确认后两波一起守'
  if (taught || tracking) return ''
  if (game.phase === 'ready') return '准备好了就开始战斗'
  if (game.sparks && !game.stats.lights && game.wave <= 3) return '拖萤火到塔上，松手加速'
  if (!game.stats.cleared && game.towers.length && game.wave <= 2 && canClear(game))
    return '点蜜晶得金币和萤火 · 清光多一星'
  return ''
}

// 首轮点灯示范结束后再教另一种操作。主动保留萤火的玩家也能发现英雄技能。
function offerSkill(game: Combat, tracking?: string) {
  return (
    game.level.id === 'meadow' &&
    game.phase === 'active' &&
    game.wave === 3 &&
    game.enemies.length > 0 &&
    !game.hero?.casts &&
    !tracking
  )
}

export class Hud {
  private menuKey = ''
  private previewKey = ''
  private targetsKey = ''
  private cycleReady = 0
  private pinTimer = 0
  private pin?: number
  private view?: Viewport

  constructor(private readonly targets: HTMLElement) {}

  dispose() {
    window.clearTimeout(this.cycleReady)
    window.clearTimeout(this.pinTimer)
  }

  /** 合上来袭预告后，给玩家时间在场上认出同一块木台。只标位置，不改变选择。 */
  markSite(site: number) {
    window.clearTimeout(this.pinTimer)
    this.pin = site
    this.pinTimer = window.setTimeout(() => {
      this.pin = undefined
      this.targets.querySelector('[data-scout-pin]')?.removeAttribute('data-scout-pin')
    }, 4000)
  }

  watch(game: Combat, id: string) {
    const goal = medalStatus(game, id)
    if (!goal) return
    const label = element('medal-watch')
    if (label.dataset.state !== goal.state) {
      label.dataset.state = goal.state
      element('retry-goal').hidden = goal.state !== 'missed'
    }
    const message = goal.state === 'adjust' ? '开波前可调整' : goal.name
    setText(
      element('medal-text'),
      goal.reason ? `${message} · ${goal.reason}` : `${goal.name} · ${goal.summary}`,
    )
  }

  revealCrystals(reduced: boolean) {
    const ring = '0 0 0 3px #fffbd1, 0 0 0 6px #d8770e, 0 0 14px 9px #fff348'
    for (const spot of this.targets.querySelectorAll('[data-crystal]')) {
      spot.animate(
        reduced ? [{ boxShadow: ring }, { boxShadow: ring }] : [{ boxShadow: ring }, { boxShadow: 'none' }],
        reduced ? { duration: 2200 } : { duration: 830, iterations: 3, easing: 'ease-in' },
      )
    }
  }

  update(
    game: Combat,
    selection: Preview,
    v: Viewport,
    speed: number,
    taught: boolean,
    sell: boolean,
    tracking?: string,
    leader?: HeroId,
    armed = false,
  ) {
    if (!this.view && game.level.affinities) {
      const hero = element('hero-skill')
      const forest = hero.closest('.hud') as HTMLElement
      forest.dataset.forest = game.level.theme === '月露菌林' ? 'night' : 'day'
      const type = heroDamage(leader ?? 'guo')
      hero.insertAdjacentHTML('beforeend', `<span class="skill-type">${sigil(type)}</span>`)
    }
    setText(element('life'), game.hearts)
    setText(element('cash'), game.gold)
    setText(element('charge'), game.sparks)
    const remaining = game.crystals.length
    const completed = game.stats.cleared
    const progress = `${completed}/${completed + remaining}`
    const count = element('crystal-count')
    if (count.textContent !== progress) {
      const goal = element('crystal-goal')
      setText(count, progress)
      goal.classList.toggle('complete', !remaining)
      goal.setAttribute(
        'aria-label',
        remaining ? `蜜晶 ${progress}，清光加一星，点按标出剩余蜜晶` : '蜜晶已清光，通关加一星',
      )
    }
    setText(element('speed'), `${speed}×`)
    const total = game.level.waves.length
    const together = game.phase === 'active' && game.lastRush === game.wave
    const canRush = game.canRush && !tracking
    setText(
      element('wave'),
      game.phase === 'break'
        ? `下波 ${game.wave + 1} / ${total}`
        : together
          ? `${game.wave - 1}、${game.wave} 波同守`
          : `第 ${Math.max(1, game.wave)} / ${total} 波`,
    )
    element('wave-progress').style.width = `${(100 * game.wave) / game.level.waves.length}%`
    element('wings').classList.toggle('bright', game.sparks > 0)
    const wings = element('wings')
    const lampName = `萤火 ${game.sparks} 枚，${game.sparks ? '拖到攻击塔上松手点灯，拖回取消。键盘按 L，方向键选塔，回车确认' : '点蜜晶清障获得'}，点灯后最多三座塔射速翻倍 6 秒`
    if (wings.getAttribute('aria-label') !== lampName) wings.setAttribute('aria-label', lampName)
    if (wings.classList.contains('chosen') !== selection.lighting) {
      wings.classList.toggle('chosen', selection.lighting)
      wings.setAttribute('aria-pressed', String(selection.lighting))
    }
    this.targets.classList.toggle('choosing-light', selection.lighting)
    const tower = game.towers.find((t) => t.site === selection.site)
    // 连续清障、波间换牌都会更新资源栏，保持手指下的塔卡和键盘焦点不动。
    const guard = purchaseRule(game, tracking)
    const restricted = tower && tower.grade < 3 ? guard?.(tower.kind, tower.grade + 1) : ''
    const key = tower
      ? ['manage', tower.site, tower.kind, tower.grade, sell, game.phase === 'ready', restricted].join('/')
      : ['build', selection.site, selection.kind, selection.lighting].join('/')
    const picker = element('build-picker')
    const emptySite = selection.site !== null && !tower
    const movePicker = this.menuKey !== key || this.view !== v || (emptySite && picker.hidden)
    // 拖动时保留管理栏的占位，防止底栏重新居中，取消区偏离拿起的位置。
    if (this.menuKey !== key && !selection.lighting) {
      this.menuKey = key
      element('shop').innerHTML = offer(game, selection, sell, !restricted)
    }
    if (!emptySite && !picker.hidden) {
      picker.hidden = true
      picker.replaceChildren()
    }
    const upgrade = element('shop').querySelector<HTMLButtonElement>('[data-act="upgrade"][data-cost]')
    // 保留真实金币。只有挑战规则既不允许新建、也不允许继续升级时才给金币加锁。
    const capped =
      !!guard &&
      game.level.available.every((kind) => guard(kind, 1)) &&
      game.towers.every((tower) => tower.grade === 3 || guard(tower.kind, tower.grade + 1))
    const purse = element('cash').parentElement as HTMLElement
    if (purse.hasAttribute('data-capped') !== capped) {
      purse.toggleAttribute('data-capped', capped)
      purse.setAttribute('aria-label', capped ? '挑战限制，暂时不能建塔或升级' : '金币')
    }
    let rule = ''
    if (upgrade && tower) {
      rule = restricted ?? ''
      upgrade.disabled = !!rule || game.gold < Number(upgrade.dataset.cost)
      if (upgrade.title !== rule) upgrade.title = rule
    }
    if (guard && emptySite && !selection.lighting)
      rule = selection.hover
        ? guard(selection.hover, 1)
        : (game.level.available.map((kind) => guard(kind, 1)).find(Boolean) ?? '')
    const tip = rule
      ? `${rule} · 暂停可取消追踪`
      : hint(game, selection, taught || !!tracking, sell, tracking, leader)
    const skill = element('hero-skill')
    if (game.level.affinities) {
      if (game.hero?.guard?.resting) skill.removeAttribute('aria-description')
      else if (!skill.hasAttribute('aria-description')) {
        const damage = damageName(heroDamage(leader ?? 'guo'))
        skill.setAttribute('aria-description', `普攻${damage}，普攻和技能均可对空`)
      }
    }
    skill.toggleAttribute(
      'data-invite',
      offerSkill(game, tracking) &&
        !game.focus &&
        selection.site === null &&
        !selection.kind &&
        !selection.lighting,
    )
    element('tip').hidden = !tip
    setText(element('tip'), tip)

    const launch = element('launch')
    const active = game.phase === 'active'
    const cycle = element('cycle') as HTMLButtonElement
    if (active && !launch.hidden && this.view) {
      // 倒计时归零时切换目标会出现在开波键原处。留出手指落下的时间，键盘 Q 仍可用。
      window.clearTimeout(this.cycleReady)
      cycle.disabled = true
      this.cycleReady = window.setTimeout(() => {
        cycle.disabled = false
      }, 320)
    }
    launch.hidden = active
    cycle.hidden = !active
    if (!active) {
      const seconds = Math.ceil(game.breakLeft / HZ)
      const boost = game.phase === 'break' && !game.focus && game.towers.some((t) => t.litUntil > game.tick)
      launch.classList.toggle('boost-wave', boost)
      const next = boost ? `趁亮开波\n${seconds} 秒后自动` : `开波 ${seconds}s`
      setText(launch.querySelector('span') as HTMLElement, game.phase === 'break' ? next : '开始战斗')
    }
    const index = Math.min(game.wave, game.level.waves.length - 1)
    const preview = element('forecast')
    const air = nextFlight(game)
    const previewKey = [game.wave, game.phase, together, canRush, armed, air].join('/')
    if (previewKey !== this.previewKey) {
      this.previewKey = previewKey
      const { kind, mixed, count } = waveSummary(game.level.waves[index])
      const future = game.wave < game.level.waves.length
      const label = game.phase === 'ready' ? '首波' : future ? '下波' : '末波'
      const mini = element('mini-wave')
      mini.hidden = active
      mini.innerHTML = mixed ? `共 ${count} 只` : `${pic(kind)}×${count}`
      const plaque = element('wave').parentElement as HTMLButtonElement
      plaque.classList.toggle('rush-ready', canRush)
      plaque.classList.toggle('rush-armed', armed)
      const offer = canRush ? '，可提前迎战' : armed ? '，本波已设合波提醒' : ''
      const airNote = air
        ? `，有飞行小兽，${air === 'covered' ? '来路都有对空塔' : '有来路缺对空火力'}`
        : ''
      plaque.toggleAttribute('data-together', together)
      if (together) {
        plaque.setAttribute(
          'aria-label',
          `第 ${game.wave - 1} 波和第 ${game.wave} 波同时来袭，共 ${total} 波`,
        )
        plaque.removeAttribute('aria-describedby')
      } else {
        plaque.setAttribute('aria-label', `查看来袭预告${airNote}${offer}`)
        plaque.setAttribute('aria-describedby', 'wave')
      }
      preview.classList.toggle('rush-ready', canRush)
      preview.classList.toggle('rush-armed', armed)
      const text =
        canRush || armed
          ? `${canRush ? '提前迎战' : '已设提醒'}<small>下波 ${count} 只</small>`
          : `${label} · ${mixed ? '共' : ''}${count} 只`
      preview.innerHTML = `${pic(kind)}<span>${text}</span>${icon(canRush ? 'speed' : 'arrow')}`
      const swarm = nextSwarm(game)
      preview.setAttribute('aria-label', `${swarm ?? `${label} ${count} 只`}${airNote}，查看预告${offer}`)
      preview.classList.toggle('solo', active)
      preview.classList.toggle('wave-danger', !!swarm)
      // 短横屏在进攻时仅显示波次牌。其余尺寸把同一枚翼章挂在当下能操作的按钮上。
      for (const button of [launch, preview, plaque]) {
        button.querySelector('.air-cue')?.remove()
        if (air) {
          button.dataset.air = air
          button.insertAdjacentHTML(
            'beforeend',
            `<span class="air-cue" aria-hidden="true">${sigil('air')}</span>`,
          )
        } else delete button.dataset.air
      }
      if (air) launch.setAttribute('aria-description', airNote.slice(1))
      else launch.removeAttribute('aria-description')
    }
    const boss = game.enemies.find((e) => isBoss(e.kind))
    const warning = element('threat')
    warning.hidden = !boss
    if (boss) {
      const chosen = game.focus?.type === 'enemy' && game.focus.id === boss.id
      const name = ENEMIES[boss.kind].name
      const tip =
        boss.kind === 'moth' ? (boss.enraged ? '已召援' : '半血召援') : boss.enraged ? '冲刺中' : '半血加速'
      setText(warning.querySelector('span') as HTMLElement, `${name} · ${tip}`)
      warning.setAttribute('aria-label', `${chosen ? '取消集火' : '集火'}${name}，${tip}`)
      warning.setAttribute('aria-pressed', String(chosen))
    }

    const tutor = firstUpgrade(game, taught || !!tracking)
    const showUpgrade =
      tutor !== undefined && selection.site === null && !selection.kind && !selection.lighting
    element('shop').classList.toggle('teach-upgrade', tutor !== undefined && selection.site === tutor)
    const upgradable = new Set(
      game.towers
        .filter((t) => {
          const next = TOWERS[t.kind].ranks[t.grade]
          return next && game.gold >= next.cost && t.litUntil <= game.tick && !guard?.(t.kind, t.grade + 1)
        })
        .map((t) => t.site),
    )
    const targetKey = [
      showUpgrade,
      ...upgradable,
      game.towers.map((t) => [t.kind, t.site, t.grade].join(':')),
      game.crystals.map((t) => t.site),
    ].join('/')
    const redrawTargets = this.view !== v || this.targetsKey !== targetKey
    if (redrawTargets) {
      const keepFocus = this.targets.contains(document.activeElement)
        ? (document.activeElement as HTMLElement).dataset.site
        : undefined
      this.view = v
      this.targetsKey = targetKey
      this.targets.innerHTML = game.level.sites
        .map((spot, i) => {
          const p = v.project(spot)
          const built = game.towers.find((t) => t.site === i)
          const crystal = game.crystals.find((t) => t.site === i)
          const label = built
            ? `${TOWERS[built.kind].name} ${built.grade} 级`
            : crystal
              ? `蜜晶，奖励 ${crystal.gold} 金`
              : '空塔位'
          const width = Math.max(44, v.scale * 116)
          const marker = crystal ? 'data-crystal' : showUpgrade && tutor === i ? 'data-upgrade-hint' : ''
          const lamp = built && built.kind !== 'fan' ? 'data-can-light' : ''
          const badge = upgradable.has(i)
            ? `<span class="rank-up" aria-hidden="true">${icon('up')}</span>`
            : ''
          const menu = built || crystal ? '' : 'aria-controls="build-picker" aria-expanded="false"'
          return `<button data-act="site" data-site="${i}" ${menu} ${marker} ${lamp} aria-label="${i + 1} 号${label}" style="left:${p.x}px;top:${p.y}px;width:${width}px;height:${width}px">${showUpgrade && tutor === i ? upgradeArrow : badge}</button>`
        })
        .join('')
      if (keepFocus !== undefined)
        this.targets
          .querySelector<HTMLButtonElement>(`[data-site="${keepFocus}"]`)
          ?.focus({ preventScroll: true })
    }
    if (redrawTargets || movePicker) {
      this.targets.querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false')
      if (emptySite)
        this.targets.querySelector(`[data-site="${selection.site}"]`)?.setAttribute('aria-expanded', 'true')
    }
    const card = element('target-card')
    const label = card.querySelector('.aim-state') as HTMLElement
    const caption = card.querySelector('small') as HTMLElement
    const layer = card.querySelector('.aim-layer') as HTMLElement
    const match = card.querySelector('.aim-match') as HTMLElement
    const focus = game.focus
    const enemy = focus?.type === 'enemy' && game.enemies.find((e) => e.id === focus.id)
    const crystal = focus?.type === 'crystal' && game.crystals.find((e) => e.site === focus.site)
    card.hidden = !enemy && !crystal
    label.hidden = !enemy
    const reading =
      enemy && game.level.affinities
        ? targetReadout(game, enemy, tracking, guard, emptySite ? selection.site : null)
        : undefined
    // 只有推荐补塔时才给对应木台挂号牌，选台、拖灯和取消点名后立即让出画面。
    const suggested =
      selection.site === null && !selection.lighting && !selection.kind ? reading?.site : undefined
    if (this.pin !== undefined) {
      const old = this.targets.querySelector<HTMLElement>('[data-scout-pin]')
      if (
        selection.site !== null ||
        selection.lighting ||
        selection.kind ||
        suggested !== undefined ||
        game.paused
      )
        this.pin = undefined
      if (old && old.dataset.site !== String(this.pin)) delete old.dataset.scoutPin
      if (this.pin !== undefined && old?.dataset.site !== String(this.pin)) {
        const spot = this.targets.querySelector<HTMLElement>(`[data-site="${this.pin}"]`)
        if (spot) spot.dataset.scoutPin = String(this.pin + 1)
      }
    }
    const previous = this.targets.querySelector<HTMLElement>('[data-intercept]')
    if (previous && previous.dataset.site !== String(suggested)) delete previous.dataset.intercept
    if (suggested !== undefined && previous?.dataset.site !== String(suggested)) {
      const marker = this.targets.querySelector<HTMLElement>(`[data-site="${suggested}"]`)
      if (marker) marker.dataset.intercept = String(suggested + 1)
    }
    layer.hidden = !reading
    match.hidden = !reading
    // 夜径入口贴近左上角。点名牌避开正在看的小兽，手指按住或塔章已展开时保持原位。
    if (!reading || boss || v.vertical || v.width <= 550) card.removeAttribute('data-east')
    else if (enemy && (picker.hidden || movePicker) && !card.matches(':active')) {
      const point = v.project(enemy)
      const edge = card.hasAttribute('data-east') ? 0.64 : 0.36
      card.toggleAttribute('data-east', point.x < v.width * edge && point.y < v.height * 0.43)
    }
    if (enemy) {
      const active = coveredByTower(game, enemy)
      const name = ENEMIES[enemy.kind].name
      const resisted = reading && enemy.resistedAt === enemy.hitAt && enemy.resistedType
      const state =
        reading?.gap ||
        (active ? (resisted ? `集火中 · ${damageName(resisted)}减伤` : '集火中') : '已锁定 · 等入射程')
      const aim = reading?.gap ? 'uncovered' : active ? 'active' : 'waiting'
      if (card.dataset.aim !== aim) card.dataset.aim = aim
      setText(label, state)
      const health = `${name} ${enemy.hp}/${enemy.maxHp}${enemy.shield ? `  盾 ${enemy.shield}` : ''}`
      setText(caption, health)
      const description = [name, state]
      if (reading) {
        if (card.dataset.layer !== reading.layer) {
          card.dataset.layer = reading.layer
          layer.innerHTML = sigil(reading.layer)
        }
        const selected = tower?.kind ?? selection.hover ?? selection.kind
        const spot = selection.site === null ? undefined : game.level.sites[selection.site]
        const advice = selected
          ? shotPreview(selected, tower?.grade, enemy, reading.road, spot, guard)
          : reading.advice
        match.hidden = !reading.defense && !advice
        setText(match.querySelector('strong') as HTMLElement, reading.defense)
        setText(match.querySelector('#aim-advice') as HTMLElement, advice)
        description[0] = `${reading.layer === 'air' ? '空中' : '地面'}${health}`
        if (reading.defense) description.push(reading.defense)
        if (advice) description.push(advice)
      }
      card.setAttribute('aria-label', `${description.join('，')}，取消集火`)
    } else {
      delete card.dataset.aim
      delete card.dataset.layer
      card.setAttribute('aria-label', '取消集火')
      if (crystal) setText(caption, `蜜晶 · ${crystal.hp}/${crystal.maxHp}　+${crystal.gold} 金`)
    }

    if (selection.site !== null && !tower) {
      if (movePicker) showPicker(picker, v, game.level, selection.site)
      for (const btn of picker.querySelectorAll<HTMLButtonElement>('[data-cost]')) {
        const limit = guard?.(btn.dataset.kind as TowerKind, 1) ?? ''
        const locked = String(!!limit || game.gold < Number(btn.dataset.cost))
        const counter = !limit && !!reading?.counter && btn.dataset.kind === reading.counter
        btn.toggleAttribute('data-counter', counter)
        if (counter) btn.setAttribute('aria-description', '适合当前点名目标')
        else btn.removeAttribute('aria-description')
        if (btn.title !== limit) btn.title = limit
        if (btn.getAttribute('aria-disabled') !== locked) btn.setAttribute('aria-disabled', locked)
      }
    }
  }
}
