import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import QuestionEditModal from '../../src/components/QuestionEditModal.vue'
import { updateQuestion, getQuestion, getQuestionConflict, listQuestionVersions, refreshLearningState } from '../../src/api/questions'
import { useToast } from '../../src/composables/useToast'
import { setLocale } from '../../src/composables/useLocale.js'

vi.mock('../../src/api/questions', () => ({
  updateQuestion: vi.fn(),
  getQuestion: vi.fn(),
  getQuestionConflict: vi.fn(),
  listQuestionVersions: vi.fn(),
  refreshLearningState: vi.fn(),
}))

function makeQuestion(overrides = {}) {
  return {
    id: 'q1',
    version_id: 'v1',
    version_number: 1,
    stem: 'Original stem',
    type: 'SINGLE',
    options: [
      { key: 'A', content: 'Alpha' },
      { key: 'B', content: 'Beta' },
    ],
    answer: 'A',
    explanation: 'Original explanation',
    difficulty: 3,
    tags: ['math'],
    chapter_id: '',
    ...overrides,
  }
}

function mountModal(question = makeQuestion(), readOnly = false) {
  return mount(QuestionEditModal, {
    props: { show: true, question, chapters: [], readOnly, token: 'token' },
    attachTo: document.body,
    // AppDialog teleports to <body>; stubbing Teleport keeps the markup inside
    // the wrapper so the component contract stays queryable.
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

describe('QuestionEditModal', () => {
  let wrapper

  beforeEach(() => {
    document.body.innerHTML = ''
    vi.clearAllMocks()
    getQuestionConflict.mockResolvedValue({ has_conflict: false, conflict: null })
    listQuestionVersions.mockResolvedValue([])
    refreshLearningState.mockResolvedValue(null)
    useToast().clear()
    setLocale('en-US')
  })

  afterEach(() => {
    if (wrapper) wrapper.unmount()
    wrapper = null
    document.body.innerHTML = ''
    document.body.style.overflow = ''
  })

  it('offers history and renders keyboard-operable versions', async () => {
    listQuestionVersions.mockResolvedValue([
      { id: 'v1', version_number: 1, stem: 'Original stem', options: [], answer: 'A', explanation: '' },
      { id: 'v2', version_number: 2, stem: 'Newer stem', options: [], answer: 'B', explanation: '' },
    ])

    wrapper = mountModal()
    await wrapper.find('.modal-head-right .btn').trigger('click')
    await flushPromises()

    expect(listQuestionVersions).toHaveBeenCalledWith('token', 'q1')
    const rows = wrapper.findAll('.version-row')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('v2')
    expect(rows[0].attributes('tabindex')).toBe('0')
    expect(rows[0].attributes('role')).toBe('button')

    await rows[1].trigger('click')
    expect(wrapper.find('.version-preview').exists()).toBe(true)
    expect(wrapper.find('.version-stem').text()).toContain('Original stem')

    await wrapper.find('.version-preview .btn').trigger('click')
    await rows[0].trigger('keydown', { key: 'Enter' })
    expect(wrapper.find('.version-stem').text()).toContain('Newer stem')
  })

  it('keeps preview and delete controls as siblings with distinct accessible names', async () => {
    listQuestionVersions.mockResolvedValue([
      { id: 'v1', version_number: 1, stem: 'Original stem', options: [], answer: 'A', explanation: '' },
      { id: 'v2', version_number: 2, stem: 'Newer stem', options: [], answer: 'B', explanation: '' },
    ])

    wrapper = mountModal()
    await wrapper.find('.modal-head-right .btn').trigger('click')
    await flushPromises()

    const rows = wrapper.findAll('.version-row')
    expect(rows).toHaveLength(2)
    // The preview control names the version it opens.
    expect(rows[0].attributes('aria-label')).toContain('v2')
    expect(rows[1].attributes('aria-label')).toContain('v1')
    expect(rows[0].attributes('aria-label')).not.toBe(rows[1].attributes('aria-label'))

    // The delete control is a sibling, never nested inside the role=button row.
    const deleteButton = wrapper.find('[data-testid="version-delete"]')
    expect(deleteButton.exists()).toBe(true)
    expect(deleteButton.element.parentElement.classList.contains('version-row-group')).toBe(true)
    expect(rows[0].element.contains(deleteButton.element)).toBe(false)
    expect(rows[0].element.querySelector('button')).toBeNull()
  })

  it('parses tags separated by Chinese commas', async () => {
    updateQuestion.mockResolvedValue(makeQuestion({ version_number: 2 }))
    wrapper = mountModal()

    await wrapper.find('#edit-tags').setValue('math，science, art')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(updateQuestion.mock.calls[0][2].tags).toEqual(['math', 'science', 'art'])
  })

  it('edits a question in a bank with an active exam instead of hiding its answer (CR-26)', async () => {
    wrapper = mountModal(makeQuestion({
      answer: 'A',
      explanation: 'Because A.',
      locked_by_active_exam: true,
    }), false)

    // The bank-level lock is gone: the editor opens read-write and shows the
    // real answer/explanation, because only the exam session masks them.
    expect(wrapper.find('[data-testid="locked-question-note"]').exists()).toBe(false)
    expect(wrapper.find('#edit-answer').element.value).toBe('A')
    expect(wrapper.find('#edit-explanation').element.value).toBe('Because A.')
    expect(wrapper.find('#edit-answer').element.disabled).toBe(false)
  })

  it('offers to update current learning state only when the answer changes, default off', async () => {
    updateQuestion.mockResolvedValue(makeQuestion({ version_number: 2, answer: 'B' }))
    wrapper = mountModal()

    expect(wrapper.find('.regrade-choice').exists()).toBe(false)

    await wrapper.find('#edit-answer').setValue('B')
    expect(wrapper.find('.regrade-choice').exists()).toBe(true)
    expect(wrapper.find('.regrade-choice .check-row input').element.checked).toBe(false)
    expect(wrapper.find('.regrade-choice').text()).toContain('Update current learning state for the new answer')
    expect(wrapper.find('.regrade-choice').text()).toContain('Past scores and original judgements do not change')

    await wrapper.find('#edit-stem').setValue('Edited stem')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const payload = updateQuestion.mock.calls[0][2]
    expect(payload.regrade_history).toBeUndefined()
    expect(payload.apply_fsrs).toBeUndefined()
    expect(payload.answer).toBe('B')
    expect(refreshLearningState).not.toHaveBeenCalled()
  })

  it('refreshes current learning state as a separate request bound to the saved version', async () => {
    updateQuestion.mockResolvedValue(makeQuestion({ version_id: 'v2', version_number: 2, answer: 'B' }))
    refreshLearningState.mockResolvedValue({
      evaluated_any_attempts: true,
      changed_adjudications: true,
      wrong_state_changed: true,
      fsrs_status: 'not_requested',
      fsrs_replayed: false,
      fsrs_refused_reason: null,
    })
    wrapper = mountModal()

    await wrapper.find('#edit-answer').setValue('B')
    await wrapper.find('.regrade-choice .check-row input').setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    // The edit request itself never carries the refresh flag.
    expect(updateQuestion.mock.calls[0][2].regrade_history).toBeUndefined()
    expect(refreshLearningState).toHaveBeenCalledTimes(1)
    expect(refreshLearningState.mock.calls[0][1]).toBe('q1')
    // The refresh must name the version the edit created, so a concurrent
    // edit cannot silently change what the history is scored against.
    expect(refreshLearningState.mock.calls[0][2]).toEqual({
      apply_fsrs: false,
      expected_question_version_id: 'v2',
    })
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('recomputes the review schedule only when the nested option is enabled', async () => {
    updateQuestion.mockResolvedValue(makeQuestion({ version_id: 'v2', version_number: 2, answer: 'B' }))
    refreshLearningState.mockResolvedValue({
      evaluated_any_attempts: true,
      changed_adjudications: true,
      wrong_state_changed: true,
      fsrs_status: 'completed',
      fsrs_replayed: true,
      fsrs_refused_reason: null,
    })
    wrapper = mountModal()

    await wrapper.find('#edit-answer').setValue('B')
    await wrapper.find('.regrade-choice .check-row input').setValue(true)
    const nested = wrapper.findAll('.regrade-choice .check-row input')
    expect(nested).toHaveLength(2)
    await nested[1].setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(refreshLearningState.mock.calls[0][2]).toEqual({
      apply_fsrs: true,
      expected_question_version_id: 'v2',
    })
  })

  it('reports a refused FSRS replay without claiming the schedule was recomputed', async () => {
    updateQuestion.mockResolvedValue(makeQuestion({ version_id: 'v2', version_number: 2, answer: 'B' }))
    refreshLearningState.mockResolvedValue({
      evaluated_any_attempts: true,
      changed_adjudications: true,
      wrong_state_changed: true,
      fsrs_status: 'refused',
      fsrs_replayed: false,
      fsrs_refused_reason: 'missing_card_snapshot',
    })
    wrapper = mountModal()

    await wrapper.find('#edit-answer').setValue('B')
    await wrapper.find('.regrade-choice .check-row input').setValue(true)
    const nested = wrapper.findAll('.regrade-choice .check-row input')
    await nested[1].setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const { toasts } = useToast()
    expect(toasts.some(item => item.message.includes('review schedule was not recomputed'))).toBe(true)
  })

  it('does not claim a full recompute when only some learners were replayed', async () => {
    updateQuestion.mockResolvedValue(makeQuestion({ version_id: 'v2', version_number: 2, answer: 'B' }))
    refreshLearningState.mockResolvedValue({
      evaluated_any_attempts: true,
      changed_adjudications: true,
      wrong_state_changed: true,
      fsrs_status: 'partial',
      fsrs_replayed: false,
      fsrs_refused_reason: 'invalid_card_snapshot',
    })
    wrapper = mountModal()

    await wrapper.find('#edit-answer').setValue('B')
    await wrapper.find('.regrade-choice .check-row input').setValue(true)
    const nested = wrapper.findAll('.regrade-choice .check-row input')
    await nested[1].setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const { toasts } = useToast()
    expect(toasts.some(item => item.message.includes('some historical review data is incomplete'))).toBe(true)
    expect(toasts.some(item => item.message.includes('review schedule was not recomputed.'))).toBe(false)
  })

  it('keeps the dialog open with a retry when the content saved but the refresh failed', async () => {
    updateQuestion.mockResolvedValue(makeQuestion({ version_id: 'v2', version_number: 2, answer: 'B' }))
    refreshLearningState.mockRejectedValueOnce({
      status: 500,
      detail: { message: 'database is locked' },
    })
    wrapper = mountModal()

    await wrapper.find('#edit-answer').setValue('B')
    await wrapper.find('.regrade-choice .check-row input').setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    // The content edit succeeded, so it is reported; the dialog stays open.
    expect(wrapper.emitted('saved')?.[0]?.[0]?.learning_refresh_pending).toBe(true)
    expect(wrapper.emitted('close')).toBeUndefined()
    const notice = wrapper.find('[data-testid="refresh-learning-error"]')
    expect(notice.exists()).toBe(true)
    expect(notice.text()).toContain('Content saved')
    expect(notice.text()).toContain('database is locked')

    // Retrying re-posts the refresh against the same confirmed version and
    // never saves a second version.
    refreshLearningState.mockResolvedValueOnce({
      evaluated_any_attempts: true,
      changed_adjudications: true,
      wrong_state_changed: true,
      fsrs_status: 'not_requested',
      fsrs_replayed: false,
      fsrs_refused_reason: null,
    })
    await wrapper.find('.refresh-retry').trigger('click')
    await flushPromises()

    expect(updateQuestion).toHaveBeenCalledTimes(1)
    expect(refreshLearningState).toHaveBeenCalledTimes(2)
    expect(refreshLearningState.mock.calls[1][2]).toEqual({
      apply_fsrs: false,
      expected_question_version_id: 'v2',
    })
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('asks for a reload instead of retrying when the refresh target went stale', async () => {
    updateQuestion.mockResolvedValue(makeQuestion({ version_id: 'v2', version_number: 2, answer: 'B' }))
    refreshLearningState.mockRejectedValueOnce({
      status: 409,
      detail: { error: 'stale_question_version', message: 'The question has a newer version' },
    })
    wrapper = mountModal()

    await wrapper.find('#edit-answer').setValue('B')
    await wrapper.find('.regrade-choice .check-row input').setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const notice = wrapper.find('[data-testid="refresh-learning-error"]')
    expect(notice.exists()).toBe(true)
    expect(notice.text()).toContain('someone else updated this question')
    // Retrying the same stale version would just fail again.
    expect(wrapper.find('.refresh-retry').exists()).toBe(false)
    expect(wrapper.find('.refresh-reload').exists()).toBe(true)
  })

  it('does not claim a review-schedule recompute when no replay was requested', async () => {
    updateQuestion.mockResolvedValue(makeQuestion({ version_id: 'v2', version_number: 2, answer: 'B' }))
    refreshLearningState.mockResolvedValue({
      evaluated_any_attempts: true,
      changed_adjudications: true,
      wrong_state_changed: true,
      fsrs_status: 'not_requested',
      fsrs_replayed: false,
      fsrs_refused_reason: null,
    })
    wrapper = mountModal()

    await wrapper.find('#edit-answer').setValue('B')
    await wrapper.find('.regrade-choice .check-row input').setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const { toasts } = useToast()
    expect(toasts.some(item => /review schedule/i.test(item.message))).toBe(false)
  })

  it('keeps the conflict draft and can save it as a new branch', async () => {
    const conflictError = { status: 409, detail: { error: 'version_conflict', current_version_number: 2 } }
    updateQuestion.mockRejectedValueOnce(conflictError)
    updateQuestion.mockResolvedValueOnce({ ...makeQuestion({ version_number: 3 }), conflict: { id: 'c1' } })

    wrapper = mountModal()
    await wrapper.find('#edit-stem').setValue('My local draft')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('.conflict-actions').exists()).toBe(true)
    // The draft is still in the form; the conflict did not overwrite it.
    expect(wrapper.find('#edit-stem').element.value).toBe('My local draft')

    const branchButton = wrapper.find('.conflict-buttons .btn')
    await branchButton.trigger('click')
    await flushPromises()

    expect(updateQuestion).toHaveBeenCalledTimes(2)
    const branchPayload = updateQuestion.mock.calls[1][2]
    expect(branchPayload.allow_stale_branch).toBe(true)
    expect(branchPayload.reject_stale).toBe(false)
    expect(branchPayload.stem).toBe('My local draft')
    expect(wrapper.emitted('saved')?.[0]?.[0]?.conflict).toBeTruthy()
  })

  it('closes immediately when nothing changed', async () => {
    wrapper = mountModal()
    await flushPromises()

    await wrapper.find('.modal-footer .btn').trigger('click')

    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('closes a read-only viewer without a discard prompt', async () => {
    wrapper = mountModal(makeQuestion(), true)

    await wrapper.find('.modal-footer .btn').trigger('click')

    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(false)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('prompts before discarding an edited draft from the cancel button', async () => {
    wrapper = mountModal()
    await wrapper.find('#edit-stem').setValue('Edited stem')

    await wrapper.find('.modal-footer .btn').trigger('click')

    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(true)
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(wrapper.find('#edit-stem').element.value).toBe('Edited stem')

    await wrapper.find('.discard-discard').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('prompts on Escape and on the backdrop while dirty', async () => {
    wrapper = mountModal()
    await wrapper.find('#edit-stem').setValue('Edited stem')

    pressEscapeFromBody()
    await flushPromises()
    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(true)

    await wrapper.find('.discard-prompt-dialog .btn-quiet').trigger('click')
    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(false)
    expect(wrapper.emitted('close')).toBeUndefined()

    await wrapper.find('.app-dialog-scrim').trigger('click')
    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(true)
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('prompts from the header close control', async () => {
    wrapper = mountModal()
    await wrapper.find('#edit-stem').setValue('Edited stem')

    await wrapper.find('.app-dialog-close').trigger('click')

    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(true)
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('saves through the existing save path from the discard prompt', async () => {
    updateQuestion.mockResolvedValue(makeQuestion({ version_number: 2 }))
    wrapper = mountModal()
    await wrapper.find('#edit-stem').setValue('Edited stem')

    await wrapper.find('.app-dialog-close').trigger('click')
    await wrapper.find('.discard-save').trigger('click')
    await flushPromises()

    expect(updateQuestion).toHaveBeenCalledTimes(1)
    expect(updateQuestion.mock.calls[0][2].stem).toBe('Edited stem')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('rejects an empty stem from the discard prompt and keeps the dialog open', async () => {
    wrapper = mountModal()
    await wrapper.find('#edit-stem').setValue('')

    pressEscapeFromBody()
    await flushPromises()
    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(true)

    await wrapper.find('.discard-save').trigger('click')
    await flushPromises()

    // The same validation path as a normal save runs; nothing was submitted.
    expect(updateQuestion).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(true)
    const promptError = wrapper.find('.discard-prompt-dialog .discard-prompt-error')
    expect(promptError.exists()).toBe(true)
    expect(promptError.text()).toBe('Please enter the question content')
  })

  it('keeps the discard prompt open when the answer fails validation', async () => {
    wrapper = mountModal()
    await wrapper.find('#edit-stem').setValue('Edited stem')
    await wrapper.find('#edit-answer').setValue('')

    pressEscapeFromBody()
    await flushPromises()
    await wrapper.find('.discard-save').trigger('click')
    await flushPromises()

    expect(updateQuestion).not.toHaveBeenCalled()
    expect(wrapper.find('.discard-prompt-dialog').exists()).toBe(true)
    expect(wrapper.find('.discard-prompt-dialog .discard-prompt-error').text())
      .toBe('Answer cannot be empty and must match a valid option')
  })

  it('offers a retry when version history fails to load', async () => {
    listQuestionVersions
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce([
        { id: 'v1', version_number: 1, stem: 'Original stem', options: [], answer: 'A', explanation: '' },
      ])

    wrapper = mountModal()
    await wrapper.find('.modal-head-right .btn').trigger('click')
    await flushPromises()

    expect(wrapper.find('.version-error').exists()).toBe(true)
    expect(wrapper.text()).toContain('network down')

    const retry = wrapper.find('[data-testid="version-retry"]')
    expect(retry.exists()).toBe(true)
    expect(retry.text()).toBe('Retry')

    await retry.trigger('click')
    await flushPromises()

    expect(listQuestionVersions).toHaveBeenCalledTimes(2)
    expect(wrapper.find('.version-error').exists()).toBe(false)
    expect(wrapper.findAll('.version-row')).toHaveLength(1)
  })
})
