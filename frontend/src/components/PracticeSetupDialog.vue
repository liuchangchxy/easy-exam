<template>
  <AppDialog
    :open="open"
    :title="t('ep.brush.preset_title')"
    panel-class="practice-setup-dialog"
    data-testid="practice-setup-dialog"
    @close="close"
  >
    <div class="setup-body">
      <p class="setup-intro">{{ t('ep.brush.preset_intro') }}</p>

      <div v-if="error" class="notice bad" role="alert">
        <LinearIcon name="alert" :size="15" /><span>{{ error }}</span>
      </div>

      <section class="setup-section">
        <div class="setup-label">{{ t('ep.brush.preset_section') }}</div>
        <div class="chip-row" role="group" :aria-label="t('ep.brush.preset_section')">
          <button
            v-for="preset in PRESETS"
            :key="preset.key"
            type="button"
            class="chip"
            :class="{ 'is-on': config.preset === preset.key }"
            :aria-pressed="config.preset === preset.key"
            :data-preset="preset.key"
            @click="choosePreset(preset.key)"
          >
            {{ t(preset.labelKey) }}
          </button>
        </div>
      </section>

      <section class="setup-section">
        <div class="setup-label">{{ t('ep.brush.scope_section') }}</div>
        <div class="setup-banks" role="group" :aria-label="t('ep.brush.scope_banks')">
          <label v-for="bank in banks" :key="bank.id" class="setup-bank">
            <input
              type="checkbox"
              :checked="config.bank_ids.includes(bank.id)"
              :value="bank.id"
              @change="toggleBank(bank.id)"
            />
            <span class="setup-bank-name">{{ bank.name }}</span>
            <span class="setup-bank-count mono">{{ bank.question_count || 0 }}</span>
          </label>
          <div v-if="!banks.length" class="tiny dim">{{ t('ep.today.banks_empty') }}</div>
        </div>
        <div class="setup-grid">
          <label class="field">
            <span class="label">{{ t('ep.brush.scope_chapters') }}</span>
            <select v-model="chapterId" class="select" :disabled="!chapters.length" data-testid="setup-chapter">
              <option value="">{{ t('ep.brush.scope_all_chapters') }}</option>
              <option v-for="chapter in chapterList" :key="chapter.id" :value="chapter.id">
                {{ '—'.repeat(chapter.depth) }}{{ chapter.label }}
              </option>
            </select>
          </label>
          <label class="field">
            <span class="label">{{ t('ep.brush.scope_tags') }}</span>
            <select v-model="tagId" class="select" :disabled="!tags.length" data-testid="setup-tag">
              <option value="">{{ t('ep.brush.scope_all_tags') }}</option>
              <option v-for="tag in tags" :key="tag.id" :value="tag.id">{{ tag.name }}</option>
            </select>
          </label>
          <label class="field">
            <span class="label">{{ t('ep.brush.scope_type') }}</span>
            <select v-model="type" class="select" data-testid="setup-type">
              <option v-for="option in TYPE_FILTERS" :key="option.key" :value="option.key">{{ t(option.labelKey) }}</option>
            </select>
          </label>
          <label class="field">
            <span class="label">{{ t('ep.brush.scope_difficulty') }}</span>
            <select v-model="difficulty" class="select" data-testid="setup-difficulty">
              <option value="">{{ t('ep.brush.scope_all_difficulty') }}</option>
              <option v-for="option in difficultyOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="label">{{ t('ep.brush.scope_count_label') }}</span>
            <select v-model.number="config.total_questions" class="select" data-testid="setup-count">
              <option :value="0">{{ t('ep.brush.scope_count_all') }}</option>
              <option v-for="value in countOptions" :key="value" :value="value">{{ t('ep.brush.mode_count', { count: value }) }}</option>
            </select>
          </label>
          <label class="field">
            <span class="label">{{ t('ep.brush.order_section') }}</span>
            <select v-model="config.order" class="select" data-testid="setup-order">
              <option v-for="option in ORDERS" :key="option.key" :value="option.key">{{ t(option.labelKey) }}</option>
            </select>
          </label>
        </div>
        <div class="setup-summary" data-testid="setup-summary">
          <span :class="{ 'is-empty': !previewing && !previewFailed && !scopeCount }">
            <template v-if="previewing">{{ t('ep.brush.scope_loading') }}</template>
            <template v-else-if="previewFailed">{{ t('ep.brush.scope_unavailable') }}</template>
            <template v-else>{{ t('ep.brush.scope_count', { count: scopeCount }) }}</template>
          </span>
          <span v-if="isReviewPreset" class="tiny dim">{{ t('ep.brush.config_review_note') }}</span>
          <span v-else-if="scopeCount && config.total_questions" class="tiny dim">
            {{ t('ep.brush.mode_count', { count: previewStartCount }) }}
          </span>
        </div>
        <p v-if="!previewing && !previewFailed && !scopeCount" class="setup-empty" role="status">{{ t('ep.brush.config_scope_empty') }}</p>
      </section>

      <section class="setup-section">
        <div class="setup-label">{{ t('ep.brush.answer_feedback_section') }}</div>
        <div class="setup-grid">
          <label class="field">
            <span class="label">{{ t('ep.brush.answer_section') }}</span>
            <select v-model="config.answer_mode" class="select" data-testid="setup-answer-mode">
              <option v-for="option in ANSWER_MODES" :key="option.key" :value="option.key">{{ t(option.labelKey) }}</option>
            </select>
          </label>
          <label class="field">
            <span class="label">{{ t('ep.brush.feedback_section') }}</span>
            <select v-model="config.feedback" class="select" data-testid="setup-feedback">
              <option v-for="option in FEEDBACK_MODES" :key="option.key" :value="option.key">{{ t(option.labelKey) }}</option>
            </select>
          </label>
        </div>
        <div class="setup-timer">
          <label class="setup-switch">
            <input v-model="config.timer" type="checkbox" data-testid="setup-timer" />
            <span class="setup-switch-body">
              <span class="setup-switch-title">{{ t('ep.brush.timer_section') }}</span>
              <span class="setup-switch-desc">{{ t('ep.brush.timer_desc') }}</span>
            </span>
          </label>
          <select v-if="config.timer" v-model.number="config.time_limit" class="select setup-minutes" data-testid="setup-time-limit">
            <option :value="0">{{ t('ep.brush.timer_none') }}</option>
            <option :value="10">{{ t('ep.brush.timer_minutes', { minutes: 10 }) }}</option>
            <option :value="15">{{ t('ep.brush.timer_minutes', { minutes: 15 }) }}</option>
            <option :value="20">{{ t('ep.brush.timer_minutes', { minutes: 20 }) }}</option>
            <option :value="30">{{ t('ep.brush.timer_minutes', { minutes: 30 }) }}</option>
          </select>
        </div>
      </section>
    </div>

    <template #foot>
      <button type="button" class="btn btn-quiet" @click="close">{{ t('ep.brush.config_cancel') }}</button>
      <button
        type="button"
        class="btn btn-primary"
        data-testid="setup-start"
        :disabled="!canStart || starting"
        @click="submit"
      >{{ starting ? t('ep.common.loading') : t('ep.brush.config_start') }}</button>
    </template>
  </AppDialog>

  <StartStudyPanel
    :show="showBlocked"
    :sessions="blockedSessions"
    :busy="starting"
    @continue="continueBlocked"
    @end-and-start="endBlockedAndStart"
    @cancel="closeBlocked"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppDialog from './AppDialog.vue'
import LinearIcon from './LinearIcon.vue'
import StartStudyPanel from './StartStudyPanel.vue'
import { useLocale } from '../composables/useLocale.js'
import { useStartStudy } from '../composables/useStartStudy.js'
import { listChapters, listTags } from '../api/banks'
import { previewSession } from '../api/practice'
import {
  PRESETS,
  ORDERS,
  ANSWER_MODES,
  FEEDBACK_MODES,
  TYPE_FILTERS,
  presetConfig,
  sessionPayload,
} from '../domain/brushHome.js'
import { chapterOptions, tagOptions } from '../domain/scopeFilters.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  token: { type: String, required: true },
  banks: { type: Array, default: () => [] },
  initialPreset: { type: String, default: 'custom' },
  initialBankIds: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:open', 'started'])

const router = useRouter()
const { t } = useLocale()

const config = ref(presetConfig('custom', { bank_ids: [] }))
const chapterId = ref('')
const tagId = ref('')
const type = ref('')
const difficulty = ref('')
const starting = ref(false)
const previewing = ref(false)
const previewFailed = ref(false)
const previewCount = ref(0)
const previewSelectedCount = ref(0)
const error = ref('')
const chaptersByBank = ref({})
const tagsByBank = ref({})
const loaded = ref({})

const showBlocked = ref(false)
const blockedSessions = ref([])
let blockedPayload = null

const {
  start: startStudy,
  continueSession,
  endAndStart,
  pending: startPending,
} = useStartStudy(() => props.token)

const countOptions = [10, 20, 30, 50]
const difficultyOptions = computed(() => [1, 2, 3, 4, 5].map(value => ({
  value,
  label: t('ep.difficulty.' + value),
})))

const selectedBanks = computed(() => props.banks.filter(bank => config.value.bank_ids.includes(bank.id)))
const chapters = computed(() => selectedBanks.value.flatMap(bank => chaptersByBank.value[bank.id] || []))
const tags = computed(() => tagOptions(selectedBanks.value.flatMap(bank => tagsByBank.value[bank.id] || [])))
const chapterList = computed(() => chapterOptions(chapters.value, selectedBanks.value))

const scope = computed(() => ({
  chapter_ids: chapterId.value ? [chapterId.value] : [],
  tag_ids: tagId.value ? [tagId.value] : [],
  types: type.value ? [type.value] : [],
  difficulties: difficulty.value ? [Number(difficulty.value)] : [],
}))

/**
 * The count is the server's, not the bank's size: a review preset draws from
 * its own candidate set (due / mistakes / weak), so counting every question in
 * the bank would promise more than the session will hold. Preview resolves the
 * same plan creation uses (preset → scope → allow-list → truncation), which is
 * what keeps this number and the started session identical.
 */
const scopeCount = computed(() => previewCount.value)

const previewStartCount = computed(() => {
  const limit = Number(config.value.total_questions) || 0
  const base = previewSelectedCount.value || previewCount.value
  return limit > 0 ? Math.min(base, limit) : base
})

const isReviewPreset = computed(() => ['due', 'mistakes', 'weak'].includes(config.value.scope))

const canStart = computed(() => {
  if (!selectedBanks.value.length || previewing.value) return false
  // An unavailable count must not start: a number the server never confirmed
  // is not a promise the configurator is allowed to make.
  if (previewFailed.value) return false
  return scopeCount.value > 0
})

watch(() => props.open, async open => {
  if (!open) return
  reset()
  await ensureData()
}, { immediate: true })

watch([() => config.value.bank_ids, () => config.value.preset, () => config.value.total_questions, chapterId, tagId, type, difficulty], async () => {
  syncScopeIntoConfig()
  if (!props.open) return
  await ensureData()
}, { deep: true })

function syncScopeIntoConfig() {
  config.value.chapter_ids = chapterId.value ? [chapterId.value] : []
  config.value.tag_ids = tagId.value ? [tagId.value] : []
  config.value.types = type.value ? [type.value] : []
  config.value.difficulties = difficulty.value ? [Number(difficulty.value)] : []
}

/**
 * Two things are needed before a count can be trusted: the chapter/tag options
 * for the selected banks, and the server's preview. Options are cached per bank
 * for the dialog's lifetime; the preview is re-asked whenever the plan inputs
 * change, and a stale answer from an earlier selection is discarded.
 */
async function ensureData() {
  // Fetching the chapter/tag options is itself a network wait, and the count
  // cannot be answered before it. Mark the summary as pending first: showing
  // "0 题" while the server has not been asked would read as an empty scope
  // and disable start for a paper that is not empty.
  previewing.value = true
  previewFailed.value = false
  await ensureOptions()
  await refreshPreview()
}

async function ensureOptions() {
  const ids = selectedBanks.value.map(bank => bank.id)
  const missing = ids.filter(id => !loaded.value[id])
  if (!missing.length) return
  const results = await Promise.allSettled(missing.map(async id => {
    const [chapterRows, tagRows] = await Promise.all([
      listChapters(props.token, id).catch(() => []),
      listTags(props.token, id).catch(() => []),
    ])
    return { id, chapters: chapterRows, tags: tagRows }
  }))
  for (const result of results) {
    if (result.status !== 'fulfilled') continue
    const { id, chapters: chapterRows, tags: tagRows } = result.value
    chaptersByBank.value = { ...chaptersByBank.value, [id]: Array.isArray(chapterRows) ? chapterRows : [] }
    tagsByBank.value = { ...tagsByBank.value, [id]: Array.isArray(tagRows) ? tagRows : [] }
    loaded.value = { ...loaded.value, [id]: true }
  }
  // A stale selection from a deselected bank must not filter the new scope.
  if (chapterId.value && !chapters.value.some(chapter => chapter.id === chapterId.value)) chapterId.value = ''
  if (tagId.value && !tags.value.some(tag => tag.id === tagId.value)) tagId.value = ''
}

let previewToken = 0

async function refreshPreview() {
  const banks = selectedBanks.value.map(bank => bank.id)
  if (!banks.length) {
    previewing.value = false
    previewFailed.value = false
    previewCount.value = 0
    previewSelectedCount.value = 0
    return
  }
  const request = ++previewToken
  previewing.value = true
  previewFailed.value = false
  syncScopeIntoConfig()
  try {
    const result = await previewSession(props.token, previewPayload(banks))
    if (request !== previewToken) return
    previewCount.value = Number(result?.count) || 0
    previewSelectedCount.value = Number(result?.selected_count) || 0
  } catch (err) {
    if (request !== previewToken) return
    // No number is better than an invented one: the start stays disabled until
    // the server can answer.
    previewCount.value = 0
    previewSelectedCount.value = 0
    previewFailed.value = true
  } finally {
    if (request === previewToken) previewing.value = false
  }
}

function previewPayload(banks) {
  const payload = sessionPayload({
    bankIds: banks,
    presetKey: config.value.preset,
    config: config.value,
  })
  if (config.value.total_questions) payload.total_questions = Number(config.value.total_questions)
  return payload
}

function reset() {
  const base = presetConfig(props.initialPreset || 'custom')
  base.bank_ids = props.initialBankIds.length
    ? [...props.initialBankIds]
    : props.banks.map(bank => bank.id)
  base.total_questions = 0
  config.value = base
  chapterId.value = ''
  tagId.value = ''
  type.value = ''
  difficulty.value = ''
  error.value = ''
  starting.value = false
  previewing.value = false
  previewFailed.value = false
  previewCount.value = 0
  previewSelectedCount.value = 0
  previewToken += 1
  chaptersByBank.value = {}
  tagsByBank.value = {}
  loaded.value = {}
}

function choosePreset(key) {
  const current = config.value
  const scopeKey = presetConfig(key)
  config.value = {
    ...current,
    preset: key,
    mode: scopeKey.mode,
    scope: scopeKey.scope,
    order: key === 'recite' ? current.order : scopeKey.order,
    answer_mode: key === 'recite' ? 'RECITE' : current.answer_mode === 'RECITE' ? 'SOLO' : current.answer_mode,
    feedback: key === 'recite' ? 'DEFERRED' : current.feedback === 'DEFERRED' ? 'INSTANT' : current.feedback,
  }
}

function toggleBank(bankId) {
  const set = new Set(config.value.bank_ids)
  if (set.has(bankId)) set.delete(bankId)
  else set.add(bankId)
  config.value.bank_ids = [...set]
}

function navigateToSession(session) {
  if (!session?.id) return
  router.push(session.mode === 'EXAM' ? `/exam/${session.id}` : `/practice/${session.id}`)
}

async function submit() {
  if (!canStart.value || starting.value) return
  starting.value = true
  error.value = ''
  syncScopeIntoConfig()
  // Creation uses the same payload builder the preview used: the number shown
  // and the paper started are resolved from one plan, not two.
  const payload = previewPayload(config.value.bank_ids)
  const result = await startStudy(payload, { navigate: navigateToSession })
  starting.value = false
  if (result?.blocked?.length) {
    blockedSessions.value = result.blocked
    blockedPayload = payload
    showBlocked.value = true
    return
  }
  if (result?.error) {
    error.value = result.error.detail || result.error.message || t('ep.common.load_failed')
    return
  }
  emit('started', result?.session || null)
  emit('update:open', false)
}

function close() {
  if (starting.value) return
  emit('update:open', false)
}

function closeBlocked() {
  showBlocked.value = false
  blockedSessions.value = []
  blockedPayload = null
}

function continueBlocked() {
  const [session] = blockedSessions.value
  closeBlocked()
  continueSession(session, navigateToSession)
  emit('update:open', false)
}

async function endBlockedAndStart() {
  const sessions = blockedSessions.value
  const payload = blockedPayload
  closeBlocked()
  const result = await endAndStart(sessions, payload, navigateToSession)
  if (result?.error) error.value = result.error.detail || result.error.message || ''
  else emit('update:open', false)
}

defineExpose({ submit, config, canStart, scopeCount })
</script>

<style scoped>
.setup-body { display: flex; flex-direction: column; gap: 20px; }
.setup-intro { font-size: 12.5px; line-height: 1.7; color: var(--ink-3); }
.setup-section { display: flex; flex-direction: column; gap: 10px; }
.setup-label {
  font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase;
  color: var(--ink-3);
}
.setup-banks {
  display: flex; flex-wrap: wrap; gap: 6px;
  border: 1px solid var(--line); padding: 8px;
}
.setup-bank {
  display: inline-flex; align-items: center; gap: 7px;
  padding: 5px 9px; border: 1px solid transparent; font-size: 12.5px; cursor: pointer;
}
.setup-bank:hover { border-color: var(--line); }
.setup-bank input { accent-color: var(--brand); }
.setup-bank-count { color: var(--ink-3); font-size: 11.5px; }
.setup-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 14px; }
.setup-summary {
  display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap;
  border-top: 1px solid var(--line); padding-top: 10px;
  font-size: 13px; font-weight: 500;
}
.setup-summary .is-empty { color: var(--bad); }
.setup-empty { font-size: 12.5px; color: var(--bad); }
.setup-timer { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.setup-switch { display: inline-flex; align-items: flex-start; gap: 9px; cursor: pointer; }
.setup-switch input { margin-top: 3px; accent-color: var(--brand); }
.setup-switch-body { display: flex; flex-direction: column; gap: 2px; }
.setup-switch-title { font-size: 13px; }
.setup-switch-desc { font-size: 12px; color: var(--ink-3); }
.setup-minutes { width: 150px; }

@media (max-width: 640px) {
  .setup-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
