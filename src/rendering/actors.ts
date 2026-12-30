import { coveredByTower } from '../core/combat'
import { ENEMIES } from '../core/content'
import type { HeroId } from '../core/hero'
import { type Combat, type Crystal, type Enemy, LIGHT, type Point, type Tower } from '../core/types'
import { drawSprite, frames, type Pictures, type SpriteId } from './atlas'
import { drawFlash, drawResistance, drawSight, sightRadius } from './attack-art'
import { companionPlace, drawCompanion } from './companion'
import { drawFlier } from './flight-art'
import { drawGuardPose, type GuardMotion } from './guard'
import { muzzle, towerPose } from './tower-pose'
import { CHASE_TICKS, SNIPE_TICKS } from './hero-aim'
import { gauge, halo, oval, type Pen, reticle, shadow, star, TAU } from './paint'
import type { Viewport } from './viewport'

export function drawStump(
  c: Pen,
  art: Pictures,
  p: Point,
  u: number,
  highlight: boolean,
  pulse: number,
  night = false,
  choosing = false,
  affinities = false,
) {
  const { x, y } = p
  const width = 126 * u
  if (highlight) halo(c, x, y, width * 0.86, '#fffabc')
  shadow(c, x, y + u * 26, width)
  drawSprite(c, art, night ? 'moonStump' : 'stump', x, y, width, 0.57)
  const r = (24 + pulse * 2.5) * u
  const cy = y - 2 * u
  oval(c, x, cy + 2 * u, r + u * 2, r + u * 2, '#592f1c')
  oval(c, x, cy, r, r, '#fff1a8')
  oval(c, x, cy, r - u * 3, r - u * 3, highlight ? '#38944a' : night ? '#424d93' : '#945628')
  c.lineCap = 'round'
  if (affinities) {
    // 圆钉上沿受光、下沿压暗，保留中间的加号和再次点按时的叉号。
    c.beginPath()
    c.arc(x, cy, r - 5 * u, -2.84, -1.08)
    c.lineWidth = 3 * u
    c.strokeStyle = highlight ? '#b4eb78' : night ? '#93b4ff' : '#f0a762'
    c.stroke()
    c.beginPath()
    c.arc(x, cy, r - 5 * u, 0.39, 2.13)
    c.lineWidth = 4 * u
    c.strokeStyle = highlight ? '#166532' : night ? '#2d2966' : '#692f16'
    c.stroke()
  }
  if (choosing) {
    c.save()
    c.translate(x, cy)
    c.rotate(Math.PI / 4)
    c.translate(-x, -cy)
  }
  c.beginPath()
  c.moveTo(x - r * 0.48, cy)
  c.lineTo(x + r * 0.48, cy)
  c.moveTo(x, cy - r * 0.48)
  c.lineTo(x, cy + r * 0.48)
  if (affinities) {
    c.lineWidth = r * 0.48
    c.strokeStyle = night ? '#232a5d' : highlight ? '#195833' : '#6b3119'
    c.stroke()
  }
  c.lineWidth = r * 0.34
  c.strokeStyle = '#fff8cd'
  c.stroke()
  if (choosing) c.restore()
}

export function drawCrystal(
  c: Pen,
  art: Pictures,
  p: Point,
  u: number,
  crystal: Crystal,
  game: Combat,
  time: number,
) {
  const { x, y } = p
  const selected = game.focus?.type === 'crystal' && game.focus.site === crystal.site
  const bump = Math.max(0, 1 - (game.tick - crystal.hitAt) / 5)
  const width = u * (119 - 12 * (1 - crystal.hp / crystal.maxHp))
  shadow(c, x, y + u * 29, width)
  drawSprite(
    c,
    art,
    game.level.theme === '月露菌林' ? 'moonCrystal' : 'crystal',
    x,
    y + 32 * u,
    width,
    0.98,
    false,
    bump * 0.1,
  )
  const flash = Math.sin(time / 400 + crystal.site * 3.2)
  if (flash > 0.3) star(c, x - 9 * u, y - 50 * u, (flash - 0.3) * 22 * u, '#fffbd2')
  if (selected) reticle(c, x, y - 14 * u, 60 * u, time)
  if (crystal.hp < crystal.maxHp || selected)
    gauge(c, x, y - 94 * u, 91 * u, crystal.hp / crystal.maxHp, '#ffcc46')
}

export function drawTower(
  c: Pen,
  art: Pictures,
  v: Viewport,
  tower: Tower,
  tick: number,
  time: number,
  affinities = false,
) {
  const u = v.scale
  const age = tick - tower.lastShot
  const sway = Math.sin(time / 470 + tower.site) * 0.017
  const pose = towerPose(v, tower, tower.kind, tower.grade, tower.aim, age, sway)
  const { x, y, width: w } = pose
  shadow(c, x, y + u * 27, w)
  if (tower.kind === 'fan') {
    const t = (time / 1500 + tower.site * 0.13) % 1
    c.save()
    c.globalAlpha = Math.sin(t * Math.PI) * 0.8
    c.strokeStyle = '#affece'
    c.lineWidth = u * 5
    for (let i = 0; i < 3; i++) {
      c.beginPath()
      const angle = (i * TAU) / 3 + t * 2
      c.arc(x, y - u * 45, w * (0.47 + 0.28 * t), angle, angle + 1.14)
      c.stroke()
    }
    c.restore()
  } else if (tower.litUntil > tick) {
    halo(c, x, y - 30 * u, w * 0.97, '#fffc92')
    oval(c, x, y, w * 0.59, w * 0.28, '#ffde4e')
  }
  drawSprite(c, art, pose.sprite, pose.px, pose.py, w, pose.anchor, pose.flip, pose.angle)
  if (time && tower.aim && age < 3) {
    const at = muzzle(pose, tower.kind, tower.grade, tower.lastShot)
    const r = u * (tower.kind === 'nut' ? 25 : 17) * (1 - age / 3)
    if (affinities) drawFlash(c, at, v.project(tower.aim), r, tower.kind)
    else {
      const cold = tower.kind === 'bell' || tower.kind === 'volt' || tower.kind === 'prism'
      star(c, at.x, at.y, r, cold ? '#54f5ff' : '#ffbc23')
      star(c, at.x, at.y, r * 0.68, '#fffde4')
    }
  }
  for (let n = 0; n < tower.grade; n++) {
    const px = x + (n - (tower.grade - 1) / 2) * 23 * u
    star(c, px, y + 25 * u, 11.6 * u, '#ffe967', 5)
    c.lineWidth = u * 3
    c.strokeStyle = '#63371f'
    c.stroke()
  }
  if (tower.litUntil > tick) {
    const px = x + 45 * u,
      py = y - 86 * u
    oval(c, px, py, 22 * u, 22 * u, '#864720')
    c.strokeStyle = '#fffca0'
    c.lineWidth = 4 * u
    c.beginPath()
    c.arc(px, py, 20 * u, -Math.PI / 2, -Math.PI / 2 + (TAU * (tower.litUntil - tick)) / LIGHT.ticks)
    c.stroke()
    star(c, px, py, 14 * u, '#ffec54', 5)
  }
}

/** 准星、点击命中与角色绘制共享重心。跳跃、腾空和受击回弹都在此结算。 */
export function enemyAnchor(enemy: Enemy, tick: number, position: Point, scale: number) {
  const step = enemy.kind === 'fox' ? 88 : enemy.kind === 'puff' ? 64 : 73
  const stride = (enemy.distance / step + enemy.id * 0.27) % 1
  const hop =
    enemy.kind === 'moth'
      ? 20 + 8 * Math.sin((tick - enemy.born) / 7.8)
      : Math.sin(stride * Math.PI) *
        (enemy.kind === 'puff' || enemy.kind === 'bud'
          ? 15
          : enemy.kind === 'fox' || enemy.kind === 'seed'
            ? 8
            : 3)
  const recoil = Math.max(0, 1 - (tick - enemy.hitAt) / 5)
  const feet = position.y + (12 - hop - recoil * 6) * scale
  return { x: position.x, y: feet - 0.36 * scale * ENEMIES[enemy.kind].size, feet, recoil, stride }
}

// 金色短弧只表示已点名。进入攻击塔射程后才出现带瞄准刻线的旋转准星。
function waitingSight(c: Pen, x: number, y: number, r: number) {
  c.save()
  c.lineCap = 'round'
  c.beginPath()
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) * (TAU / 4)
    c.moveTo(x + r * Math.cos(a - 0.4), y + r * Math.sin(a - 0.4))
    c.arc(x, y, r, a - 0.4, a + 0.4)
  }
  c.strokeStyle = '#7c3d15'
  c.lineWidth = Math.max(3.2, r * 0.19)
  c.stroke()
  c.strokeStyle = '#ffdc51'
  c.lineWidth *= 0.59
  c.stroke()
  c.restore()
}

export function drawEnemy(
  c: Pen,
  art: Pictures,
  v: Viewport,
  enemy: Enemy,
  game: Combat,
  time: number,
  direction: number,
  position: Point,
  scoped = false,
  air = false,
) {
  const { x, y } = position
  const u = v.scale
  const width = u * ENEMIES[enemy.kind].size
  const anchor = enemyAnchor(enemy, game.tick, position, u)
  const { y: centerY, feet: cy, recoil, stride } = anchor
  const focus = game.focus?.type === 'enemy' && game.focus.id === enemy.id
  const affinities = game.level.affinities === true
  if (!affinities) shadow(c, x, y + 11 * u, width * 0.93)
  if (enemy.slow > 0) {
    oval(c, x, y + 10 * u, width * 0.57, width * 0.16, '#83eeffcf')
    star(c, x - width * 0.38, y, 11 * u, '#ebfcff')
    star(c, x + width * 0.42, y + u * 8, 8 * u, '#b7f5ff')
  }
  if (enemy.enraged) halo(c, x, cy - width * 0.44, width * 0.8, '#ff5a0fbd')
  const kind = enemy.kind
  if (air) drawFlier(c, art, enemy, anchor, width, direction < 0, time, recoil)
  else {
    const frame = Math.floor(stride * 4) as 0 | 1 | 2 | 3
    const pose = `${kind}${frame}` as const
    const sprite = art[frames[pose][0]] ? pose : kind
    drawSprite(
      c,
      art,
      sprite,
      x,
      cy,
      width,
      0.91,
      direction < 0,
      Math.cos(stride * TAU) * 0.033 - recoil * 0.12,
    )
  }
  if (enemy.shield && enemy.shield > 0) {
    const r = width * 0.55
    oval(c, x, cy - width * 0.36, r, r, '#74deff27')
    c.strokeStyle = '#aaeeff'
    c.lineWidth = Math.max(1.5, u * 4)
    c.stroke()
    c.beginPath()
    c.arc(x, cy - width * 0.36, r * 0.88, -2.65, -1.85)
    c.strokeStyle = '#f8ffff'
    c.stroke()
  }
  if ((enemy.burnUntil ?? 0) >= game.tick && enemy.burn) {
    for (let i = 0; i < 3; i++) {
      const t = (time / 660 + i / 3) % 1
      const px = x + (i - 1) * width * 0.29,
        py = cy - width * (0.45 + t * 0.48)
      oval(c, px, py, u * 10 * (1 - t), u * 15 * (1 - t), '#ff7428')
      oval(c, px, py + u, u * 6 * (1 - t), u * 9 * (1 - t), '#fff4a2')
    }
  }
  if (kind === 'mole' && (game.tick - enemy.born) % 120 >= 99) {
    star(c, x, cy - width * 0.84, (12 + 5 * Math.sin(time / 60)) * u, '#ffff75')
  }
  if (affinities) drawResistance(c, enemy, anchor, width, game.tick, !time)
  if (!focus || scoped) return
  const r = affinities ? sightRadius(kind, width) : width * 0.59
  if (!coveredByTower(game, enemy)) waitingSight(c, x, centerY, r)
  else if (affinities) drawSight(c, anchor, r, time, recoil)
  else reticle(c, x, centerY, r, time)
}

// 英雄贴图一直正立。落脚点、胸口和触点共用同一组战场尺寸，不能随竖屏地形一起转动。
const guardian = { width: 180, feet: 47, chest: 42 }

export function hitsHero(game: Combat, v: Viewport, point: Point) {
  const path = game.level.paths[0]
  const goal = v.project(path[path.length - 1])
  const dx = point.x - goal.x
  const dy = point.y - goal.y + guardian.chest * v.scale
  const rx = Math.max(22, (guardian.width / 2) * v.scale)
  const ry = Math.max(22, (guardian.feet + guardian.chest + 15) * v.scale)
  return Math.hypot(dx / rx, dy / ry) <= 1
}

export function drawHero(
  c: Pen,
  art: Pictures,
  v: Viewport,
  game: Combat,
  time: number,
  hurt: number,
  leader?: HeroId,
  follow = false,
  motion?: GuardMotion,
) {
  const path = game.level.paths[0]
  const origin = v.project(path[path.length - 1])
  const { x, y } = origin
  const u = v.scale
  const alarm = game.enemies.some((e) => e.remaining < 350)
  const bounce = Math.sin(time / (alarm ? 140 : 340))
  const w = 183 * u
  shadow(c, x, y + 39 * u, w)
  halo(c, x, y - 34 * u, w * 0.85, alarm ? '#ff9153aa' : '#fff78b99')
  // 竖屏来路从上方接近时，给弹道和小兽血条留出路面。
  const below = game.hero?.guard && v.vertical && y > v.height / 2
  if (leader && !game.hero?.guard?.resting && art['thumbs/guardians']) {
    // 栗栗的站位固定，英雄转身或架枪时不换边。竖屏先画栗栗，给横向伸出的枪管让位。
    const companion =
      game.level.affinities === true && game.hero?.guard
        ? companionPlace(v, origin, game.level.map === 'hive')
        : undefined
    if (companion && v.vertical) drawCompanion(c, art, companion, game.phase, alarm, time, hurt)
    const last = game.hero?.last
    const age = last ? game.tick - last.tick : Infinity
    const scoped = last?.skill === 'awm'
    const cast = age < (scoped ? (game.hero?.guard ? SNIPE_TICKS : 25) : 18)
    const special = leader === 'king' && cast && art[scoped ? 'thumbs/king-awm' : 'thumbs/king']
    const attacking = game.hero?.guard && (cast || motion)
    const flinch = ((hurt > 0 && !attacking) || game.phase === 'lost') && !!art['guardians-hurt']
    const sprite: SpriteId = flinch
      ? `${leader}Alarm`
      : cast && art['guardians-cast']
        ? `${leader}Skill`
        : leader
    const leap = cast && !scoped && time > 0 ? Math.sin(Math.min(1, age / 14) * Math.PI) * 17 : 0
    const tilt = hurt > 0 ? -hurt * 0.13 : bounce * (alarm ? 0.046 : 0.021)
    const look = game.hero?.guard && (cast ? last?.targets[0] : game.hero.guard.last)
    const dx = look ? v.project(look).x - x : 0
    const facing = (Math.abs(dx) > 24 * u ? dx > 0 : x < v.width / 3) ? -1 : 1
    origin.y -= guardian.chest * u
    if (special && !flinch) {
      const extent = (scoped ? 222 : 189) * u
      const height = (extent * special.height) / special.width
      const sinceShot = follow && age >= CHASE_TICKS ? age - CHASE_TICKS : age
      const recoil = time && scoped ? Math.max(0, 1 - sinceShot / 5) * 9 : 0
      c.save()
      c.translate(x, y + (guardian.feet - leap) * u)
      c.scale(facing, 1)
      const offset = -extent * (scoped ? 0.64 : 0.5) + recoil * u
      c.drawImage(special, offset, -height, extent, height)
      c.restore()
      // 两幅立绘的枪口与持枪高度不同。发射点与动作使用相同的翻转、抬腿和后坐位移。
      origin.x += facing * (offset + (scoped ? 0.034 : 0.078) * extent)
      origin.y = y + (guardian.feet - leap) * u - height * (scoped ? 0.47 : 0.46)
    } else if (motion && !cast && !flinch) {
      const feet = { x, y: y + guardian.feet * u }
      const start = drawGuardPose(c, art, v, feet, guardian.width * u, motion, facing, !time)
      origin.x = start.x
      origin.y = start.y
    } else {
      drawSprite(
        c,
        art,
        sprite,
        x + Math.sin(time / 27) * hurt * u * 5,
        y + (guardian.feet - bounce * 4 - leap) * u,
        (cast ? 191 : guardian.width) * u,
        0.98,
        facing < 0,
        tilt,
      )
    }
    if (companion && !v.vertical) drawCompanion(c, art, companion, game.phase, alarm, time, hurt)
    if (alarm || hurt > 0)
      gauge(c, x, y + (below ? 58 : -155) * u, w * 0.68, game.hearts / game.level.hearts, '#ff7860')
    return origin
  }
  // 追踪炫彩时由栗栗抱灯。升级图未到时，布阵图集已有抱灯站姿。
  let pose: SpriteId = 'hero'
  if (art.lili) {
    const blink = time % 3650
    const idle = blink < 3070 ? 0 : blink < 3170 ? 1 : blink < 3310 ? 2 : 3
    const state =
      game.phase === 'won' ? 'cheer' : hurt > 0 ? 'hurt' : alarm || game.phase === 'lost' ? 'alert' : 'idle'
    const step =
      state === 'idle'
        ? idle
        : state === 'hurt'
          ? Math.floor((1 - hurt) * 4)
          : Math.floor(time / (state === 'cheer' ? 165 : 310)) % 4
    pose = `${state}${step as 0 | 1 | 2 | 3}`
  } else if (art.ranks) {
    if (game.phase === 'won') pose = 'happy'
    else if (alarm || hurt || game.phase === 'lost') pose = 'worried'
  }
  drawSprite(
    c,
    art,
    pose,
    x + Math.sin(time / 27) * hurt * u * 5,
    y + u * (45 - bounce * 4),
    w,
    0.97,
    false,
    bounce * (alarm ? 0.07 : 0.024),
  )
  const lightY = pose === 'cheer2' ? 74 : pose === 'cheer1' ? 32 : 12
  halo(c, x - 42 * u, y - (lightY + bounce * 4) * u, w * 0.26, '#ffffac82')
  star(c, x - 51 * u, y - (lightY + 10 + bounce * 4) * u, u * (8 + 5 * bounce), '#fffed1')
  if (alarm || hurt > 0)
    gauge(c, x, y + (below ? 58 : -156) * u, w * 0.68, game.hearts / game.level.hearts, '#ff7860')
}
