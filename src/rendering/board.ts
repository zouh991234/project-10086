import { ENEMIES, TOWERS } from '../core/content'
import { GUARD_RANGE, type HeroId } from '../core/hero'
import { enemyProfile } from '../core/matchups'
import { Path } from '../core/path'
import {
  type Combat,
  type Enemy,
  HZ,
  isBoss,
  type Level,
  type Point,
  type Shot,
  type TowerKind,
  WORLD,
} from '../core/types'
import { drawCrystal, drawEnemy, drawHero, drawStump, drawTower, enemyAnchor } from './actors'
import { drawSprite, type Pictures } from './atlas'
import { drawShots } from './effects'
import { flightShadow } from './flight-art'
import { guardMotion } from './guard'
import { arrangeBars } from './health-bars'
import { awmAim } from './hero-aim'
import { drawGuardEffects, drawHeroEffects } from './hero-effects'
import { previewLinks } from './link-preview'
import { drawMarshTrail } from './marsh-trail'
import { drawMillEntrance, millEntrance } from './mill-entrance'
import { gauge, oval, type Pen, shadow, star, TAU } from './paint'
import { drawSparkAim, type SparkAim } from './spark-aim'
import type { Viewport } from './viewport'

export interface Preview {
  site: number | null
  kind: TowerKind | null
  lighting: boolean
  spark?: SparkAim
  hover?: TowerKind
  guard?: boolean
}

// 终点圆与模拟共用世界坐标。只在地图内画，台座、塔和角色稍后盖在其上。
function paintGuardRange(c: Pen, v: Viewport, goal: Point) {
  c.save()
  v.place(c)
  c.beginPath()
  c.rect(0, 0, WORLD.width, WORLD.height)
  c.clip()
  c.beginPath()
  c.arc(goal.x, goal.y, GUARD_RANGE, 0, TAU)
  c.fillStyle = '#20b87925'
  c.fill()
  c.strokeStyle = '#195c42db'
  c.lineWidth = Math.max(6, 2.4 / v.scale)
  c.stroke()
  c.setLineDash([23, 9])
  c.strokeStyle = '#fff4a7'
  c.lineWidth *= 0.5
  c.stroke()
  c.restore()
}

export function paintTerrain(c: Pen, v: Viewport, art: Pictures, level: Level) {
  c.save()
  v.place(c)
  c.drawImage(art[level.map], 0, 0, WORLD.width, WORLD.height)
  c.restore()
}

function paintRange(c: Pen, v: Viewport, p: Point, range: number, future: boolean, affinities: boolean) {
  c.save()
  v.place(c)
  c.beginPath()
  c.arc(p.x, p.y, range, 0, TAU)
  c.lineWidth = 4
  if (future) c.setLineDash([11, 12])
  c.strokeStyle = future ? '#fffbd5' : '#166242db'
  if (!future) {
    c.fillStyle = 'rgba(12,140,94,.21)'
    c.fill()
  }
  if (affinities) {
    c.lineWidth = Math.max(future ? 4.5 : 7, (future ? 1.8 : 2.9) / v.scale)
    c.strokeStyle = future ? '#15482d94' : '#155135eb'
    c.stroke()
    c.lineWidth *= 0.49
    c.strokeStyle = future ? '#fffbd5' : '#a7ffb1'
  }
  c.stroke()
  c.restore()
}

function selectedBase(c: Pen, p: Point, u: number, time: number) {
  c.save()
  c.translate(p.x, p.y + 13 * u)
  c.scale(u, u)
  oval(c, 0, 0, 75, 39, '#50ea914a')
  c.lineWidth = 11
  c.strokeStyle = '#145639'
  c.stroke()
  c.strokeStyle = '#fffca7'
  c.lineWidth = 6
  c.stroke()
  const shine = Math.sin(time / 370)
  star(c, -70, -12, 10 + 3 * shine, '#fffbe0')
  star(c, 69, 14, 10 - 3 * shine, '#fffbe0')
  c.restore()
}

// 白天偶尔有花粉飘落，入夜换成萤光。只在林缘绘制，让路面的动静留给小兽。
function forestLight(c: Pen, v: Viewport, time: number, night: boolean) {
  c.save()
  v.place(c)
  for (let i = 0; i < 8; i++) {
    const t = (time / (5100 + i * 370) + i * 0.37) % 1
    const x = 145 + i * 195 + 44 * Math.sin(t * TAU + i)
    const y = (i % 2 ? 68 : WORLD.height - 138) + (night ? 1 - t : t) * 92
    c.globalAlpha = Math.sin(t * Math.PI) * 0.74
    if (night) {
      oval(c, x, y, 15, 15, '#89fff024')
      oval(c, x, y, 8, 8, '#adffba50')
      oval(c, x, y, 4.5, 4.5, '#ffffa9')
    } else {
      c.save()
      c.translate(x, y)
      c.rotate(t * TAU)
      c.beginPath()
      c.moveTo(-10, 3)
      c.quadraticCurveTo(0, -9, 11, -3)
      c.quadraticCurveTo(3, 6, -10, 3)
      c.fillStyle = i % 3 ? '#fffac2' : '#ffcd54'
      c.fill()
      c.beginPath()
      c.moveTo(-10, 3)
      c.quadraticCurveTo(0, 3, 11, -3)
      c.quadraticCurveTo(3, 6, -10, 3)
      c.fillStyle = '#d18b2878'
      c.fill()
      c.restore()
    }
  }
  c.restore()
}

export class Board {
  private readonly paths: Path[]
  private readonly entrance
  private layout?: Viewport
  private sites: Point[] = []
  private scoped?: Enemy
  private previousActors?: { enemy: Enemy; pos: Point }[]
  private intercepted?: Enemy
  private readonly launches = new WeakMap<Shot, Point>()

  constructor(
    private readonly level: Level,
    private readonly art: Pictures,
    private readonly leader?: HeroId,
  ) {
    this.paths = level.paths.map((points) => new Path(points))
    this.entrance = millEntrance(level)
  }

  // 按路径切线把小兽错开到路的两侧。只影响外观和选取，不改变逻辑射程与行进距离。
  position(v: Viewport, enemy: Enemy, fraction = 1) {
    const path = this.paths[enemy.path]
    const delta = ((1 - fraction) * ENEMIES[enemy.kind].speed * (1 - enemy.slow)) / HZ
    const at = enemy.distance - delta
    const p = v.project(path.at(at))
    const a = v.project(path.at(at - 30))
    const b = v.project(path.at(at + 30))
    const dx = b.x - a.x,
      dy = b.y - a.y
    const lane = isBoss(enemy.kind) ? 0 : ((enemy.id % 3) - 1) * 19
    const shift = (lane * v.scale) / Math.max(1, Math.hypot(dx, dy))
    return { x: p.x - dy * shift, y: p.y + dx * shift, direction: dx }
  }

  private trail(c: Pen, v: Viewport, time: number) {
    const markers: Point[] = []
    for (const path of this.paths) {
      for (let n = 64; n < path.length - 125; n += 147) {
        const at = n + ((time * 0.046) % 147)
        if (at > path.length - 100) continue
        const marker = path.at(at)
        // 多条路线汇合后只保留一组清楚的方向标，避免形成一串重影。
        if (markers.some((m) => (m.x - marker.x) ** 2 + (m.y - marker.y) ** 2 < 92 ** 2)) continue
        markers.push(marker)
        const p = v.project(marker)
        const next = v.project(path.at(at + 10))
        c.save()
        c.translate(p.x, p.y)
        c.rotate(Math.atan2(next.y - p.y, next.x - p.x))
        c.scale(v.scale, v.scale)
        c.beginPath()
        c.moveTo(-9, -15)
        c.lineTo(9, 0)
        c.lineTo(-9, 15)
        c.lineJoin = 'round'
        c.lineCap = 'round'
        c.strokeStyle = '#ac60265e'
        c.lineWidth = 13
        c.stroke()
        c.strokeStyle = '#fff3c0e3'
        c.lineWidth = 8
        c.stroke()
        c.restore()
      }
    }
  }

  draw(c: Pen, v: Viewport, game: Combat, selection: Preview, time: number, hurt = 0, fraction = 1) {
    const { site, kind } = selection
    const u = v.scale
    const night = this.level.theme === '月露菌林'
    const affinities = game.level.affinities === true
    if (affinities && time) forestLight(c, v, time, night)
    if (night && game.phase === 'ready' && this.art.visitors) {
      const at = v.project(this.level.paths[0][0])
      drawSprite(c, this.art, 'firefly', at.x + 25 * u, at.y - (67 + Math.sin(time / 340) * 8) * u, 78 * u)
    }
    if (game.phase === 'ready') this.trail(c, v, time)
    drawMarshTrail(c, v, game, time)
    if (this.entrance) drawMillEntrance(c, v, this.art, this.entrance, game, time)
    const guard = game.hero?.guard
    if (
      selection.guard &&
      guard &&
      !guard.resting &&
      site === null &&
      !kind &&
      !selection.lighting &&
      !selection.spark
    ) {
      const path = this.level.paths[0]
      paintGuardRange(c, v, path[path.length - 1])
    }
    if (selection.spark) drawSparkAim(c, v, selection.spark, time)
    if (site !== null) {
      const tower = game.towers.find((item) => item.site === site)
      const current = tower?.kind ?? selection.hover ?? kind
      const grade = tower?.grade ?? 1
      const point = this.level.sites[site]
      if (current) {
        const spec = TOWERS[current]
        paintRange(c, v, point, spec.ranks[grade - 1].range, false, affinities)
        if (tower && grade < 3) paintRange(c, v, point, spec.ranks[grade].range, true, affinities)
      }
      const fan = current === 'fan'
      let links: { tower: Point; from?: Point }[] = []
      if (tower && fan) {
        links = game.towers
          .filter(
            (ally) =>
              ally.kind !== 'fan' &&
              Math.hypot(ally.x - point.x, ally.y - point.y) <= TOWERS.fan.ranks[grade - 1].range,
          )
          .map((ally) => ({ tower: ally }))
      } else if (!tower && selection.hover) {
        const proposed = previewLinks(game, site, selection.hover)
        if (proposed) {
          for (const i of proposed.direct) {
            if (i !== site) links.push({ tower: this.level.sites[i] })
          }
          for (const [n, i] of proposed.relay.entries()) {
            links.push({ tower: this.level.sites[i], from: this.level.sites[proposed.relayFrom[n]] })
          }
        }
      }
      if (links.length) {
        c.save()
        c.lineCap = 'round'
        for (const { tower: target, from } of links) {
          const anchor = v.project(from ?? point)
          const p = v.project(target)
          c.setLineDash(from ? [14 * u, 12 * u] : [])
          c.beginPath()
          c.moveTo(anchor.x, anchor.y)
          c.lineTo(p.x, p.y)
          c.strokeStyle = fan ? '#008880ca' : '#ad5f16ca'
          c.lineWidth = 10 * u
          c.stroke()
          c.strokeStyle = fan ? '#a8ffeb' : from ? '#ffbef1' : '#fff582'
          c.lineWidth = 6 * u
          c.stroke()
          const t = (time / 1150) % 1
          star(c, anchor.x + t * (p.x - anchor.x), anchor.y + t * (p.y - anchor.y), 18 * u, '#fffef0')
        }
        c.restore()
      }
      if (affinities) selectedBase(c, v.project(point), u, time)
    }
    for (const [index, spot] of this.level.sites.entries()) {
      if (
        game.towers.some((item) => item.site === index) ||
        game.crystals.some((item) => item.site === index)
      )
        continue
      const chosen = site === index || (kind !== null && site === null)
      const hint =
        game.level.id === 'meadow' &&
        game.phase === 'ready' &&
        !game.towers.length &&
        index === 2 &&
        site === null
      drawStump(
        c,
        this.art,
        v.project(spot),
        u,
        chosen || hint,
        chosen || hint ? 1.2 + Math.sin(time * 0.006) : 0,
        night,
        site === index,
        affinities,
      )
      if (site === index && selection.hover) {
        const anchor = v.project(spot)
        c.save()
        c.globalAlpha = TOWERS[selection.hover].ranks[0].cost > game.gold ? 0.38 : 0.77
        drawSprite(c, this.art, selection.hover, anchor.x, anchor.y + 34 * u, 120 * u, 0.98)
        c.restore()
      }
    }
    for (const crystal of game.crystals)
      drawCrystal(c, this.art, v.project(crystal), u, crystal, game, time)
    for (const tower of game.towers) drawTower(c, this.art, v, tower, game.tick, time, affinities)
    const aim = awmAim(game, this.scoped)
    this.scoped = aim?.enemy
    const motion = guardMotion(game, time ? fraction : 0)
    const origin = drawHero(
      c,
      this.art,
      v,
      game,
      time,
      hurt,
      guard?.leader ?? this.leader,
      aim?.follow,
      motion,
    )
    const actors = game.enemies.map((enemy) => ({
      enemy,
      pos: this.position(v, enemy, fraction),
      air: affinities && enemyProfile(enemy.kind).layer === 'air',
      priority: game.focus?.type === 'enemy' && enemy.id === game.focus.id ? 2 : isBoss(enemy.kind) ? 1 : 0,
    }))
    // 同一排挤在一起时让追击目标露出身形，保留点名与首领的前景优先级。
    actors.sort(
      (a, b) =>
        a.priority - b.priority ||
        Number(a.enemy === this.scoped) - Number(b.enemy === this.scoped) ||
        Number(a.air) - Number(b.air) ||
        a.pos.y - b.pos.y ||
        b.enemy.remaining - a.enemy.remaining,
    )
    if (affinities) {
      for (const { enemy, pos, air } of actors) {
        const width = u * ENEMIES[enemy.kind].size
        if (air) flightShadow(c, pos, width, enemy.kind === 'medic')
        else shadow(c, pos.x, pos.y + 11 * u, width * 0.93)
      }
    }
    for (const { enemy, pos, air } of actors)
      drawEnemy(c, this.art, v, enemy, game, time, pos.direction, pos, this.scoped === enemy, air)
    drawShots(c, game, v, actors, this.launches, fraction, !time)
    if (motion && origin) {
      const { target } = motion
      const actor = actors.find(({ enemy }) => enemy.id === target.id)
      // 同一步击杀时已经移出敌人列表。沿用上一帧的实体，转屏后仍能还原分道和腾空高度。
      if (!actor && this.intercepted?.id !== target.id)
        this.intercepted = this.previousActors?.find(
          ({ enemy }) => enemy.id === target.id && !enemy.hp,
        )?.enemy
      const enemy = actor?.enemy ?? this.intercepted
      const pos = actor?.pos ?? (enemy ? this.position(v, enemy) : v.project(target))
      const hit = enemy
        ? enemyAnchor(enemy, enemy.hp ? game.tick : enemy.hitAt, pos, u)
        : { x: pos.x, y: pos.y - 24 * u }
      drawGuardEffects(c, motion, origin, hit, u, !time)
    } else this.intercepted = undefined
    const previous = this.layout === v ? this.previousActors : undefined
    if (guard || affinities) this.previousActors = actors
    if (game.hero?.last && origin) {
      const shot = aim && { ...aim, impact: aim.enemy.hp ? undefined : this.position(v, aim.enemy) }
      drawHeroEffects(c, game, v, origin, fraction, time === 0, actors, shot)
    }
    if (this.layout !== v) {
      this.sites = this.level.sites.map((site) => v.project(site))
      this.layout = v
    }
    const bars = arrangeBars(
      actors,
      this.sites,
      u,
      v.offsetY + 2,
      v.offsetY + v.mapHeight,
      game.tick,
      affinities,
    )
    for (const { x, y, width, enemy } of bars) {
      if (enemy.shield)
        gauge(c, x, y, width, enemy.shield / (ENEMIES[enemy.kind].shield ?? enemy.shield), '#77eeff')
      else gauge(c, x, y, width, enemy.hp / enemy.maxHp, enemy.slow > 0 ? '#65deff' : '#90ef51')
    }
    return { sites: this.sites, bars, actors: affinities ? actors : undefined, previous }
  }
}
