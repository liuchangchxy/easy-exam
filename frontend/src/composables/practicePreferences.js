// Practice preferences that belong to the person, not to a session: whether the
// runner shows the elapsed clock and whether a single-choice / judge answer is
// judged on click instead of on an explicit submit (FN-516 / Q-201).
//
// They are device preferences, stored next to density and theme, and never
// travel in a session payload: a timed or reciting session still obeys its own
// rules, and no preference may loosen a formal exam.

import { ref } from 'vue'

export const PRACTICE_PREFS_STORAGE_KEY = 'easyexam-practice-preferences'

export const DEFAULT_PRACTICE_PREFS = Object.freeze({
  // The clock is shown by default; turning it off hides it but keeps recording
  // the real time (a timed session always shows its countdown).
  showTimer: true,
  // Default is the explicit path from Q-201: choose, then submit. Click-to-judge
  // is opt-in because it cannot be undone once chosen.
  instantJudge: false,
})

function storage() {
  try {
    return globalThis.localStorage || null
  } catch {
    return null
  }
}

export function normalizePracticePrefs(raw) {
  const value = raw && typeof raw === 'object' ? raw : {}
  return {
    showTimer: value.showTimer === undefined ? DEFAULT_PRACTICE_PREFS.showTimer : Boolean(value.showTimer),
    instantJudge: value.instantJudge === undefined ? DEFAULT_PRACTICE_PREFS.instantJudge : Boolean(value.instantJudge),
  }
}

export function readPracticePrefs() {
  const store = storage()
  if (!store) return { ...DEFAULT_PRACTICE_PREFS }
  try {
    const raw = store.getItem(PRACTICE_PREFS_STORAGE_KEY)
    return normalizePracticePrefs(raw ? JSON.parse(raw) : null)
  } catch {
    return { ...DEFAULT_PRACTICE_PREFS }
  }
}

export function writePracticePrefs(prefs) {
  const next = normalizePracticePrefs(prefs)
  try {
    storage()?.setItem(PRACTICE_PREFS_STORAGE_KEY, JSON.stringify(next))
  } catch {}
  return next
}

// One shared reactive copy so the settings page and an open runner agree
// immediately, without either re-reading storage.
const prefs = ref(readPracticePrefs())

export function usePracticePreferences() {
  function setPref(key, value) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_PRACTICE_PREFS, key)) return prefs.value
    prefs.value = writePracticePrefs({ ...prefs.value, [key]: value })
    return prefs.value
  }
  return {
    prefs,
    setPref,
    reset: () => { prefs.value = writePracticePrefs(DEFAULT_PRACTICE_PREFS) },
  }
}
