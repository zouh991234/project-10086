import { frames, type SpriteId } from '../rendering/atlas'
import { artUrl } from '../platform/images'

/** 和战场共用同一张透明图集。按原始裁片比例放入正方形按钮。 */
export function pic(id: SpriteId, extra = '', thumbnail = false) {
  const [sheet, x, y, w, h] = frames[id]
  const edge = Math.max(w, h)
  const size = 1254
  const source = artUrl(thumbnail ? `thumbs/${sheet}` : sheet)
  const style = `width:${(100 * w) / edge}%;height:${(100 * h) / edge}%;background-image:url("${source}");background-size:${(100 * size) / w}% ${(100 * size) / h}%;background-position:${(100 * x) / (size - w)}% ${(100 * y) / (size - h)}%`
  return `<span class="pic ${extra}" aria-hidden="true"><i style='${style}'></i></span>`
}

const symbols = {
  play: '<path d="M8 4.5 Q8 2.5 10 3.8L21 10.7Q23 12 21 13.3L10 20.2Q8 21.6 8 19.5Z" fill="currentColor"/>',
  pause:
    '<rect x="4" y="3" width="6" height="18" rx="2" fill="currentColor"/><rect x="14" y="3" width="6" height="18" rx="2" fill="currentColor"/>',
  speed: '<path d="M2 5L11 12 2 19ZM12 5 21 12 12 19Z" fill="currentColor"/>',
  close: '<path d="m6 6 12 12M18 6 6 18" stroke-width="4"/>',
  replay: '<path d="M4.5 10a8 8 0 1 1 1 7M3 4v7h6"/>',
  arrow: '<path d="M5 12h14M13 5l7 7-7 7"/>',
  up: '<path d="M5 15l7-7 7 7M5 9l7-7 7 7M9 14v7h6v-7" fill="currentColor" stroke-width="1.5"/>',
  check: '<path d="m4 12 5 5 11-11"/>',
  home: '<path d="M2 11 12 2 22 11M5 10v11h5v-7h4v7h5V10"/>',
  sound:
    '<path d="M3 9h4l5-5v16l-5-5H3z" fill="currentColor"/><path d="M16 9q2 3 0 6M19 5q6 7 0 14" stroke-width="2.5"/>',
  mute: '<path d="M3 9h4l5-5v16l-5-5H3z" fill="currentColor"/><path d="m16 9 6 6m-6 0 6-6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2" fill="currentColor"/><path d="M8 9V7q0-5 4-5t4 5v2"/>',
  minus: '<path d="M5 12H19" stroke-width="4"/>',
  crosshair: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5M2 12h5M12 17v5m-5-10h5" />',
  back: '<path d="M5 12h14M11 5l-7 7 7 7"/>',
}
export type Icon = keyof typeof symbols
export function icon(id: Icon) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbols[id]}</svg>`
}

export function stars(n: number) {
  return `<span class="stars" aria-label="${n} 星">${[1, 2, 3].map((i) => pic('star', i <= n ? 'earned' : 'empty')).join('')}</span>`
}
