/**
 * Brush-home decision rules (P4 §11.1 / §4.1).
 *
 * The home page must not invent a recommendation. Everything here is a pure
 * function of what the server already knows: the active session, today's plan,
 * the due/mistake/weak counts and the bank list. Keeping it pure is what lets
 * the same numbers drive the hero, the mode cards and the plan rows without
 * three slightly different copies of the rule.
 */

export const BUDGETS = [30, 45, 60, 90]

// One minute per objective question is the budget model P4 uses for the
// "about N minutes" line; a subjective question needs longer, and pretending
// otherwise would make the estimate a lie.
export const MINUTES_PER_QUESTION = 1
export const MINUTES_PER_SUBJECTIVE = 3
export const PLAN_MINUTES_PER_QUESTION = 2

export const PRESETS = [
  { key: 'today', labelKey: 'ep.brush.preset_today', icon: 'play' },
  { key: 'due', labelKey: 'ep.brush.preset_due', icon: 'clock' },
  { key: 'mistakes', labelKey: 'ep.brush.preset_mistakes', icon: 'review' },
  { key: 'weak', labelKey: 'ep.brush.preset_weak', icon: 'flag' },
  { key: 'sequential', labelKey: 'ep.brush.preset_sequential', icon: 'list' },
  { key: 'recite', labelKey: 'ep.brush.preset_recite', icon: 'book' },
  { key: 'custom', labelKey: 'ep.brush.preset_custom', icon: 'filter' },
]

export const ORDERS = [
  { key: 'SEQUENTIAL', labelKey: 'ep.brush.order_sequential' },
  { key: 'RANDOM', labelKey: 'ep.brush.order_random' },
]

export const ANSWER_MODES = [
  { key: 'SOLO', labelKey: 'ep.brush.answer_solo' },
  { key: 'RECITE', labelKey: 'ep.brush.answer_recite' },
]

export const FEEDBACK_MODES = [
  { key: 'INSTANT', labelKey: 'ep.brush.feedback_instant' },
  { key: 'DEFERRED', labelKey: 'ep.brush.feedback_deferred' },
]

export const TYPE_FILTERS = [
  { key: '', labelKey: 'ep.brush.type_all' },
  { key: 'objective', labelKey: 'ep.brush.type_objective' },
  { key: 'subjective', labelKey: 'ep.brush.type_subjective' },
  { key: 'SINGLE', labelKey: 'ep.question_types.single' },
  { key: 'MULTI', labelKey: 'ep.question_types.multi' },
  { key: 'JUDGE', labelKey: 'ep.question_types.judge' },
]

/**
 * Session config for a preset. A preset is a starting point the configurator
 * then refines; it never bypasses the scope rules the server enforces.
 */
export function presetConfig(presetKey, overrides = {}) {
  const base = {
    mode: 'PRACTICE',
    order: 'SEQUENTIAL',
    answer_mode: 'SOLO',
    feedback: 'INSTANT',
    timer: false,
    time_limit: 0,
    types: [],
    difficulties: [],
    chapter_ids: [],
    tag_ids: [],
    total_questions: 0,
    scope: 'all',
  }
  const preset = { ...base }
  switch (presetKey) {
    case 'random':
      preset.order = 'RANDOM'
      break
    case 'recite':
      preset.answer_mode = 'RECITE'
      preset.feedback = 'DEFERRED'
      break
    case 'due':
      preset.mode = 'FSRS'
      preset.scope = 'due'
      break
    case 'mistakes':
      preset.mode = 'MISTAKE'
      preset.scope = 'mistakes'
      break
    case 'weak':
      // BR-238 / CR-29: the weak view lists every flagged question, including
      // ones that are not due. It therefore starts an ordinary practice over
      // that set; only the due view starts FSRS 专项.
      preset.mode = 'PRACTICE'
      preset.scope = 'weak'
      break
    case 'custom':
      preset.scope = 'custom'
      break
    default:
      break
  }
  return { ...preset, ...overrides }
}

/**
 * Build the actual POST body. Session mode is the practice engine's routing
 * decision (due/mistake/killed sets); order, answer mode, feedback and timer
 * travel in `config` because they change how the runner behaves, not which
 * questions are selected.
 */
export function sessionPayload({ bankIds = [], presetKey = 'today', config = {}, questionIds = null }) {
  const banks = [...new Set((bankIds || []).filter(Boolean))]
  const scope = config.scope || 'all'
  const mode = config.mode || 'PRACTICE'
  const payload = {
    bank_id: banks[0] || '',
    mode,
    config: {
      preset: presetKey,
      scope,
      order: config.order || 'SEQUENTIAL',
      answer_mode: config.answer_mode || 'SOLO',
      feedback: config.feedback || 'INSTANT',
      timer: Boolean(config.timer),
      time_limit: Number(config.time_limit) || 0,
      chapter_ids: config.chapter_ids || [],
      tag_ids: config.tag_ids || [],
      types: config.types || [],
      difficulties: config.difficulties || [],
    },
  }
  // Quick recite records reading progress only (P4 §17.2 / L10): answering is
  // not part of it, so no attempt may settle into learning state. The flag is
  // frozen into the session config and read by the server's recording policy.
  if (payload.config.answer_mode === 'RECITE') payload.record_mistakes = false
  if (banks.length > 1) payload.bank_ids = banks
  if (config.time_limit) payload.time_limit = Number(config.time_limit)
  if (config.total_questions) payload.total_questions = Number(config.total_questions)
  if (Array.isArray(questionIds) && questionIds.length) payload.question_ids = questionIds
  return payload
}

/** Session config for a session payload the runner may not have (older rows). */
export function runnerConfig(session) {
  const config = session?.config && typeof session.config === 'object' ? session.config : {}
  return {
    answerMode: String(config.answer_mode || '').toUpperCase(),
    feedback: String(config.feedback || '').toUpperCase(),
    timer: Boolean(config.timer) || Number(session?.time_limit) > 0,
    timeLimitSeconds: (Number(config.time_limit) || Number(session?.time_limit) || 0) * 60,
    preset: config.preset || '',
  }
}

/** Quick recite: read and reveal, never score. */
export function isReciteSession(session) {
  const { answerMode, preset } = runnerConfig(session)
  return answerMode === 'RECITE' || preset === 'recite'
}

/** Deferred feedback: submit now, review everything at the end. */
export function isDeferredFeedback(session) {
  return runnerConfig(session).feedback === 'DEFERRED'
}

/**
 * The hero action. Resume beats a recommendation: a learner who already has
 * unfinished work should finish it before the page invents a new task.
 */
export function heroState({ activeSession = null, planCount = 0, due = 0, mistakes = 0, weak = 0, hasBanks = true }) {
  if (!hasBanks) {
    return { kind: 'empty', titleKey: 'ep.brush.hero_empty_title', descKey: 'ep.brush.hero_empty_desc' }
  }
  if (activeSession) {
    return {
      kind: 'resume',
      titleKey: 'ep.brush.hero_resume_title',
      descKey: 'ep.brush.hero_resume_desc',
      session: activeSession,
    }
  }
  const backlog = due + mistakes + weak
  if (planCount > 0) {
    return { kind: 'plan', titleKey: 'ep.brush.hero_plan_title', descKey: 'ep.brush.hero_plan_desc' }
  }
  if (backlog > 0) {
    return { kind: 'review', titleKey: 'ep.brush.hero_review_title', descKey: 'ep.brush.hero_review_desc' }
  }
  return { kind: 'start', titleKey: 'ep.brush.hero_start_title', descKey: 'ep.brush.hero_start_desc' }
}

/**
 * Today's arrangement, ordered by what most reduces risk of losing marks:
 * due, then mistakes, then weak, then unseen.
 */
export function todayArrangement({ due = 0, mistakes = 0, weak = 0, planItems = 0, budget = 45 }) {
  const capacity = Math.max(1, Math.round((Number(budget) || 45) / MINUTES_PER_QUESTION))
  const parts = []
  let remaining = capacity
  const take = (available) => {
    const count = Math.max(0, Math.min(available, remaining))
    remaining -= count
    return count
  }
  const dueCount = take(due)
  if (dueCount) parts.push({ key: 'due', count: dueCount, minutes: dueCount * MINUTES_PER_QUESTION })
  const mistakeCount = take(mistakes)
  if (mistakeCount) parts.push({ key: 'mistakes', count: mistakeCount, minutes: mistakeCount * MINUTES_PER_QUESTION })
  const weakCount = take(weak)
  if (weakCount) parts.push({ key: 'weak', count: weakCount, minutes: weakCount * MINUTES_PER_QUESTION })
  const newCount = take(planItems)
  if (newCount) parts.push({ key: 'new', count: newCount, minutes: newCount * PLAN_MINUTES_PER_QUESTION })
  const total = parts.reduce((sum, part) => sum + part.count, 0)
  const minutes = parts.reduce((sum, part) => sum + part.minutes, 0)
  return { parts, total, minutes, capacity }
}

/** Remaining question count after the current position; null when unknown. */
export function remainingInSession(session) {
  if (!session) return null
  const total = Number(session.total_questions) || 0
  const answered = Number(session.answered_count) || 0
  return Math.max(0, total - answered)
}

/** "45%" from a numeric percent, or an em dash when there is no data. */
export function percentText(value) {
  if (value === null || value === undefined || value === '') return '—'
  const number = Number(value)
  return Number.isFinite(number) ? `${Math.round(number)}%` : '—'
}
