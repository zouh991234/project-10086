import type { HeroId, HeroSkill } from '../core/hero'

export const HERO_NAMES: Record<HeroId, string> = {
  guo: '唐王郭',
  xu: '徐教授',
  wei: '摸鱼伟',
  king: '魔王郭',
}

export const HEROES: Record<HeroId, { title: string; line: string; skills: HeroSkill[] }> = {
  guo: { title: '纸冠游侠', line: '“往回走两步，再吃我一颗！”', skills: ['egg'] },
  xu: { title: '蔷薇学者', line: '“这道题，所有炮塔一起答。”', skills: ['chalk'] },
  wei: { title: '溪畔钓手', line: '“别急，河里的鱼都还没下班。”', skills: ['fish'] },
  king: { title: '金色英雄', line: '“一半已是魔王？这一半也归我！”', skills: ['m14', 'awm'] },
}
