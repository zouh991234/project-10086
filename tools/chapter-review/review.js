const byId = (id) => document.getElementById(id)
const { chapter, levels, world, proposals, groups } = JSON.parse(byId('source').textContent)
const serial = (n) => String(n).padStart(2, '0')

function element(tag, text = '') {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

function button(text, action) {
  const node = element('button', text)
  node.type = 'button'
  node.addEventListener('click', action)
  return node
}

function mark(group, index) {
  Array.from(byId(group).children).forEach((item, i) => {
    item.setAttribute('aria-pressed', String(i === index))
  })
}

function show(id, focus = false) {
  const panels = Array.from(document.querySelectorAll('main > section'))
  for (const panel of panels) panel.hidden = panel.id !== id
  mark('sections', panels.indexOf(byId(id)))
  if (focus) byId(id).querySelector('h1').focus({ preventScroll: true })
  window.scrollTo(0, 0)
}

for (const item of byId('sections').children) {
  item.addEventListener('click', () => show(item.getAttribute('aria-controls')))
}

// 可用左右键逐关、逐波比较。切换时焦点仍留在同一排控件上。
for (const id of ['stops', 'wave-buttons', 'plans']) {
  byId(id).addEventListener('keydown', (event) => {
    const buttons = Array.from(event.currentTarget.children)
    const index = buttons.indexOf(event.target)
    const target = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: buttons.length - 1 }[
      event.key
    ]
    if (!buttons[target] || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    buttons[target].focus()
    buttons[target].click()
  })
}

const overlay = byId('paths')
overlay.setAttribute('viewBox', `0 0 ${world.width} ${world.height}`)
function draw(tag, props) {
  const node = document.createElementNS(overlay.namespaceURI, tag)
  for (const [attr, value] of Object.entries(props)) node.setAttribute(attr, value)
  overlay.append(node)
  return node
}

function plot(level, active) {
  overlay.replaceChildren()
  const labels = []
  for (const path of active) {
    const points = level.paths[path]
    draw('polyline', { points, class: 'outline' })
    const route = draw('polyline', { points, class: 'trail' })
    // 路段前部标号，避开双桥和古树共用的末段。
    const { x, y } = route.getPointAtLength(route.getTotalLength() * 0.28)
    labels.push({ x, y, path })
  }
  if (level.paths.length > 1) {
    for (const { x, y, path } of labels) {
      draw('circle', { cx: x, cy: y, r: 41, class: 'route' })
      draw('text', { x, y: y + 21, 'text-anchor': 'middle' }).textContent = path + 1
    }
  }
  for (const { x, y } of level.entrances) draw('circle', { cx: x, cy: y, r: 28, class: 'entry' })
  for (const { x, y } of level.crystals) {
    draw('path', { d: `M${x} ${y - 36}l28 36-28 36-28-36Z`, class: 'crystal' })
  }
  draw('path', {
    d: 'M0-49 14-15 49-14 22 9 30 43 0 25-30 43-22 9-49-14-14-15Z',
    transform: `translate(${level.finish.x} ${level.finish.y})`,
    class: 'star',
  })
}

byId('overlay').addEventListener('change', (event) => {
  overlay.classList.toggle('off', !event.target.checked)
})

function chooseWave(level, index) {
  mark('wave-buttons', index)
  const { groups, title } = level.waves[index]
  const routes = new Set(groups.map((group) => group.path).sort((a, b) => a - b))
  const total = groups.reduce((sum, group) => sum + group.count, 0)
  byId('wave-title').textContent = `第 ${index + 1} 波　${title}（${total} 只）`
  byId('wave-groups').replaceChildren()
  for (const path of routes) {
    const line = element('span')
    if (level.paths.length > 1) line.append(element('b', `${path + 1} 路`))
    const teams = groups.filter((g) => g.path === path).map((g) => `${g.name} × ${g.count}`)
    line.append(teams.join('、'))
    byId('wave-groups').append(line)
  }
  plot(level, routes)
}

function chooseLevel(index) {
  const level = levels[index]
  mark('stops', index)
  const rank = { normal: '', elite: ' · 途中精英', boss: ' · 章末首领' }[level.rank]
  byId('scene').src = level.image
  byId('scene').alt =
    `${level.name}，${level.entrances.length} 个入口，${level.paths.length} 条路线汇入同一座星灯`
  byId('place').textContent = `${serial(index + 1)}　${level.name}`
  byId('biome').textContent = level.theme + rank
  const stats = [
    `${level.entrances.length} 入口`,
    `${level.paths.length} 条路`,
    `${level.crystals.length} 颗蜜晶`,
    `${level.freeSites} 处空台`,
    `起始 ${level.gold} 金`,
  ]
  byId('stats').replaceChildren(...stats.map((stat) => element('span', stat)))
  byId('headline').textContent = level.headline
  byId('detail').textContent = level.detail
  byId('towers').replaceChildren()
  for (const { name, debut } of level.towers) {
    const tower = element('span', name)
    if (debut) tower.append(element('small', '首次'))
    byId('towers').append(tower)
  }
  const debut = level.newcomers.map(({ name, wave }) => `${name}（第 ${wave} 波）`)
  byId('debut').textContent = debut.join('、') || '本关沿用前面登场的小兽'
  byId('wave-count').textContent = `共 ${level.waves.length} 波`
  byId('wave-buttons').replaceChildren(
    ...level.waves.map((wave, i) => {
      const node = button(i + 1, () => chooseWave(level, i))
      node.setAttribute('aria-label', `第 ${i + 1} 波，${wave.title}`)
      return node
    }),
  )
  chooseWave(level, level.keyWave - 1)
  const plan = index < 4 ? 0 : index < 8 ? 1 : 2
  byId('compare').textContent = `看${proposals[plan].chapter}提案《${proposals[plan].name}》`
  byId('compare').onclick = () => {
    choosePlan(plan)
    show('future', true)
  }
}

byId('chapter').textContent = `第一章　${chapter}`
const waves = levels.reduce((total, level) => total + level.waves.length, 0)
byId('summary').textContent =
  `${levels.length} 关，${waves} 波　从${levels[0].theme}到${levels.at(-1).theme}`
levels.forEach((level, i) => {
  const node = button('', () => chooseLevel(i))
  const image = element('img')
  image.src = level.image
  image.alt = ''
  node.append(image, element('b', serial(i + 1)), element('span', level.name))
  if (level.id === 'marsh' || level.id === 'sanctum') {
    node.append(element('small', level.id === 'marsh' ? '余光' : '召援'))
  }
  byId('stops').append(node)
})
chooseLevel(levels.findIndex((level) => level.id === 'marsh'))

function choosePlan(index) {
  const plan = proposals[index]
  const stage = levels.findIndex((level) => plan.reference === level.id)
  const level = levels[stage]
  mark('plans', index)
  byId('reference-title').textContent = `首章实装　${serial(stage + 1)} ${level.name}`
  byId('reference-art').src = level.image
  byId('baseline').textContent = plan.baseline
  byId('back').onclick = () => {
    show('journey', true)
    chooseLevel(stage)
  }
  byId('proposed').textContent = `${plan.chapter}提案《${plan.name}》`
  byId('choice-title').textContent = plan.action
  byId('choice').textContent = plan.choice
  byId('trial').textContent = plan.trial
  byId('suggest').textContent = `查看 ${plan.picks.length} 道相关问题`
  byId('suggest').onclick = () => {
    reset(plan.name)
    show('review', true)
  }
}

proposals.forEach(({ chapter, name }, i) => {
  const node = button('', () => choosePlan(i))
  node.append(element('small', chapter), element('strong', name))
  byId('plans').append(node)
})
choosePlan(0)

const questions = groups.flatMap((group) => group.questions.map((question) => ({ ...question, group })))
const selected = new Set()
const keyword = byId('keyword')
const filter = byId('group')
const only = byId('only')
const results = byId('results')
const pageSize = 25
byId('inventory').textContent = `${groups.length} 组，${questions.length} 道备选问题`

function optionGroup(name) {
  const group = element('optgroup')
  group.label = name
  filter.append(group)
  return group
}

const recommended = optionGroup('提案选题')
for (const plan of proposals) recommended.append(new Option(`${plan.name} · 推荐题`, plan.name))
for (const area of new Set(groups.map((g) => g.area))) {
  const section = optionGroup(area)
  section.append(new Option(`${area} · 全部`, area))
  for (const group of groups.filter((g) => g.area === area)) {
    section.append(new Option(`${group.id}　${group.title}`, group.id))
  }
}

function pageControls(id, page, pages) {
  const bar = byId(id)
  bar.replaceChildren()
  if (pages <= 1) return
  function direction(label, step) {
    const control = button(label, () => {
      renderPage(page + step)
      const buttons = byId('pages').querySelectorAll('button')
      const next = buttons[step > 0 ? 1 : 0]
      const focus = next.disabled ? byId('pages').querySelector('button:enabled') : next
      focus.focus({ preventScroll: true })
      byId('review-title').scrollIntoView()
    })
    control.disabled = page + step < 0 || page + step >= pages
    return control
  }
  bar.append(direction('上一页', -1), element('span', `${page + 1} / ${pages}`), direction('下一页', 1))
}

function renderPage(page = 0) {
  const target = filter.value
  const picks = proposals.find((plan) => plan.name === target)?.picks
  const terms = keyword.value.trim().toLowerCase().split(/\s+/)
  const matches = questions.filter(({ key, text, group }) => {
    if (only.checked && !selected.has(key)) return false
    if (target && target !== group.area && target !== group.id && !picks?.includes(key)) return false
    const content = `${key} ${group.title} ${text}`.toLowerCase()
    return terms.every((term) => content.includes(term))
  })
  const pages = Math.ceil(matches.length / pageSize)
  const current = Math.max(0, Math.min(page, pages - 1))
  byId('matches').textContent = `共 ${matches.length} 题`
  pageControls('pages', current, pages)
  pageControls('bottom-pages', current, pages)
  results.replaceChildren()
  if (!matches.length) {
    results.append(
      element(
        'p',
        only.checked && !selected.size
          ? '尚未选题，取消「仅看已选」后可勾选。'
          : '没有匹配的问题，试试更短的关键词或重置筛选。',
      ),
    )
    return
  }
  let section
  let previous
  for (const { group, key, text } of matches.slice(current * pageSize, (current + 1) * pageSize)) {
    if (previous !== group.id) {
      section = element('article')
      const note = element('details')
      note.append(element('summary', '首章观察'), element('p', group.observation))
      section.append(element('h3', `${group.id}　${group.title}`), note)
      results.append(section)
      previous = group.id
    }
    const row = element('label')
    const check = element('input')
    check.type = 'checkbox'
    check.checked = selected.has(key)
    check.addEventListener('change', () => {
      if (check.checked) selected.add(key)
      else selected.delete(key)
      byId('amount').textContent = selected.size
      byId('download').disabled = !selected.size
      if (only.checked) {
        const index = Array.from(results.querySelectorAll('input')).indexOf(check)
        renderPage(current)
        const remaining = results.querySelectorAll('input')
        const next = remaining[Math.min(index, remaining.length - 1)] || only
        next.focus()
      }
    })
    row.append(check, element('b', key), element('span', text))
    section.append(row)
  }
}

function reset(target = '') {
  keyword.value = ''
  filter.value = target
  only.checked = false
  renderPage()
}

keyword.addEventListener('input', () => renderPage())
filter.addEventListener('change', () => renderPage())
only.addEventListener('change', () => renderPage())
byId('reset').addEventListener('click', () => reset())
byId('download').addEventListener('click', () => {
  const lines = ['# 保卫郭郭 · 章节评审选题', '', '本轮备选讨论题，未标记完成或立项。']
  for (const group of groups) {
    const picked = group.questions.filter((q) => selected.has(q.key))
    if (!picked.length) continue
    lines.push('', `## ${group.id} ${group.title}`, '')
    for (const q of picked) lines.push(`- ${q.key}　${q.text}`)
  }
  const link = element('a')
  link.download = '保卫郭郭-章节评审选题.md'
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }))
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
})
renderPage()
