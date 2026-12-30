import { HERO_NAMES } from '../../src/camp/heroes'
import { ENEMIES } from '../../src/core/content'
import { HERO_SKILLS } from '../../src/core/hero'
import { HZ } from '../../src/core/types'
import { icon } from './harbor'
import { bridges, type Choice, presets, replay, scenarios, type Trial, type TrialReport } from './model'

const marks = {
  mail: '<rect x="3" y="6" width="26" height="20" rx="4"/><path d="M4 8l12 10L28 8M4 24l8-8m8 0 8 8"/>',
  play: '<path d="M10 5l16 11-16 11Z" fill="currentColor"/>',
  pause: '<path d="M11 8v16m10-16v16" stroke-width="6"/>',
  swap: '<path d="M4 12h23m-6-6 6 6-6 5M28 21H5m6 6-6-6 6-5"/>',
  mute: '<path d="M3 12v8h5l8 6V6l-8 6Zm19 0 7 8m-7 0 7-8"/>',
  sound: '<path d="M3 12v8h5l8 6V6l-8 6Zm18-2q6 6 0 12m4-16q9 10 0 20"/>',
  help: '<path d="M10 11a6 6 0 1 1 9 5c-2 1-3 2-3 4m0 6v-1" stroke-width="4"/>',
  short: '<path d="M4 9c6 0 5 7 12 7h12m-6-6 6 6-6 6M4 23c6 0 5-7 12-7"/>',
  long: '<path d="M3 16h6c6 0 4-7 11-7h8m-5-5 5 5-5 5M9 16c6 0 4 7 11 7h8m-5-5 5 5-5 5"/>',
}

export function sign(key: keyof typeof marks) {
  return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.7" aria-hidden="true">${marks[key]}</svg>`
}

export function skill(choice: Choice) {
  return HERO_SKILLS[choice.hero === 'guo' ? 'egg' : 'fish']
}

export function heading(t: Trial, volume: boolean, wins: Set<string>) {
  const ready = t.battle.phase === 'ready'
  const middle = ready
    ? `<nav aria-label="选择来袭队伍">${(['surge', 'escort', 'relay'] as const)
        .map(
          (id) =>
            `<button data-act="${id}" data-delivered="${wins.has(id)}" aria-pressed="${t.choice.scenario === id}">${icon(id === 'surge' ? 'turtle' : id === 'escort' ? 'crown' : 'medic0')}${scenarios[id].name}</button>`,
        )
        .join('')}</nav>`
    : `<div class="life">${icon('heart')}<b id="life">${t.battle.hearts}</b><span>/ ${t.battle.level.hearts}</span></div>`
  return `<h1>${sign('mail')}潮汐邮港</h1>${middle}
    <div class="rounds">
      <button data-act="sound" aria-pressed="${volume}" aria-label="游戏声音">${sign(volume ? 'sound' : 'mute')}</button>
      ${
        ready
          ? `<button data-act="help" aria-label="试航规则">${sign('help')}</button>`
          : `<button data-act="pause" aria-label="暂停">${sign('pause')}</button>`
      }
    </div>`
}

export function forecast({ choice, battle }: Trial) {
  const message =
    choice.scenario === 'escort'
      ? `暮冠兽${choice.bridge === 'short' ? '上桥' : '抄近'} · 越线扣 ${ENEMIES.crown.leak} 灯`
      : choice.bridge === 'short'
        ? '全队走短桥，留意合流'
        : '小兽绕远，岩甲龟抄近路'
  const team = battle.level.waves[0].groups
    .map(
      ({ kind, count }) =>
        `<span aria-label="${ENEMIES[kind].name} ${count} 只">${icon(kind === 'medic' || kind === 'mole' ? `${kind}0` : kind)}${count}</span>`,
    )
    .join('')
  return `<div class="convoy">${team}</div><b>${message}</b>`
}

export function controls(choice: Choice) {
  return `<div class="change">
      <button data-act="hero" aria-label="换守灯人，当前${HERO_NAMES[choice.hero]}">
        ${icon(choice.hero)}<span><small>守灯人 ${sign('swap')}</small>${HERO_NAMES[choice.hero]}</span>
      </button>
      <button data-act="preset" aria-label="换阵，当前${presets[choice.preset].name}">
        ${icon(choice.preset === 'battery' ? 'nut2' : 'bell2')}<span><small>换阵 ${sign('swap')}</small>${presets[choice.preset].name}</span>
      </button>
    </div>
    <div class="gate" role="group" aria-label="开闸前可更换桥面">
      ${(['short', 'long'] as const)
        .map(
          (key) =>
            `<button data-act="${key}" aria-pressed="${choice.bridge === key}">${sign(key)}${bridges[key].name}</button>`,
        )
        .join('')}
    </div>
    <button data-act="launch" class="gold">${sign('play')}开闸</button>`
}

export function sailing(choice: Choice, speed: number) {
  return `<div class="counter"><strong>${bridges[choice.bridge].name} · ${presets[choice.preset].name}</strong>
    <span>已拦 <b id="kills">0</b> 只 · <b id="time">0</b> 秒</span></div>
    <button class="cast gold" data-act="cast" disabled>${icon(choice.hero)}<span>${skill(choice).name}<small id="charge">等待来袭</small></span></button>
    <button data-act="speed" aria-label="切换速度">${speed}×</button>`
}

export const help = `<h2 id="title">渡口来信</h2>
  <p>今晚有两队小兽冲着星灯来了。每次出航守一波，保住至少一点灯火就能把信送到。</p>
  <p><b>先选桥。</b> 短渠让两队挤在同一座桥上，长渠让小兽绕远，领队却能抄近路。开闸前点水上的桥也能改选。</p>
  <p><b>再换阵。</b> 六座二级塔已经架好，两套阵花费相同。点塔看射程，换守灯人试试弹退或减速。</p>
  <p>开闸后在底栏出招。换一座桥再试一次，比较两边余灯。试航不消耗或保存第一章的进度。</p>
  <div class="actions"><button data-act="close" class="gold">去选桥</button></div>`

export const paused = `<h2 id="title">暂时靠岸</h2>
  <p>试航已暂停。回到布阵会结束这一次守护。</p>
  <div class="actions"><button data-act="choose">重新布阵</button><button class="gold" data-act="close">继续守护</button></div>`

export type RecordCard = { choice: Choice; score: TrialReport }

function heroReport({ choice, score }: RecordCard, without: TrialReport) {
  const guard = score.guardShots
    ? `${HERO_NAMES[choice.hero]}普攻 ${score.guardShots} 次，造成 ${score.guardDamage} 点伤害。`
    : '守灯人没有触发普攻。'
  if (!score.casts.length) return `<p class="hero-result">${guard}本次没放大招。</p>`
  const actual =
    choice.hero === 'guo'
      ? `命中 ${score.skillHits} 次，打掉 ${score.skillDamage} 点生命`
      : `施加减速 ${score.skillHits} 次`
  const when = score.casts.map((tick) => (tick / HZ).toFixed(1)).join('、')
  const note =
    without.hearts === score.hearts
      ? '不出招，剩余灯火也一样。'
      : without.hearts
        ? `同阵不出招，拦住 ${without.kills} 只，余 ${without.hearts} 灯。`
        : '同阵不出招，这封信会被退回。'
  return `<p class="hero-result"><b>${skill(choice).name}</b> · 第 ${when} 秒，${actual}。${guard}</p><p class="contrast">${note}</p>`
}

export function nextLetter(wins: Set<string>): Choice['scenario'] {
  if (!wins.has('surge')) return 'surge'
  if (!wins.has('escort')) return 'escort'
  return 'relay'
}

export function result(record: RecordCard, last: RecordCard | undefined, wins: Set<string>) {
  const { choice, score } = record
  const won = score.phase === 'won'
  const next = choice.bridge === 'long' ? 'short' : 'long'
  const without = score.casts.length ? replay(choice) : score
  const betterWithout = without.hearts > score.hearts
  let tip: string
  const both = wins.has('relay-short') && wins.has('relay-long')
  const complete = both && wins.has('surge') && wins.has('escort')
  const cross = won && choice.scenario === 'relay' && !both
  const advance = won && !cross && !complete
  const wrongBridge =
    (choice.scenario === 'surge' && choice.bridge === 'long') ||
    (choice.scenario === 'escort' && choice.bridge === 'short')
  if (betterWithout) {
    const moles = score.leaksByEnemy.filter(({ kind }) => kind === 'mole').length
    tip =
      choice.hero === 'wei' && moles
        ? `先不出招试试。这次漏了 ${moles} 只掘根鼹，想减速就等它们冲到前排。`
        : '保留这座桥和塔阵，先不出招试试。'
  } else if (won) {
    if (complete) tip = '三封信都送到了，两岸也都通航了。邮差在岸边升起了回信的小旗。'
    else if (cross) tip = '另一条航道也能满灯。换桥后，想想哪座炮要先接到队伍。'
    else if (nextLetter(wins) === 'escort')
      tip = '下一封信要经过暮冠兽的地盘。小心半血冲刺，它越线一次就会扣光 5 灯。'
    else if (nextLetter(wins) === 'surge') tip = '潮群赶渡还没送达。留意露珠医给同伴回血的时机。'
    else tip = '试试两岸急件。两条航道都能送达，换阵能让炮火追上队伍。'
  } else if (wrongBridge) {
    tip =
      choice.scenario === 'surge'
        ? '换短渠试试，让露珠医和岩甲龟挤在同一座桥上。'
        : '换长渠试试，让暮冠兽单走浅滩，和小兽分开。'
  } else {
    const other = choice.preset === 'battery' ? 'watch' : 'battery'
    const focus = other === 'battery' ? '让两座爆栗炮一起守桥' : '让豆荚夹击浅滩，炮守汇口'
    tip = `留在${bridges[choice.bridge].name}，试试${presets[other].name}，${focus}。`
  }
  // 前两封在可守住的桥上不再引导换回另一岸。两岸急件保留双向切换。
  const changeBridge = wrongBridge || (cross && !betterWithout)
  const reverse =
    wrongBridge || choice.scenario === 'relay'
      ? `<button data-act="reverse" class="${changeBridge ? 'gold' : ''}">${sign('swap')}换${bridges[next].name}</button>`
      : ''
  const choose = `<button data-act="choose" class="${changeBridge || advance ? '' : 'gold'}">${won && complete ? '收下回信' : '再布阵'}</button>`
  const actions = advance
    ? `${reverse || choose}<button data-act="advance" class="gold">下一封信</button>`
    : changeBridge
      ? choose + reverse
      : reverse + choose
  const compare =
    last &&
    last.choice.bridge !== choice.bridge &&
    last.choice.scenario === choice.scenario &&
    last.choice.hero === choice.hero &&
    last.choice.preset === choice.preset
  return `<h2 id="title">${won ? '信件送达' : '信件被退回'}</h2>
   <div class="stamp">${icon(won ? 'star' : choice.hero)}<span>${scenarios[choice.scenario].name} · ${bridges[choice.bridge].name}<strong>余 ${score.hearts} 灯 · 拦住 ${score.kills} 只</strong></span></div>
   ${heroReport(record, without)}
   ${compare ? `<p class="compare">上次同阵守${bridges[last.choice.bridge].name}，余 ${last.score.hearts} 灯，出招 ${last.score.casts.length} 次。</p>` : ''}
   <p class="tip">${tip}</p>
   <div class="actions">${actions}</div>`
}
