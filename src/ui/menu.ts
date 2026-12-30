import { ACHIEVEMENTS, meadowRetryWave, medalStatus, tracksLevel } from '../achievements'
import { type Collection, cardStatus } from '../camp/collection'
import { HERO_NAMES } from '../camp/heroes'
import { ENEMIES, LEVELS, TOWERS } from '../core/content'
import type { HeroId } from '../core/hero'
import { canHit } from '../core/matchups'
import { openingOf, regroupWave } from '../core/opening'
import { coverage } from '../core/path'
import type { Combat, EnemyKind, Level, TowerKind } from '../core/types'
import { artUrl } from '../platform/images'
import type { Payout } from '../player/victory'
import { towerArt } from '../rendering/atlas'
import type { CampBattle } from '../storage/checkpoint'
import type { Profile, Settings } from '../storage/profile'
import { icon, pic, stars } from './icons'
import { stageInfo } from './route'
import { buildingSite } from './route-coverage'
import { scouting } from './scouting'
import { bulletinButton } from './squad'
import { trailSign } from './trail-sign'
import { waveActions } from './waves'

export function unlocked(index: number, profile: Profile) {
  return index === 0 || (profile.stars[LEVELS[index - 1].id] ?? 0) > 0
}

export function nextLevel(profile: Profile) {
  const next = LEVELS.findIndex((level) => !profile.stars[level.id])
  if (next >= 0) return next
  const imperfect = LEVELS.findIndex((level) => profile.stars[level.id] < 3)
  return imperfect < 0 ? LEVELS.length - 1 : imperfect
}

// 波间存的是刚守完的波次，营地告诉玩家回来后先迎战哪一波。
function resumeWave(run: Pick<Combat, 'phase' | 'wave'>) {
  return run.phase === 'break' ? run.wave + 1 : run.wave
}

export function titleScreen(
  profile: Profile,
  run: CampBattle | undefined,
  identity: string,
  medals: string,
  camp: Collection,
  unread: number,
) {
  const level = run?.level ?? LEVELS[nextLevel(profile)]
  const stage = stageInfo(level.id)
  const ribbon = `${stage.title} · 第 ${stage.order} 关`
  const guard = run?.hero.id
  const changed = !!guard && guard !== camp.hero
  const detail =
    run &&
    (changed
      ? `${level.name} · ${HERO_NAMES[guard]} · 灯火 ${run.hearts}`
      : `${level.name} · 剩余 ${run.hearts} 点灯火`)
  const medal = LEVELS.reduce((total, item) => total + (profile.stars[item.id] ?? 0), 0)
  const returning = medal > 0
  const finished = !!profile.stars[LEVELS.at(-1)?.id ?? '']
  const label = medal === 3 * LEVELS.length ? '再战首领' : returning ? '继续守护' : '开始守护'
  return `<div class="home enter">
    ${identity}
    <div class="home-options">
      ${bulletinButton(unread)}
      ${finished ? `<button class="medallion memory" data-act="ending" aria-label="纪念画 · 星灯归林">${pic('star')}</button>` : ''}
      <button class="medallion" data-act="settings" aria-label="声音设置">${pic('gear')}</button>
    </div>
    <div class="trailhead">
      <h1><img src="${artUrl('title')}" alt="保卫郭郭" draggable="false" /></h1>
      <div class="trail-choice">
        <div class="trail-banner"><span>${run && !level.affinities ? '原规则' : stage.title}</span><b>${stage.chapter.name}</b></div>
        <button class="primary start" data-act="start" ${run ? '' : `data-route="${ribbon}"`} aria-description="${ribbon} · ${level.name}">
          ${trailSign()}<span>${icon('play')}${run ? `继续第 ${resumeWave(run)} 波<small>${detail}</small>` : label}</span>
        </button>
        ${run ? '' : `<span class="trail-stop">第 ${stage.order} 关<span>${level.name}</span></span>`}
      </div>
    </div>
    <nav class="camp-paths" aria-label="营地">
      <button data-act="levels" class="wood">${pic('map')}<span>选关</span>${returning ? `<b class="camp-stars">${pic('star')}${medal}/${3 * LEVELS.length}</b>` : ''}</button>
      <button data-act="heroes" class="wood door-leader" data-hero="${camp.hero}" aria-label="英雄与成长，${changed ? '下局' : '当前'}出战${HERO_NAMES[camp.hero]}">
        ${pic(camp.hero, '', true)}<span>小队</span>${cardStatus(camp, Date.now()).available ? '<i class="unread"></i>' : ''}
      </button>
      <button class="wood star-invite" data-act="festival" aria-label="星冠降临，魔王郭，${camp.firstGift ? '已加入小队' : '免费英雄，查看招募活动'}">
        ${pic('king', '', true)}<span>${camp.firstGift ? '星冠' : '招募'}</span>
      </button>
      <button data-act="guide" class="wood">${pic('book')}<span>图鉴</span></button>
      ${medals}
    </nav>
    <div class="glints" aria-hidden="true">${Array.from(
      { length: 16 },
      (_, i) => `<i style="--i:${i};left:${(i * 47 + 9) % 97}%;top:${((i * 31 + 40) % 87) + 6}%"></i>`,
    ).join('')}</div>
    <div class="hero-glow" aria-hidden="true"></div>
  </div>`
}

export function frame(title: string, body: string, close = 'close', extra = '') {
  return `<section class="parchment ${extra}">
    <h2 id="panel-title">${title}</h2>
    <button class="close medallion" data-act="${close}" aria-label="关闭">${icon('close')}</button>
    <div class="paper">${body}</div>
  </section>`
}

export function homecoming(profile: Profile) {
  const medals = LEVELS.reduce((n, level) => n + (profile.stars[level.id] ?? 0), 0)
  const all = medals === LEVELS.length * 3
  return `<section class="keepsake">
    <img class="postcard" src="./art/homecoming.webp" alt="栗栗举起星灯，小兽们围在身旁，古树开满了金色的花。" />
    <div class="motes" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="--k:${i};left:${(i * 31) % 97}%;top:${(i * 43) % 72}%"></i>`).join('')}</div>
    <div class="postcard-text">
      <h2 id="panel-title">星灯归林</h2>
      <p>栗栗把星灯举过头顶。<br>整座森林，一朵一朵地亮了。</p>
      <div class="medal-count">${pic('star')} ${medals} / ${LEVELS.length * 3} ${all ? ' · 满星守护' : ''}</div>
      <button class="primary middle" data-act="home">${icon('home')}回营地</button>
    </div>
    <button class="close medallion" data-act="close" aria-label="关闭">${icon('close')}</button>
  </section>`
}

function audioRow(s: Settings, id: 'music' | 'sfx', label: string) {
  const pct = Math.round(s[id === 'music' ? 'musicVolume' : 'sfxVolume'] * 100)
  return `<div class="audio-row">
    <button data-act="toggle-${id}" aria-pressed="${s[id]}" class="audio-switch" aria-label="${label}开关">${icon(s[id] ? 'sound' : 'mute')} ${label}</button>
    <input type="range" id="${id}-volume" aria-label="${label}音量" min="0" max="100" value="${pct}" data-slider="${id}" />
    <output for="${id}-volume">${pct}%</output>
  </div>`
}

export function newBattlePrompt(run: CampBattle, next: number, hero: HeroId, goal?: string) {
  const track = goal && tracksLevel(goal, LEVELS[next]) ? goal : undefined
  const guard = run.hero.id
  const handoff =
    guard && guard !== hero ? `旧局由${HERO_NAMES[guard]}守灯，新局由${HERO_NAMES[hero]}出战。` : ''
  return frame(
    '还有一局在进行',
    `<p>已保留「${run.level.name}」第 ${resumeWave(run)} 波。${run.level.affinities ? '' : '继续沿用原规则，新局启用地空与物魔克制。'}${handoff}「${LEVELS[next].name}」开波并保存成功后，才会替换这份进度。</p>
    <div class="menu-row"><button class="wood" data-act="fresh" data-index="${next}" data-hero="${hero}" ${track ? `data-track="${track}"` : ''}>${track ? '开始挑战' : '重新布阵'}</button>
    <button class="primary" data-act="start">继续旧局</button></div>`,
  )
}

function retryWaveButton(wave: number) {
  return `<button class="primary next-stage" data-act="retry-wave">
    ${icon('replay')}<span>重打第 ${wave} 波<small>保留前 ${wave - 1} 波</small></span>
  </button>`
}

function leakReport(game: Combat) {
  const { leaks, lastLeak, firstLeakWave } = game.stats
  return leaks === 1 && lastLeak
    ? `第 ${firstLeakWave} 波漏了${ENEMIES[lastLeak].name}`
    : `第 ${firstLeakWave} 波首次漏怪`
}

export function challengeRetry(game: Combat, name: string, reason?: string, tracking?: string) {
  const retryWave = meadowRetryWave(game, tracking)
  const reuse = openingOf(game)
  return frame(
    '重试挑战',
    `<h3>${retryWave ? name : `${name} · 第 ${game.wave} 波`}</h3>
    <p>${retryWave ? `${leakReport(game)}。可沿用前 ${retryWave - 1} 波的打法，重新迎战龟群和暮冠兽。` : `${reason ?? '本局已无法达成'}。从首波重来，继续追踪奖章。`}</p>
    <div class="menu-row">
      <button class="${reuse || retryWave ? 'wood' : 'primary'}" data-act="retry">重新布阵</button>
      ${retryWave ? retryWaveButton(retryWave) : reuse ? '<button class="primary" data-act="reuse">沿用开局</button>' : ''}
    </div>
    <button class="continue-goal" data-act="keep-playing">${icon('play')}继续本局</button>`,
    'close',
    'retry-goal',
  )
}

function watchControl(game: Combat, tracking?: string) {
  const goal = tracking && medalStatus(game, tracking)
  const choices = ACHIEVEMENTS.filter(({ id }) => tracksLevel(id, game.level))
  if (!choices.length) return ''
  const groups = { challenge: '挑战', mastery: '精通', prism: '炫彩' }
  const options = Object.entries(groups)
    .map(([key, label]) => {
      const list = choices.filter(({ category }) => category === key)
      if (!list.length) return ''
      const rows = list
        .map(
          ({ id, name }) => `<option value="${id}"${tracking === id ? ' selected' : ''}>${name}</option>`,
        )
        .join('')
      return `<optgroup label="${label}">${rows}</optgroup>`
    })
    .join('')
  return `<section class="medal-control" data-state="${goal ? goal.state : 'off'}">
    <label class="medal-choice">${pic('star')}追踪奖章
      <select id="watch-choice" aria-label="追踪奖章"><option value="">不追踪</option>${options}</select>
    </label>
    ${
      goal
        ? `<strong>${goal.summary}</strong>
      <p>${goal.description}</p>
      ${goal.reason ? `<p class="rule-warning">${goal.state === 'adjust' ? '开波前可调整' : '本局未达标'} · ${goal.reason}</p>` : ''}`
        : ''
    }
  </section>`
}

export function audioPanel(
  settings: Settings,
  paused: boolean,
  saved = false,
  game?: Combat,
  tracking?: string,
) {
  const sliders = audioRow(settings, 'music', '音乐') + audioRow(settings, 'sfx', '音效')
  return frame(
    game
      ? `第 ${stageInfo(game.level.id).order} 关 · ${game.level.name}${game.level.affinities ? '' : ' · 原规则'}`
      : '声音设置',
    `${game ? watchControl(game, tracking) : ''}
    ${paused && game && !tracking ? `<button type="button" class="wood replay-guide" data-act="replay-guide">${pic('spark')} ${game.phase === 'ready' && game.level.id === 'meadow' ? '新手指引' : '萤火怎么用'} ${icon('arrow')}</button>` : ''}
    <div class="sliders">${sliders}</div>
    ${
      paused
        ? `<div class="menu-row"><button class="wood" data-act="home">${icon('home')} <span>${saved ? '保存回营' : '回营地'}</span></button>
      <button class="wood" data-act="retry">${icon('replay')} 重新挑战</button></div>`
        : '<p id="offline-status" role="status" hidden></p>'
    }
    <button class="primary middle" data-act="close">${icon(paused ? 'play' : 'check')}${paused ? '继续游戏' : '完成'}</button>`,
  )
}

export function forecast(
  level: Level,
  first: number,
  vertical = false,
  battle?: Combat,
  armed = false,
  session?: { game: Combat; tracking?: string },
) {
  const actions = battle ? waveActions(battle, vertical, armed) : ''
  return frame(
    '来袭预告',
    actions + scouting(level, first, vertical, session?.game ?? battle, session?.tracking),
    'close',
    'wide scout-sheet',
  )
}

export function payoutText(reward?: Payout) {
  return reward
    ? `<div class="squad-payout" title="${reward.message}"><b>星露 +${reward.dew}</b><span>${reward.message}</span></div>`
    : ''
}

function nextButton(index: number, showSwap = false) {
  const next = LEVELS[index + 1]
  if (!next) return `<button class="primary" data-act="ending">点亮古树${icon('arrow')}</button>`
  const current = LEVELS[index].available
  const previous = LEVELS.slice(0, index + 1)
  const entering = next.available.filter((kind) => !current.includes(kind))
  const fresh = entering.find((kind) => !previous.some((level) => level.available.includes(kind)))
  const focus = fresh ?? (showSwap ? entering[0] : undefined)
  const stage = stageInfo(next.id).point
  let teaser = stage.teaser ?? next.name
  let spoken = teaser
  let picture = ''
  if (focus) {
    // 按种类比较阵容。菜单中同一种塔可能换了位置。
    const leaving = current.filter((kind) => !next.available.includes(kind))
    const names = (kinds: TowerKind[]) => kinds.map((kind) => TOWERS[kind].name).join('、')
    const name = TOWERS[focus].name
    if (leaving.length === 1 && entering.length === 1) {
      teaser = `${name}替下${names(leaving)}`
    } else if (leaving.length) {
      teaser = `${entering.length === next.available.length ? '全换' : `换${entering.length}种`} · ${name}`
    } else {
      teaser = `新增 · ${name}`
    }
    spoken = leaving.length ? `换下${names(leaving)}，换上${names(entering)}` : `新增${names(entering)}`
    picture = pic(towerArt(focus, 1))
  } else if (stage.rank === 'normal') {
    const kinds = (level: Level) => level.waves.flatMap((wave) => wave.groups.map((group) => group.kind))
    const seen = new Set(previous.flatMap(kinds))
    const arrival = kinds(next).find((kind) => !seen.has(kind))
    if (arrival) {
      teaser = `新敌 · ${ENEMIES[arrival].name}`
      spoken = teaser
      picture = pic(arrival)
    }
  }
  return `<button class="primary next-stage" data-act="next" aria-label="下一关，${next.name}，${spoken}">
    ${picture}
    <span>下一关<small>${teaser}</small></span>
    ${icon('arrow')}
  </button>`
}

// 三哨限塔后，下一关换成清晶和养塔。看挑战不会自动开始，金色按钮始终直接进入普通下一关。
function challengeDoors(index: number) {
  const bridge = LEVELS[index].id === 'mill'
  const medal = bridge ? 'bridge-watch' : 'wax-hive'
  const name = bridge ? '三哨守双桥' : '蜂房暖炉'
  const hook = bridge ? '月辉挑战' : '清晶升炉'
  return `<button class="wood" data-act="retry" aria-label="再试" title="再试">${icon('replay')}<span>再试</span></button>
    <button class="bridge-invite next-stage" data-act="medal-detail" data-medal="${medal}" aria-haspopup="dialog" aria-label="查看第 ${index + 2} 关挑战，${name}">
      ${pic(bridge ? 'snail' : 'wax')}<span>${name}<small>${hook}</small></span>
    </button>
    ${nextButton(index, true)}`
}

function regroupDoors(wave: number, reuse: boolean) {
  return `<button class="wood" data-act="retry" title="重新布阵" aria-label="重新布阵">${icon('replay')}<span>重新布阵</span></button>
    ${reuse ? '<button class="wood" data-act="reuse">沿用开局</button>' : ''}
    <button class="primary regroup" type="button" data-act="retry-wave">
      <span>重打第 ${wave} 波<small>保留前 ${wave - 1} 波</small></span>
    </button>`
}

type ResultOptions = {
  prizes?: string
  tracking?: string
  leader?: HeroId
  reward?: Payout
  scores?: Profile['stars']
}

export function settlement(game: Combat, index: number, options: ResultOptions = {}) {
  const { prizes = '', tracking, leader, reward, scores } = options
  const goal = tracking ? medalStatus(game, tracking) : undefined
  const win = game.phase === 'won'
  const bridge = game.level.id === 'mill' && !tracking && scores?.meadow === 3 && !scores.brook
  const hive = game.level.id === 'brook' && !scores?.hive && (!tracking || tracking === 'bridge-watch')
  const invite = win && game.stars === 3 && (bridge || hive)
  const retryWave = meadowRetryWave(game, tracking)
  const reuse = !win && !retryWave && !!openingOf(game)
  const regroup = regroupWave(game, tracking)
  const total = game.level.sites.filter((site) => site.crystal).length
  const missed = game.stats.lastLeak
  const pairs = game.lastRush ? game.record.filter(({ command }) => command.op === 'rush').length : 0
  const conditions = [
    [win, pairs ? `守完 ${game.wave} 波 · 合波 ${pairs} 次` : '完成全部波次'],
    [game.hearts === game.level.hearts, '星灯无伤'],
    [game.crystals.length === 0, '清光蜜晶'],
  ] as const
  const stage = stageInfo(game.level.id)
  const failure = advice(game, missed, tracking)
  let recap = ''
  if (goal) {
    const status = goal.state === 'achieved' ? '本局达标' : (goal.reason ?? '本局未达标')
    recap = retryWave ? `${goal.name}<br>${leakReport(game)}` : `${goal.name} · ${status}`
    if (win && tracking === 'bridge-watch' && game.hearts === game.level.hearts && game.crystals.length)
      recap += '<br>两路汇合前，找能打到两颗蜜晶的木台'
  }
  return frame(
    win ? '守护成功' : '星灯熄灭了',
    `
    <div class="outcome ${win ? 'won' : 'lost'}">
      <div class="result-body">
      ${win ? stars(game.stars) : ''}
      <div class="result-art">${win && leader ? pic(leader, '', true) : pic(win ? 'happy' : 'worried')}
        <div>
        <button class="journey-link" data-act="levels" aria-label="查看${stage.title}地图，第 ${stage.order} 关，共 ${stage.chapter.stages.length} 关">${pic('map')}${stage.title} · ${stage.order} / ${stage.chapter.stages.length}${icon('arrow')}</button>
        <h3>${game.level.name}</h3>
        ${win && stage.point.after ? `<p class="ending">${stage.point.after}</p>` : ''}
        ${goal ? `<p class="medal-recap" data-state="${goal.state}">${recap}</p>` : ''}
        ${
          win
            ? conditions
                .map(
                  ([ok, label]) =>
                    `<p class="criterion ${ok ? 'pass' : ''}">${icon(ok ? 'check' : 'minus')} ${label}</p>`,
                )
                .join('')
            : `<p class="last-stand"><span>坚持到第 ${game.wave} 波</span>${game.breach && missed ? ` <span>${pic(missed)}${ENEMIES[missed].name}剩 ${game.breach.hp} 血</span>` : ''}</p>
               <p class="loss-recap">${failure}</p>`
        }
        </div>
      </div>
      <div class="results"><span>${pic('heart')} ${game.hearts}/${game.level.hearts}</span><span>${pic('crystal')} ${game.stats.cleared}/${total}</span><span>${pic('puff')} 拦下 ${game.stats.kills} 只</span>
        ${payoutText(reward)}
      </div>
      ${prizes}
      </div>
      <div class="menu-row${invite ? ' bridge-route' : regroup ? ' regroup-route' : ''}"><button class="wood" data-act="home" title="回营地" aria-label="回营地">${icon('home')}<span>回营地</span></button>
      ${
        invite
          ? challengeDoors(index)
          : regroup
            ? regroupDoors(regroup, reuse)
            : retryWave
              ? `<button class="wood" data-act="retry">从头再试</button>${retryWaveButton(retryWave)}`
              : win
                ? `<button class="wood" data-act="retry">${icon('replay')}再试</button>${nextButton(index)}`
                : reuse
                  ? `<button class="wood" data-act="retry">重新布阵</button><button class="primary" data-act="reuse">${icon('replay')}沿用开局</button>`
                  : `<button class="primary" data-act="retry">${icon('replay')}重新挑战</button>`
      }
      </div>
    </div>`,
    'home',
    'result',
  )
}

function advice(game: Combat, missed: EnemyKind | null, tracking?: string) {
  const { level } = game
  if (game.lastRush && game.wave === game.lastRush)
    return `先守完第 ${game.wave - 1} 波再开下一波，给塔留出清场时间。`
  if (tracking === 'one-variety') {
    if (!game.towers.length) return '选一种能攻击的塔，守住两段弯道。'
    if (missed === 'turtle') return '只用一种塔也能过。提前升满弯道的塔，龟群靠近再点灯。'
    return '把同一种塔放在能打到两段路的弯心，快漏怪时点灯。'
  }
  if (tracking === 'bridge-watch')
    return missed === 'turtle'
      ? '龟群会在汇合处扎堆，提前升满爆栗炮。'
      : '不点灯，优先升级两路都打得到的塔。'
  const has = (kind: TowerKind) => level.available.includes(kind)
  if (level.affinities && game.breach && (missed === 'medic' || missed === 'moth')) {
    const road = level.paths[game.breach.path]
    const guards = game.towers.filter(
      (tower) =>
        canHit(tower.kind, missed) &&
        coverage(road, tower, TOWERS[tower.kind].ranks[tower.grade - 1].range) > 0,
    )
    if (!guards.length) {
      const message = missed === 'moth' ? '蛾王冲到了古树。这一路没有对空火力。' : '露珠医这一路缺对空。'
      if (tracking) return `${message}重新布阵时，先让豆荚守住它的来路。`
      const site = buildingSite(game, road, 'pod')
      return (
        message +
        (site === undefined ? '把来路旁的地面塔换成豆荚连射。' : `试试在 ${site + 1} 号木台补豆荚连射。`)
      )
    }
    if (missed === 'medic' && guards.some((t) => t.kind === 'pod'))
      return '豆荚能拦到这一路。露珠医一出现就点名，飞进射程时用萤火加速。'
  }
  switch (missed) {
    case 'fox':
    case 'mole':
      return has('bell')
        ? '在后半程种一朵霜铃花，给冲进来的小兽减速。'
        : '在末段多留一座塔，照看突破前排的快手。'
    case 'crown':
      return '暮冠兽半血后会加速，给终点前的塔留一枚萤火。'
    case 'moth':
      if (!level.affinities) return '蛾王冲到了古树。点首领牌集火，半血召援时把萤火拖到爆栗炮上。'
      if (!game.breach?.focused) return '蛾王冲到了古树。先点首领牌，等它进入火力圈再点灯。'
      if (game.record.some(({ tick, command }) => tick >= game.launchedAt && command.op === 'light'))
        return tracking === 'prism-sanctum'
          ? '蛾王冲到了古树。先点前排，再把第二盏留给后段。两次亮灯要错开。'
          : '蛾王冲到了古树。试着换个时机点灯，或用逐光盏把余光传给后排。'
      return '蛾王冲到了古树。保持集火，等它飞进交叉火力再点灯。'
    case 'medic':
      if (!level.affinities) return '点名露珠医，抢在它给同伴治疗前拦下它。'
      return '露珠医能挡下三成魔法伤害。让豆荚守住它的来路，先点名它。'
    case 'snail':
      return has('wax') ? '蜜蜡的灼伤可以穿过硬壳，试试提前挂蜡。' : '把火力集中升级，重击更容易穿透螺壳。'
    case 'crab':
      return '先集中火力打破蓝盾，再让后排补射。'
    case 'spore':
    case 'bud':
      return '小菇分裂后还要拦一次，给后半程留一组塔。'
    case 'turtle':
      if (level.affinities && has('bell')) return '岩甲龟有物抗。把霜铃花放在内弯，减速后让邻塔多打几轮。'
      if (level.affinities && has('volt')) return '岩甲龟有物抗。让电萤枝守住转角，趁龟群靠近时连锁攻击。'
      if (level.affinities && has('wax')) return '岩甲龟有物抗。让蜜蜡炉守在前半程，沿路灼烧。'
      if (has('nut')) {
        if (game.towers.some((t) => t.kind === 'nut' && t.grade === 3))
          return '龟群挤到弯道时，把萤火拖到爆栗炮上，多炸几轮。'
        return '岩甲龟扎堆时最怕爆炸。在回弯处把爆栗炮升到三级。'
      }
      return has('pod')
        ? '把弯道的豆荚升到三级，多打几轮岩甲龟。'
        : '岩甲龟血厚，尽早集火，在弯道点灯追击。'
    default:
      return has('nut') ? '在内弯加一座爆栗炮，一次拦住一群小兽。' : level.objective
  }
}
