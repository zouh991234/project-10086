import { ENEMIES } from '../core/content'
import { ENEMY_IDS as enemies, type Level } from '../core/types'
import { frames, type SpriteId } from '../rendering/atlas'

export function byId<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]) {
  const node = document.createElement(tag)
  node.className = className
  node.append(...children)
  return node
}

export function row(...children: (Node | string)[]) {
  return element('div', 'row', ...children)
}

export function button(text: string, click: () => void, disabled = false, style = '') {
  const node = element('button', style, text)
  node.onclick = click
  node.disabled = disabled
  return node
}

export function dropdown(label: string, entries: string[], index: number, pick: (index: number) => void) {
  const node = element('select')
  node.setAttribute('aria-label', label)
  entries.forEach((text, i) => { node.add(new Option(text, String(i))) })
  node.selectedIndex = index
  node.onchange = () => pick(node.selectedIndex)
  return node
}

export function sprite(id: SpriteId) {
  const [sheet, x, y, w, h] = frames[id]
  const image = element('span')
  const edge = Math.max(w, h)
  image.style.width = `${100 * w / edge}%`
  image.style.height = `${100 * h / edge}%`
  image.style.backgroundImage = `url("./art/${sheet}.webp")`
  image.style.backgroundSize = `${125400 / w}% ${125400 / h}%`
  image.style.backgroundPosition = `${100 * x / (1254 - w)}% ${100 * y / (1254 - h)}%`
  const box = element('span', 'sprite', image)
  box.setAttribute('aria-hidden', 'true')
  return box
}

export function waveChart(level: Level, current: number, choose: ((index: number) => void) | null) {
  const data = level.waves.map((wave) => {
    const counts = enemies.map((kind) => wave.groups.reduce((sum, group) => {
      if (group.kind !== kind || !Number.isSafeInteger(group.count) || group.count < 1) return sum
      return sum + group.count
    }, 0))
    return { counts, total: counts.reduce((sum, n) => sum + n, 0) }
  })
  const peak = Math.max(1, ...data.map((row) => row.total))
  const total = data.reduce((sum, wave) => sum + wave.total, 0)
  byId('totals').textContent = `${data.length} 波 · ${total} 只`
  const used = enemies.filter((_, i) => data.some(({ counts }) => counts[i] > 0))
  byId('legend').replaceChildren(...used.map((kind) =>
    element('span', '', element('i', kind), sprite(kind), ENEMIES[kind].name)
  ))
  const chart = byId('chart')
  const left = chart.scrollLeft
  chart.replaceChildren(...data.map(({ counts, total }, i) => {
    const bar = element('span', 'stack')
    const lines = [`第 ${i + 1} 波　${level.waves[i].title}`]
    counts.forEach((count, j) => {
      if (!count) return
      const part = element('i', enemies[j])
      part.style.height = `${100 * count / peak}%`
      bar.append(part)
      lines.push(`${ENEMIES[enemies[j]].name} × ${count}`)
    })
    const column = element('button', 'column', element('b', '', String(total)), bar, String(i + 1))
    column.title = lines.join('\n')
    column.setAttribute('aria-label', lines.join('，'))
    column.setAttribute('aria-pressed', String(i === current))
    if (choose) column.onclick = () => choose(i)
    else column.disabled = true
    return column
  }))
  chart.scrollLeft = left
  const active = chart.children[current]
  const frame = chart.getBoundingClientRect()
  const bounds = active.getBoundingClientRect()
  if (bounds.right > frame.right) chart.scrollLeft += bounds.right - frame.right
  else if (bounds.left < frame.left) chart.scrollLeft -= frame.left - bounds.left
}
