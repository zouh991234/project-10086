import type { HeroId, HeroSkill } from '../core/hero'

export const HERO_NAMES: Record<HeroId, string> = {
  guo: '唐王郭',
  xu: '徐教授',
  wei: '摸鱼伟',
  king: '魔王郭',
}

export type Story = {
  name: string
  pages: { title: string; art: string; alt: string; lines: string[] }[]
}

type Hero = { title: string; line: string; skills: HeroSkill[] } & (
  | { rarity: 'friend'; story?: never }
  | { rarity: 'gold'; story: Story }
)

export const HEROES: Record<HeroId, Hero> = {
  guo: { rarity: 'friend', title: '纸冠游侠', line: '“往回走两步，再吃我一颗！”', skills: ['egg'] },
  xu: { rarity: 'friend', title: '蔷薇学者', line: '“这道题，所有炮塔一起答。”', skills: ['chalk'] },
  wei: { rarity: 'friend', title: '溪畔钓手', line: '“别急，河里的鱼都还没下班。”', skills: ['fish'] },
  king: {
    rarity: 'gold',
    title: '金色英雄',
    line: '“一半已是魔王？这一半也归我！”',
    skills: ['m14', 'awm'],
    story: {
      name: '纸冠上的星',
      pages: [
        {
          title: '歪着戴才像我',
          art: 'paper-crown',
          alt: '徐教授扶正纸冠，唐王郭抱着一朵发光的玫瑰偷笑。',
          lines: [
            '那年秋天，唐王郭在守夜名单上写了个“魔”字。徐教授拿粉笔改回了“唐”。来回三趟，黑板擦秃了一角。',
            '轮到小郭值夜，徐教授替他扶正了纸冠。小郭又悄悄戴歪。怀里的玫瑰忽然亮了，花心里藏着一颗星。',
          ],
        },
        {
          title: '少了一颗金蛋',
          art: 'king',
          alt: '纸冠化作星冠，魔王郭跃上树梢，举起白金玫瑰炮。',
          lines: [
            '风把桥上的灯全吹灭了。摸鱼伟抬头一数，四只小兽挤在桥头，栗栗和最后一盏灯还在桥那边。',
            '小郭踩着桥栏跃起，往 M14 里塞进仅剩的一颗金蛋。玫瑰一开，金光分成四束。四个毛球齐刷刷地打了个喷嚏。',
          ],
        },
        {
          title: '第二声枪响',
          art: 'king-awm',
          alt: '魔王郭单膝架起红宝石瞄准镜，守在星灯旁。',
          lines: [
            '跑得最快的那只已经叼住了灯绳。小郭跪下架起 AWM。第一发红弹弹开了它的爪子，第二发追上去，把它送进了摸鱼伟的网兜。',
            '天亮时，黑板上多了一行粉笔字。“魔王郭，值夜全勤。”从那以后，他总把披风铺在桥头。小兽摔下来，也有个软地方。',
          ],
        },
      ],
    },
  },
}
