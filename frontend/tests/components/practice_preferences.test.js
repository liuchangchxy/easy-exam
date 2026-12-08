import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import PracticeViewV1 from '../../src/views/PracticeViewV1.vue'
import { submitAttempt } from '../../src/api/practice'
import { usePracticePreferences } from '../../src/composables/practicePreferences.js'
import { setLocale } from '../../src/composables/useLocale.js'

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }),
}))

vi.mock('../../src/stores/authStore', () => ({
  useAuthStore: () => ({
    token: { value: 'test-token' },
    user: { value: { id: 'u1', username: 'testuser' } },
  }),
}))

vi.mock('../../src/api/banks', () => ({
  listBankMembers: vi.fn(async () => [{ user_id: 'u1', role: 'EDITOR' }]),
}))

const mockState = vi.hoisted(() => ({
  session: null,
  questions: null,
}))

vi.mock('../../src/api/practice', () => ({
  getSession: vi.fn(async () => mockState.session),
  getSessionQuestions: vi.fn(async () => mockState.questions),
  submitAttempt: vi.fn(),
  completeSession: vi.fn(),
  syncDraft: vi.fn().mockResolvedValue({ answers: {}, conflicts: [] }),
  toggleFlag: vi.fn(),
}))

vi.mock('../../src/api/questions', () => ({
  getQuestion: vi.fn(),
  listQuestionVersions: vi.fn().mockResolvedValue([]),
  updateQuestion: vi.fn(),
  getQuestionConflict: vi.fn().mockResolvedValue({ has_conflict: false }),
  resolveQuestionConflict: vi.fn(),
}))

vi.mock('../../src/api/ai', () => ({
  generateAnswer: vi.fn(),
  listAnswerVersions: vi.fn().mockResolvedValue([]),
  adoptAnswer: vi.fn(),
  saveCandidate: vi.fn(),
  verifyWeb: vi.fn(),
  listQuestionConversations: vi.fn().mockResolvedValue([]),
  listConversationMessages: vi.fn().mockResolvedValue([]),
  sendChatMessage: vi.fn(),
  generateVariant: vi.fn(),
}))

vi.mock('../../src/api/learning', () => ({
  markWeak: vi.fn(),
  unmarkWeak: vi.fn(),
}))

vi.mock('../../src/api/kills', () => ({
  killQuestion: vi.fn(),
}))

vi.mock('../../src/api/sync', () => ({
  triggerSyncEvent: vi.fn(),
}))

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 50))

const singleQuestion = {
  id: 'q1',
  bank_id: 'b1',
  stem: 'Which layer guarantees delivery?',
  type: 'SINGLE',
  options: [
    { key: 'A', content: 'Physical' },
    { key: 'B', content: 'Transport' },
  ],
  answer: 'B',
  explanation: 'Transport is end to end.',
}

function session(overrides = {}) {
  return {
    id: 's1',
    mode: 'PRACTICE',
    bank_id: 'b1',
    current_index: 0,
    answers: {},
    total_questions: 1,
    ...overrides,
  }
}

async function mountView() {
  const wrapper = mount(PracticeViewV1, { props: { token: 'test-token', sessionId: 's1' } })
  await flushPromises()
  return wrapper
}

describe('Practice reader preferences and modes', () => {
  beforeEach(() => {
    localStorage.clear()
    setLocale('zh-CN')
    vi.clearAllMocks()
    mockState.session = session()
    mockState.questions = [singleQuestion]
    submitAttempt.mockResolvedValue({
      correctness: 'CORRECT',
      is_objective: true,
      score_ratio: 1,
    })
    const { reset } = usePracticePreferences()
    reset()
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('shows the clock for an ordinary practice and hides it when the preference is off', async () => {
    const wrapper = await mountView()
    expect(wrapper.find('[data-testid="practice-timer"]').exists()).toBe(true)
    wrapper.unmount()

    usePracticePreferences().setPref('showTimer', false)
    const hidden = await mountView()
    expect(hidden.find('[data-testid="practice-timer"]').exists()).toBe(false)
    hidden.unmount()
  })

  it('always shows the countdown of a timed session, even with the clock preference off', async () => {
    usePracticePreferences().setPref('showTimer', false)
    mockState.session = session({
      config: { timer: true, time_limit: 15, answer_mode: 'SOLO' },
    })
    const wrapper = await mountView()
    const timer = wrapper.find('[data-testid="practice-timer"]')
    expect(timer.exists()).toBe(true)
    expect(timer.text()).toMatch(/^1[45]:\d{2}$/)
    wrapper.unmount()
  })

  it('click-to-judge settles a single-choice answer on one click when opted in', async () => {
    usePracticePreferences().setPref('instantJudge', true)
    const wrapper = await mountView()

    expect(wrapper.find('[data-testid="practice-instant-hint"]').exists()).toBe(true)
    await wrapper.findAll('.opt')[1].trigger('click')
    await flushPromises()

    expect(submitAttempt).toHaveBeenCalledTimes(1)
    expect(submitAttempt.mock.calls[0][2]).toMatchObject({ question_id: 'q1', user_answer: 'B' })
    expect(wrapper.find('.practice-feedback').exists()).toBe(true)
    wrapper.unmount()
  })

  it('keeps deferred feedback out of the paper and reviews it in the report', async () => {
    usePracticePreferences().setPref('instantJudge', true)
    mockState.session = session({
      config: { answer_mode: 'SOLO', feedback: 'DEFERRED', preset: 'custom' },
    })
    mockState.questions = [
      { ...singleQuestion, answer: 'B', explanation: 'End to end.' },
      { ...singleQuestion, id: 'q2', stem: 'Second question', answer: 'A' },
    ]
    const wrapper = await mountView()

    // Click-to-judge is a property of instant feedback; deferred sessions must
    // not reveal a verdict at the moment of the click either.
    expect(wrapper.find('[data-testid="practice-instant-hint"]').exists()).toBe(false)
    await wrapper.findAll('.opt')[1].trigger('click')
    await flushPromises()
    expect(submitAttempt).not.toHaveBeenCalled()

    await wrapper.find('.focus-actionbar .btn-primary').trigger('click')
    await flushPromises()
    expect(submitAttempt).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.practice-feedback').exists()).toBe(false)
    expect(wrapper.find('[data-testid="practice-notice"]').text()).toContain('延迟反馈')
    // Submitting advances to the next question instead of waiting on a verdict.
    expect(wrapper.find('.q-stem').text()).toBe('Second question')

    wrapper.unmount()
  })

  it('keeps the explicit submit path when click-to-judge is off', async () => {
    const wrapper = await mountView()
    await wrapper.findAll('.opt')[1].trigger('click')
    await flushPromises()
    expect(submitAttempt).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="practice-instant-hint"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('renders a recite session as recall-then-reveal and never scores it', async () => {
    mockState.session = session({
      config: { answer_mode: 'RECITE', feedback: 'DEFERRED', preset: 'recite' },
    })
    mockState.questions = [
      { ...singleQuestion, answer: 'B', explanation: 'End to end.' },
      { ...singleQuestion, id: 'q2', stem: 'Second question' },
    ]
    const wrapper = await mountView()

    expect(wrapper.find('[data-testid="practice-recite"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="practice-timer"]').exists()).toBe(false)
    expect(wrapper.find('.opt').attributes('disabled')).toBeDefined()

    const next = wrapper.find('[data-testid="recite-next"]')
    expect(next.attributes('disabled')).toBeDefined()

    await wrapper.find('[data-testid="recite-reveal"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('End to end.')
    expect(wrapper.find('[data-testid="recite-next"]').attributes('disabled')).toBeUndefined()

    await wrapper.find('[data-testid="recite-next"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="recite-reveal"]').exists()).toBe(true)
    expect(submitAttempt).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('shows a stored report with per-question review and offers redoing the wrong ones', async () => {
    mockState.session = session({
      is_completed: true,
      report: {
        score: 0,
        accuracy: 0,
        answered_count: 1,
        total_questions: 2,
        correct_count: 0,
        incorrect_count: 1,
        unanswered_count: 1,
        time_spent: 12,
        scope: { types: ['OBJECTIVE'] },
        answers: { q1: { question_id: 'q1', user_answer: 'A', correctness: 'INCORRECT' } },
        question_snapshots: {
          q1: { stem: 'Which layer?', type: 'SINGLE', answer: 'B', explanation: 'Transport.' },
          q2: { stem: 'Second?', type: 'SINGLE', answer: 'A', explanation: '' },
        },
      },
    })
    const wrapper = await mountView()

    const report = wrapper.find('[data-testid="practice-report-modal"]')
    expect(report.exists()).toBe(true)
    expect(wrapper.find('[data-testid="practice-report-scope"]').text()).toContain('客观题')

    const rows = wrapper.findAll('.report-review-row')
    expect(rows).toHaveLength(2)
    expect(rows[0].classes()).toContain('is-incorrect')
    expect(rows[1].classes()).toContain('is-unanswered')
    expect(wrapper.find('[data-testid="practice-redo-wrong"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="practice-redo-wrong"]').text()).toContain('1')
    expect(wrapper.findAll('.opt').length).toBe(0)
    wrapper.unmount()
  })

  it('keeps a historical report scope visible when it was stored as a preset string', async () => {
    // Sessions written before the config was normalised stored `scope` as a
    // bare string. The report must still say what the paper covered rather
    // than dropping the tag because the value is not a filter dict.
    mockState.session = session({
      is_completed: true,
      report: {
        score: 1,
        accuracy: 100,
        answered_count: 1,
        total_questions: 1,
        correct_count: 1,
        incorrect_count: 0,
        unanswered_count: 0,
        time_spent: 5,
        scope: 'all',
        answers: { q1: { question_id: 'q1', user_answer: 'B', correctness: 'CORRECT' } },
        question_snapshots: {
          q1: { stem: 'Which layer?', type: 'SINGLE', answer: 'B', explanation: 'Transport.' },
        },
      },
    })
    const wrapper = await mountView()

    const tag = wrapper.find('[data-testid="practice-report-scope"]')
    expect(tag.exists()).toBe(true)
    expect(tag.text()).toContain('全部题目')
    wrapper.unmount()
  })
})
