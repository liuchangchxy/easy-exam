import { authHeaders, request } from './client'

export const startSession = (token, payload) => request('/practice/sessions', {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify(payload),
})

/**
 * The size of the paper a start would create (P4 §11.2). Preview resolves the
 * same candidate set as creation, so the configurator shows the server's real
 * number instead of counting the bank itself.
 */
export const previewSession = (token, payload) => request('/practice/sessions/preview', {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify(payload),
})

export const submitAttempt = (token, sessionId, payload) => request(`/practice/sessions/${sessionId}/attempts`, {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify(payload),
})

export const getSession = (token, sessionId) => request(`/practice/sessions/${sessionId}`, {
  headers: authHeaders(token),
})

export const getSessionQuestions = (token, sessionId) => request(`/practice/sessions/${sessionId}/questions`, {
  headers: authHeaders(token),
})

export const completeSession = (token, sessionId, payload = {}) => request(`/practice/sessions/${sessionId}/complete`, {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify(payload),
})

export const syncDraft = (token, sessionId, payload) => request(`/practice/sessions/${sessionId}/sync`, {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify(payload),
})

export const toggleFlag = (token, sessionId, questionId) => request(`/practice/sessions/${sessionId}/toggle-flag`, {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify({ question_id: questionId }),
})

export const listSessionHistory = (token, { mode = null, limit = 20 } = {}) => {
  const params = new URLSearchParams()
  if (mode) params.set('mode', mode)
  if (limit) params.set('limit', String(limit))
  const query = params.toString()
  return request(`/practice/sessions/history${query ? `?${query}` : ''}`, {
    headers: authHeaders(token),
  })
}

export const listActiveSessions = (token, mode = null) => {
  const query = mode ? `?mode=${encodeURIComponent(mode)}` : ''
  return request(`/practice/sessions/active${query}`, {
    headers: authHeaders(token),
  })
}

export const abandonSession = (token, sessionId) => request(`/practice/sessions/${sessionId}/abandon`, {
  method: 'POST',
  headers: authHeaders(token),
})

export const abandonAllSessions = (token) => request('/practice/sessions/abandon-all', {
  method: 'POST',
  headers: authHeaders(token),
})
