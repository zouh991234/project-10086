import { readFileSync } from 'node:fs'
import chapters from '../../data/chapters.json'
import { ENEMIES, LEVELS, TOWERS } from '../../src/core/content'
import { type EnemyKind, HZ, type TowerKind, WORLD } from '../../src/core/types'

// “看这一波”是策划选的切入点。来敌、入口、首次登场和地图标记始终从主线配置取。
const relaySeconds = TOWERS.prism.ranks.map((rank) => Number(rank.relay) / HZ).join('、')
const highlights: Record<string, [number, string, string]> = {
  meadow: [
    9,
    '先清蜜晶，还是留炮守弯？',
    '第 9 波的 14 只岩甲龟压进回弯，身后还有绒球和狐狸。把炮口转向蜜晶前，先看后弯还能拦下谁。',
  ],
  mill: [
    5,
    '第二扇木门开了',
    '前四波只走麦坡。第 5 波有 8 只灰籽团从第二扇木门入场，沿长坡摆好的棘羽矢还得顾到坡底。',
  ],
  brook: [
    3,
    '两座桥从首波就要守',
    '两路在溪口汇合。第 3 波铆钉螺上桥，每次直接攻击被硬壳挡掉一部分，试着让两支队伍一起进入爆栗炮的射程。',
  ],
  hive: [
    4,
    '外圈打硬壳，内圈防分裂',
    '一条路从外向内盘绕。双生菇倒下时原地分出两只绒芽菇，打倒它的那次爆炸伤不到新生小菇。',
  ],
  falls: [
    9,
    '瀑前给暮冠兽留一枚萤火',
    '这条路从右向左。暮冠兽首次降至半血或以下且仍存活时，移动速度变为 1.5 倍。先减速，再给沿溪的火力点灯。',
  ],
  nocturne: [
    3,
    '入夜先找露珠医',
    '露珠医每隔 2 秒给附近受伤的同伴回血，却不能给自己治疗。让电萤枝扫过回弯，集火先拦下它。',
  ],
  grotto: [
    2,
    '风车旁边留给谁？',
    '风车苔占一处塔位，只给范围内的攻击塔加速。先守住玻璃螯，再算清哪块蜜晶让风车多照顾一座塔。',
  ],
  marsh: [
    5,
    '一处入口分四路，余光送到对岸',
    `第 5 波四路来敌。直接点亮逐光盏并延长强化时，它会从没亮、也没被选中的攻击塔里挑最远的一座，立刻送去余光。按塔级加速 ${relaySeconds} 秒，接光的塔不再传递。`,
  ],
  ruins: [
    9,
    '两路减速，盯住暮冠兽',
    '这次没有逐光盏。霜铃花拖慢来敌，蜜蜡炉持续灼烧，电萤枝收拾挤在一起的小兽。给暮冠兽的半血冲刺留一枚萤火。',
  ],
  sanctum: [
    10,
    '蛾王半血召援，炮火留给汇合口',
    `月冠蛾王从上路进入。它受伤后首次降至半血或以下且仍存活，原地召来 4 只绒芽菇，自身不加速。蛾王越线扣 ${ENEMIES.moth.leak} 点灯火，满灯也会落败。`,
  ],
}

export const proposals = [
  {
    name: '潮汐邮港',
    chapter: '第二章',
    action: '开波前，选一座桥',
    reference: 'mill',
    baseline: '麦丘第 5 波才开第二扇木门。两队走哪条路由编队决定，玩家只能提前补防。',
    choice: '波间点亮一侧桥桩，让下一队改走这边。快敌绕远时，重队会抄近路。首领还会压低浮桥，逼后队换岸。',
    trial:
      '固定塔阵和编队，只换选桥方向，记录哪两队在炮口相遇。再让英雄全程休战，用纯塔守住两桥汇合处，看能否拦下改道的后队。',
    picks: ['21.16', '18.02', '28.21', '30.16'],
  },
  {
    name: '回声峡谷',
    chapter: '第三章',
    action: '算准余光到岸的那一拍',
    reference: 'marsh',
    baseline: '月莲环池的逐光盏把余光立即传给远塔。点灯时，近岸和对岸可以同时加速。',
    choice: '近塔先亮，下一次回响才把光送到对岸。现在点灯能保住近岸，提前点灯才能接到对岸的快队。',
    trial:
      '保持两岸塔阵不变，分别在快队入弯前和入弯时点灯。看远塔多打了几次，再静音复试，确认玩家能从蓄光看出何时生效。',
    picks: ['25.23', '28.22', '29.22', '30.17'],
  },
  {
    name: '迁徙果园',
    chapter: '第四章',
    action: '送主炮换岸，谁守上游？',
    reference: 'sanctum',
    baseline: '星灯古树的三条根路通向同一个固定终点。守在汇合处的炮能一直照顾最后一段路。',
    choice:
      '守护目标沿河迁移。把主炮连同果筏送到下一岸，就得让上游少一座塔。多守一波，又可能赶不上新岸的第一队。',
    trial:
      '同一座主炮分别提前一波和晚一波出发。对比旧岸最后一次漏怪与新岸第一炮的时机，再看玩家能否预判下一处停靠点。',
    picks: ['05.02', '01.03', '03.04', '05.17'],
  },
]

const sources = [
  ['01-space.md', '地图与玩法'],
  ['02-combat.md', '作战'],
  ['03-experience.md', '玩家体验'],
  ['04-continuity.md', '复玩与延续'],
]

function readGroups() {
  let order = 0
  const groups = sources.flatMap(([file, area]) => {
    const text = readFileSync(`docs/game-design/chapters/${file}`, 'utf8')
    const sections = text.split(/^## /m).filter((part) => /^\d\d /.test(part))
    if (sections.length !== 10) throw new Error(`${file} 应有 10 组章节评审题`)
    return sections.map((part) => {
      const [heading, ...lines] = part.trim().split(/\r?\n/)
      const id = heading.slice(0, 2)
      const observation = lines.find((line) => line.startsWith('首章观察'))
      const items = lines.filter((line) => line.startsWith('- ')).map((line) => line.slice(2).trim())
      if (
        Number(id) !== ++order ||
        !observation ||
        items.length !== 25 ||
        items.some((q) => !q.endsWith('？'))
      ) {
        throw new Error(`${file} 第 ${id} 组需连续编号、首章观察和 25 条问句`)
      }
      return {
        id,
        area,
        title: heading.slice(3),
        observation: observation
          .slice(4)
          .trim()
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'),
        questions: items.map((text, i) => ({ key: `${id}.${String(i + 1).padStart(2, '0')}`, text })),
      }
    })
  })
  return groups
}

export function readBook() {
  const chapter = chapters[0]
  const seenTowers = new Set<TowerKind>()
  const seenEnemies = new Set<EnemyKind>()
  const levels = chapter.stages.map((stage) => {
    const level = LEVELS.find((row) => row.id === stage.id)
    if (!level || !highlights[stage.id]) throw new Error(`缺少 ${stage.id} 的关卡或策划说明`)
    const [keyWave, headline, detail] = highlights[level.id]
    if (!level.waves[keyWave - 1]) throw new Error(`${level.name} 中找不到第 ${keyWave} 波`)
    const towers = level.available.map((kind) => {
      const debut = !seenTowers.has(kind)
      seenTowers.add(kind)
      return { name: TOWERS[kind].name, debut }
    })
    const newcomers: { name: string; wave: number }[] = []
    const waves = level.waves.map((wave, index) => {
      const groups = wave.groups.map(({ path, kind, count }) => {
        const name = ENEMIES[kind].name
        if (!seenEnemies.has(kind)) newcomers.push({ name, wave: index + 1 })
        seenEnemies.add(kind)
        return { path, name, count }
      })
      return { title: wave.title, groups }
    })
    // 环池的四条路径同起点，只有一处入口。
    const entrances = new Map(level.paths.map(([point]) => [`${point.x},${point.y}`, point]))
    const crystals = level.sites.filter((site) => site.crystal)
    const image = readFileSync(`public/art/thumbs/${level.map}.webp`).toString('base64')
    return {
      id: level.id,
      name: level.name,
      theme: level.theme,
      rank: stage.rank,
      gold: level.gold,
      freeSites: level.sites.length - crystals.length,
      crystals: crystals.map(({ x, y }) => ({ x, y })),
      paths: level.paths.map((line) => line.map(({ x, y }) => `${x},${y}`).join(' ')),
      entrances: [...entrances.values()],
      finish: level.paths[0].at(-1),
      image: `data:image/webp;base64,${image}`,
      keyWave,
      headline,
      detail,
      towers,
      newcomers,
      waves,
    }
  })
  return { chapter: chapter.name, world: WORLD, levels, proposals, groups: readGroups() }
}

export function renderBook(book: ReturnType<typeof readBook>) {
  const read = (name: string) => readFileSync(`tools/chapter-review/${name}`, 'utf8')
  const data = JSON.stringify(book).replaceAll('<', '\\u003c')
  return read('index.html')
    .replace('/* styles */', () => read('styles.css'))
    .replace('"__CHAPTER_DATA__"', () => data)
    .replace('/* review */', () => read('review.js'))
}
