import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ReviewView from '../../src/views/ReviewView.vue'
import { t } from '../../src/composables/useLocale.js'
import { startSession } from '../../src/api/practice'

const mockQuery = vi.hoisted(() => ({ value: {} }))
const state = vi.hoisted(() => ({ due: [], mistakes: [], weak: [], killed: [] }))

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: mockQuery.value }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

vi.mock('../../src/api/banks', () => ({
  listBanks: vi.fn().mockResolvedValue([
    { id: 'b1', name: 'Bank One' },
    { id: 'b2', name: 'Bank Two' },
  ]),
}))

vi.mock('../../src/api/mistakes', () => ({
  listDueMistakes: vi.fn(async () => state.due),
  listMistakes: vi.fn(async () => state.mistakes),
  listWeakMistakes: vi.fn(async () => state.weak),
  updateMistakeCause: vi.fn(),
}))

vi.mock('../../src/api/kills', () => ({
  listKills: vi.fn(async () => state.killed),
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

async function mountView(query = {}) {
  mockQuery.value = query
  const wrapper = mount(ReviewView, { props: { token: 'test-token' } })
  await flushPromises()
  return wrapper
}

function rowKeys(wrapper) {
  return wrapper.findAll('.review-queue-row').map(row => row.attributes('data-key'))
}

describe('ReviewView four review views', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.due = [
      { question_id: 'q1', bank_id: 'b1', stem: 'One', type: 'SINGLE', due_at: '2026-11-13T08:00:00Z', mistake_count: 3, is_weak_flagged: true },
      { question_id: 'q2', bank_id: 'b2', stem: 'Two', type: 'SINGLE', due_at: '2026-11-13T09:00:00Z', is_weak_flagged: false },
    ]
    state.mistakes = [
      { question_id: 'q1', bank_id: 'b1', stem: 'One', type: 'SINGLE', mistake_count: 3 },
      { question_id: 'q3', bank_id: 'b2', stem: 'Three', type: 'SINGLE', mistake_count: 1 },
    ]
    state.weak = [
      { question_id: 'q1', bank_id: 'b1', stem: 'One', type: 'SINGLE', mistake_count: 3, is_weak_flagged: true },
    ]
    state.killed = [
      { question_id: 'q4', bank_id: 'b1', stem: 'Four', type: 'SINGLE', flagged_at: '2026-11-12T08:00:00Z' },
    ]
  })

  it('opens on 到期复习 by default, grouped by bank', async () => {
    const wrapper = await mountView()

    expect(wrapper.find('[data-testid="review-tab-due"]').classes()).toContain('is-active')
    expect(rowKeys(wrapper)).toEqual(['b1::q1', 'b2::q2'])
    expect(wrapper.findAll('.review-group')).toHaveLength(2)
    expect(wrapper.find('.review-group .panel-title').text()).toBe('Bank One')

    wrapper.unmount()
  })

  it('keeps each view to its own source instead of merging them', async () => {
    const wrapper = await mountView()

    await wrapper.find('[data-testid="review-tab-mistakes"]').trigger('click')
    expect(rowKeys(wrapper)).toEqual(['b1::q1', 'b2::q3'])

    await wrapper.find('[data-testid="review-tab-weak"]').trigger('click')
    expect(rowKeys(wrapper)).toEqual(['b1::q1'])

    await wrapper.find('[data-testid="review-tab-excluded"]').trigger('click')
    expect(rowKeys(wrapper)).toEqual(['b1::q4'])
    expect(wrapper.find('[data-testid="review-tab-excluded"]').classes()).toContain('is-active')

    wrapper.unmount()
  })

  it('shows every applicable reason as a tag on the row', async () => {
    const wrapper = await mountView()

    const row = wrapper.find('[data-key="b1::q1"]')
    const tags = row.findAll('.list-meta .tag').map(tag => tag.text())
    expect(tags).toContain(t('ep.review.tab_due'))
    expect(tags).toContain(t('ep.review.weak'))
    expect(tags).toContain('3×')

    wrapper.unmount()
  })

  it('lands on 已排除 for ?tab=killed and offers a restore action', async () => {
    const wrapper = await mountView({ tab: 'killed' })

    expect(wrapper.find('[data-testid="review-tab-excluded"]').classes()).toContain('is-active')
    expect(rowKeys(wrapper)).toEqual(['b1::q4'])
    expect(wrapper.find('.review-row .btn').text()).toBe(t('ep.review.restore'))

    wrapper.unmount()
  })

  it('opens the weak view for ?source=weak and drills the WEAK mode', async () => {
    const wrapper = await mountView({ source: 'weak' })

    expect(wrapper.find('[data-testid="review-tab-weak"]').classes()).toContain('is-active')
    expect(rowKeys(wrapper)).toEqual(['b1::q1'])

    await wrapper.find('.review-row .review-queue-start').trigger('click')
    await flushPromises()
    expect(startSession).toHaveBeenCalledWith('test-token', expect.objectContaining({
      bank_id: 'b1',
      mode: 'WEAK',
      question_ids: ['q1'],
    }))

    wrapper.unmount()
  })

  it('falls back to the due view for an unknown source', async () => {
    const wrapper = await mountView({ source: 'bogus' })

    expect(wrapper.find('[data-testid="review-tab-due"]').classes()).toContain('is-active')
    expect(rowKeys(wrapper)).toEqual(['b1::q1', 'b2::q2'])

    wrapper.unmount()
  })

  it('narrows the current view with search and the bank filter', async () => {
    const wrapper = await mountView({ tab: 'mistakes' })
    expect(wrapper.findAll('.review-queue-row')).toHaveLength(2)

    await wrapper.find('[data-testid="review-queue-search"]').setValue('three')
    await flushPromises()
    expect(rowKeys(wrapper)).toEqual(['b2::q3'])

    await wrapper.find('[data-testid="review-queue-search"]').setValue('')
    await wrapper.find('[data-testid="review-queue-scope"]').setValue('b1')
    await flushPromises()
    expect(rowKeys(wrapper)).toEqual(['b1::q1'])

    wrapper.unmount()
  })

  it('names the empty view instead of saying no data', async () => {
    state.due = []
    state.mistakes = []
    state.weak = []
    state.killed = []

    const wrapper = await mountView()
    expect(wrapper.find('.empty .empty-title').text()).toBe(t('ep.review.due_empty'))

    await wrapper.find('[data-testid="review-tab-mistakes"]').trigger('click')
    expect(wrapper.find('.empty .empty-title').text()).toBe(t('ep.review.mistakes_empty'))

    await wrapper.find('[data-testid="review-tab-weak"]').trigger('click')
    expect(wrapper.find('.empty .empty-title').text()).toBe(t('ep.review.weak_empty'))

    await wrapper.find('[data-testid="review-tab-excluded"]').trigger('click')
    expect(wrapper.find('.empty .empty-title').text()).toBe(t('ep.review.excluded_empty'))

    wrapper.unmount()
  })
})

// The merged "全部" queue with reason chips was the previous IA. P3 replaces it
// with four independent views; these old expectations stay skipped so the
// superseded contract is documented rather than silently erased.
describe.skip('legacy merged review queue', () => {
  it('deduplicated due, mistakes, weak and killed into one list', async () => {
    const wrapper = await mountView()
    expect(wrapper.find('[data-testid="review-tab-all"]').classes()).toContain('is-active')
    expect(wrapper.find('.review-queue').exists()).toBe(true)
    expect(rowKeys(wrapper)).toEqual(['b1::q1', 'b2::q2', 'b2::q3', 'b1::q4'])
    const row = wrapper.find('[data-key="b1::q1"]')
    const tags = row.findAll('.review-reason-tag').map(tag => tag.text())
    expect(tags).toContain(t('ep.review.tab_mistakes'))
    wrapper.unmount()
  })

  it('kept the mistakes tab inside the merged queue', async () => {
    const wrapper = await mountView()
    await wrapper.findAll('.tabs .tab').at(1).trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="review-tab-mistakes"]').classes()).toContain('is-active')
    expect(wrapper.findAll('.review-queue-row')).toHaveLength(0)
    expect(wrapper.findAll('.mistake-row')).toHaveLength(2)
    wrapper.unmount()
  })

  it('opened the killed section from the address', async () => {
    const wrapper = await mountView({ source: 'killed' })
    expect(wrapper.find('[data-testid="review-tab-killed"]').classes()).toContain('is-active')
    expect(wrapper.find('.review-queue').exists()).toBe(false)
    expect(wrapper.findAll('.review-single').length).toBeGreaterThan(0)
    wrapper.unmount()
  })

  it('opened the merged queue for the weak source', async () => {
    const wrapper = await mountView({ source: 'weak' })
    expect(wrapper.find('[data-testid="review-tab-all"]').classes()).toContain('is-active')
    expect(wrapper.find('[data-testid="review-reason-weak"]').classes()).toContain('is-on')
    expect(wrapper.findAll('.review-queue-row')).toHaveLength(4)
    wrapper.unmount()
  })

  it('fell back to the merged queue for an unknown source', async () => {
    const wrapper = await mountView({ source: 'bogus' })
    expect(wrapper.find('[data-testid="review-tab-all"]').classes()).toContain('is-active')
    expect(wrapper.find('[data-testid="review-reason-all"]').classes()).toContain('is-on')
    expect(wrapper.findAll('.review-queue-row')).toHaveLength(4)
    wrapper.unmount()
  })

  it('narrowed the merged list with reason chips', async () => {
    const wrapper = await mountView()
    expect(wrapper.findAll('.review-queue-row')).toHaveLength(4)
    await wrapper.find('[data-testid="review-reason-mistakes"]').trigger('click')
    expect(wrapper.findAll('.review-queue-row')).toHaveLength(4)
    wrapper.unmount()
  })

  it('named the empty merged source', async () => {
    state.due = []
    state.mistakes = []
    state.weak = []
    state.killed = []
    const wrapper = await mountView()
    expect(wrapper.find('.review-queue-empty .empty-title').text()).toBe(t('ep.review.queue_empty'))
    expect(wrapper.find('.review-queue-empty .empty-title').text()).toBe(t('ep.review.weak_empty'))
    expect(wrapper.find('.review-queue-empty .empty-title').text()).toBe(t('ep.review.due_empty'))
    wrapper.unmount()
  })
})
