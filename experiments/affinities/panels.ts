import { icon } from './art'
import { preview } from './combat'
import { type Battle, ENEMIES, type EnemyKind, HEARTS, HERO, type Mode, TOWERS, WAVES } from './rules'
import { OPENINGS } from './scenarios'
import {
  adviceFor,
  compareOpenings,
  enemyType,
  incoming,
  modeName,
  type Opening,
  role,
  threat,
  towerKinds,
  towerType,
  waveNames,
} from './tactics'

export type Preset = 'keep' | keyof typeof OPENINGS
export interface Options {
  mode: Mode
  hero: boolean
  preset: Preset
}

const close = '<button class="round close" data-do="close" aria-label="关闭">×</button>'

export function title(text: string) {
  return `<h2 id="heading" class="timber">${text}</h2>${close}`
}

function row(opening: Opening) {
  return opening.map(([site, kind]) => `<span class="pawn"><b>${site + 1}</b>${icon(kind)}</span>`).join('')
}

export function rulesPanel(game: Battle, draft: Options) {
  const isNew = draft.mode === 'affinity'
  const hero = draft.hero
  return `${title('风羽试炼')}
    <div class="paper">
      <div class="tabs">
        <button data-mode="affinity" aria-pressed="${isNew}">地空战</button>
        <button data-mode="classic" aria-pressed="${!isNew}">旧规则</button>
      </div>
      <p>${isNew ? '豆荚、电萤能对空。物抗减物伤，魔抗减魔伤。' : '地面和飞行小兽都能打，两类伤害都不减免。'}</p>
      <button class="companion" data-do="hero" aria-pressed="${hero}">
        ${icon('guo')}<span><strong>唐王郭助阵</strong>
        <small>终点${isNew ? '对地' : '通打'} · ${HERO.damage} 点</small></span>
        <b>${hero ? '出战' : '休息'}</b>
      </button>
      <h3>挑个开局</h3>
      <div class="formations">
        <button data-preset="keep" aria-pressed="${draft.preset === 'keep'}">
          <strong>${game.wave ? '沿用开局' : game.towers.length ? '保留布置' : '自己布塔'}</strong>
          <small>${game.wave ? '从首波重来' : '点木台加号'}</small>
        </button>
        <button data-preset="before" aria-pressed="${draft.preset === 'before'}" aria-label="双电守弯，2 号爆栗，3、4 号电萤">
          <strong>双电守弯</strong><span>${row(OPENINGS.before)}</span>
        </button>
        <button data-preset="after" aria-pressed="${draft.preset === 'after'}" aria-label="换一座塔，2 号爆栗，3 号电萤，4 号豆荚">
          <strong>换一座塔</strong><span>${row(OPENINGS.after)}</span>
        </button>
      </div>
      <small>编队和金币相同，开波前可全额卖塔。</small>
    </div>
    <div class="actions"><button class="green" data-do="close">返回</button>
      <button class="gold" data-do="apply">${game.wave ? '重新布阵' : '确认布阵'}</button></div>`
}

export function forecastPanel(game: Battle, wave: number, kind: EnemyKind, confirm: boolean) {
  const enemy = ENEMIES[kind]
  const reason = threat(game, kind)
  const status = !game.towers.length
    ? '还没布塔'
    : reason === 'blocked'
      ? '没有塔能打'
      : reason === 'resisted'
        ? '能打，但都会减伤'
        : '有塔能打满伤害'
  const subtitle = game.mode === 'classic' ? '全塔通打' : enemyType(game.mode, kind)
  const forecasts = incoming(wave)
  return `${title('来袭预告')}
    <div class="paper">
      <div class="tabs">${WAVES.map((_, i) => `<button data-wave="${i + 1}" aria-pressed="${i + 1 === wave}">第 ${i + 1} 波</button>`).join('')}</div>
      <div class="parade">${forecasts
        .map(
          ({ kind: id, count }) =>
            `<button data-foe="${id}" aria-pressed="${kind === id}">${icon(id)}
          <span>${ENEMIES[id].name} <span class="count">×${count}</span></span></button>`,
        )
        .join('')}</div>
      <h3>${enemy.name}　${subtitle}</h3>
      <div class="foe-stats">${enemy.hp} 生命　漏过扣 ${enemy.leak} 灯${kind === 'medic' ? '　不治疗' : ''}</div>
      <div class="strike-list" aria-label="一级塔单发伤害">
        ${towerKinds
          .map((id) => {
            const shot = preview(game.mode, id, kind)
            const value = !shot.canHit
              ? '打不到'
              : shot.resistance
                ? `${shot.base} → ${shot.damage}`
                : `${shot.damage} 点`
            return `<div class="strike ${!shot.canHit ? 'blocked' : shot.resistance ? 'reduced' : ''}">
            ${icon(id)}<strong>${TOWERS[id].name}</strong><span>${towerType(game.mode, id)} · ${role[id]}</span><b>${value}</b></div>`
          })
          .join('')}
      </div>
      <p class="callout ${reason === 'covered' ? '' : 'warning'}"><b>${status}</b>　${adviceFor(game, kind)}</p>
      <small>表中为一级塔首击，进射程才开火。</small>
    </div>
    <div class="actions">${
      confirm && game.wave + 1 === wave
        ? `<button class="green" data-do="close">调整布阵</button><button class="gold" data-do="force">照常开波</button>`
        : '<button class="gold" data-do="close">回到战场</button>'
    }</div>`
}

export function pausePanel(game: Battle) {
  const wave = game.phase === 'ready' ? game.wave + 1 : game.wave
  return `${title('暂歇片刻')}
    <div class="paper pause-copy">
      ${icon('idle1')}
      <h3>第 ${wave} 波 · ${waveNames[wave - 1]}</h3>
      <p>${modeName[game.mode]}　${game.hero ? '唐王郭助阵' : '纯塔守灯'}</p>
      <p>按住塔章看射程，松手不花钱。<br>点小兽提前点名，再点一次取消。</p>
      <small>三波独立试炼，离开后不保留战况。</small>
    </div>
    <div class="actions"><button class="green" data-do="reset">重新布阵</button>
      <button class="gold" data-do="close">继续战斗</button></div>`
}

export function resultPanel(game: Battle, opening: Opening) {
  const won = game.phase === 'won'
  const last = game.leaks.at(-1)
  const other = game.mode === 'affinity' ? '旧规则' : '地空战'
  const comparison = compareOpenings(game, opening)
  const hint =
    !won && last
      ? `漏过${ENEMIES[last].name}。${adviceFor(game, last).replace(ENEMIES[last].name, '它')}`
      : game.hearts === HEARTS
        ? '星灯无伤，试试同阵换个规则。'
        : '换个木台或提前升级，再争取满灯。'
  return `<h2 id="heading" class="timber">${won ? '守住星灯' : '星灯熄灭'}</h2>
    <div class="paper result">
      ${icon(won ? 'cheer1' : 'hurt0')}
      <h3>${modeName[game.mode]} · 第 ${game.wave} 波</h3>
      <div class="tally">${icon('heart')}<b>${game.hearts}/${HEARTS}</b>　拦下 ${game.kills} 只</div>
      <p>${hint}</p>
      <small>塔实伤 ${game.damage - game.heroDamage}　${game.hero ? `唐王郭实伤 ${game.heroDamage}` : '英雄休息'}</small>
      <div class="comparison"><strong>同一开局，只开波</strong>
        <span>${comparison.map(({ mode, hearts }) => `${modeName[mode]} ${hearts ? `剩 ${hearts} 灯` : '失守'}`).join('　')}</span>
      </div>
    </div>
    <div class="actions"><button class="green" data-do="other">换${other}</button>
      <button class="gold" data-do="again">${opening.length ? '沿用开局' : '再试一次'}</button></div>
    ${opening.length ? '<button class="text-button" data-do="reset">空场重摆</button>' : ''}`
}
