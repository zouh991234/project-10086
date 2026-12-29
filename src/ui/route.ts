import chapters from '../../data/chapters.json'

/** 营地、地图和战报以同一条路线为准，昼夜切换不重置关次。 */
export function stageInfo(id: string) {
  for (const [i, chapter] of chapters.entries()) {
    const index = chapter.stages.findIndex((point) => point.id === id)
    if (index < 0) continue
    const title = `第${['一', '二', '三', '四', '五'][i] ?? i + 1}章`
    return { chapter, title, order: index + 1, point: chapter.stages[index] }
  }
  throw new Error(`关卡 ${id} 未登记到章节地图`)
}
