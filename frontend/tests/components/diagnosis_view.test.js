import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import DiagnosisView from '../../src/views/DiagnosisView.vue'
import { startSession } from '../../src/api/practice'
import { setLocale } from '../../src/composables/useLocale.js'

const push = vi.fn()
vi.mock('vue-router', () => ({
  useRouter: () => ({ push }),
}))

const api = vi.hoisted(() => ({
  getLearningTrends: vi.fn(),
  getLearningSummary: vi.fn(),
  listMistakes: vi.fn(),
  listWeakMistakes: vi.fn(),
  listExamHistory: vi.fn(),
  listActiveSessions: vi.fn(),
  startSession: vi.fn(),
  abandonSession: vi.fn(),
  abandonAllSessions: vi.fn(),
}))

vi.mock('../../src/api/learning', () => ({
  getLearningTrends: api.getLearningTrends,
  getLearningSummary: api.getLearningSummary,
}))
vi.mock('../../src/api/mistakes', () => ({
  listMistakes: api.listMistakes,
  listWeakMistakes: api.listWeakMistakes,
}))
vi.mock('../../src/api/exams', () => ({
  listExamHistory: api.listExamHistory,
}))
vi.mock('../../src/api/practice', () => ({
  listActiveSessions: api.listActiveSessions,
  startSession: api.startSession,
  abandonSession: api.abandonSession,
  abandonAllSessions: api.abandonAllSessions,
}))

function utcDay(offset) {
  const now = new Date()
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  day.setUTCDate(day.getUTCDate() - offset)
  return `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`
}

function mountView() {
  return mount(DiagnosisView, { props: { token: 't1' } })
}

const trends = {
  window_days: 14,
  coverage_percent: 42.5,
  due_reviews: 3,
  daily: [
    { date: utcDay(1), attempts: 4, correct_rate: 50, score: 2 },
    { date: utcDay(0), attempts: 2, correct_rate: 100, score: 2 },
  ],
  chapters: [
    {
      chapter_id: 'c1',
      bank_id: 'b1',
      name: '质量属性',
      path: '架构风格 / 质量属性',
      wrong: 3,
      attempts: 5,
      question_ids: ['q1', 'q2'],
    },
  ],
}

describe('DiagnosisView learning archive', () => {
  beforeEach(() => {
    setLocale('zh-CN')
    vi.clearAllMocks()
    api.getLearningTrends.mockResolvedValue(trends)
    api.getLearningSummary.mockResolvedValue({ attempts: 24, correct: 18 })
    api.listMistakes.mockResolvedValue([{ question_id: 'q1' }])
    api.listWeakMistakes.mockResolvedValue([{ question_id: 'q2' }])
    api.listExamHistory.mockResolvedValue([
      {
        session_id: 's1',
        profile_name: '架构师模考',
        completed_at: '2026-11-30T10:00:00Z',
        answered_count: 50,
        total_questions: 60,
        score: 42,
        objective_full_score: 60,
        score_rate: 70,
      },
    ])
    api.listActiveSessions.mockResolvedValue([])
    api.startSession.mockResolvedValue({ id: 'new-session' })
  })

  it('charts the last seven days and names the chapter that is dragging', async () => {
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.findAll('.chart-dot')).toHaveLength(2)
    expect(wrapper.find('.chart-legend').text()).toContain('6')
    const drag = wrapper.find('.diagnosis-drag-row')
    expect(drag.exists()).toBe(true)
    expect(drag.text()).toContain('架构风格 / 质量属性')
    expect(drag.text()).toContain('3')

    wrapper.unmount()
  })

  it('starts a chapter drill with the chapter question ids', async () => {
    const wrapper = mountView()
    await flushPromises()

    await wrapper.find('.diagnosis-drag-row .btn').trigger('click')
    await flushPromises()

    expect(startSession).toHaveBeenCalledWith('t1', {
      bank_id: 'b1',
      mode: 'PRACTICE',
      question_ids: ['q1', 'q2'],
    })

    wrapper.unmount()
  })

  it('expands the full analysis, including exam history, and opens a report', async () => {
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.find('.diagnosis-full-body').attributes('style')).toContain('display: none')
    await wrapper.find('.diagnosis-full .link-btn').trigger('click')

    expect(wrapper.find('.diagnosis-full-body').attributes('style') || '').not.toContain('display: none')
    const history = wrapper.find('.diagnosis-history-row')
    expect(history.text()).toContain('架构师模考')
    expect(history.text()).toContain('42')

    await history.trigger('click')
    expect(push).toHaveBeenCalledWith('/exam/s1?report=1')

    wrapper.unmount()
  })

  it('shows a retry instead of pretending there is no data when trends fail', async () => {
    api.getLearningTrends.mockRejectedValue(new Error('offline'))
    const wrapper = mountView()
    await flushPromises()

    expect(wrapper.find('.diagnosis-notice').exists()).toBe(true)
    expect(wrapper.find('.empty-title').exists()).toBe(false)

    wrapper.unmount()
  })
})
