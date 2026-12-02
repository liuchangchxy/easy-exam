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
    chapterIds = null,
    chapterBankId = '',
    questionType = '',
    difficulty = '',
    tag = '',
    count = 0,
  } = filters || {}
  const idSet = chapterIds ? (chapterIds instanceof Set ? chapterIds : new Set(chapterIds)) : null
  const matched = (questions || []).filter(item => {
    if (idSet) {
      // Chapter identity is (bank, chapter), never the display path: two banks
      // can own an identically named chapter, and a parent includes every
      // descendant even when it holds no direct questions.
      if (chapterBankId && item.bank_id && item.bank_id !== chapterBankId) return false
      if (!idSet.has(item.chapter_id)) return false
    } else if (chapterPath) {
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

/**
 * Every chapter id in a chapter's subtree, including the chapter itself.
 * A parent stays selectable even when it has no direct questions.
 */
export function chapterDescendantIds(rows) {
  const children = new Map()
  for (const row of rows || []) {
    if (!row?.parent_id) continue
    if (!children.has(row.parent_id)) children.set(row.parent_id, [])
    children.get(row.parent_id).push(row.id)
  }
  const result = new Map()
  for (const row of rows || []) {
    const ids = new Set()
    const stack = [row.id]
    while (stack.length) {
      const id = stack.pop()
      if (!id || ids.has(id)) continue
      ids.add(id)
      for (const child of children.get(id) || []) stack.push(child)
    }
    result.set(row.id, ids)
  }
  return result
}

/**
 * Selectable chapter options for one bank: full display path plus the count of
 * every question in that chapter's subtree. Chapters with no questions anywhere
 * below them are omitted rather than offered as an empty choice.
 */
export function chapterOptionList(questions, rows) {
  const paths = chapterPaths(rows)
  const descendants = chapterDescendantIds(rows)
  const direct = new Map()
  for (const item of questions || []) {
    if (!item?.chapter_id) continue
    direct.set(item.chapter_id, (direct.get(item.chapter_id) || 0) + 1)
  }
  const options = []
  for (const row of rows || []) {
    const ids = descendants.get(row.id) || new Set([row.id])
    let count = 0
    for (const id of ids) count += direct.get(id) || 0
    if (count <= 0) continue
    options.push({
      chapter_id: row.id,
      path: paths.get(row.id) || row.name || '',
      count,
      ids: [...ids],
    })
  }
  return options.sort((left, right) => left.path.localeCompare(right.path, 'zh-CN'))
}

/**
 * Chapter-order practice: keep the bank's chapter hierarchy as the reading
 * order, with the bank's own question order inside each chapter. Questions
 * without a chapter sink to the end instead of scattering through the paper.
 */
export function sortQuestionsByChapter(questions, pathByKey) {
  return (questions || [])
    .map((item, index) => ({
      item,
      index,
      path: pathByKey?.get(`${item.bank_id}::${item.chapter_id}`) || '',
    }))
    .sort((left, right) => {
      if (!left.path && right.path) return 1
      if (left.path && !right.path) return -1
      return left.path.localeCompare(right.path, 'zh-CN') || left.index - right.index
    })
    .map(entry => entry.item)
}

/**
 * Practice setup's study-state filter. These states are personal flags, not
 * one exclusive bucket: a question can be both a mistake and flagged weak, so
 * each option is tested against its own flag.
 */
export function matchesStudyState(item, state) {
  if (!state) return true
  if (state === 'new') return item?.is_new === true
  if (state === 'mistake') return Boolean(item?.is_mistake)
  if (state === 'weak') return Boolean(item?.is_weak)
  return true
}
