import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ExamCenterView from '../../src/views/ExamCenterView.vue'
import { t } from '../../src/composables/useLocale.js'
import { listBanks } from '../../src/api/banks'
import { listProfiles, getBlueprint, saveBlueprint, previewExam, startExam } from '../../src/api/exams'
import { listActiveSessions, listSessionHistory } from '../../src/api/practice'

const push = vi.fn()

vi.mock('vue-router', () => ({
  useRouter: () => ({ push }),
}))

vi.mock('../../src/api/banks', () => ({
  listBanks: vi.fn(),
}))

vi.mock('../../src/api/exams', () => ({
  listProfiles: vi.fn(),
  createProfile: vi.fn(),
  getBlueprint: vi.fn(),
  saveBlueprint: vi.fn(),
  startExam: vi.fn(),
  previewExam: vi.fn(),
}))

vi.mock('../../src/api/practice', () => ({
  listActiveSessions: vi.fn(),
  listSessionHistory: vi.fn(),
  startSession: vi.fn(),
  abandonSession: vi.fn(),
}))

const bank = { id: 'b1', name: 'Bank One', question_count: 10 }
const blueprint = {
  negative_mark: 0,
  sections: [{ name: '单选', type: 'SINGLE', count: 5, difficulty: null, chapter_id: '', tags: '' }],
}
const profile = {
  id: 'p1',
  name: 'Paper One',
  latest_blueprint: { version_number: 1, blueprint },
}
const preview = {
  mode: 'EXAM',
  blueprint_id: 'bp1',
  blueprint_version: 3,
  selected_count: 5,
  count: 5,
  sections: [
    { index: 0, name: '单选', type: 'SINGLE', requested: 5, matched: 4, fallback: 1, reason: '匹配不足 1 道，已从剩余候选补齐 1 道' },
  ],
  fallback_count: 1,
  fallback_reasons: ['匹配不足 1 道，已从剩余候选补齐 1 道'],
  objective_full_score: 5,
  paper_full_score: 5,
  negative_mark: 0,
  floor_zero: true,
  record_mistakes: true,
  question_ids: ['q1', 'q2', 'q3', 'q4', 'q5'],
  fingerprint: 'fp-1',
}
const historyRow = {
  id: 's-old',
  bank_id: 'b1',
  bank_name: 'Bank One',
  mode: 'EXAM',
  total_questions: 5,
  answered_count: 4,
  score: 3,
  score_rate: 60,
  answered_accuracy: 75,
  submitted_via: 'manual',
  untimed: false,
  has_report: true,
  completed_at: '2026-01-02T03:04:05',
  exam_profile_id: 'p1',
}

function mountView() {
  return mount(ExamCenterView, {
    props: { token: 'token' },
    attachTo: document.body,
    // AppDialog teleports to <body>; stubbing Teleport keeps the markup inside
    // the wrapper so focus and dialog assertion stay queryable.
    global: { stubs: { teleport: true } },
  })
}

function pressEscapeFromBody() {
  document.body.tabIndex = -1
  document.body.focus()
  document.body.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  }))
}

function pressTabFromBody() {
  document.body.tabIndex = -1
  document.body.focus()
  document.body.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Tab',
    bubbles: true,
    cancelable: true,
  }))
}

describe('ExamCenterView dialogs', () => {
  let wrapper

  beforeEach(() => {
    document.body.innerHTML = ''
    vi.clearAllMocks()
    listBanks.mockResolvedValue([bank])
    listProfiles.mockResolvedValue([profile])
    listActiveSessions.mockResolvedValue([])
    listSessionHistory.mockResolvedValue([])
    getBlueprint.mockResolvedValue({ blueprint })
    saveBlueprint.mockResolvedValue({ id: 'bp1' })
    previewExam.mockResolvedValue(preview)
  })

  afterEach(() => {
    if (wrapper) wrapper.unmount()
    wrapper = null
    document.body.innerHTML = ''
    document.body.style.overflow = ''
  })

  it('moves focus into the create-paper dialog, traps Tab and closes on Escape from body', async () => {
    wrapper = mountView()
    await flushPromises()

    const trigger = wrapper.find('.page-actions .btn')
    trigger.element.focus()
    await trigger.trigger('click')
    await flushPromises()

    const panel = wrapper.find('.exam-setup-dialog')
    expect(panel.exists()).toBe(true)
    expect(panel.element.contains(document.activeElement)).toBe(true)
    expect(document.activeElement.id).toBe('paper-name')

    pressTabFromBody()
    expect(panel.element.contains(document.activeElement)).toBe(true)

    pressEscapeFromBody()
    await flushPromises()

    expect(wrapper.find('.exam-setup-dialog').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
  })

  it('moves focus into the exam setup dialog and closes on Escape from body', async () => {
    // Real Teleport (not the stub): the setup dialog re-renders when the async
    // preview resolves, and the stub replaces the whole subtree on every
    // update, which would lose focus for a reason the real app does not have.
    wrapper = mount(ExamCenterView, {
      props: { token: 'token' },
      attachTo: document.body,
    })
    await flushPromises()

    const trigger = wrapper.find('.page-actions .btn-primary')
    trigger.element.focus()
    await trigger.trigger('click')
    await flushPromises()

    const panel = document.querySelector('.exam-setup-dialog')
    expect(panel).toBeTruthy()
    expect(panel.contains(document.activeElement)).toBe(true)
    expect(document.activeElement.id).toBe('setup-bank')

    pressEscapeFromBody()
    await flushPromises()

    expect(document.querySelector('.exam-setup-dialog')).toBe(null)
    expect(document.activeElement).toBe(trigger.element)
  })

  it('opens the blueprint editor with focus inside and closes it cleanly from body Escape', async () => {
    wrapper = mountView()
    await flushPromises()

    const trigger = wrapper.find('.exam-paper-row .btn-quiet')
    trigger.element.focus()
    await trigger.trigger('click')
    await flushPromises()

    const panel = wrapper.find('.drawer')
    expect(panel.exists()).toBe(true)
    expect(panel.element.contains(document.activeElement)).toBe(true)
    expect(document.activeElement.id).toBe('bp-negative')

    pressEscapeFromBody()
    await flushPromises()

    expect(wrapper.find('.drawer').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
  })

  it('asks before dropping blueprint edits from the cancel button', async () => {
    wrapper = mountView()
    await flushPromises()

    await wrapper.find('.exam-paper-row .btn-quiet').trigger('click')
    await flushPromises()
    await wrapper.find('.drawer-body > .btn.btn-sm').trigger('click')

    await wrapper.find('.drawer-foot .btn-quiet').trigger('click')

    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(true)
    expect(wrapper.find('.drawer').exists()).toBe(true)

    await wrapper.find('.discard-discard').trigger('click')
    await flushPromises()

    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(false)
    expect(wrapper.find('.drawer').exists()).toBe(false)
  })

  it('asks on Escape while dirty, and saving resets the dirty baseline', async () => {
    wrapper = mountView()
    await flushPromises()

    await wrapper.find('.exam-paper-row .btn-quiet').trigger('click')
    await flushPromises()
    await wrapper.find('.drawer-body > .btn.btn-sm').trigger('click')

    pressEscapeFromBody()
    await flushPromises()
    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(true)
    expect(wrapper.find('.drawer').exists()).toBe(true)

    await wrapper.find('.discard-save').trigger('click')
    await flushPromises()

    expect(saveBlueprint).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(false)
    expect(wrapper.find('.drawer').exists()).toBe(true)

    pressEscapeFromBody()
    await flushPromises()
    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(false)
    expect(wrapper.find('.drawer').exists()).toBe(false)
  })

  it('explains why starting an exam is disabled when no bank exists', async () => {
    listBanks.mockResolvedValue([])
    wrapper = mountView()
    await flushPromises()

    const reason = wrapper.find('.action-reason')
    expect(reason.exists()).toBe(true)
    expect(reason.text()).toBe(t('ep.exam.start_requires_bank'))
    expect(wrapper.find('.page-actions .btn-primary').attributes('disabled')).toBeDefined()
  })

  it('does not show the no-bank explanation while a bank is available', async () => {
    wrapper = mountView()
    await flushPromises()

    expect(wrapper.find('.action-reason').exists()).toBe(false)
    expect(wrapper.find('.page-actions .btn-primary').attributes('disabled')).toBeUndefined()
  })

  it('shows a retry control instead of the empty state when a request rejects', async () => {
    listBanks.mockRejectedValueOnce(new Error('boom'))
    wrapper = mountView()
    await flushPromises()

    const error = wrapper.find('.exam-load-error')
    expect(error.exists()).toBe(true)
    expect(error.text()).toContain(t('ep.common.load_failed'))

    const retry = error.find('.btn')
    expect(retry.exists()).toBe(true)
    expect(retry.text()).toBe(t('ep.common.retry'))

    expect(wrapper.text()).not.toContain(t('ep.exam.papers_empty'))
    expect(wrapper.text()).not.toContain(t('ep.exam.no_banks'))
  })

  it('re-runs the loader when retry is clicked', async () => {
    listBanks.mockRejectedValueOnce(new Error('boom'))
    wrapper = mountView()
    await flushPromises()
    expect(listBanks).toHaveBeenCalledTimes(1)

    await wrapper.find('.exam-load-error .btn').trigger('click')
    await flushPromises()

    expect(listBanks).toHaveBeenCalledTimes(2)
    expect(wrapper.find('.exam-load-error').exists()).toBe(false)
  })

  it('shows the server preview of the real paper before it may start', async () => {
    wrapper = mountView()
    await flushPromises()

    await wrapper.find('.page-actions .btn-primary').trigger('click')
    await flushPromises()

    expect(previewExam).toHaveBeenCalled()
    expect(previewExam.mock.calls.at(-1)[1]).toMatchObject({ bank_id: 'b1' })

    const panel = wrapper.find('[data-testid="exam-setup-preview"]')
    expect(panel.exists()).toBe(true)
    // Blueprint version, full score, per-section counts and fallback are the
    // facts the learner confirms (F02), so each one must be visible.
    expect(wrapper.find('[data-testid="exam-preview-version"]').text()).toContain('3')
    expect(wrapper.find('[data-testid="exam-preview-score"]').text()).toContain('5')
    expect(wrapper.find('[data-testid="exam-preview-sections"]').text()).toContain('4')
    expect(wrapper.find('[data-testid="exam-preview-fallback"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="exam-preview-time"]').text()).toContain('120')

    // The confirmation is required: without it the start stays disabled.
    const startButton = () => wrapper.findAll('.exam-setup-dialog .bank-actions button').at(-1)
    expect(startButton().attributes('disabled')).toBeDefined()

    await wrapper.find('[data-testid="exam-preview-confirm"]').setValue(true)
    await flushPromises()
    expect(startButton().attributes('disabled')).toBeUndefined()
  })

  it('starts with the confirmed fingerprint and the explicit time mode', async () => {
    startExam.mockResolvedValue({ id: 's-new', mode: 'EXAM' })
    wrapper = mountView()
    await flushPromises()

    await wrapper.find('.page-actions .btn-primary').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="exam-preview-confirm"]').setValue(true)
    await wrapper.find('#setup-untimed').setValue(true)
    await flushPromises()

    // Untimed is a confirmation item, not part of the paper fingerprint, so
    // toggling it must not trigger a second preview.
    expect(previewExam).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="exam-preview-time"]').text()).toContain(t('ep.exam.untimed_desc'))

    await wrapper.findAll('.exam-setup-dialog .bank-actions button').at(-1).trigger('click')
    await flushPromises()

    expect(startExam).toHaveBeenCalledTimes(1)
    const payload = startExam.mock.calls[0][1]
    expect(payload).toMatchObject({
      bank_id: 'b1',
      untimed: true,
      time_limit: 0,
      grace_seconds: 60,
      preview_fingerprint: 'fp-1',
    })
    expect(wrapper.emitted('mock-exam')).toBeTruthy()
  })

  it('adopts a changed paper and demands confirmation again instead of starting it', async () => {
    const fresh = { ...preview, blueprint_version: 4, selected_count: 4, fingerprint: 'fp-2' }
    startExam.mockRejectedValue({
      status: 409,
      code: 'PAPER_CHANGED',
      detail: 'paper changed',
      structuredDetail: { code: 'PAPER_CHANGED', preview: fresh },
    })
    wrapper = mountView()
    await flushPromises()

    await wrapper.find('.page-actions .btn-primary').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="exam-preview-confirm"]').setValue(true)
    await wrapper.findAll('.exam-setup-dialog .bank-actions button').at(-1).trigger('click')
    await flushPromises()

    // The start was refused; the dialog now describes the changed paper and the
    // confirmation has been reset, so a different paper cannot start silently.
    expect(wrapper.emitted('mock-exam')).toBeFalsy()
    expect(wrapper.find('[data-testid="exam-preview-changed"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="exam-preview-version"]').text()).toContain('4')
    expect(wrapper.find('[data-testid="exam-preview-confirm"]').element.checked).toBe(false)
    expect(wrapper.findAll('.exam-setup-dialog .bank-actions button').at(-1).attributes('disabled')).toBeDefined()
  })

  it('lists finished exams from their stored reports and re-exams the same profile', async () => {
    listSessionHistory.mockResolvedValue([historyRow])
    wrapper = mountView()
    await flushPromises()

    const rows = wrapper.findAll('.exam-history-row')
    expect(rows.length).toBe(1)
    expect(rows[0].text()).toContain('Bank One')
    expect(wrapper.find('[data-testid="exam-history-score"]').text()).toBe('60%')

    await rows[0].find('.btn-quiet').trigger('click')
    expect(push).toHaveBeenCalledWith('/exam/s-old')

    await rows[0].findAll('.list-side .btn').at(-1).trigger('click')
    await flushPromises()
    expect(wrapper.find('#setup-profile').element.value).toBe('p1')
  })

  it('marks an auto-collected and an untimed finished exam as such', async () => {
    listSessionHistory.mockResolvedValue([
      { ...historyRow, id: 's-auto', submitted_via: 'auto_deadline' },
      { ...historyRow, id: 's-untimed', untimed: true },
    ])
    wrapper = mountView()
    await flushPromises()

    const rows = wrapper.findAll('.exam-history-row')
    expect(rows[0].text()).toContain(t('ep.exam.auto_collected'))
    expect(rows[1].text()).toContain(t('ep.exam.untimed_short'))
  })
})
