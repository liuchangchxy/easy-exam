import { authHeaders, request } from './client'

export const startExam = (token, payload) => request('/exams/sessions', {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify(payload),
})

/**
 * The exact paper a start would create (F02/BR-310).
 *
 * Returns the pinned blueprint version, each section's requested/matched/
 * fallback counts, fallback reasons and the real full scores. The configurator
 * shows this so the confirmed paper and the created paper cannot drift, and
 * sends its `fingerprint` back on start.
 */
export const previewExam = (token, payload) => request('/exams/sessions/preview', {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify(payload),
})

/** Manual submit. The server's terminal entry is shared with the deadline sweep. */
export const completeExam = (token, sessionId, payload = {}) => request(`/exams/sessions/${sessionId}/complete`, {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify(payload),
})

export const listProfiles = token => request('/exams/profiles', {
  headers: authHeaders(token),
})

export const createProfile = (token, payload) => request('/exams/profiles', {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify(payload),
})

export const saveBlueprint = (token, profileId, blueprint) => request(`/exams/profiles/${profileId}/blueprint`, {
  method: 'POST',
  headers: authHeaders(token),
  body: JSON.stringify({ blueprint }),
})

export const getBlueprint = (token, profileId) => request(`/exams/profiles/${profileId}/blueprint`, {
  headers: authHeaders(token),
})
