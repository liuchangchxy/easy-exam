/**
 * Scope rules for the free-practice setup panel.
 *
 * The panel is an entry, not a second scheduler: it only decides which
 * questions a session starts with. Chapter matching is path-aware so a child
 * chapter with the same name under two parents never bleeds into one pool, and
 * selecting a parent includes every descendant.
 */
export function chapterPaths(rows) {
  const byId = new Map((rows || []).map(row => [row.id, row]))
  const paths = new Map()
  for (const row of rows || []) {
    const parts = []
    let current = row
    const seen = new Set()
    while (current && !seen.has(current.id)) {
      seen.add(current.id)
      parts.push(current.name)
      current = byId.get(current.parent_id)
    }
    paths.set(row.id, parts.reverse().join(' / '))
  }
  return paths
}

export function selectPracticeQuestions(questions, filters = {}) {
  const {
    chapterPath = '',
    questionType = '',
    difficulty = '',
    tag = '',
    count = 0,
  } = filters || {}
  const matched = (questions || []).filter(item => {
    if (chapterPath) {
      const path = String(item.chapter_path || '')
      if (!(path === chapterPath || path.startsWith(`${chapterPath} /`))) return false
    }
    if (questionType && item.type !== questionType) return false
    if (difficulty && String(item.difficulty ?? 3) !== String(difficulty)) return false
    if (tag && !(item.tags || []).includes(tag)) return false
    return true
  })
  return count > 0 ? matched.slice(0, count) : matched
}

export function shuffleQuestions(questions) {
  const list = [...(questions || [])]
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

export function chapterOptionCounts(questions, rows) {
  const paths = chapterPaths(rows)
  const counts = new Map()
  for (const item of questions || []) {
    const path = String(item.chapter_path || '')
    if (!path) continue
    counts.set(path, (counts.get(path) || 0) + 1)
  }
  return [...paths.values()]
    .filter(path => (counts.get(path) || 0) > 0)
    .map(path => ({ path, count: counts.get(path) }))
    .sort((left, right) => left.path.localeCompare(right.path, 'zh-CN'))
}
