<template>
  <AppDialog
    :open="open"
    :title="t('ep.today.setup_title')"
    panel-class="practice-setup-dialog"
    style="--app-dialog-width: 620px"
    initial-focus=".practice-setup-start"
    data-testid="practice-setup"
    @close="emit('close')"
  >
    <div class="practice-setup">
      <div class="field">
        <span class="label">{{ t('ep.today.setup_banks') }}</span>
        <div class="practice-setup-chips">
          <button
            v-for="bank in banks"
            :key="bank.id"
            type="button"
            class="chip"
            :class="{ 'is-on': selectedBankIds.includes(bank.id) }"
            :data-testid="`practice-setup-bank-${bank.id}`"
            @click="toggleBank(bank.id)"
          >{{ bank.name }}</button>
        </div>
      </div>

      <div class="practice-setup-grid">
        <label class="field">
          <span class="label">{{ t('ep.today.setup_chapter') }}</span>
          <select v-model="chapterKey" class="input" data-testid="practice-setup-chapter">
            <option value="">{{ t('ep.today.setup_all_chapters') }}</option>
            <option v-for="chapter in chapterOptions" :key="chapter.key" :value="chapter.key">
              {{ chapter.label }}（{{ chapter.count }}）
            </option>
          </select>
        </label>

        <label class="field">
          <span class="label">{{ t('ep.today.setup_type') }}</span>
          <select v-model="questionType" class="input" data-testid="practice-setup-type">
            <option value="">{{ t('ep.today.setup_all_types') }}</option>
            <option v-for="type in typeOptions" :key="type.value" :value="type.value">{{ type.label }}</option>
          </select>
        </label>

        <label class="field">
          <span class="label">{{ t('ep.today.setup_difficulty') }}</span>
          <select v-model="difficulty" class="input" data-testid="practice-setup-difficulty">
            <option value="">{{ t('ep.today.setup_all_difficulties') }}</option>
            <option v-for="level in [1, 2, 3, 4, 5]" :key="level" :value="String(level)">{{ level }}</option>
          </select>
        </label>

        <label class="field">
          <span class="label">{{ t('ep.today.setup_tag') }}</span>
          <select v-model="tag" class="input" data-testid="practice-setup-tag">
            <option value="">{{ t('ep.today.setup_all_tags') }}</option>
            <option v-for="item in tagOptions" :key="item.name" :value="item.name">{{ item.name }}（{{ item.count }}）</option>
          </select>
        </label>

        <label class="field">
          <span class="label">{{ t('ep.today.setup_state') }}</span>
          <select v-model="studyState" class="input" data-testid="practice-setup-state">
            <option value="">{{ t('ep.today.setup_state_all') }}</option>
            <option value="new">{{ t('ep.today.setup_state_new') }}</option>
            <option value="mistake">{{ t('ep.today.setup_state_mistake') }}</option>
            <option value="weak">{{ t('ep.today.setup_state_weak') }}</option>
          </select>
        </label>

        <label class="field">
          <span class="label">{{ t('ep.today.setup_count') }}</span>
          <input v-model.number="count" type="number" min="0" class="input" data-testid="practice-setup-count" />
          <span class="hint">{{ t('ep.today.setup_count_free_hint') }}</span>
        </label>

        <label class="field">
          <span class="label">{{ t('ep.today.setup_order') }}</span>
          <select v-model="order" class="input" data-testid="practice-setup-order">
            <option value="seq">{{ t('ep.today.setup_order_seq') }}</option>
            <option value="random">{{ t('ep.today.setup_order_random') }}</option>
          </select>
        </label>
      </div>

      <p class="practice-setup-avail" data-testid="practice-setup-available">
        {{ availableText }}
      </p>
      <p v-if="error" class="notice bad" role="alert">{{ error }}</p>
    </div>

    <template #foot>
      <button type="button" class="btn btn-quiet" @click="emit('close')">{{ t('ep.common.cancel') }}</button>
      <button
        type="button"
        class="btn btn-primary practice-setup-start"
        data-testid="practice-setup-start"
        :disabled="!selectedIds.length"
        @click="startPractice"
      >{{ t('ep.today.setup_start') }}</button>
    </template>
  </AppDialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import AppDialog from './AppDialog.vue'
import { listPracticeQuestions, listChapters } from '../api/banks'
import { formatQuestionTypeName } from '../domain/exam'
import { chapterOptionList, chapterPaths, matchesStudyState, selectPracticeQuestions, shuffleQuestions, sortQuestionsByChapter } from '../domain/practiceScope'
import { useLocale } from '../composables/useLocale'

const props = defineProps({
  open: { type: Boolean, default: false },
  token: { type: String, default: '' },
  banks: { type: Array, default: () => [] },
  initialBankId: { type: String, default: '' },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'start'])
const { t } = useLocale()

const selectedBankIds = ref([])
// Chapter identity is `${bankId}::${chapterId}`. The display path is only a
// label, so two banks with the same chapter names never share a selection.
const chapterKey = ref('')
const questionType = ref('')
const studyState = ref('')
const difficulty = ref('')
const tag = ref('')
const count = ref(10)
const order = ref('seq')
const questionsByBank = ref({})
const chaptersByBank = ref({})
const loading = ref(false)
const error = ref('')

const bankName = bankId => props.banks.find(bank => bank.id === bankId)?.name || ''

const allQuestions = computed(() => selectedBankIds.value.flatMap(id =>
  (questionsByBank.value[id] || []).map(item => ({ ...item, bank_id: item.bank_id || id }))
))

// The state filter narrows the pool before chapters, types and tags, so every
// count and the available total describe questions the session can actually
// draw from.
const stateScopedByBank = computed(() => {
  const map = {}
  for (const id of selectedBankIds.value) {
    map[id] = (questionsByBank.value[id] || []).filter(item => matchesStudyState(item, studyState.value))
  }
  return map
})

const poolQuestions = computed(() => selectedBankIds.value.flatMap(id =>
  (stateScopedByBank.value[id] || []).map(item => ({ ...item, bank_id: item.bank_id || id }))
))

const chapterOptions = computed(() => {
  const manyBanks = selectedBankIds.value.length > 1
  return selectedBankIds.value.flatMap(bankId => {
    const rows = chaptersByBank.value[bankId] || []
    const questions = stateScopedByBank.value[bankId] || []
    return chapterOptionList(questions, rows).map(option => ({
      key: `${bankId}::${option.chapter_id}`,
      bankId,
      chapterId: option.chapter_id,
      chapterIds: option.ids,
      count: option.count,
      label: manyBanks ? `${bankName(bankId)} · ${option.path}` : option.path,
    }))
  })
})

const chapterSelection = computed(() =>
  chapterKey.value ? chapterOptions.value.find(option => option.key === chapterKey.value) || null : null
)

const availableQuestions = computed(() => selectPracticeQuestions(poolQuestions.value, {
  chapterIds: chapterSelection.value?.chapterIds || null,
  chapterBankId: chapterSelection.value?.bankId || '',
  questionType: questionType.value,
  difficulty: difficulty.value,
  tag: tag.value,
}))

const typeOptions = computed(() => {
  const types = new Set(poolQuestions.value.map(item => item.type).filter(Boolean))
  return [...types].sort().map(value => ({ value, label: formatQuestionTypeName(value) }))
})

const tagOptions = computed(() => {
  const map = new Map()
  for (const item of poolQuestions.value) {
    for (const name of item.tags || []) map.set(name, (map.get(name) || 0) + 1)
  }
  return [...map.entries()].map(([name, countValue]) => ({ name, count: countValue })).sort((a, b) => b.count - a.count)
})

const chapterPathLookup = computed(() => {
  const map = new Map()
  for (const bankId of selectedBankIds.value) {
    const paths = chapterPaths(chaptersByBank.value[bankId] || [])
    for (const [chapterId, path] of paths) map.set(`${bankId}::${chapterId}`, path)
  }
  return map
})

const selectedIds = computed(() => {
  const list = order.value === 'random'
    ? shuffleQuestions(availableQuestions.value)
    : sortQuestionsByChapter(availableQuestions.value, chapterPathLookup.value)
  return (count.value > 0 ? list.slice(0, count.value) : list).map(item => item.id)
})

const availableText = computed(() => {
  if (loading.value) return t('ep.common.loading')
  return availableQuestions.value.length
    ? t('ep.today.setup_available', { count: availableQuestions.value.length })
    : t('ep.today.setup_empty')
})

function toggleBank(bankId) {
  if (selectedBankIds.value.includes(bankId)) {
    if (selectedBankIds.value.length === 1) return
    selectedBankIds.value = selectedBankIds.value.filter(id => id !== bankId)
  } else {
    selectedBankIds.value = [...selectedBankIds.value, bankId]
  }
}

async function loadBanks(ids) {
  if (!props.token || !ids.length) return
  loading.value = true
  error.value = ''
  try {
    await Promise.all(ids.map(async bankId => {
      if (questionsByBank.value[bankId]) return
      const [questions, chapters] = await Promise.all([
        listPracticeQuestions(props.token, bankId),
        listChapters(props.token, bankId),
      ])
      questionsByBank.value = { ...questionsByBank.value, [bankId]: Array.isArray(questions) ? questions : [] }
      chaptersByBank.value = { ...chaptersByBank.value, [bankId]: Array.isArray(chapters) ? chapters : [] }
    }))
  } catch (err) {
    error.value = err?.detail || err?.message || ''
  } finally {
    loading.value = false
  }
}

function startPractice() {
  if (!selectedIds.value.length) return
  const chapter = chapterSelection.value
  emit('start', {
    bank_id: selectedBankIds.value[0],
    bank_ids: [...selectedBankIds.value],
    mode: 'PRACTICE',
    question_ids: selectedIds.value,
    config: {
      scope: {
        bank_ids: [...selectedBankIds.value],
        chapter_bank_id: chapter?.bankId || null,
        chapter_ids: chapter ? [...chapter.chapterIds] : null,
        type: questionType.value || null,
        difficulty: difficulty.value || null,
        tag: tag.value || null,
        study_state: studyState.value || null,
        order: order.value,
      },
    },
  })
}

watch(() => props.open, async open => {
  if (!open) return
  error.value = ''
  chapterKey.value = ''
  questionType.value = ''
  studyState.value = ''
  difficulty.value = ''
  tag.value = ''
  count.value = 10
  order.value = 'seq'
  // Reopening must reflect the bank as it is now: a cached range would keep
  // offering questions that were deleted, archived, excluded or re-chaptered.
  questionsByBank.value = {}
  chaptersByBank.value = {}
  const available = props.banks.map(bank => bank.id)
  const preferred = props.initialBankId && available.includes(props.initialBankId) ? props.initialBankId : available[0]
  selectedBankIds.value = preferred ? [preferred] : []
  await loadBanks(selectedBankIds.value)
}, { immediate: true })

watch(selectedBankIds, ids => {
  void loadBanks(ids)
  // A chapter from a deselected bank must not silently keep filtering the pool.
  const selectedBank = chapterKey.value.split('::')[0]
  if (chapterKey.value && !ids.includes(selectedBank)) chapterKey.value = ''
})

// If a refreshed chapter list no longer contains the choice (deleted or
// emptied chapter), fall back to the whole bank instead of an invisible filter.
watch(chapterOptions, options => {
  if (chapterKey.value && !options.some(option => option.key === chapterKey.value)) chapterKey.value = ''
})
</script>

<style scoped>
.practice-setup { display: flex; flex-direction: column; gap: 16px; }
.practice-setup-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.practice-setup-chips .chip {
  border: 1px solid var(--line);
  background: transparent;
  color: var(--ink-2);
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 13px;
  cursor: pointer;
}
.practice-setup-chips .chip.is-on { border-color: var(--ink); background: var(--ink); color: var(--paper); }
.practice-setup-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
.practice-setup-avail { margin: 0; font-size: 13px; color: var(--ink-3); }
@media (max-width: 640px) {
  .practice-setup-grid { grid-template-columns: 1fr; }
}
</style>
