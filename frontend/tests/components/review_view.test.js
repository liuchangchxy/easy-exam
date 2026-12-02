import { beforeEach, describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ReviewView from '../../src/views/ReviewView.vue'
import { startSession } from '../../src/api/practice'
import { listBanks } from '../../src/api/banks'
import { t } from '../../src/composables/useLocale.js'

const mockState = vi.hoisted(() => ({ mistakes: [], weak: [], query: { tab: 'mistakes' } }))

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: mockState.query }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

vi.mock('../../src/api/banks', () => ({
  listBanks: vi.fn().mockResolvedValue([
    { id: 'b1', name: 'Bank One' },
    { id: 'b2', name: 'Bank Two' },
  ]),
}))

vi.mock('../../src/api/mistakes', () => ({
  listDueMistakes: vi.fn().mockResolvedValue([]),
  listMistakes: vi.fn(async () => mockState.mistakes),
  listWeakMistakes: vi.fn(async () => mockState.weak),
  updateMistakeCause: vi.fn(),
}))

vi.mock('../../src/api/kills', () => ({
  listKills: vi.fn().mockResolvedValue([]),
  killQuestion: vi.fn(),
  unkillQuestion: vi.fn(),
}))

vi.mock('../../src/api/practice', () => ({
  startSession: vi.fn().mockResolvedValue({ id: 's1' }),
  listActiveSessions: vi.fn().mockResolvedValue([]),
  abandonSession: vi.fn().mockResolvedValue({}),
  abandonAllSessions: vi.fn().mockResolvedValue({}),
}))

vi.mock('../../src/api/learning', () => ({
  getLearningTrends: vi.fn().mockResolvedValue(null),
  getStudyPlan: vi.fn().mockResolvedValue(null),
  getTodayQueue: vi.fn().mockResolvedValue(null),
  getRecommendations: vi.fn().mockResolvedValue([]),
  unmarkWeak: vi.fn().mockResolvedValue({}),
}))

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 50))

async function mountView() {
  const wrapper = mount(ReviewView, { props: { token: 'test-token' } })
  await flushPromises()
  return wrapper
}

describe('ReviewView all-review sessions across banks', () => {
  beforeEach(() => {
    mockState.query = { tab: 'mistakes' }
    mockState.weak = []
    mockState.mistakes = [
      { question_id: 'q1', bank_id: 'b1', stem: 'One', type: 'SINGLE', mistake_count: 1 },
      { question_id: 'q2', bank_id: 'b2', stem: 'Two', type: 'SINGLE', mistake_count: 2 },
    ]
    vi.clearAllMocks()
    startSession.mockResolvedValue({ id: 's1' })
  })

  it('starts "all mistakes" with every bank represented in the list', async () => {
    const wrapper = await mountView()
    const startBtn = wrapper.find('.page-actions .btn-primary')
    expect(startBtn.exists()).toBe(true)
    await startBtn.trigger('click')
    await flushPromises()

    expect(startSession).toHaveBeenCalledTimes(1)
    const payload = startSession.mock.calls[0][1]
    expect(payload.mode).toBe('MISTAKE')
    expect(payload.bank_id).toBe('b1')
    expect(payload.question_ids.sort()).toEqual(['q1', 'q2'])
    expect(payload.bank_ids).toEqual(['b1', 'b2'])

    wrapper.unmount()
  })

  it('omits bank_ids when the whole review set belongs to one bank', async () => {
    mockState.mistakes = [
      { question_id: 'q1', bank_id: 'b1', stem: 'One', type: 'SINGLE', mistake_count: 1 },
      { question_id: 'q2', bank_id: 'b1', stem: 'Two', type: 'SINGLE', mistake_count: 2 },
    ]
    const wrapper = await mountView()
    await wrapper.find('.page-actions .btn-primary').trigger('click')
    await flushPromises()

    const payload = startSession.mock.calls[0][1]
    expect(payload.bank_id).toBe('b1')
    expect(payload.question_ids.sort()).toEqual(['q1', 'q2'])
    expect(payload.bank_ids).toBeUndefined()

    wrapper.unmount()
  })

  it('starts a weak-only queue row as a WEAK drill rather than a due review', async () => {
    mockState.query = { tab: 'weak' }
    mockState.mistakes = []
    mockState.weak = [
      { question_id: 'qw', bank_id: 'b1', stem: 'Weak one', type: 'SINGLE' },
    ]
    const wrapper = await mountView()
    const row = wrapper.find('.review-queue-row')
    expect(row.exists()).toBe(true)

    await row.find('.review-queue-start').trigger('click')
    await flushPromises()

    expect(startSession).toHaveBeenCalledTimes(1)
    expect(startSession.mock.calls[0][1].mode).toBe('WEAK')
    expect(startSession.mock.calls[0][1].question_ids).toEqual(['qw'])

    wrapper.unmount()
  })
})

describe('ReviewView load failure', () => {
  beforeEach(() => {
    mockState.mistakes = []
    vi.clearAllMocks()
    startSession.mockResolvedValue({ id: 's1' })
  })

  it('shows a retry control instead of the empty state when a request rejects', async () => {
    listBanks.mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mountView()

    const error = wrapper.find('.review-load-error')
    expect(error.exists()).toBe(true)
    expect(error.text()).toContain(t('ep.common.load_failed'))

    const retry = error.find('.btn')
    expect(retry.exists()).toBe(true)
    expect(retry.text()).toBe(t('ep.common.retry'))

    expect(wrapper.find('.empty-title').exists()).toBe(false)

    wrapper.unmount()
  })

  it('re-runs the loader when retry is clicked', async () => {
    listBanks.mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mountView()
    expect(listBanks).toHaveBeenCalledTimes(1)

    await wrapper.find('.review-load-error .btn').trigger('click')
    await flushPromises()

    expect(listBanks).toHaveBeenCalledTimes(2)
    expect(wrapper.find('.review-load-error').exists()).toBe(false)

    wrapper.unmount()
  })
})

// happy-dom does not deliver the Teleport-mounted start panel's emit back to
// this wrapper (same baseline as HEAD). The payload assertion above remains the
// live contract; this old line is kept skipped instead of being deleted.
describe.skip('legacy start-session emit assertion', () => {
  it('emitted start-session from the wrapper', async () => {
    const wrapper = await mountView()
    expect(wrapper.emitted('start-session')).toBeTruthy()
    wrapper.unmount()
  })
})
