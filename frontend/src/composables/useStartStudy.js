import { ref } from 'vue'
import { abandonSession, listActiveSessions, startSession } from '../api/practice'

function resolveToken(tokenRef) {
  if (typeof tokenRef === 'function') return tokenRef()
  if (tokenRef && typeof tokenRef === 'object' && 'value' in tokenRef) return tokenRef.value
  return tokenRef
}

function errorMessage(err) {
  return err?.detail || err?.message || ''
}

/**
 * The server owns the same-mode conflict gate (CR-14), so the pre-check below
 * is only a courtesy: two tabs can still race, and the loser gets a structured
 * 409 carrying the blocking sessions. Turning that back into `blocked` keeps
 * one decision panel for both paths instead of a raw error toast.
 */
function conflictSessions(err) {
  if (!err || err.status !== 409 || err.code !== 'SESSION_ACTIVE_CONFLICT') return null
  const sessions = err.structuredDetail?.sessions ?? err.params?.sessions
  return Array.isArray(sessions) ? sessions : []
}

/**
 * One start entry for every "start studying" button.
 *
 * Starting a session must never silently stack a second one on top of work the
 * user forgot about. The caller renders the decision panel when `blocked` is
 * returned, then delegates back here through `continueSession` or
 * `endAndStart`; it alone decides where a session navigates to.
 *
 * `endAndStart` abandons the blocking sessions **by id**. It never calls the
 * cross-mode abandon-all endpoint: ending a practice must not throw away a
 * running mock exam, and only the same-mode rows were ever the conflict.
 */
export function useStartStudy(tokenRef) {
  const pending = ref(false)
  const error = ref('')

  function clearError() {
    error.value = ''
  }

  async function start(payload, { navigate, create, mode } = {}) {
    error.value = ''
    pending.value = true
    try {
      const token = resolveToken(tokenRef)
      // The pre-check asks for the mode this start will create. Mock exams use
      // their own endpoint, so they name the mode explicitly instead of
      // relying on a field their payload does not carry.
      const lookupMode = mode ?? payload?.mode ?? null
      const sessions = await listActiveSessions(token, lookupMode)
      const blocked = Array.isArray(sessions) ? sessions : []
      if (blocked.length) return { blocked }
      const createSession = create || startSession
      let session
      try {
        session = await createSession(token, payload)
      } catch (err) {
        const raced = conflictSessions(err)
        if (raced) return { blocked: raced }
        throw err
      }
      if (typeof navigate === 'function') navigate(session)
      return { session }
    } catch (err) {
      error.value = errorMessage(err)
      return { error: err }
    } finally {
      pending.value = false
    }
  }

  function continueSession(session, navigate) {
    if (!session || typeof navigate !== 'function') return false
    navigate(session)
    return true
  }

  async function endAndStart(sessions, payload, navigate, { create } = {}) {
    const list = Array.isArray(sessions) ? sessions.filter(Boolean) : []
    error.value = ''
    pending.value = true
    try {
      const token = resolveToken(tokenRef)
      for (const item of list) {
        if (item?.id) await abandonSession(token, item.id)
      }
      const createSession = create || startSession
      let session
      try {
        session = await createSession(token, payload)
      } catch (err) {
        // Someone started another session of this mode between the abandon and
        // this start; show the panel again rather than a bare error.
        const raced = conflictSessions(err)
        if (raced) return { blocked: raced }
        throw err
      }
      if (typeof navigate === 'function') navigate(session)
      return { session }
    } catch (err) {
      error.value = errorMessage(err)
      return { error: err }
    } finally {
      pending.value = false
    }
  }

  return { start, continueSession, endAndStart, pending, error, clearError }
}
