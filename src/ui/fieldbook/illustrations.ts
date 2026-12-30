import { LEVELS } from '../../core/content'
import { artUrl } from '../../platform/images'
import type { SpriteId } from '../../rendering/atlas'
import { pic } from '../icons'

// 桌边的枝叶只露在书脊外。正反两笔叶片共用一条弯曲的叶脉。
export const binding = `<svg class="fb-woodland" aria-hidden="true" viewBox="0 0 1360 780" preserveAspectRatio="xMidYMid slice">
  <defs>
    <g id="fb-bough">
      <path d="M-10 19Q89 -12 158 35T306 51Q227 84 151 49T-10 42Z"/>
      <path d="M19 19Q38 154 111 170Q131 82 19 19M87 21Q89 104 171 112Q160 52 87 21M148 40Q177 93 236 89Q222 49 148 40M195 41Q223 16 270 28Q240 61 195 41M66 21Q123 -23 212 9Q175 39 66 21"/>
      <path d="M19 20Q63 77 102 152M89 26L154 98M147 42L218 80" stroke="#ecdd91" opacity=".16" fill="none" stroke-width="3"/>
    </g>
  </defs>
  <g fill="#92b466" opacity=".18"><use href="#fb-bough"/><use href="#fb-bough" transform="translate(1360 33) scale(-1 1)"/></g>
  <g fill="#081e1d" opacity=".36"><use href="#fb-bough" transform="translate(0 780) scale(1.5 -1.9)"/><use href="#fb-bough" transform="translate(1360 764) scale(-1.3 -1.4)"/></g>
</svg>`

// 插画沿树丛剪出不规则外缘，角色保留原图比例。飞行目标悬在树梢，地面目标贴着草坡。
const clearing =
  'M22 177Q10 164 29 141L14 138Q16 123 53 110L40 107Q65 75 100 79Q84 74 80 65Q123 33 183 45Q215 17 271 33L264 41Q312 31 349 69L338 72Q384 92 383 132L375 129Q399 168 359 188L372 189Q333 218 275 205Q240 225 198 214L206 208Q136 227 86 201L86 208Q41 203 22 177Z'
const undergrowth = `<path d="M53 189Q0 187 5 144Q41 145 51 181Q27 126 57 108Q79 130 62 175Q82 145 104 150Q88 183 61 187ZM334 190Q300 188 293 166Q317 162 333 184Q315 152 338 126Q350 148 340 177Q356 138 388 148Q386 180 334 190Z" fill="#286547"/>
 <path d="M61 195Q20 205 9 175Q37 165 61 195Q48 159 73 141Q86 167 61 195M344 196Q341 165 372 160Q372 186 344 196Q367 172 398 181Q365 206 344 196Z" fill="#699541"/>
 <g fill="none" stroke="#b6cd67" stroke-linecap="round" stroke-width="2.5"><path d="M56 192L30 182M56 187Q52 152 56 127M347 191L378 160M340 184L338 145"/></g>
 <g fill="#ffce52" stroke="#93531d" stroke-width="2"><circle cx="42" cy="198" r="6"/><circle cx="54" cy="203" r="5"/><circle cx="352" cy="201" r="6"/></g>`

export function portrait(id: SpriteId | 'king-awm', stage = LEVELS[0], side?: SpriteId, flying = false) {
  const subject =
    id === 'king-awm'
      ? `<img class="fb-subject fb-awm" src="${artUrl('thumbs/king-awm')}" alt="" width="360" height="240" draggable="false">`
      : pic(id, 'fb-subject')
  const arc = flying ? 'M157 112Q203 48 257 70' : 'M153 107Q200 66 232 101'
  return `<div class="fb-portrait${side ? ' fb-duet' : ''}${flying ? ' fb-air' : ''}" aria-hidden="true">
    <svg viewBox="0 0 400 240" class="fb-clearing">
      <defs>
        <clipPath id="fb-canopy"><path d="${clearing}"/></clipPath>
        <linearGradient id="fb-light" x2="0" y2="1">
          <stop stop-color="#fff7bd" stop-opacity=".25"/><stop offset="1" stop-color="#193d28" stop-opacity=".32"/>
        </linearGradient>
      </defs>
      <path d="${clearing}" fill="#87b062" stroke="#ce9e57" stroke-width="10" transform="translate(0 3)"/>
      <path d="${clearing}" fill="none" stroke="#fffbed" stroke-width="8"/>
      <image href="${artUrl(`thumbs/${stage.map}`)}" width="400" height="240" preserveAspectRatio="xMidYMid slice" clip-path="url(#fb-canopy)"/>
      <path d="${clearing}" fill="url(#fb-light)"/>
      <path d="M77 177Q188 160 332 187Q263 219 197 202Q121 213 77 177" fill="#233e24" opacity=".33"/>
      ${side ? `<path d="${arc}" fill="none" stroke="#fff4a6" stroke-width="5" stroke-linecap="round" stroke-dasharray="6 10"/>` : ''}
      <g fill="#ffed84" stroke="#975214" stroke-width="1.5">
        <path d="M43 54L48 70L61 76L48 81L43 98L38 81L25 76L38 70Z"/>
        <path d="M348 29L352 42L362 46L352 50L348 64L344 50L334 46L344 42Z"/>
      </g>
    </svg>
    ${side ? pic(side, 'fb-side') : ''}${subject}
    <svg viewBox="0 0 400 240" class="fb-grass">${undergrowth}</svg>
  </div>`
}
