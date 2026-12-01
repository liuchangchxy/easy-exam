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
          <select v-model="chapterPath" class="input" data-testid="practice-setup-chapter">
            <option value="">{{ t('ep.today.setup_all_chapters') }}</option>
            <option v-for="chapter in chapterOptions" :key="chapter.path" :value="chapter.path">
              {{ chapter.path }}（{{ chapter.count }}）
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
          <span class="label">{{ t('ep.today.setup_count') }}</span>
          <select v-model.number="count" class="input" data-testid="practice-setup-count">
            <option v-for="size in [5, 10, 20, 50]" :key="size" :value="size">{{ size }}</option>
            <option :value="0">{{ t('ep.today.setup_count_all') }}</option>
          </select>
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
import { listBankQuestionsContent, listChapters } from '../api/banks'
import { formatQuestionTypeName } from '../domain/exam'
import { chapterOptionCounts, chapterPaths, selectPracticeQuestions, shuffleQuestions } from '../domain/practiceScope'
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
const chapterPath = ref('')
const questionType = ref('')
const difficulty = ref('')
const tag = ref('')
const count = ref(10)
const order = ref('seq')
const questionsByBank = ref({})
const chaptersByBank = ref({})
const loading = ref(false)
const error = ref('')

const allQuestions = computed(() => selectedBankIds.value.flatMap(id => questionsByBank.value[id] || []))
const availableQuestions = computed(() => selectPracticeQuestions(allQuestions.value, {
  chapterPath: chapterPath.value,
  questionType: questionType.value,
  difficulty: difficulty.value,
  tag: tag.value,
}))

const chapterOptions = computed(() => selectedBankIds.value.flatMap(id => {
  const rows = chaptersByBank.value[id] || []
  const paths = chapterPaths(rows)
  const questions = questionsByBank.value[id] || []
  return chapterOptionCounts(
    questions.map(item => ({ ...item, chapter_path: item.chapter_path || paths.get(item.chapter_id) || '' })),
    rows,
  )
}))

const typeOptions = computed(() => {
  const types = new Set(allQuestions.value.map(item => item.type).filter(Boolean))
  return [...types].sort().map(value => ({ value, label: formatQuestionTypeName(value) }))
})

const tagOptions = computed(() => {
  const map = new Map()
  for (const item of allQuestions.value) {
    for (const name of item.tags || []) map.set(name, (map.get(name) || 0) + 1)
  }
  return [...map.entries()].map(([name, countValue]) => ({ name, count: countValue })).sort((a, b) => b.count - a.count)
})

const selectedIds = computed(() => {
  const list = order.value === 'random' ? shuffleQuestions(availableQuestions.value) : availableQuestions.value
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
        listBankQuestionsContent(props.token, bankId),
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
  emit('start', {
    bank_id: selectedBankIds.value[0],
    bank_ids: [...selectedBankIds.value],
    mode: 'PRACTICE',
    question_ids: selectedIds.value,
    config: {
      scope: {
        bank_ids: [...selectedBankIds.value],
        chapter_path: chapterPath.value || null,
        type: questionType.value || null,
        difficulty: difficulty.value || null,
        tag: tag.value || null,
        order: order.value,
      },
    },
  })
}

watch(() => props.open, async open => {
  if (!open) return
  error.value = ''
  chapterPath.value = ''
  questionType.value = ''
  difficulty.value = ''
  tag.value = ''
  count.value = 10
  order.value = 'seq'
  const available = props.banks.map(bank => bank.id)
  const preferred = props.initialBankId && available.includes(props.initialBankId) ? props.initialBankId : available[0]
  selectedBankIds.value = preferred ? [preferred] : []
  await loadBanks(selectedBankIds.value)
}, { immediate: true })

watch(selectedBankIds, ids => { void loadBanks(ids) })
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
