import { mkdirSync, writeFileSync } from 'node:fs'
import { readBook, renderBook } from './book'

const book = readBook()
const html = renderBook(book)
mkdirSync('outputs/chapters', { recursive: true })
writeFileSync('outputs/chapters/index.html', html)
const waves = book.levels.reduce((sum, level) => sum + level.waves.length, 0)
const questions = book.groups.reduce((sum, group) => sum + group.questions.length, 0)
console.log(
  `${book.chapter}共 ${book.levels.length} 关、${waves} 波，备选题 ${book.groups.length} 组、${questions} 问。已生成 outputs/chapters/index.html`,
)
