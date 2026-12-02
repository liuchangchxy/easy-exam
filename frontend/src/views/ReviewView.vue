<template>
  <div class="review-page" data-testid="review-queue">
    <div class="page-head">
      <div class="page-head-main">
        <div class="page-eyebrow">{{ t('ep.nav.study') }}</div>
        <h1 class="page-title">{{ t('ep.review.title') }}</h1>
        <p class="page-sub">{{ t(currentTab.desc) }}</p>
      </div>
      <div class="page-actions">
        <router-link class="btn" to="/diagnosis">{{ t('ep.nav.diagnosis') }}</router-link>
        <button v-if="filteredRows.length" type="button" class="btn btn-primary" :disabled="starting" @click="startAll">
          <LinearIcon name="play" :size="14" />{{ startAllLabel }}
        </button>
      </div>
    </div>

    <div class="tabs" role="tablist" :aria-label="t('ep.review.title')">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        class="tab"
        role="tab"
        :aria-selected="activeTab === tab.key"
        :class="{ 'is-active': activeTab === tab.key }"
        :data-testid="'review-tab-' + tab.key"
        @click="selectTab(tab.key)"
      >
        {{ t(tab.label) }}<span class="count">{{ tab.count }}</span>
      </button>
    </div>

    <div v-if="notice" class="notice bad review-notice">
      <LinearIcon name="alert" :size="15" /><span>{{ notice }}</span>
    </div>

    <div v-if="loading" class="skeleton-rows">
      <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>
    </div>

    <div v-else-if="loadError" class="notice bad review-notice review-load-error" role="alert">
      <LinearIcon name="alert" :size="15" />
      <span>{{ t('ep.common.load_failed') }}</span>
      <button type="button" class="btn btn-sm" @click="load">{{ t('ep.common.retry') }}</button>
    </div>

    <template v-else>
      <div class="toolbar review-toolbar review-toolbar-bar">
        <label class="search-box review-queue-search">
          <LinearIcon name="search" :size="14" />
          <input
            v-model="query"
            class="input"
            type="search"
            data-testid="review-queue-search"
            :placeholder="t('ep.review.search_placeholder')"
            :aria-label="t('ep.review.search_placeholder')"
          />
        </label>
        <label class="review-scope">
          <span class="small dim">{{ t('ep.review.filter_bank') }}</span>
          <select v-model="bankFilter" class="select" data-testid="review-queue-scope">
            <option value="all">{{ t('ep.review.filter_bank') }}</option>
            <option v-for="bank in banks" :key="bank.id" :value="bank.id">{{ bank.name }}</option>
          </select>
        </label>
        <label v-if="activeTab === 'excluded' && filteredRows.length" class="review-check review-check-all">
          <input type="checkbox" :checked="allSelected" @change="toggleSelectAll" />
          <span>{{ t('ep.review.select_all') }}</span>
        </label>
        <div class="spacer"></div>
        <button
          v-if="activeTab === 'excluded'"
          type="button"
          class="btn btn-sm"
          :disabled="!selectedIds.size || restoring"
          @click="restoreSelected"
        >
          {{ t('ep.review.restore_selected', { count: selectedIds.size }) }}
        </button>
        <span class="small dim">{{ t('ep.review.queue_count', { count: filteredRows.length }) }}</span>
      </div>

      <div v-if="groups.length" class="review-groups review-queue">
        <section v-for="group in groups" :key="group.bank_id" class="panel review-group">
          <div class="panel-head review-group-head">
            <div class="review-group-title">
              <span class="panel-title">{{ group.bank_name }}</span>
              <span class="tag plain">{{ t('ep.banks.questions', { count: group.items.length }) }}</span>
            </div>
            <button
              v-if="activeTab !== 'excluded'"
              type="button"
              class="btn btn-sm"
              :disabled="starting"
              @click="startGroup(group)"
            >
              {{ t('ep.review.start_bank') }}
            </button>
          </div>
          <div class="list">
            <div v-for="item in group.items" :key="item.question_id" class="list-row review-row review-queue-row" :data-key="`${item.bank_id}::${item.question_id}`">
              <label v-if="activeTab === 'excluded'" class="review-check">
                <input type="checkbox" :checked="selectedIds.has(item.question_id)" @change="toggleSelected(item.question_id)" />
              </label>
              <span class="qtype mono">{{ typeLabel(item.type) }}</span>
              <span class="list-main">
                <span class="qrow-stem">{{ item.stem }}</span>
                <span class="list-meta">
                  <span v-for="tag in (item.tags || []).slice(0, 2)" :key="tag" class="tag plain">{{ tag }}</span>
                  <span v-if="item.mistake_count" class="tag warn">{{ item.mistake_count }}×</span>
                  <span v-if="item.is_due || item.due_at" class="tag brand">{{ t('ep.review.tab_due') }}</span>
                  <span v-if="item.is_weak_flagged" class="tag">{{ t('ep.review.weak') }}</span>
                  <span v-if="item.flagged_at" class="dim">{{ formatDate(item.flagged_at) }}</span>
                </span>
              </span>
              <span class="list-side review-row-actions">
                <template v-if="activeTab === 'excluded'">
                  <button type="button" class="btn btn-sm" @click="restore(item.question_id)">{{ t('ep.review.restore') }}</button>
                </template>
                <template v-else>
                  <select
                    v-if="activeTab === 'mistakes'"
                    class="select cause-select"
                    :value="item.mistake_cause || ''"
                    :aria-label="t('ep.review.filter_cause')"
                    @change="setCause(item, $event.target.value)"
                  >
                    <option value="">{{ t('ep.review.cause_unknown') }}</option>
                    <option v-for="cause in causes" :key="cause.key" :value="cause.key">{{ cause.label }}</option>
                  </select>
                  <button type="button" class="btn btn-sm review-queue-start" :disabled="starting" @click="startOne(item)">
                    {{ t('ep.review.review_one') }}
                  </button>
                  <button
                    v-if="activeTab === 'weak'"
                    type="button"
                    class="btn btn-sm btn-quiet"
                    @click="unmarkWeakItem(item)"
                  >
                    {{ t('ep.review.unmark_weak') }}
                  </button>
                </template>
                <router-link class="icon-btn sm" :to="questionLink(item)" :aria-label="t('ep.review.open_question')">
                  <LinearIcon name="arrow-right" :size="15" />
                </router-link>
              </span>
            </div>
          </div>
        </section>
      </div>

      <div v-else class="empty">
        <div class="empty-mark"><LinearIcon :name="emptyIcon" :size="26" /></div>
        <div class="empty-title">{{ t(currentTab.empty) }}</div>
        <div class="empty-desc">{{ t(currentTab.emptyHint) }}</div>
      </div>
    </template>

    <StartStudyPanel
      :show="showStartPanel"
      :sessions="blockedSessions"
      :busy="starting"
      @continue="continueBlocked"
      @end-and-start="endBlockedAndStart"
      @cancel="closeStartPanel"
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import LinearIcon from '../components/LinearIcon.vue'
import { useLocale } from '../composables/useLocale.js'
import { listBanks } from '../api/banks'
import { listDueMistakes, listMistakes, listWeakMistakes, updateMistakeCause as updateMistakeCauseApi } from '../api/mistakes'
import { listKills, unkillQuestion } from '../api/kills'
import { unmarkWeak } from '../api/learning'
import { useStartStudy } from '../composables/useStartStudy.js'
import StartStudyPanel from '../components/StartStudyPanel.vue'
import { readQueryEnum, readQueryString, replaceQueryState } from '../utils/routeQuery.js'

const props = defineProps({ token: { type: String, required: true } })
const emit = defineEmits(['start-session'])
const route = useRoute()
const router = useRouter()
const { t } = useLocale()

const TABS = [
  { key: 'due', label: 'ep.review.tab_due', desc: 'ep.review.due_desc', empty: 'ep.review.due_empty', emptyHint: 'ep.review.due_empty_hint', mode: 'FSRS', icon: 'check' },
  { key: 'mistakes', label: 'ep.review.tab_mistakes', desc: 'ep.review.mistakes_desc', empty: 'ep.review.mistakes_empty', emptyHint: 'ep.review.mistakes_empty_hint', mode: 'MISTAKE', icon: 'alert' },
  { key: 'weak', label: 'ep.review.weak', desc: 'ep.review.weak_desc', empty: 'ep.review.weak_empty', emptyHint: 'ep.review.weak_empty_hint', mode: 'WEAK', icon: 'target' },
  { key: 'excluded', label: 'ep.review.tab_excluded', desc: 'ep.review.excluded_desc', empty: 'ep.review.excluded_empty', emptyHint: 'ep.review.excluded_empty_hint', mode: 'ELIMINATION', icon: 'archive' },
]
const TAB_ALIASES = { killed: 'excluded', all: 'due', diagnosis: 'due' }
const TAB_KEYS = ['due', 'mistakes', 'weak', 'excluded', 'killed', 'all', 'diagnosis']
const QUERY_DEFAULTS = { tab: 'due', bank: '', q: '' }

const banks = ref([])
const dueReviews = ref([])
const mistakes = ref([])
const weakList = ref([])
const killed = ref([])
const loading = ref(true)
const loadError = ref(false)
const notice = ref('')
const restoring = ref(false)
const activeTab = ref(resolveTab(route.query))
const bankFilter = ref(readQueryString(route.query?.bank) || readQueryString(route.query?.scope) || 'all')
const query = ref(readQueryString(route.query?.q))
const selectedIds = ref(new Set())

const currentTab = computed(() => TABS.find(tab => tab.key === activeTab.value) || TABS[0])

const sourceRows = computed(() => {
  const source = activeTab.value === 'due' ? dueReviews.value
    : activeTab.value === 'mistakes' ? mistakes.value
      : activeTab.value === 'weak' ? weakList.value
        : killed.value
  return source.map(item => ({
    ...item,
    tags: Array.isArray(item.tags) ? item.tags : [],
  }))
})

const filteredRows = computed(() => {
  let list = sourceRows.value
  if (bankFilter.value !== 'all') list = list.filter(item => item.bank_id === bankFilter.value)
  const needle = query.value.trim().toLowerCase()
  if (needle) {
    list = list.filter(item => {
      if (String(item.stem || '').toLowerCase().includes(needle)) return true
      if (String(item.question_id || '').toLowerCase().includes(needle)) return true
      return item.tags.some(tag => String(tag).toLowerCase().includes(needle))
    })
  }
  return list
})

const groups = computed(() => {
  const map = new Map()
  for (const item of filteredRows.value) {
    const key = item.bank_id || 'unknown'
    if (!map.has(key)) map.set(key, { bank_id: key, bank_name: bankName(key), items: [] })
    map.get(key).items.push(item)
  }
  return [...map.values()]
})

const tabs = computed(() => TABS.map(tab => ({
  ...tab,
  count: tab.key === 'due' ? dueReviews.value.length
    : tab.key === 'mistakes' ? mistakes.value.length
      : tab.key === 'weak' ? weakList.value.length
        : killed.value.length,
})))

const causes = computed(() => [
  { key: '审题遗漏', label: t('ep.review.cause_oversight') },
  { key: '概念欠缺', label: t('ep.review.cause_concept') },
  { key: '思路不熟', label: t('ep.review.cause_thinking') },
  { key: '陷阱诱导', label: t('ep.review.cause_trap') },
  { key: '计算错误', label: t('ep.review.cause_calculation') },
  { key: '其他手误', label: t('ep.review.cause_typo') },
])

const emptyIcon = computed(() => currentTab.value.icon)
const allSelected = computed(() => filteredRows.value.length > 0 && selectedIds.value.size === filteredRows.value.length)
const startAllLabel = computed(() => activeTab.value === 'excluded'
  ? t('ep.review.start_excluded', { count: filteredRows.value.length })
  : t('ep.review.start_all', { count: filteredRows.value.length }))

function resolveTab(queryObject) {
  // Older links carry ?source=; keep them landing on the matching P3 view.
  const source = readQueryString(queryObject?.source)
  if (source === 'weak') return 'weak'
  if (source === 'killed') return 'excluded'
  if (source === 'mistakes' || source === 'due' || source === 'excluded') return source
  const raw = readQueryEnum(queryObject?.tab, TAB_KEYS, '')
  return TAB_ALIASES[raw] || raw || 'due'
}

function bankName(id) {
  return banks.value.find(bank => bank.id === id)?.name || t('ep.common.none')
}

function typeLabel(type) {
  const key = String(type || '').toLowerCase()
  const map = { single: 'single', multi: 'multi', judge: 'judge', fill: 'fill', essay: 'essay', qa: 'essay', short_answer: 'essay', subjective: 'essay' }
  return t('ep.question_types.' + (map[key] || 'single'))
}

function formatDate(value) {
  return String(value || '').slice(0, 10)
}

function questionLink(item) {
  return `/banks/${item.bank_id}/q/${item.question_id}`
}

function syncQuery(patch) {
  replaceQueryState(router, route.query, patch, QUERY_DEFAULTS)
}

function selectTab(key) {
  activeTab.value = key
  selectedIds.value = new Set()
  if (query.value) {
    query.value = ''
    syncQuery({ tab: key, q: '' })
    return
  }
  syncQuery({ tab: key })
}

function toggleSelected(questionId) {
  const next = new Set(selectedIds.value)
  if (next.has(questionId)) next.delete(questionId)
  else next.add(questionId)
  selectedIds.value = next
}

function toggleSelectAll() {
  selectedIds.value = allSelected.value
    ? new Set()
    : new Set(filteredRows.value.map(item => item.question_id))
}

async function load() {
  loading.value = true
  loadError.value = false
  notice.value = ''
  const results = await Promise.allSettled([
    listBanks(props.token),
    listDueMistakes(props.token),
    listMistakes(props.token),
    listKills(props.token),
    listWeakMistakes(props.token),
  ])
  const [bankRes, dueRes, mistakeRes, killRes, weakRes] = results
  loadError.value = [bankRes, dueRes, mistakeRes, killRes, weakRes].some(result => result.status === 'rejected')
  banks.value = bankRes.status === 'fulfilled' ? (bankRes.value || []) : []
  dueReviews.value = dueRes.status === 'fulfilled' ? (dueRes.value || []) : []
  mistakes.value = mistakeRes.status === 'fulfilled' ? (mistakeRes.value || []) : []
  killed.value = killRes.status === 'fulfilled' ? (killRes.value || []) : []
  weakList.value = weakRes.status === 'fulfilled' ? (weakRes.value || []) : []
  if (bankFilter.value !== 'all' && !banks.value.some(bank => bank.id === bankFilter.value)) {
    bankFilter.value = 'all'
    syncQuery({ bank: '' })
  }
  // Older links used ?scope=; migrate them to ?bank= so a refresh keeps working.
  if (readQueryString(route.query?.scope)) {
    syncQuery({ bank: bankFilter.value === 'all' ? '' : bankFilter.value, scope: '' })
  }
  loading.value = false
}

// One start entry for every button; session stacking is decided in one place.
const { start: startStudy, continueSession, endAndStart, pending: startPending } = useStartStudy(() => props.token)
const showStartPanel = ref(false)
const blockedSessions = ref([])
let blockedPayload = null

const starting = computed(() => startPending.value)

function navigateToSession(session) {
  emit('start-session', session)
}

async function start(mode, bankId, questionIds, bankIds = null) {
  if (!bankId || !questionIds?.length || starting.value) return
  notice.value = ''
  const payload = { bank_id: bankId, mode, question_ids: questionIds }
  if (Array.isArray(bankIds) && bankIds.length > 1) payload.bank_ids = bankIds
  const result = await startStudy(payload, { navigate: navigateToSession })
  if (result?.blocked?.length) {
    blockedSessions.value = result.blocked
    blockedPayload = payload
    showStartPanel.value = true
  } else if (result?.error) {
    notice.value = result.error?.detail || result.error?.message || ''
  }
}

function startAll() {
  const list = filteredRows.value
  if (!list.length) return
  const bankIds = [...new Set(list.map(item => item.bank_id).filter(Boolean))]
  start(currentTab.value.mode, bankIds[0], list.map(item => item.question_id), bankIds)
}

function startGroup(group) {
  start(currentTab.value.mode, group.bank_id, group.items.map(item => item.question_id))
}

function startOne(item) {
  start(currentTab.value.mode, item.bank_id, [item.question_id])
}

function closeStartPanel() {
  showStartPanel.value = false
  blockedSessions.value = []
  blockedPayload = null
}

function continueBlocked() {
  const [session] = blockedSessions.value
  closeStartPanel()
  if (session) continueSession(session, navigateToSession)
}

async function endBlockedAndStart() {
  const sessions = blockedSessions.value
  const payload = blockedPayload
  showStartPanel.value = false
  blockedSessions.value = []
  blockedPayload = null
  if (!payload) return
  const result = await endAndStart(sessions, payload, navigateToSession)
  if (result?.error) notice.value = result.error?.detail || result.error?.message || ''
}

async function restore(questionId) {
  try {
    await unkillQuestion(props.token, questionId)
    killed.value = killed.value.filter(item => item.question_id !== questionId)
    const next = new Set(selectedIds.value)
    next.delete(questionId)
    selectedIds.value = next
    notice.value = t('ep.review.restore_done')
  } catch (err) {
    notice.value = err.detail || err.message
  }
}

async function restoreSelected() {
  const ids = [...selectedIds.value]
  if (!ids.length || restoring.value) return
  restoring.value = true
  const results = await Promise.allSettled(ids.map(id => unkillQuestion(props.token, id)))
  const restored = ids.filter((_, index) => results[index].status === 'fulfilled')
  killed.value = killed.value.filter(item => !restored.includes(item.question_id))
  selectedIds.value = new Set()
  restoring.value = false
  const failed = ids.length - restored.length
  notice.value = failed
    ? t('ep.review.restore_partial', { restored: restored.length, failed })
    : t('ep.review.restore_done')
}

async function unmarkWeakItem(item) {
  try {
    await unmarkWeak(props.token, item.question_id)
    weakList.value = weakList.value.filter(row => row.question_id !== item.question_id)
    notice.value = t('ep.review.unmark_weak_done')
  } catch (err) {
    notice.value = err.detail || err.message
  }
}

async function setCause(item, cause) {
  const previous = item.mistake_cause || ''
  item.mistake_cause = cause
  try {
    await updateMistakeCauseApi(props.token, item.question_id, cause)
  } catch (err) {
    item.mistake_cause = previous
    notice.value = err.detail || err.message
  }
}

let queryTimer = null
watch(query, () => {
  if (queryTimer) clearTimeout(queryTimer)
  queryTimer = setTimeout(() => syncQuery({ q: query.value.trim() }), 250)
})

watch(bankFilter, value => {
  syncQuery({ bank: value === 'all' ? '' : value })
})

watch(() => [route.query?.tab, route.query?.source, route.query?.bank, route.query?.scope, route.query?.q], () => {
  const nextTab = resolveTab(route.query)
  if (nextTab !== activeTab.value) {
    activeTab.value = nextTab
    selectedIds.value = new Set()
  }
  const nextBank = readQueryString(route.query?.bank) || readQueryString(route.query?.scope) || 'all'
  if (nextBank !== bankFilter.value) bankFilter.value = nextBank
  const nextQuery = readQueryString(route.query?.q)
  if (nextQuery !== query.value.trim()) query.value = nextQuery
})

onBeforeUnmount(() => {
  if (queryTimer) clearTimeout(queryTimer)
})

onMounted(load)
</script>

<style scoped>
.review-page { padding-top: 0; }
.review-workspace { width: 100%; max-width: 100%; min-width: 0; }
.review-hub-main,
.review-hub-rail { min-width: 0; }
.review-page .page-eyebrow,
.review-page .panel-title { font-size: 12px; }
.review-page .tag,
.review-page .rule-label,
.review-page .hint,
.review-page .stat-cap,
.review-page .list-meta,
.review-page .section-note { font-size: 12px; }
.review-notice { margin-top: 16px; }
.review-load-error .btn { margin-left: auto; flex: none; }
.review-layout { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 56px; margin-top: 24px; align-items: start; }
.review-main { min-width: 0; }
.review-single { margin-top: 18px; }
.review-stats { margin-bottom: 20px; }
.review-rail { border-left: 1px solid var(--line); padding: 4px 0 0 22px; }
.rail-block + .rail-block { margin-top: 26px; }
.rail-title { font-size: 12px; font-weight: 600; letter-spacing: .06em; color: var(--ink-2); }
.rail-note { margin: 7px 0 12px; font-size: 12px; line-height: 1.7; color: var(--ink-3); }
.review-toolbar { border-top: 0; margin-top: 0; }
.review-queue-toolbar { flex-wrap: wrap; gap: 12px; }
.review-queue-row { align-items: flex-start; }
.review-reason-tag { margin-left: 2px; }
.review-queue-search { flex: 0 1 220px; min-width: 140px; }
.review-scope { display: inline-flex; align-items: center; gap: 8px; flex: none; }
.review-scope .select { height: 32px; font-size: 12px; }
.review-reason-chip .count { margin-left: 6px; font-family: var(--font-mono); font-size: 12px; color: var(--ink-4); font-weight: 400; }
.due-row, .mistake-row { align-items: flex-start; }
.qtype { font-size: 12px; letter-spacing: .04em; color: var(--ink-3); width: 52px; flex: none; padding-top: 3px; }
.qrow-stem {
  display: block;
  font-family: var(--font-serif);
  font-size: 14.5px;
  line-height: 1.7;
  color: var(--ink);
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.mistake-actions { gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
.cause-select { height: 32px; font-size: 12px; width: 112px; }
.diagnosis-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 32px; margin: 4px 0 24px; }
.diagnosis-daily .daily-bars { display: flex; flex-direction: column; gap: 9px; padding: 16px 0 4px; }
.daily-bar-row { display: grid; grid-template-columns: 42px minmax(0, 1fr) 84px; gap: 10px; align-items: center; }
.daily-date { font-size: 11px; color: var(--ink-3); }
.daily-track { height: 6px; background: var(--surface-2, rgba(0,0,0,.06)); border-radius: 2px; overflow: hidden; }
.daily-track i { display: block; height: 100%; background: var(--brand); border-radius: 2px; }
.daily-meta { font-size: 11px; color: var(--ink-3); text-align: right; }
.rank, .day-no { font-size: 12px; color: var(--ink-4); width: 28px; flex: none; }
.plan-row .list-side { margin-left: 12px; }
@media (max-width: 1280px) {
  .review-layout { gap: 40px; }
}
@media (max-width: 1100px) {
  .review-layout { grid-template-columns: minmax(0, 1fr); gap: 28px; }
  .review-rail {
    border-left: 0;
    border-top: 1px solid var(--line-strong);
    padding: 20px 0 0;
  }
}
@media (max-width: 900px) {
  .diagnosis-grid { grid-template-columns: minmax(0, 1fr); gap: 20px; }
  .review-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .mistake-row { flex-wrap: wrap; }
  .mistake-actions { width: 100%; justify-content: flex-start; padding-left: 52px; }
  .cause-select { width: 104px; }
  .review-page .page-actions .btn { width: 100%; }
}

.review-toolbar-bar { flex-wrap: wrap; gap: 12px; margin-top: 16px; }
.review-groups { display: flex; flex-direction: column; gap: 18px; margin-top: 18px; }
.review-group { padding: 0; overflow: hidden; }
.review-group-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--line); }
.review-group-title { display: flex; align-items: center; gap: 10px; min-width: 0; }
.review-group-title .panel-title { font-family: var(--font-serif); font-size: 16px; }
.review-row { align-items: flex-start; gap: 10px; }
.review-row-actions { gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
.review-check { display: inline-flex; align-items: center; gap: 7px; flex: none; font-size: 12px; color: var(--ink-3); }
.review-check input { width: 16px; height: 16px; accent-color: var(--brand); }
.review-check-all { padding: 4px 0; }
.review-row .cause-select { width: 108px; }
@media (max-width: 640px) {
  /* Keep the stem on its own line: a full-width action bar must wrap below
     it instead of squeezing the reading column to zero. */
  .review-row { flex-wrap: wrap; }
  .review-row .list-main { flex: 1 1 calc(100% - 64px); }
  .review-row-actions { width: 100%; justify-content: flex-start; padding-left: 0; }
  .review-toolbar-bar { align-items: stretch; }
  .review-queue-search { flex: 1 1 100%; }
}
</style>
