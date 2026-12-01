import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import NotesView from '../../src/views/NotesView.vue'

vi.mock('../../src/api/questions', () => ({
  getQuestion: vi.fn(),
}))

vi.mock('../../src/api/assets', () => ({
  listAssets: vi.fn(),
  createAsset: vi.fn(),
  uploadAssetFile: vi.fn(),
  updateAsset: vi.fn(),
  deleteAsset: vi.fn(),
  fetchAssetBlob: vi.fn(),
}))

import { listAssets, updateAsset, fetchAssetBlob } from '../../src/api/assets'
import { getQuestion } from '../../src/api/questions'

const noteAsset = {
  id: 'a1',
  asset_type: 'NOTE',
  content: '原始笔记内容',
  file_name: null,
  created_at: '2026-11-11T08:00:00Z',
}

const fileAsset = {
  id: 'a2',
  asset_type: 'SUMMARY',
  content: 'PDF 提取出的文本',
  file_name: '复习资料.pdf',
  mime_type: 'application/pdf',
  created_at: '2026-11-11T09:00:00Z',
}

async function flush() {
  await new Promise(resolve => setTimeout(resolve, 0))
}

// The library keeps its search/type filter in the URL, so the view needs a
// real router to mount the way the app mounts it.
function notesRouter() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/notes', name: 'notes', component: { template: '<div />' } },
      { path: '/banks/:bankId/q/:questionId', name: 'question', component: { template: '<div />' } },
      { path: '/:pathMatch(.*)*', component: { template: '<div />' } },
    ],
  })
  router.push('/notes')
  return router
}

function mountNotes(options = {}) {
  return mount(NotesView, {
    props: { token: 't1' },
    global: { plugins: [notesRouter()] },
    ...options,
  })
}

describe('NotesView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listAssets.mockResolvedValue([noteAsset, fileAsset])
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:mock-url')
    globalThis.URL.revokeObjectURL = vi.fn()
  })

  it('edits and saves the selected note', async () => {
    updateAsset.mockResolvedValue({ ...noteAsset, content: '更新后的笔记内容' })

    const wrapper = mountNotes()
    await flush()

    expect(listAssets).toHaveBeenCalledWith('t1')
    await wrapper.find('.note-edit').trigger('click')

    const textarea = wrapper.find('.reader-edit-input')
    expect(textarea.exists()).toBe(true)
    await textarea.setValue('更新后的笔记内容')
    await wrapper.find('.reader-edit-actions .btn-primary').trigger('click')
    await flush()

    expect(updateAsset).toHaveBeenCalledWith('t1', 'a1', { content: '更新后的笔记内容' })
    expect(wrapper.find('.reader-edit-input').exists()).toBe(false)
    expect(wrapper.find('.reader-body').text()).toContain('更新后的笔记内容')
  })

  it('previews and downloads a stored reference file with auth-backed blobs', async () => {
    const fakeWindow = { location: { href: '' }, close: vi.fn() }
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(fakeWindow)
    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' })
    fetchAssetBlob.mockResolvedValue({ blob, mimeType: 'application/pdf' })

    const wrapper = mountNotes()
    await flush()
    await wrapper.findAll('.library-row')[1].trigger('click')

    await wrapper.find('.file-preview').trigger('click')
    await flush()
    expect(fetchAssetBlob).toHaveBeenCalledWith('t1', 'a2')
    expect(openSpy).toHaveBeenCalled()
    expect(fakeWindow.location.href).toBe('blob:mock-url')

    await wrapper.find('.file-download').trigger('click')
    await flush()
    expect(fetchAssetBlob).toHaveBeenCalledWith('t1', 'a2', { download: true })
    openSpy.mockRestore()
  })

  it('shows an error and closes the preview window when the file is unavailable', async () => {
    const fakeWindow = { location: { href: '' }, close: vi.fn() }
    vi.spyOn(window, 'open').mockReturnValue(fakeWindow)
    fetchAssetBlob.mockRejectedValue(new Error('资料文件不存在'))

    const wrapper = mountNotes()
    await flush()
    await wrapper.findAll('.library-row')[1].trigger('click')
    await wrapper.find('.file-preview').trigger('click')
    await flush()

    expect(fakeWindow.close).toHaveBeenCalled()
    expect(wrapper.find('.notice.bad').exists()).toBe(true)
    expect(wrapper.find('.notes-reader .notice.bad').exists()).toBe(true)
    expect(wrapper.text()).toContain('资料文件不存在')
  })

  it('asks before discarding an unsaved note when the reader closes', async () => {
    const wrapper = mountNotes()
    await flush()

    await wrapper.find('.library-row').trigger('click')
    await wrapper.find('.note-edit').trigger('click')
    await wrapper.find('.reader-edit-input').setValue('未保存的修改')

    await wrapper.find('.notes-reader-close').trigger('click')
    expect(wrapper.find('[data-testid="unsaved-edit-dialog"]').exists()).toBe(true)
    expect(wrapper.find('.notes-reader.is-open').exists()).toBe(true)
    expect(updateAsset).not.toHaveBeenCalled()

    const actions = wrapper.findAll('[data-testid="unsaved-edit-dialog"] .bank-actions button')
    await actions[1].trigger('click')
    expect(wrapper.find('[data-testid="unsaved-edit-dialog"]').exists()).toBe(false)
    expect(wrapper.find('.notes-reader.is-open').exists()).toBe(false)
    expect(updateAsset).not.toHaveBeenCalled()
  })

  it('keeps editing when the unsaved-change prompt is cancelled', async () => {
    const wrapper = mountNotes()
    await flush()

    await wrapper.find('.library-row').trigger('click')
    await wrapper.find('.note-edit').trigger('click')
    await wrapper.find('.reader-edit-input').setValue('未保存的修改')
    await wrapper.find('.notes-reader-close').trigger('click')

    const actions = wrapper.findAll('[data-testid="unsaved-edit-dialog"] .bank-actions button')
    await actions[0].trigger('click')
    expect(wrapper.find('[data-testid="unsaved-edit-dialog"]').exists()).toBe(false)
    expect(wrapper.find('.notes-reader.is-open').exists()).toBe(true)
    expect(wrapper.find('.reader-edit-input').element.value).toBe('未保存的修改')
  })

  it('opens the create-note dialog with focus inside, traps Escape and restores the trigger', async () => {
    const wrapper = mountNotes({ attachTo: document.body })
    await flush()

    const trigger = wrapper.find('.page-actions .btn-primary').element
    trigger.focus()
    await wrapper.find('.page-actions .btn-primary').trigger('click')
    await flush()

    const panel = document.querySelector('[data-testid="note-create-dialog"]')
    expect(panel).not.toBeNull()
    expect(panel.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).toBe(document.querySelector('#note-create-content'))

    // Escape must work even when focus has left the dialog (body).
    document.body.setAttribute('tabindex', '-1')
    document.body.focus()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flush()

    expect(document.querySelector('[data-testid="note-create-dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    wrapper.unmount()
    document.body.innerHTML = ''
  })

  it('does not let the create dialog and the dirty reader close each other', async () => {
    const wrapper = mountNotes({ attachTo: document.body })
    await flush()

    await wrapper.find('.library-row').trigger('click')
    await wrapper.find('.note-edit').trigger('click')
    await wrapper.find('.reader-edit-input').setValue('未保存的修改')

    await wrapper.find('.page-actions .btn-primary').trigger('click')
    await flush()

    // Opening the create dialog must not raise the reader's discard prompt.
    expect(document.querySelector('[data-testid="note-create-dialog"]')).not.toBeNull()
    expect(wrapper.find('[data-testid="unsaved-edit-dialog"]').exists()).toBe(false)

    document.body.setAttribute('tabindex', '-1')
    document.body.focus()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flush()

    // Dismissing the create dialog must not close the dirty reader either.
    expect(document.querySelector('[data-testid="note-create-dialog"]')).toBeNull()
    expect(wrapper.find('[data-testid="unsaved-edit-dialog"]').exists()).toBe(false)
    expect(wrapper.find('.notes-reader.is-open').exists()).toBe(true)
    expect(wrapper.find('.reader-edit-input').element.value).toBe('未保存的修改')

    wrapper.unmount()
    document.body.innerHTML = ''
  })

  it('saves before switching to another note', async () => {
    updateAsset.mockResolvedValue({ ...noteAsset, content: '切换前保存的内容' })

    const wrapper = mountNotes()
    await flush()

    await wrapper.findAll('.library-row')[0].trigger('click')
    await wrapper.find('.note-edit').trigger('click')
    await wrapper.find('.reader-edit-input').setValue('切换前保存的内容')
    await wrapper.findAll('.library-row')[1].trigger('click')

    expect(wrapper.find('[data-testid="unsaved-edit-dialog"]').exists()).toBe(true)
    const actions = wrapper.findAll('[data-testid="unsaved-edit-dialog"] .bank-actions button')
    await actions[2].trigger('click')
    await flush()

    expect(updateAsset).toHaveBeenCalledWith('t1', 'a1', { content: '切换前保存的内容' })
    expect(wrapper.find('[data-testid="unsaved-edit-dialog"]').exists()).toBe(false)
    expect(wrapper.find('.notes-reader-title').text()).toContain('PDF 提取出的文本')
    expect(wrapper.find('.reader-edit-input').exists()).toBe(false)
  })

  it('shows the linked question and links to it when the note is attached', async () => {
    listAssets.mockResolvedValue([{ ...noteAsset, id: 'linked', question_id: 'q9' }])
    getQuestion.mockResolvedValue({ id: 'q9', bank_id: 'b9', stem: '分页与索引的关系' })
    const wrapper = await mountNotes()
    await flush()

    await wrapper.find('.library-row').trigger('click')
    await flush()
    const block = wrapper.find('[data-testid="notes-linked-question"]')
    expect(block.exists()).toBe(true)
    expect(block.text()).toContain('分页与索引的关系')
    expect(block.find('a').attributes('href')).toContain('/banks/b9/q/q9')
    wrapper.unmount()
  })

  it('keeps the material and explains when the linked question is gone', async () => {
    listAssets.mockResolvedValue([{ ...noteAsset, id: 'linked', question_id: 'q9' }])
    getQuestion.mockRejectedValue({ status: 404, detail: 'question not found' })
    const wrapper = await mountNotes()
    await flush()

    await wrapper.find('.library-row').trigger('click')
    await flush()
    const block = wrapper.find('[data-testid="notes-linked-question"]')
    expect(block.exists()).toBe(true)
    expect(block.text()).toContain('question not found')
    expect(block.find('a').exists()).toBe(false)
    wrapper.unmount()
  })
})
