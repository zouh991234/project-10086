import { VERSION } from '../version'

export type Letter = Readonly<{
  id: string
  kind: 'update' | 'trial' | 'festival' | 'camp' | 'guard' | 'lineup'
  title: string
  summary: string
  version?: string
  sections: readonly (readonly [heading: string, paragraph: string, ...more: string[]])[]
}>

// 往期信保留当时的玩法和版本身份。已经读过的公告转为往期后仍用原来的 ID。
const history: readonly Letter[] = [
  {
    id: 'version-0.9.0',
    kind: 'camp',
    version: '0.9.0',
    title: '营地换新',
    summary: '往期来信 · 图鉴里的点灯练习',
    sections: [
      ['回营接着守', '点带波次的木牌继续上一局。想换英雄、看成长或挑名片框，点「小队」。'],
      [
        '一枚萤火，什么时候松手？',
        '在森林图鉴里选「关卡」，翻到蜂蜜回廊。让两座爆栗炮同守最后两波，试试早一点灯和晚一点灯。练习不消耗你的萤火。',
      ],
      ['出招前看一眼', '魔王郭的 AWM 瞄准残血小兽时，头像上会显示它还剩多少血。想留给首领，可以等一等。'],
    ],
  },
  {
    id: 'version-0.8.0',
    kind: 'guard',
    version: '0.8.0',
    title: '英雄自动守灯',
    summary: '往期来信 · 提前点名，等敌入圈',
    sections: [
      [
        '守住最后一段路',
        '从这一版的新局起，英雄会自动拦截终点附近的小兽。大招由你来放，点底部头像或按 J。',
      ],
      [
        '先点名，再开火',
        '小兽刚进场就能点名。防御塔等它进入射程再打，英雄大招能打到全场。点名小兽会停下清障。',
      ],
      ['挑战炫彩', '开局就追踪炫彩奖章，英雄会休战。之前留下的旧局仍按原来的招式继续。'],
    ],
  },
  {
    id: 'version-0.7.2',
    kind: 'lineup',
    version: '0.7.2',
    title: '塔阵轮换',
    summary: '往期来信 · 战报预告下一关的塔',
    sections: [
      [
        '每关仍有三种塔',
        '守住晴风草甸后，战报会写「棘羽矢替下爆栗炮」。到了风车麦丘，木台上就能选棘羽矢了。',
      ],
      [
        '从图鉴查关次',
        '想再用爆栗炮？翻开森林图鉴，找到这座塔，看看它在哪几关出战。第三关莓溪双桥就能再见到它。',
      ],
    ],
  },
]

const versionKey = VERSION.toLowerCase()
  .replace(/[^a-z0-9._-]/g, '-')
  .slice(0, 72)

export const LETTERS: readonly Letter[] = [
  {
    id: `version-${versionKey}`,
    kind: 'update',
    version: VERSION,
    title: '飞行来袭，怎么换塔',
    summary: '第 6 关第 3 波前补豆荚连射',
    sections: [
      [
        '蓝伞夜径 · 第 3 波前补豆荚连射',
        '露珠医会飞，还有魔抗。棘羽矢升满也打不到它。豆荚连射能对空，打的是物理伤害。等它露面就点名。',
      ],
      ['晴风草甸 · 第 5 波前添霜铃花', '岩甲龟有物抗。霜铃花能用魔法减速，让豆荚多打几轮。'],
      ['星灯古树 · 末波前备好逐光盏', '月冠蛾王会飞，还有物抗。逐光盏用魔法对空，爆栗炮守地面。'],
      [
        '开波前看一眼预告',
        '建塔时先看「穿透」「减速」等本领。有飞行小兽的关卡，塔牌会改标「地空」或「仅地」，只有「地空」能打到它们。森林图鉴能查每关的塔。旧局沿用原来的打法。',
      ],
    ],
  },
  {
    id: 'star-crown',
    kind: 'festival',
    title: '星冠降临',
    summary: '首期活动 · 免费招募魔王郭',
    sections: [
      [
        '首充 6 元礼 · 本期免费领取',
        '“这回，谁也别把魔字改成唐！”歪歪的纸冠亮了，魔王郭披着红披风来报到。',
        '无需付款，每支小队限领一次金色英雄魔王郭。贵族兑换不占首礼名额。领完再选出战，原来的守灯人不会自动换下。',
        '新局里，M14 会自动射击终点附近的小兽。先点名，再点底部英雄头像，AWM 就能一枪狙击远处的目标。',
      ],
    ],
  },
  {
    id: `trial-${versionKey}`,
    kind: 'trial',
    version: VERSION,
    title: '星灯归林指南',
    summary: '第一章 · 建塔、点灯和存档',
    sections: [
      [
        '从晴风草甸到星灯古树',
        '第一章《星灯归林》共 10 关、87 波，最多收集 30 颗星。守完一关就能去下一关，最后一关要拦住月冠蛾王。',
      ],
      [
        '第一盏灯怎么守',
        '点路边的木台建塔，再点射程内的蜜晶清障。把萤火拖到攻击塔上，看见「×2」再松手，射速就能翻倍 6 秒。',
      ],
    ],
  },
  ...history.filter((letter) => letter.version !== VERSION),
]
