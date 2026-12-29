import { ENEMIES, LEVELS, TOWERS } from '../core/content'
import { HZ, type Combat, type EnemyKind, type Level, type TowerKind } from '../core/types'
import { towerArt } from '../rendering/atlas'
import type { Profile, Settings } from '../storage/profile'
import { icon, pic, stars } from './icons'

export function unlocked(index: number, profile: Profile) {
  return index === 0 || (profile.stars[LEVELS[index - 1].id] ?? 0) > 0
}

export function nextLevel(profile: Profile) {
  const next = LEVELS.findIndex((level) => !profile.stars[level.id])
  return Math.max(next, 0)
}

export function titleScreen(profile: Profile) {
  const returning = Object.values(profile.stars).some(Boolean)
  return `<div class="home enter">
    <div class="home-options">
      <button class="medallion" data-act="settings" aria-label="声音设置">${pic('gear')}</button>
    </div>
    <div class="title-group">
      <h1><img src="./art/title.webp" alt="芽灯小队" draggable="false" /></h1>
      <nav class="main-actions" aria-label="营地">
        <button class="primary start" data-act="start">${icon('play')}<span>${returning ? '继续守护' : '开始守护'}</span></button>
        <div class="home-links">
          <button data-act="levels" class="wood">${pic('map')}<span>选关</span></button>
          <button data-act="guide" class="wood">${pic('book')}<span>图鉴</span></button>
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

export function stageSelect(profile: Profile) {
  const current = nextLevel(profile)
  const themes = Array.from(new Set(LEVELS.map((l) => l.theme)))
  return frame(
    '选择关卡',
    themes
      .map(
        (theme) => `<section class="chapter">
    <h3>${theme}</h3>
    <div class="stage-list">${LEVELS.map((level, i) => {
      if (level.theme !== theme) return ''
      const open = unlocked(i, profile)
      return `<button class="level ${current === i ? 'current' : ''}" data-act="stage" data-index="${i}" ${open ? '' : 'disabled'}>
        <span class="level-land" style="background-image:url('./art/${level.map}.webp')">
        <b>${i + 1}</b>${open ? '' : icon('lock')}</span>
        <strong>${level.name}</strong>
        ${open ? stars(profile.stars[level.id] ?? 0) : '<small>通过上一关解锁</small>'}
      </button>`
    }).join('')}</div></section>`,
      )
      .join(''),
    'close',
    'wide',
  )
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
        return `<article class="catalog"><div class="evolution">${([1, 2, 3] as const).map((grade) => pic(towerArt(kind, grade))).join('')}</div>
        <div><h3>${tower.name} <em>${tower.role}</em></h3>
        <p>${tower.ranks.map((r) => r.damage).join(' / ')} 伤害，射程 ${tower.ranks.map((r) => r.range).join(' / ')}</p>
        <p>间隔 ${tower.ranks.map((r) => +(r.interval / HZ).toFixed(2)).join(' / ')} 秒</p></div></article>`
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
    body = `<article class="catalog">${pic('stump')}<div><h3>在弯道建塔</h3><p>点加号再选塔。开波前卖塔全额退还，开波后退回总投入的 75%，向下取整。</p></div></article>
      <article class="catalog">${pic('crystal')}<div><h3>点蜜晶，换金币和新塔位</h3><p>开波后，附近的塔会优先打你点的目标。再点一次取消，也可以点敌人集火。</p></div></article>
      <article class="catalog">${pic('spark')}<div><h3>用萤火点亮一片塔</h3><p>一颗蜜晶给一枚萤火。选塔后看金线，点灯让它和最多两座近邻以双倍射速攻击 6 秒。</p></div></article>
      <article class="catalog">${pic('hero')}<div><h3>守住栗栗的星灯</h3><p>通过所有波次得一星，星灯无伤、清光蜜晶各加一星。通关就能往前走。</p></div></article>`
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

export function audioPanel(settings: Settings, paused: boolean) {
  const sliders = audioRow(settings, 'music', '音乐') + audioRow(settings, 'sfx', '音效')
  return frame(
    paused ? '休息一下' : '声音设置',
    `<div class="sliders">${sliders}</div>
    ${
      paused
        ? `<div class="menu-row"><button class="wood" data-act="home">${icon('home')} 回营地</button>
      <button class="wood" data-act="retry">${icon('replay')} 重新挑战</button></div>`
        : ''
    }
    <button class="primary middle" data-act="close">${icon(paused ? 'play' : 'check')}${paused ? '继续游戏' : '完成'}</button>`,
  )
}

export function forecast(level: Level, first: number) {
  return frame(
    '来袭预告',
    `<div class="forecasts">${level.waves
      .slice(first)
      .map((wave, i) => {
        const counts = new Map<EnemyKind, number>()
        for (const g of wave.groups) counts.set(g.kind, (counts.get(g.kind) ?? 0) + g.count)
        return `<article><h3>第 ${i + 1 + first} 波 <em>${wave.title}</em></h3><div>${Array.from(counts)
          .map(
            ([kind, n]) =>
              `<span>${pic(kind)}<span>${ENEMIES[kind].name} × ${n}<small>${ENEMIES[kind].trait}</small></span></span>`,
          )
          .join('')}</div></article>`
      })
      .join('')}</div>`,
    'close',
    'wide',
  )
}

export function settlement(game: Combat, index: number) {
  const win = game.phase === 'won'
  const total = game.level.sites.filter((site) => site.crystal).length
  const missed = game.stats.lastLeak
  const conditions = [
    [win, '完成全部波次'],
    [game.hearts === game.level.hearts, '星灯无伤'],
    [game.crystals.length === 0, '清光蜜晶'],
  ] as const
  const failure =
    missed === 'fox'
      ? '试试在后半程种一朵霜铃花，给飞耳狐减速。'
      : missed === 'crown'
        ? '暮冠兽半血后会加速，给终点前的塔留一枚萤火。'
        : missed === 'turtle'
          ? '把弯道的豆荚升到三级，多打几轮岩甲龟。'
          : '在内弯加一座爆栗炮，一次拦住一群绒球。'
  return frame(
    win ? '守护成功' : '星灯熄灭了',
    `
    <div class="outcome ${win ? 'won' : 'lost'}">
      ${win ? stars(game.stars) : ''}
      <div class="result-art">${pic(win ? 'happy' : 'worried')}
        <div> <h3>${game.level.name}</h3>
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
      <div class="results"><span>${pic('heart')} ${game.hearts}/${game.level.hearts}</span><span>${pic('crystal')} ${game.stats.cleared}/${total}</span><span>${pic('puff')} 拦下 ${game.stats.kills} 只</span></div>
      <div class="menu-row"><button class="wood" data-act="home">${icon('home')}回营地</button>
      ${win && index + 1 < LEVELS.length ? `<button class="wood" data-act="retry">${icon('replay')}再试</button><button class="primary" data-act="next">下一关 ${icon('arrow')}</button>` : `<button class="primary" data-act="retry">${icon('replay')}重新挑战</button>`}
      </div>
    </div>`,
    'home',
    'result',
  )
}
