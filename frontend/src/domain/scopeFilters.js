/**
 * Client mirror of the server's practice-scope rules (P4 §17.3 / §17.4).
 *
 * The configurator must show a *real* count ("范围内共 32 题") before the
 * learner commits, and it must be the same number the server will select.
 * The server remains the authority: this module only reproduces the rules so
 * the dialog can answer instantly, offline, while the learner changes filters.
 * It deliberately has no dependency on the API or on any Vue state.
 */

export const TYPE_FAMILIES = {
  objective: ['SINGLE', 'MULTI', 'JUDGE'],
  subjective: ['FILL', 'ESSAY', 'SHORT_ANSWER', 'SUBJECTIVE'],
}

const TYPE_ALIASES = {
  MULTIPLE: 'MULTI',
  MULTIPLE_CHOICE: 'MULTI',
  TRUE_FALSE: 'JUDGE',
  BLANK: 'FILL',
  FILL_BLANK: 'FILL',
  SHORTANSWER: 'SHORT_ANSWER',
  QA: 'ESSAY',
}

export function normalizeType(value) {
  const text = String(value || '').trim().toUpperCase()
  return TYPE_ALIASES[text] || text
}

/** Filter keys are the UI tokens ('', 'objective', 'subjective', 'SINGLE', …). */
export function matchesType(question, filters) {
  const wanted = (Array.isArray(filters) ? filters : [filters]).filter(Boolean)
  if (!wanted.length) return true
  const actual = normalizeType(question?.type)
  return wanted.some(item => {
    const key = String(item)
    if (normalizeType(key) === actual) return true
    const family = TYPE_FAMILIES[key.toLowerCase()]
    return Boolean(family && family.includes(actual))
  })
}

export function matchesDifficulty(question, difficulties) {
  const wanted = (Array.isArray(difficulties) ? difficulties : [difficulties])
    .map(value => Number(value))
    .filter(value => Number.isFinite(value) && value > 0)
  if (!wanted.length) return true
  return wanted.includes(Number(question?.difficulty) || 0)
}

/** A selected chapter includes every descendant, mirroring the server rule. */
export function expandChapterIds(chapters, selectedIds) {
  const selected = (selectedIds || []).filter(Boolean)
  if (!selected.length) return null
  const children = new Map()
  for (const chapter of chapters || []) {
    const parent = chapter?.parent_id
    if (!parent) continue
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(chapter.id)
  }
  const expanded = new Set(selected)
  const stack = [...selected]
  while (stack.length) {
    const current = stack.pop()
    for (const child of children.get(current) || []) {
      if (expanded.has(child)) continue
      expanded.add(child)
      stack.push(child)
    }
  }
  return expanded
}

/** Tag ids → the names stored on question versions, for client-side matching. */
export function tagNamesForIds(tags, ids) {
  const wanted = new Set(ids || [])
  if (!wanted.size) return null
  const names = new Set()
  for (const tag of tags || []) {
    if (wanted.has(tag?.id)) names.add(tag.name)
  }
  return names
}

/**
 * `scope` uses the payload shape (chapter_ids / tag_ids / types / difficulties);
 * `ctx.expandedChapters` and `ctx.tagNames` are the lookups derived once per
 * render so the check stays O(1) per question.
 */
export function questionInScope(question, scope = {}, ctx = {}) {
  const chapters = scope.chapter_ids || []
  if (chapters.length) {
    const allowed = ctx.expandedChapters ?? new Set(chapters)
    if (!allowed.has(String(question?.chapter_id || ''))) return false
  }
  const tagIds = scope.tag_ids || []
  if (tagIds.length) {
    const allowedNames = ctx.tagNames
    if (allowedNames) {
      const owned = question?.tags || []
      if (!owned.some(name => allowedNames.has(name))) return false
    }
  }
  if (!matchesType(question, scope.types || [])) return false
  if (!matchesDifficulty(question, scope.difficulties || [])) return false
  return true
}

export function countInScope(questions, scope = {}, { chapters = [], tags = [] } = {}) {
  const list = Array.isArray(questions) ? questions : []
  const hasFilter = Boolean(
    (scope.chapter_ids || []).length ||
    (scope.tag_ids || []).length ||
    (scope.types || []).length ||
    (scope.difficulties || []).length,
  )
  if (!hasFilter) return list.length
  const ctx = {
    expandedChapters: expandChapterIds(chapters, scope.chapter_ids || []),
    tagNames: tagNamesForIds(tags, scope.tag_ids || []),
  }
  return list.filter(question => questionInScope(question, scope, ctx)).length
}

/** Chapter select options; multi-bank scopes are prefixed with the bank name. */
export function chapterOptions(chapters, banks) {
  const bankNames = new Map((banks || []).map(bank => [bank.id, bank.name]))
  const multiple = (banks || []).length > 1
  const byId = new Map()
  for (const chapter of chapters || []) {
    byId.set(chapter.id, chapter)
  }
  const depthOf = chapter => {
    let depth = 0
    let current = chapter
    while (current?.parent_id && byId.has(current.parent_id) && depth < 20) {
      depth += 1
      current = byId.get(current.parent_id)
    }
    return depth
  }
  return (chapters || []).map(chapter => ({
    id: chapter.id,
    name: chapter.name,
    bank_id: chapter.bank_id,
    depth: depthOf(chapter),
    label: (multiple && bankNames.has(chapter.bank_id) ? `${bankNames.get(chapter.bank_id)} · ` : '') + chapter.name,
  }))
}

/** Tag options de-duplicated by id across the selected banks. */
export function tagOptions(tags) {
  const seen = new Set()
  const out = []
  for (const tag of tags || []) {
    if (!tag?.id || seen.has(tag.id)) continue
    seen.add(tag.id)
    out.push({ id: tag.id, name: tag.name, bank_id: tag.bank_id })
  }
  out.sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN'))
  return out
}

/** Empty scope object in the shape the session payload expects. */
export function emptyScope() {
  return { chapter_ids: [], tag_ids: [], types: [], difficulties: [] }
}
