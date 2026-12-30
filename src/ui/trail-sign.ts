// 一个营地只挂一面出发牌。枝叶单独绘制，按钮缩短时图形仍与文案分层。
const sprig = `<g stroke="#503319" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">
  <path d="M56 78C35 75 13 47 19 17c29 6 50 31 37 61Z" fill="#409546"/>
  <path d="M55 70Q52 40 22 20C21 48 28 68 55 70Z" fill="#9ed73e" stroke="none"/>
  <path d="M52 76Q48 58 33 40" fill="none" stroke="#3e6327" stroke-width="3"/>
  <path d="M56 74Q29 48 1 56q12 30 48 28Z" fill="#56a233"/>
  <path d="M45 73Q27 57 7 59q21 3 28 17Z" fill="#d9e967" stroke="none"/>
  <path d="M56 79C20 76 12 93 8 105q39 6 48-26Z" fill="#8dc636"/>
  <path d="M43 84Q24 85 15 101" fill="none" stroke="#ddeb70"/>
  <path d="M58 47c3 16 6 20 18 24-12 6-16 11-19 24-4-13-9-18-20-22 13-5 17-9 21-26Z" fill="#fff4b0"/>
  <path d="M58 59q1 10 10 13-8 3-11 11-2-8-10-10 8-4 11-14Z" fill="#ffb529" stroke="none"/>
</g>`

export function trailSign() {
  return `<svg class="trail-sign" viewBox="0 0 548 150" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="trail-gold" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="#fff785"/><stop offset=".43" stop-color="#ffda36"/>
        <stop offset=".77" stop-color="#ffb524"/><stop offset="1" stop-color="#ff951b"/>
      </linearGradient>
    </defs>
    <path d="M45 72Q47 16 107 12Q262 4 441 12Q504 16 504 70V83Q501 138 446 141Q272 149 102 141Q47 137 45 85Z"
      fill="#96401d" stroke="#4a2715" stroke-width="6"/>
    <path d="M49 70Q49 19 107 14Q272 4 441 14Q501 18 499 71Q498 123 441 128Q270 135 106 128Q48 125 49 70Z" fill="url(#trail-gold)" stroke="#e4680b" stroke-width="6"/>
    <path d="M54 68Q54 22 107 18Q271 10 441 18Q490 23 495 67" fill="none" stroke="#fff8bb" stroke-width="8" stroke-linecap="round"/>
    <path d="M62 89Q70 119 107 121Q271 129 441 121Q478 119 488 91" fill="none" stroke="#ffc73f" stroke-width="5" stroke-linecap="round"/>
    <path d="M68 56Q73 28 108 28L169 26Q81 36 68 56Z" fill="#fffbd0"/>
    <ellipse cx="460" cy="37" rx="11" ry="5.5" transform="rotate(25 460 37)" fill="#fffac1"/>
    ${sprig}<g transform="translate(548 0) scale(-1 1)">${sprig}</g>
  </svg>`
}
