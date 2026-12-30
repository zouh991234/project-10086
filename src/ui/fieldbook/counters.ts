import { ENEMIES, TOWERS } from '../../core/content'
import { AWM_SNIPE, type HeroId } from '../../core/hero'
import { heroDamage, strikePower, towerProfile } from '../../core/matchups'
import type { EnemyKind, TowerKind } from '../../core/types'
import { resistanceText } from '../matchup-ui'

export const towerNotes: Record<TowerKind, { technique: string; pitfall: string }> = {
  pod: {
    technique: '在回弯出口补一座。它先打离星灯最近的小兽，出手快，适合追打漏过前排的快脚客。',
    pitfall: '一次只打一只。铆钉螺每次都能挡掉一部分伤害，遇到螺队，先升级再多建。',
  },
  nut: {
    technique: '在两队相遇的弯道开炮。爆炸圈里只打地面小兽，飞过炮口的要交给地空塔。',
    pitfall: '炮弹飞得慢，目标先倒下，炮弹也会消失。打蜜晶时只伤蜜晶，炸不到旁边的小兽。',
  },
  bell: {
    technique: '摆在主力塔射程的前半段。铃声一响，落点周围的小兽减速 1.5 秒，后排能多打几轮。',
    pitfall: '减速不相加，只有同样强或更强的减速能续时。拖住了却打不倒，就先升级旁边的主力塔。',
  },
  quill: {
    technique: '在直道尽头迎着队伍建塔。箭沿塔和命中点的连线穿过去，还能打到目标身后。',
    pitfall: '穿透不会沿弯路拐，也射不到飞行小兽。点名侧面的目标容易错过整列。',
  },
  volt: {
    technique: '选两段路靠得近的弯道。每次命中后，闪电都跳向离上一只最近、这次还没被电到的小兽。',
    pitfall: '每跳保留上一次约 75% 的威力。单独一只不会反复受击，优先把第一击留给要紧的目标。',
  },
  wax: {
    technique: '靠前建，让灼伤烧足 3 秒。自动先挑没着火的小兽，再挑当前生命高的，便于分头挂蜡。',
    pitfall: '仅打地面。灼伤绕过护甲，仍受魔抗影响，先耗盾。重复挂蜡只留最强灼伤并续时。',
  },
  fan: {
    technique: '先建攻击塔，再让风车的圈罩住几座常开火的塔。点亮圈里的攻击塔，还能同时享受两种加速。',
    pitfall: '风车苔只给邻塔提速，自身不攻击、不能清障或点灯。多架风车照到同一座塔，只取最强的一架。',
  },
  prism: {
    technique: '直接点亮逐光盏，让它从暗变亮或延长亮灯时间。余光传给离它最远、还没亮且本次未选中的攻击塔。',
    pitfall: '进金圈还不够，逐光盏要标上金色「×2」。粉色「×2」只接收余光，不会再往下传。',
  },
}

const snailArmor = ENEMIES.snail.armor ?? 0
const podSnail = strikePower(TOWERS.pod.ranks[0].damage, towerProfile('pod').damage, 'snail')
const snipeSnail = strikePower(AWM_SNIPE.power, heroDamage('king'), 'snail')

export const enemyNotes: Record<EnemyKind, { threat: string; response: string }> = {
  puff: {
    threat: '一只不难拦，难在一串接一串。单攻塔还在追着前一只打，后面的已经绕过弯了。',
    response: '看第一队在哪儿挤成团，把范围火力留给那段路。路口有漏网的，再补一座快攻塔。',
  },
  fox: {
    threat: '它沿路疾跑，很快就能追上前面的龟队。一直盯着大个子打，狐狸会先溜到星灯旁。',
    response: '看到狐狸追上来就取消对慢队的集火，让后半程的塔自动拦前排。快越线时再单独点名。',
  },
  turtle: {
    threat: `岩甲龟没有护甲，靠${resistanceText('turtle')}抵挡物理攻击。龟群拖住火力，快脚客就有机会穿过去。`,
    response: '能用魔法就用魔法，只有物理塔时等龟群进弯再点灯，靠范围或穿透多打几只。',
  },
  crown: {
    threat: '首次降至半血或以下还活着，就会以 1.5 倍速度冲刺。即使后来回了血，也不会停下冲刺。',
    response: '半血前先看它将冲向哪一段路。点名暮冠兽，把萤火留给前方还能一路追打它的塔。',
  },
  snail: {
    threat: `铆钉螺有 ${snailArmor} 点护甲。塔和英雄的每次直接伤害都要减 ${snailArmor} 点，最低仍受 1 点。轻击尤其吃亏。`,
    response: `一级豆荚打一下只剩 ${podSnail} 点。换单发威力大的塔，有蜜蜡炉时用灼伤绕过护甲。`,
  },
  seed: {
    threat: '个头小，挨个打却很费时间。一大群沿着路挤过来，单攻塔一轮只能拦住其中一只。',
    response: '直路上迎头穿一串，转弯时对准队伍中间打。队尾已经分散时，把萤火留给下一群。',
  },
  spore: {
    threat: '被击倒时原地分裂成 2 只绒芽菇。炸开双生菇的那一炮，伤不到刚冒出来的小菇。',
    response: '趁后面还有塔能接手，早点打散它。别等到星灯脚下才打破，漏掉两只小菇会多丢一点灯火。',
  },
  bud: {
    threat: '双生菇倒下会分出 2 只，月冠蛾王半血存活会召来 4 只。它们从原地起跑，可能离终点很近。',
    response: '预告里看不到临时冒出的小菇。守住分裂点后面的弯道，再打一次群攻，小菇不会继续分裂。',
  },
  medic: {
    threat: `每 2 秒给距离 155 以内的每个受伤伙伴回复最多 ${ENEMIES.medic.heal} 点生命。不能自疗，两只却能互相治疗。`,
    response: '准星优先找露珠医。先让物理地空塔集火，拦住它再点蜜晶。',
  },
  crab: {
    threat: `蓝条是额外的 ${ENEMIES.crab.shield} 点护盾。直接伤害和灼伤都先削盾，只有超过剩余护盾的部分才扣生命。`,
    response: '趁它还在前半程就开始破盾。露珠医只能补生命，补不了盾，有治疗跟队时先解决露珠医。',
  },
  mole: {
    threat: '出场后每满 4 秒就向前突进，以 2.5 倍速度跑 0.6 秒，短短一截路很容易被它冲过去。',
    response: '看见头顶闪星就提前点名。能减速就赶在突进前出手，也可以点亮下个弯道的塔接住它。',
  },
  moth: {
    threat: `首次降至半血或以下还活着，就原地召来 4 只绒芽菇。越线扣 ${ENEMIES.moth.leak} 点灯火，满灯也会落败。`,
    response: '点首领牌，让地空塔盯住蛾王。它召援后不加速，地面小菇交给爆栗炮。',
  },
}

export const heroNotes: Record<HeroId, { timing: string; pitfall: string }> = {
  guo: {
    timing: '点名刚冲出火力圈的快脚客，把它弹回去。血还多的双生菇也能这样送回去，免得在终点分裂。',
    pitfall: '金蛋直接打倒双生菇，小菇就会留在原地。暮冠兽和月冠蛾王只退一半距离，后面仍要留塔接手。',
  },
  xu: {
    timing: '等血厚的目标走进几座塔的共同射程，再点名、划重点、点灯。让更多直接命中赶上标记。',
    pitfall: '塔打不中，标记就白白过期。只有塔对标记目标的直接伤害能加成，后续灼伤不算。',
  },
  wei: {
    timing: '等快队追上慢队，或双生菇刚刚分裂，点名队伍中间的一只再出招，让它们一起慢下来。',
    pitfall: '大招只减速，不扣血。分裂前出招，新生的小菇不会继承减速，身边还要有塔能打。',
  },
  king: {
    timing: `露珠医还没进塔的射程就能点名狙击。铆钉螺有护甲，等生命降到 ${snipeSnail} 点或更少再收尾。`,
    pitfall: 'AWM 一次只打一只。打带盾目标会先削盾，别把整发威力都算成扣血。',
  },
}

export const heroTargets: Record<HeroId, EnemyKind[]> = {
  guo: ['fox', 'mole', 'spore', 'crown'],
  xu: ['turtle', 'crab', 'crown', 'moth'],
  wei: ['seed', 'puff', 'bud', 'fox'],
  king: ['medic', 'snail', 'crab'],
}

// 塔页与小兽页共用同一条建议。每对都能在第一章的同一关相遇。
export const counters: { tower: TowerKind; enemy: EnemyKind; reason: string }[] = [
  { tower: 'nut', enemy: 'puff', reason: '等紫绒球挤进弯道，爆栗炮一发能炸到整团。' },
  { tower: 'quill', enemy: 'puff', reason: '让棘羽矢迎着直道，一箭穿过排成串的紫绒球。' },
  { tower: 'volt', enemy: 'puff', reason: '紫绒球绕过拐角也没关系，电萤枝能在近邻间跳电。' },

  { tower: 'pod', enemy: 'fox', reason: '在弯道出口放豆荚连射，靠短间隔追打飞耳狐。' },
  { tower: 'bell', enemy: 'fox', reason: '霜铃花先拖慢飞耳狐，给身后的塔多争取几次出手。' },
  { tower: 'prism', enemy: 'fox', reason: '飞耳狐从另一路赶来时，点亮逐光盏，借余光支援远处的塔。' },

  { tower: 'nut', enemy: 'turtle', reason: '岩甲龟走得慢，等龟群聚拢再点亮爆栗炮，连炸几轮。' },
  { tower: 'wax', enemy: 'turtle', reason: '岩甲龟血多路长，前段的蜜蜡炉有时间烧足三秒。' },
  { tower: 'quill', enemy: 'turtle', reason: '棘羽矢顺着龟队射，打头一只时也能打到后面的岩甲龟。' },
  { tower: 'fan', enemy: 'turtle', reason: '风车苔不出手，给弯道上的邻塔加速，持续消耗岩甲龟。' },
  { tower: 'volt', enemy: 'turtle', reason: '电萤枝沿着龟队跳电，魔法绕开岩甲龟的物抗。' },
  { tower: 'bell', enemy: 'turtle', reason: '霜铃花避开物抗，在弯道拖住龟队，让主力多开几轮火。' },

  { tower: 'bell', enemy: 'crown', reason: '在后半程摆霜铃花，减速能拖住半血冲刺的暮冠兽。' },
  { tower: 'wax', enemy: 'crown', reason: '暮冠兽冲出射程后，蜜蜡炉留下的灼伤还能继续扣血。' },
  { tower: 'pod', enemy: 'crown', reason: '暮冠兽快到半血时，点亮前方的豆荚连射，集火追打。' },

  { tower: 'wax', enemy: 'snail', reason: '蜜蜡炉的第一击会被铆钉螺减伤，后续灼伤无视护甲。' },
  { tower: 'nut', enemy: 'snail', reason: '爆栗炮单发威力大，铆钉螺挡掉的伤害占比小。' },
  { tower: 'quill', enemy: 'snail', reason: '铆钉螺排成一列时，棘羽矢穿过多只，每只都挨一记重击。' },
  { tower: 'volt', enemy: 'snail', reason: '第一道闪电最重，让电萤枝先打铆钉螺，再跳向身边的小兽。' },

  { tower: 'quill', enemy: 'seed', reason: '灰籽团排成串时，二级棘羽矢能一箭拦下多只。' },
  { tower: 'nut', enemy: 'seed', reason: '一级爆栗炮的威力就够拦下爆炸圈里的灰籽团。' },
  { tower: 'volt', enemy: 'seed', reason: '灰籽团挨得近，电萤枝容易接连跳满，升级后更好清场。' },

  { tower: 'nut', enemy: 'spore', reason: '先用爆栗炮在前段炸开双生菇，给下一炮留出时间。' },
  { tower: 'volt', enemy: 'spore', reason: '在双生菇分裂处点亮电萤枝，靠下一轮跳电接住小菇。' },

  { tower: 'nut', enemy: 'bud', reason: '绒芽菇刚冒头时都挤在一起，一发爆栗炮就能同时拦住。' },
  { tower: 'volt', enemy: 'bud', reason: '绒芽菇跑开一点仍能互相传电，点亮电萤枝连续补打。' },
  { tower: 'bell', enemy: 'bud', reason: '把霜铃花放在分裂点后方，拖住刚出场的绒芽菇。' },

  { tower: 'pod', enemy: 'medic', reason: '露珠医不能给自己回血，点名后用豆荚连射紧追它。' },
  { tower: 'volt', enemy: 'medic', reason: '把电萤枝最强的第一击留给露珠医，再跳到周围伙伴。' },
  { tower: 'prism', enemy: 'medic', reason: '逐光盏能对空，点亮它再把余光传给远处的豆荚连射。' },

  { tower: 'nut', enemy: 'crab', reason: '玻璃螯成群时，爆栗炮能同时打薄好几只的护盾。' },
  { tower: 'fan', enemy: 'crab', reason: '风车苔只给邻塔加速，让攻击塔赶在玻璃螯离开前破盾。' },
  { tower: 'volt', enemy: 'crab', reason: '玻璃螯排得紧时，电萤枝一次能削掉几只的盾。' },

  { tower: 'volt', enemy: 'mole', reason: '掘根鼹冲进前队时，点亮电萤枝，让闪电顺着队伍跳。' },
  { tower: 'bell', enemy: 'mole', reason: '霜铃花先减速，掘根鼹突进时就跑不出平常那么远。' },
  { tower: 'prism', enemy: 'mole', reason: '在掘根鼹突进前点亮逐光盏，让远处的塔接光补漏。' },
  { tower: 'pod', enemy: 'mole', reason: '掘根鼹头顶闪星时提前点名，让豆荚连射抢在突进前开火。' },

  { tower: 'pod', enemy: 'moth', reason: '豆荚连射能对空，但会被物抗减伤。等蛾王飞进弯道再点灯补火力。' },
  {
    tower: 'prism',
    enemy: 'moth',
    reason: '逐光盏避开蛾王的物抗，晚点亮时还能靠余光帮远处的豆荚连射加速。',
  },
]
