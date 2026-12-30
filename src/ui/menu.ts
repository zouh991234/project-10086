import { ACHIEVEMENTS, meadowRetryWave, medalStatus, tracksLevel } from '../achievements'
import type { Collection } from '../camp/collection'
import { HERO_NAMES } from '../camp/heroes'
import type { HeroId } from '../core/hero'
import { ENEMIES, LEVELS, TOWERS } from '../core/content'
import { openingOf } from '../core/opening'
import { type Combat, type EnemyKind, HZ, type Level, type TowerKind } from '../core/types'
import { towerArt } from '../rendering/atlas'
import { artUrl } from '../platform/images'
import type { Payout } from '../player/victory'
import type { CampBattle } from '../storage/checkpoint'
import type { Profile, Settings } from '../storage/profile'
import { icon, pic, stars } from './icons'
import { stageInfo } from './route'
import { bulletinButton, squadDoors } from './squad'
import { waveActions, waveRoster } from './waves'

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
) {
  const stage = stageInfo(run?.level.id ?? LEVELS[nextLevel(profile)].id)
  const ribbon = `${stage.title} · 第 ${stage.order} 关`
  const guard = run?.hero.id
  const changed = !!guard && guard !== camp.hero
  const detail =
    run &&
    (changed
      ? `${run.level.name} · ${HERO_NAMES[guard]} · 灯火 ${run.hearts}`
      : `${run.level.name} · 剩余 ${run.hearts} 点灯火`)
  const returning = LEVELS.some((level) => profile.stars[level.id])
  const medal = LEVELS.reduce((total, level) => total + (profile.stars[level.id] ?? 0), 0)
  return `<div class="home enter">
    ${identity}
    ${squadDoors(camp, changed)}
    <div class="home-options">
      ${bulletinButton(camp)}
      ${profile.stars[LEVELS.at(-1)?.id ?? ''] ? `<button class="medallion memory" data-act="ending" aria-label="纪念画 · 星灯归林">${pic('star')}</button>` : ''}
      <button class="medallion" data-act="settings" aria-label="声音设置">${pic('gear')}</button>
    </div>
    <div class="title-group">
      <h1><img src="${artUrl('title')}" alt="保卫郭郭" draggable="false" /></h1>
      <nav class="main-actions" aria-label="营地">
        <button class="primary start" data-act="start" ${run ? '' : `data-route="${ribbon}"`} aria-description="${ribbon}">${icon('play')}<span>${run ? `继续第 ${resumeWave(run)} 波<small>${detail}</small>` : medal === 3 * LEVELS.length ? '再战首领' : returning ? '继续守护' : '开始守护'}</span></button>
        <div class="home-links">
          <button data-act="levels" class="wood">${pic('map')}<span>选关</span>${returning ? `<b class="camp-stars">${pic('star')}${medal}/${3 * LEVELS.length}</b>` : ''}</button>
          <button data-act="guide" class="wood">${pic('book')}<span>图鉴</span></button>
          ${medals}
        </div>
      </nav>
    </div>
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

const ability: Record<TowerKind, string> = {
  pod: '守路口补漏，攻击最接近终点的敌人。',
  nut: '在两支队伍相遇的弯道引爆。离目标越近，能一起击中的小兽越多。',
  bell: '群体减速 1.5 秒。重复命中取最强效果。',
  quill: '朝前排射出一箭，沿直线穿过 3、4、5 只小兽。尽量沿长路排开射线。',
  volt: '命中后跳到附近的目标，共 3、4、5 次。每跳保留 75% 威力。',
  wax: '优先给未着火的大个子挂蜡。灼烧持续 3 秒，每秒造成 15、26、40 点伤害，穿过硬甲。',
  fan: '不攻击。圈内友塔提速 12%、18%、25%。同一座塔只受最强风车影响。',
  prism: '被点亮时，将余光传向最远一座未点亮的攻击塔，持续 2、3、4 秒。',
}

export function guide(section: string) {
  const pages = [
    ['how', '玩法'],
    ['towers', '防御塔'],
    ['enemies', '小兽'],
  ]
  const header = `<nav class="tabs" aria-label="图鉴分类">${pages.map(([id, name]) => `<button class="tab" data-act="guide" data-tab="${id}" aria-pressed="${section === id}">${name}</button>`).join('')}</nav>`
  let body = ''
  if (section === 'towers') {
    body = (Object.keys(TOWERS) as TowerKind[])
      .map((kind) => {
        const tower = TOWERS[kind]
        const stages = LEVELS.flatMap((level, i) => (level.available.includes(kind) ? [i + 1] : []))
        const range = tower.ranks.map((r) => r.range).join('/')
        const damage = tower.ranks.map((r) => r.damage).join('/')
        return `<article class="catalog"><div class="evolution">${([1, 2, 3] as const).map((grade) => pic(towerArt(kind, grade))).join('')}</div>
        <div><h3>${tower.name} <em>${tower.role}</em></h3>
        <p>${ability[kind]}</p>
        <p class="tower-stages">出战关卡 ${stages.join('、')}</p>
        <p class="tower-costs"><span>${pic('coin')} 建造 ${tower.ranks[0].cost}</span> · <span>升二级 ${tower.ranks[1].cost}</span> · <span>升三级 ${tower.ranks[2].cost}</span></p>
        <p class="tower-stats">${kind === 'fan' ? `范围 ${range}` : `<span>伤害 ${damage}</span> · <span>射程 ${range}</span>`}</p>
        ${kind === 'fan' ? '' : `<p>间隔 ${tower.ranks.map((r) => +(r.interval / HZ).toFixed(2)).join(' / ')} 秒</p>`}</div></article>`
      })
      .join('')
  } else if (section === 'enemies') {
    body = (Object.keys(ENEMIES) as EnemyKind[])
      .map((kind) => {
        const enemy = ENEMIES[kind]
        return `<article class="catalog">${pic(kind)}<div><h3>${enemy.name} <em>${enemy.trait}</em></h3>
        <p>基础生命 ${enemy.hp}，拦住得 ${enemy.gold} 金，漏过扣 ${enemy.leak} 点。</p></div></article>`
      })
      .join('')
  } else {
    body = `<article class="catalog">${pic('stump')}<div><h3>在弯道建塔</h3><p>第一章每关可选三种塔，阵容会轮换。点木台上的加号选塔。开波前卖塔全额退还，开波后退回总投入的 75%，向下取整。</p></div></article>
      <article class="catalog">${pic('crystal')}<div><h3>点蜜晶，换金币和新塔位</h3><p>开波后，附近的塔会优先打你点的目标。再点一次取消，也可以点敌人集火。</p></div></article>
      <article class="catalog">${pic('spark')}<div><h3>用萤火点灯</h3><p>打碎蜜晶得 1 枚萤火。按住萤火，拖到塔上再松手。金圈内最多 3 座攻击塔射速翻倍 6 秒。花 1 枚萤火算点灯 1 次，拖回红圈取消。</p></div></article>
      <article class="catalog">${pic('hero')}<div><h3>守住栗栗的星灯</h3><p>栗栗带路，英雄在终点守灯。通过所有波次得一星，星灯无伤、清光蜜晶各加一星。</p></div></article>`
    body += `<article class="catalog">${pic('pennant')}<div><h3>清光蜜晶后可以合波</h3><p>点波次牌看预告，可选「能合波时提醒我」。清光蜜晶且小兽出齐 1 秒后，场上还有小兽就会暂停等你选。确认「提前迎战」才会两波一起守，守完才能再合。追踪奖章时不能合波。合波仍可摘星，本局不计炫彩。</p></div></article>
      <article class="catalog">${pic('crown')}<div><h3>瞄准拥挤的路口</h3><p>点小兽或首领牌可提前锁定。各塔先照常打，目标进射程就优先打它。准星键优先找露珠医，再点切换。点血量旁的叉取消。</p></div></article>
      <article class="catalog">${pic('guo', '', true)}<div><h3>英雄守住终点</h3><p>英雄会自动拦截终点附近的小兽。点底部头像或按 J 放大招，优先攻击点名的小兽，冷却 24 秒。布阵时点头像看普攻范围。</p></div></article>
      <article class="catalog">${pic('medalLamp', '', true)}<div><h3>挑战炫彩奖章</h3><p>从「成就」追踪炫彩再开局，英雄会休战。全程不靠英雄、开战后不卖塔、不提前迎战，完成专属目标并拿下三星。</p></div></article>
      <article class="catalog keyboard-help">${pic('pennant')}<div><h3>键盘操作</h3><p>方向键找塔位，回车选中，数字 1 至 3 选塔，Shift + 回车开波。J 英雄技能，U 升级，L 拿起萤火，方向键换塔，回车点灯，B 集火精英或首领，Q 切换目标，C 取消集火。V 看预告，X 调倍速，Esc 取消或暂停。</p></div></article>`
  }
  return frame('森林图鉴', header + body, 'close', 'guide wide')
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
    `<p>已保留「${run.level.name}」第 ${resumeWave(run)} 波。${handoff}「${LEVELS[next].name}」开波并保存成功后，才会替换这份进度。</p>
    <div class="menu-row"><button class="wood" data-act="fresh" data-index="${next}" data-hero="${hero}" ${track ? `data-track="${track}"` : ''}>${track ? '开始挑战' : '重新布阵'}</button>
    <button class="primary" data-act="start">继续旧局</button></div>`,
    'levels',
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
    game ? `第 ${stageInfo(game.level.id).order} 关 · ${game.level.name}` : '声音设置',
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

export function forecast(level: Level, first: number, vertical = false, battle?: Combat, armed = false) {
  return frame(
    '来袭预告',
    `${battle ? waveActions(battle, vertical, armed) : ''}<div class="forecasts">${level.waves
      .slice(first)
      .map((wave, i) => {
        const enemies = waveRoster(level, wave, vertical)
        return `<article><h3>第 ${i + 1 + first} 波 <em>${wave.title}</em></h3><div>${enemies
          .map(
            ({ kind, count, gate }) =>
              `<span>${pic(kind)}<span>${ENEMIES[kind].name} × ${count}<small>${gate ? `<b>${gate}</b> · ` : ''}${ENEMIES[kind].trait}</small></span></span>`,
          )
          .join('')}</div></article>`
      })
      .join('')}</div>`,
    'close',
    'wide',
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

// 两关全星后，允许先看月辉挑战再决定。金色按钮始终是没有附加条件的普通下一关。
function bridgeDoors(index: number) {
  return `<button class="wood" data-act="retry" aria-label="再试" title="再试">${icon('replay')}<span>再试</span></button>
    <button class="bridge-invite next-stage" data-act="medal-detail" data-medal="bridge-watch" aria-haspopup="dialog" aria-label="查看第 3 关挑战，三哨守双桥">
      ${pic('snail')}<span>三哨守双桥<small>月辉挑战</small></span>
    </button>
    ${nextButton(index, true)}`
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
  const bridge =
    win &&
    game.level.id === 'mill' &&
    game.stars === 3 &&
    !tracking &&
    scores?.meadow === 3 &&
    !scores.brook
  const retryWave = meadowRetryWave(game, tracking)
  const reuse = !win && !retryWave && !!openingOf(game)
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
      <div class="result-art">${leader ? pic(leader, '', true) : pic(win ? 'happy' : 'worried')}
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
            : `<p>坚持到第 ${game.wave} 波</p><p>${failure}</p>`
        }
        </div>
      </div>
      <div class="results"><span>${pic('heart')} ${game.hearts}/${game.level.hearts}</span><span>${pic('crystal')} ${game.stats.cleared}/${total}</span><span>${pic('puff')} 拦下 ${game.stats.kills} 只</span>
        ${payoutText(reward)}
      </div>
      ${prizes}
      </div>
      <div class="menu-row${bridge ? ' bridge-route' : ''}"><button class="wood" data-act="home" title="回营地" aria-label="回营地">${icon('home')}<span>回营地</span></button>
      ${
        bridge
          ? bridgeDoors(index)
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
  switch (missed) {
    case 'fox':
    case 'mole':
      return has('bell')
        ? '在后半程种一朵霜铃花，给冲进来的小兽减速。'
        : '在末段多留一座塔，照看突破前排的快手。'
    case 'crown':
      return '暮冠兽半血后会加速，给终点前的塔留一枚萤火。'
    case 'moth':
      return '蛾王冲到了古树。点首领牌集火，半血召援时把萤火拖到爆栗炮上。'
    case 'medic':
      return '点名露珠医，抢在它给同伴治疗前拦下它。'
    case 'snail':
      return has('wax') ? '蜜蜡的灼伤可以穿过硬壳，试试提前挂蜡。' : '把火力集中升级，重击更容易穿透螺壳。'
    case 'crab':
      return '先集中火力打破蓝盾，再让后排补射。'
    case 'spore':
    case 'bud':
      return '小菇分裂后还要拦一次，给后半程留一组塔。'
    case 'turtle':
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
