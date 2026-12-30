import type { HeroId } from '../core/hero'
import { HERO_NAMES, type Story } from '../camp/heroes'
import { icon } from './icons'
import { closePanel } from './squad'

export function storySheet(hero: HeroId, story: Story, index: number) {
  const entry = story.pages[index]
  const last = index === story.pages.length - 1
  const link = (to: number) => `data-act="story-page" data-hero="${hero}" data-page="${to}"`
  return `<section class="hero-story" data-hero="${hero}" data-page="${index}">
    <h2 class="sr-title" id="panel-title">${HERO_NAMES[hero]}传记 · ${story.name}</h2>
    <div class="story-plate">
      <img src="./art/${entry.art}.webp" alt="${entry.alt}" draggable="false" />
      <span>${HERO_NAMES[hero]} · ${story.name}</span>
    </div>
    <div class="story-page">
      <div class="story-prose" tabindex="0" role="region" aria-labelledby="story-chapter" aria-live="polite">
        <h3 id="story-chapter">${entry.title}</h3>
        ${entry.lines.map((line) => `<p>${line}</p>`).join('')}
      </div>
      <nav aria-label="传记翻页">
        <button class="story-prev" ${index ? `${link(index - 1)} aria-label="上页，${story.pages[index - 1].title}"` : 'data-act="close"'}>${icon('arrow')}${index ? '上页' : '返回'}</button>
        <span>${index + 1} / ${story.pages.length}</span>
        <button class="squad-primary" ${last ? 'data-act="close"' : `${link(index + 1)} aria-label="下页，${story.pages[index + 1].title}"`}>${last ? '读完' : `下页 ${icon('arrow')}`}</button>
      </nav>
    </div>
    ${closePanel}
  </section>`
}
