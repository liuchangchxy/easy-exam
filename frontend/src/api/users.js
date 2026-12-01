import { authHeaders, request } from './client'

// Prefix search over registered accounts. Returns at most 10 candidates and
// never includes the caller; the member picker must work with usernames the
// bank owner cannot already see in the member list.
export const searchUsers = (token, q) => {
  const query = String(q || '').trim()
  return request(`/users/search?q=${encodeURIComponent(query)}`, {
    headers: authHeaders(token),
  })
}

// Per-user daily recommendation settings. Stored on the server so the budget
// follows the account across devices; it never caps free practice or due review.
export const getPreferences = token => request('/users/preferences', {
  headers: authHeaders(token),
})

export const updatePreferences = (token, payload) => request('/users/preferences', {
  method: 'PUT',
  headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
})
