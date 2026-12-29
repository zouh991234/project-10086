import { ENEMIES, LEVELS, TOWERS } from '../core/content'
import { Path } from '../core/path'
import {
  ENEMY_IDS as enemies, type Grade, type Group, HZ, type Level, type Site, TOWER_IDS as towers, WORLD,
} from '../core/types'
import { button, byId, dropdown, element, row, sprite } from './controls'
import {
  canRemove, type Draft, type Edit, maps, movePoint, referencingWave, removePath, removePoint, selected,
} from './draft'

const ticks = (n: number) => Number.isFinite(n) ? `${Number((n / HZ).toFixed(2))} 秒` : '—'
const siteName = (site: Site, i: number) => `${site.crystal ? '蜜晶' : '塔位'} ${i + 1}`
const mapLabels = maps.map((map) => `${LEVELS.find((level) => level.map === map)?.name} · ${map}`)

function field(label: string, input: HTMLElement, key: string) {
  input.dataset.key = key
  return element('label', 'field', label, input)
}

function section(title: string, ...children: Node[]) {
  return element('section', 'section', element('h3', '', title), ...children)
}

export class Inspector {
  private root = byId('properties')
  private updates: (() => void)[] = []

  constructor(
    private draft: Draft,
    private refresh: () => void,
    private update: () => void,
    private tryWave: () => void,
  ) {}

  private text(label: string, key: string, value: string, edit: (level: Level, text: string) => void) {
    const input = element('input')
    input.value = value
    this.bind(input, (level) => edit(level, input.value))
    return field(label, input, key)
  }

  private number(label: string, key: string, value: number, edit: (level: Level, n: number) => void, min = 1, max?: number) {
    const input = element('input')
    input.type = 'number'
    input.min = String(min)
    if (max !== undefined) input.max = String(max)
    input.step = key === 'hpScale' || max ? 'any' : '1'
    input.value = Number.isFinite(value) ? String(value) : ''
    this.bind(input, (level) => edit(level, input.valueAsNumber))
    return field(label, input, key)
  }

  private bind(input: HTMLInputElement, edit: Edit) {
    let group = Symbol()
    input.onfocus = () => { group = Symbol() }
    input.oninput = () => {
      this.draft.change(edit, group)
      this.update()
    }
  }

  private note(read: (level: Level) => string) {
    const note = element('p', 'note')
    this.updates.push(() => { note.textContent = read(this.draft.level) })
    return note
  }

  private change(edit: Edit) {
    this.draft.change(edit)
    this.refresh()
  }

  updateFields() {
    for (const refresh of this.updates) refresh()
    for (const input of this.root.querySelectorAll<HTMLElement>('[data-key]')) {
      const key = `level.${input.dataset.key}`
      const invalid = this.draft.errors.some((error) => error.startsWith(`${key} `) || error.startsWith(`${key}[`))
      input.setAttribute('aria-invalid', String(invalid))
    }
  }

  show() {
    const { level, cursor } = this.draft
    this.root.replaceChildren()
    this.updates = []
    if (cursor.tab === 'rules') this.rules(level)
    else if (cursor.tab === 'waves') this.waves(level)
    else this.map(level)
  }

  private map(level: Level) {
    const cursor = this.draft.cursor
    const { path, node, site } = cursor
    const route = level.paths[path]
    const crystals = level.sites.filter((s) => s.crystal).length
    const paths = dropdown('选择路线', level.paths.map((_, i) => `路线 ${i + 1}`), path, (i) => {
      Object.assign(cursor, { path: i, node: 0, site: null })
      this.refresh()
    })
    const goal = level.paths.length > 1 ? '共用终点' : '终点'
    const points = dropdown('选择节点', route.map((_, i) =>
      i === 0 ? '入口' : i === route.length - 1 ? goal : `节点 ${i + 1}`
    ), site === null ? node : -1, (i) => {
      Object.assign(cursor, { node: i, site: null })
      this.refresh()
    })
    const sites = dropdown('选择塔位或蜜晶', level.sites.map(siteName), site ?? -1, (i) => {
      cursor.site = i
      this.refresh()
    })
    if (site === null) {
      sites.add(new Option('选择塔位或蜜晶', '', true, true))
      sites.options[sites.length - 1].disabled = true
    } else {
      points.add(new Option('选择节点', '', true, true))
      points.options[points.length - 1].disabled = true
    }
    this.root.append(
      section('地图对象', row(paths, points), sites,
        this.note((data) => {
          const length = new Path(data.paths[path]).length
          return `${route.length} 个节点 · ${Number.isFinite(length) ? Math.round(length) : '—'} px　${level.sites.length - crystals} 空位 · ${crystals} 蜜晶`
        }),
      ),
    )
    const p = selected(level, cursor)
    const key = site === null ? `paths[${path}][${node}]` : `sites[${site}]`
    const label = site === null ? `路线 ${path + 1} · ${points.value === '0' ? '入口' : points.selectedOptions[0].text}` : siteName(level.sites[site], site)
    const position = section(label,
      row(
        this.number('X 坐标', `${key}.x`, p.x, (data, x) => movePoint(data, cursor, { x }), 0, WORLD.width),
        this.number('Y 坐标', `${key}.y`, p.y, (data, y) => movePoint(data, cursor, { y }), 0, WORLD.height),
      ),
    )
    this.root.append(position)
    const remove = button(site === null ? '删除节点' : '删除位置', () => this.change(removePoint), !canRemove(level, cursor), 'danger')
    if (site !== null) {
      this.site(level, site, position)
      position.append(remove)
      return
    }
    const step = (offset: number) => {
      cursor.node += offset
      this.refresh()
    }
    const ref = referencingWave(level, path)
    position.append(
      row(button('上一个', () => step(-1), node === 0), button('下一个', () => step(1), node === route.length - 1)),
      row(remove, button('删除路线', () => this.change(removePath), ref >= 0 || level.paths.length === 1, 'danger')),
    )
    if (ref >= 0 && level.paths.length > 1) {
      position.append(button(`第 ${ref + 1} 波使用此入口，前往改派`, () => {
        Object.assign(cursor, { tab: 'waves', wave: ref })
        this.refresh()
      }, false, 'link'))
    }
  }

  private site(level: Level, index: number, position: HTMLElement) {
    const crystal = level.sites[index].crystal
    if (crystal) {
      const key = `sites[${index}].crystal`
      position.append(row(
        this.number('耐久', `${key}.hp`, crystal.hp, (data, n) => {
          const item = data.sites[index].crystal
          if (item) item.hp = n
        }),
        this.number('清障金币', `${key}.gold`, crystal.gold, (data, n) => {
          const item = data.sites[index].crystal
          if (item) item.gold = n
        }, 0),
      ))
    }
    position.append(button(crystal ? '改为空塔位' : '放置蜜晶', () => this.change((data) => {
      if (crystal) delete data.sites[index].crystal
      else data.sites[index].crystal = { hp: 144, gold: 45 }
    })))
    if (crystal || !level.available.length) return
    const cursor = this.draft.cursor
    const tower = dropdown('预览塔种', level.available.map((id) => TOWERS[id].name), cursor.tower, (i) => {
      cursor.tower = i
      this.update()
    })
    const grade = dropdown('预览等级', ['一级', '二级', '三级'], cursor.grade - 1, (i) => {
      cursor.grade = (i + 1) as Grade
      this.update()
    })
    this.root.append(section('防御塔预览', row(tower, grade), this.note((data) => {
      const spec = TOWERS[data.available[cursor.tower]]
      const ranks = spec.ranks.slice(0, cursor.grade)
      const cost = ranks.reduce((total, rank) => total + rank.cost, 0)
      const rank = ranks[cursor.grade - 1]
      const gap = cost - data.gold
      const role = rank.boost ? `邻塔加速 ${Math.round(rank.boost * 100)}%` : spec.role
      return `${role} · 范围 ${rank.range} px · 总价 ${cost} 金${gap > 0 ? ` · 开局差 ${gap} 金` : ''}`
    })))
  }

  private rules(level: Level) {
    const choices = element('div', 'choices')
    choices.dataset.key = 'available'
    for (const kind of towers) {
      const input = element('input')
      input.type = 'checkbox'
      input.checked = level.available.includes(kind)
      input.disabled = input.checked ? level.available.length === 1 : level.available.length >= 3
      input.onchange = () => this.change((data, next) => {
        if (input.checked) data.available.push(kind)
        else data.available = data.available.filter((id) => id !== kind)
        next.tower = 0
        next.grade = 1
      })
      const spec = TOWERS[kind]
      choices.append(element('label', '', input, sprite(kind), spec.name, element('span', '', `${spec.ranks[0].cost} 金`)))
    }
    this.root.append(
      section('起始资源',
        row(this.number('金币', 'gold', level.gold, (data, n) => { data.gold = n }, 0),
          this.number('灯火', 'hearts', level.hearts, (data, n) => { data.hearts = n })),
        row(this.number('敌人生命倍率', 'hpScale', level.hpScale, (data, n) => { data.hpScale = n }, 0),
          this.number('波间休息（步）', 'breakTicks', level.breakTicks, (data, n) => { data.breakTicks = n }, 0)),
        this.note((data) => `每秒 ${HZ} 步，波间休息 ${ticks(data.breakTicks)}`)),
      section(`允许建造 · 已选 ${level.available.length} / 3`, choices,
        element('p', 'note', '选 1 至 3 种，至少一种能攻击。勾选顺序决定建造栏顺序。')),
      section('关卡信息',
        row(this.text('关卡名称', 'name', level.name, (data, text) => { data.name = text }),
          this.text('标识符', 'id', level.id, (data, text) => { data.id = text })),
        row(this.text('主题', 'theme', level.theme, (data, text) => { data.theme = text }),
          this.number('难度', 'difficulty', level.difficulty, (data, n) => { data.difficulty = n })),
        this.text('关卡目标', 'objective', level.objective, (data, text) => { data.objective = text }),
        field('底图', dropdown('底图', mapLabels, maps.indexOf(level.map), (i) => this.change((data) => { data.map = maps[i] })), 'map'),
        element('p', 'note', '只替换插画。要一并载入路线、塔位和编队，请用「打开关卡」。')),
    )
  }

  private waves(level: Level) {
    const cursor = this.draft.cursor
    const index = cursor.wave
    const wave = level.waves[index]
    const max = level.waves.length >= 50
    const key = `waves[${index}]`
    const shift = (offset: number) => this.change((data, next) => {
      const [moved] = data.waves.splice(index, 1)
      next.wave += offset
      data.waves.splice(next.wave, 0, moved)
    })
    const add = (clone: boolean) => this.change((data, next) => {
      const appended = clone ? structuredClone(data.waves[index]) : {
        title: '新一波', groups: [{ kind: 'puff' as const, path: 0, at: 0, count: 5, gap: HZ }],
      }
      next.wave++
      data.waves.splice(next.wave, 0, appended)
    })
    const trial = button('试跑本波', this.tryWave, false, 'green')
    this.updates.push(() => { trial.disabled = !!this.draft.errors.length })
    this.root.append(section(`第 ${index + 1} 波 / 共 ${level.waves.length} 波`,
      this.text('名称', `${key}.title`, wave.title, (data, text) => { data.waves[index].title = text }),
      row(button('前移', () => shift(-1), index === 0), button('后移', () => shift(1), index === level.waves.length - 1),
        button('删除波', () => this.change((data, next) => {
          data.waves.splice(index, 1)
          next.wave = Math.min(index, data.waves.length - 1)
        }), level.waves.length === 1, 'danger')),
      row(button('新增波', () => add(false), max), button('复制波', () => add(true), max), trial),
      this.note((data) => {
        const groups = data.waves[index].groups
        const count = groups.reduce((sum, g) => sum + g.count, 0)
        const gold = groups.reduce((sum, g) => sum + ENEMIES[g.kind].gold * g.count, 0)
        return Number.isFinite(count) ? `编队 ${count} 只 · 基础赏金 ${gold} 金 · 每秒 ${HZ} 步` : '请填写敌人数量'
      }),
    ))
    wave.groups.forEach((group, i) => { this.group(level, group, index, i) })
    this.root.append(button('＋ 添加编队', () => this.change((data) => {
      const groups = data.waves[index].groups
      const last = groups[groups.length - 1]
      groups.push({ ...last, at: last.at + last.gap * last.count })
    }), false, 'add'))
  }

  private group(level: Level, group: Group, wave: number, i: number) {
    const key = `waves[${wave}].groups[${i}]`
    const target = (data: Level) => data.waves[wave].groups[i]
    const enemy = dropdown(`编队 ${i + 1} 敌人`, enemies.map((kind) => ENEMIES[kind].name), enemies.indexOf(group.kind),
      (index) => this.change((data) => { target(data).kind = enemies[index] }))
    const path = dropdown(`编队 ${i + 1} 入口`, level.paths.map((_, path) => `入口 ${path + 1}`), group.path,
      (index) => this.change((data) => { target(data).path = index }))
    const remove = button('删除', () => this.change((data) => {
      data.waves[wave].groups.splice(i, 1)
    }), level.waves[wave].groups.length === 1, 'danger')
    remove.setAttribute('aria-label', `删除编队 ${i + 1}`)
    const groupBox = section(`编队 ${i + 1}`, row(sprite(group.kind), enemy, path, remove),
      row(this.number('数量', `${key}.count`, group.count, (data, n) => { target(data).count = n }),
        this.number('出发（步）', `${key}.at`, group.at, (data, n) => { target(data).at = n }, 0),
        this.number('间隔（步）', `${key}.gap`, group.gap, (data, n) => { target(data).gap = n })),
      this.note((data) => {
        const g = target(data)
        return `${ENEMIES[g.kind].trait} · 出场 ${ticks(g.at)} 至 ${ticks(g.at + (g.count - 1) * g.gap)}`
      }),
    )
    groupBox.dataset.key = key
    this.root.append(groupBox)
  }
}
