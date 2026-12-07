<template>
  <div class="diagnosis-page">
    <div class="page-head">
      <div class="page-head-main">
        <div class="page-eyebrow">{{ t('ep.review.title') }}</div>
        <h1 class="page-title">{{ t('ep.diagnosis.title') }}</h1>
        <p class="page-sub">{{ t('ep.diagnosis.sub') }}</p>
      </div>
      <div class="page-actions">
        <router-link class="btn" to="/review">{{ t('ep.diagnosis.back') }}</router-link>
      </div>
    </div>

    <div v-if="loading" class="skeleton-rows">
      <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>
    </div>

    <div v-else-if="loadError" class="notice bad diagnosis-notice" role="alert">
      <LinearIcon name="alert" :size="15" />
      <span>{{ t('ep.common.load_failed') }}</span>
      <button type="button" class="btn btn-sm" @click="load">{{ t('ep.common.retry') }}</button>
    </div>

    <template v-else>
      <section class="diagnosis-section">
        <div class="section-head">
          <h2 class="section-title">{{ t('ep.diagnosis.progress_title') }}</h2>
          <span class="section-note">{{ t('ep.diagnosis.progress_note') }}</span>
        </div>
        <template v-if="hasTrend">
          <div class="diagnosis-chart">
            <svg :viewBox="`0 0 ${chart.width} ${chart.height}`" role="img" :aria-label="t('ep.diagnosis.progress_title')">
              <line v-for="line in chart.grid" :key="line.y" :x1="34" :x2="592" :y1="line.y" :y2="line.y" class="chart-grid" />
              <text v-for="line in chart.grid" :key="'l' + line.y" :x="26" :y="line.y + 4" class="chart-axis" text-anchor="end">{{ line.label }}</text>
              <polyline
                v-for="(segment, index) in chart.segments.filter(item => item.length > 1)"
                :key="'s' + index"
                :points="segment.map(point => `${point.x},${point.y}`).join(' ')"
                class="chart-line"
              />
              <circle
                v-for="point in chart.points.filter(item => !item.empty)"
                :key="point.key"
                :cx="point.x"
                :cy="point.y"
                r="3.4"
                class="chart-dot"
              />
              <text v-for="point in chart.points" :key="'x' + point.key" :x="point.x" :y="178" class="chart-axis" text-anchor="middle">{{ point.label }}</text>
            </svg>
          </div>
          <div class="chart-legend">
            <span><b>{{ totalAttempts }}</b> {{ t('ep.diagnosis.progress_attempts', { count: totalAttempts }) }}</span>
            <span>{{ t('ep.diagnosis.progress_best', { rate: bestRate }) }}</span>
            <span class="muted">{{ t('ep.diagnosis.progress_axis') }}</span>
          </div>
          <p class="hint">{{ t('ep.diagnosis.progress_caption') }}</p>
        </template>
        <div v-else class="empty">
          <div class="empty-mark"><LinearIcon name="chart" :size="26" /></div>
          <div class="empty-title">{{ t('ep.diagnosis.progress_empty') }}</div>
          <div class="empty-desc">{{ t('ep.diagnosis.progress_empty_hint') }}</div>
        </div>
      </section>

      <section class="diagnosis-section">
        <div class="section-head">
          <h2 class="section-title">{{ t('ep.diagnosis.drag_title') }}</h2>
          <span class="section-note">{{ t('ep.diagnosis.drag_note') }}</span>
        </div>
        <div v-if="dragItems.length" class="list diagnosis-drag-list">
          <div v-for="item in dragItems" :key="item.key" class="list-row diagnosis-drag-row">
            <span class="list-main">
              <span class="list-title">{{ item.name }}</span>
              <span class="list-meta">{{ t('ep.diagnosis.drag_meta', { wrong: item.wrong, attempts: item.attempts }) }}</span>
              <span class="progress diagnosis-progress"><i :style="{ width: item.width }"></i></span>
            </span>
            <span class="list-side">
              <button
                type="button"
                class="btn btn-sm"
                :disabled="!item.questionIds.length || starting"
                @click="drillChapter(item)"
              >
                {{ t('ep.diagnosis.drill_chapter') }}
              </button>
            </span>
          </div>
        </div>
        <div v-else class="empty">
          <div class="empty-mark"><LinearIcon name="target" :size="26" /></div>
          <div class="empty-title">{{ t('ep.diagnosis.drag_empty') }}</div>
          <div class="empty-desc">{{ t('ep.diagnosis.drag_empty_hint') }}</div>
        </div>
      </section>

      <section class="diagnosis-section diagnosis-full">
        <button type="button" class="link-btn" :aria-expanded="showFull" @click="showFull = !showFull">
          {{ showFull ? t('ep.diagnosis.less') : t('ep.diagnosis.more') }}
        </button>
        <div v-show="showFull" class="diagnosis-full-body">
          <div class="stat-row diagnosis-stats">
            <div class="stat"><div class="stat-num">{{ summary.attempts ?? 0 }}</div><div class="stat-cap">{{ t('ep.diagnosis.stat_attempts') }}</div></div>
            <div class="stat"><div class="stat-num">{{ coverageText }}</div><div class="stat-cap">{{ t('ep.diagnosis.stat_coverage') }}</div></div>
            <div class="stat"><div class="stat-num">{{ accuracyText }}</div><div class="stat-cap">{{ t('ep.diagnosis.stat_accuracy') }}</div></div>
            <div class="stat"><div class="stat-num">{{ trends?.due_reviews ?? 0 }}</div><div class="stat-cap">{{ t('ep.diagnosis.stat_due') }}</div></div>
            <div class="stat"><div class="stat-num">{{ mistakes.length }}</div><div class="stat-cap">{{ t('ep.diagnosis.stat_mistakes') }}</div></div>
            <div class="stat"><div class="stat-num">{{ weakList.length }}</div><div class="stat-cap">{{ t('ep.diagnosis.stat_weak') }}</div></div>
          </div>
          <p class="hint">{{ t('ep.diagnosis.coverage_note') }}</p>

          <div class="section-head diagnosis-subhead">
            <h3 class="section-title">{{ t('ep.diagnosis.daily_title') }}</h3>
          </div>
          <div v-if="dailyRows.length" class="daily-bars diagnosis-daily">
            <div v-for="day in dailyRows" :key="day.date" class="daily-bar-row">
              <span class="daily-date mono">{{ day.date.slice(5) }}</span>
              <span class="daily-track"><i :style="{ width: day.width }"></i></span>
              <span class="daily-meta mono">{{ day.attempts }} · {{ day.correct_rate }}%</span>
            </div>
          </div>
          <div v-else class="empty diagnosis-inline-empty">
            <div class="empty-desc">{{ t('ep.diagnosis.daily_empty') }}</div>
          </div>

          <div class="section-head diagnosis-subhead">
            <h3 class="section-title">{{ t('ep.diagnosis.history_title') }}</h3>
            <span class="section-note">{{ t('ep.diagnosis.history_note') }}</span>
          </div>
          <div v-if="history.length" class="list">
            <button
              v-for="item in history"
              :key="item.session_id"
              type="button"
              class="list-row diagnosis-history-row"
              @click="openHistory(item)"
            >
              <span class="list-main">
                <span class="list-title">{{ item.profile_name || item.bank_name || t('ep.exam.title') }}</span>
                <span class="list-meta">
                  <span>{{ formatDate(item.completed_at || item.created_at) }}</span>
                  <span>{{ t('ep.diagnosis.history_answered', { answered: item.answered_count ?? 0, total: item.total_questions ?? 0 }) }}</span>
                </span>
              </span>
              <span class="list-side diagnosis-history-side">
                <span class="mono">{{ t('ep.diagnosis.history_score', { score: item.score ?? '—', full: item.objective_full_score ?? '—' }) }}</span>
                <span v-if="item.score_rate !== null && item.score_rate !== undefined" class="tiny dim">{{ item.score_rate }}%</span>
                <LinearIcon name="arrow-right" :size="15" />
              </span>
            </button>
          </div>
          <div v-else class="empty diagnosis-inline-empty">
            <div class="empty-desc">{{ t('ep.diagnosis.history_empty') }}</div>
          </div>
        </div>
      </section>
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
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LinearIcon from '../components/LinearIcon.vue'
import StartStudyPanel from '../components/StartStudyPanel.vue'
import { useLocale } from '../composables/useLocale.js'
import { getLearningSummary, getLearningTrends } from '../api/learning'
import { listMistakes, listWeakMistakes } from '../api/mistakes'
import { listExamHistory } from '../api/exams'
import { useStartStudy } from '../composables/useStartStudy.js'

const props = defineProps({ token: { type: String, required: true } })
const emit = defineEmits(['start-session'])
const router = useRouter()
const { t } = useLocale()

const loading = ref(true)
const loadError = ref(false)
const trends = ref(null)
const summary = ref({})
const mistakes = ref([])
const weakList = ref([])
const history = ref([])
const showFull = ref(false)

const dailyRows = computed(() => {
  // A zero day is not a bar: only days with real answers belong in the list.
  const daily = (trends.value?.daily || []).filter(day => Number(day.attempts) > 0)
  const max = Math.max(1, ...daily.map(day => Number(day.attempts) || 0))
  return daily.map(day => ({
    ...day,
    width: `${Math.max(4, Math.round((Number(day.attempts) || 0) / max * 100))}%`,
  }))
})

const coverageText = computed(() => trends.value?.coverage_percent == null ? '—' : `${trends.value.coverage_percent}%`)
const accuracyText = computed(() => {
  const attempts = Number(summary.value?.attempts || 0)
  if (!attempts) return '—'
  return `${Math.round(Number(summary.value?.correct || 0) / attempts * 100)}%`
})

const series = computed(() => {
  const byDate = new Map((trends.value?.daily || []).map(day => [day.date, day]))
  const rows = []
  const today = new Date()
  const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(todayUtc)
    day.setUTCDate(todayUtc.getUTCDate() - offset)
    // SQLite's date() is UTC; build the key the same way so a late-night
    // attempt is not charted on the previous local day.
    const key = `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`
    const row = byDate.get(key)
    rows.push({
      key,
      label: `${day.getUTCMonth() + 1}/${day.getUTCDate()}`,
      attempts: Number(row?.attempts || 0),
      rate: Number(row?.correct_rate || 0),
      empty: !row || !Number(row.attempts || 0),
    })
  }
  return rows
})

const hasTrend = computed(() => series.value.some(point => !point.empty))
const totalAttempts = computed(() => series.value.reduce((sum, point) => sum + point.attempts, 0))
const bestRate = computed(() => Math.max(0, ...series.value.filter(point => !point.empty).map(point => point.rate)))

const chart = computed(() => {
  const width = 620
  const height = 190
  const points = series.value.map((point, index) => ({
    ...point,
    x: 36 + index * (556 / 6),
    y: 150 - (point.rate / 100) * 120,
  }))
  const segments = []
  let current = []
  for (const point of points) {
    if (point.empty) {
      if (current.length) segments.push(current)
      current = []
    } else {
      current.push(point)
    }
  }
  if (current.length) segments.push(current)
  return {
    width,
    height,
    points,
    segments,
    grid: [
      { y: 30, label: '100' },
      { y: 90, label: '50' },
      { y: 150, label: '0' },
    ],
  }
})

const dragItems = computed(() => {
  const chapters = Array.isArray(trends.value?.chapters) ? trends.value.chapters : []
  if (chapters.length) {
    return chapters.map(item => ({
      key: item.chapter_id,
      name: item.path || item.name,
      wrong: item.wrong,
      attempts: item.attempts,
      width: `${Math.min(100, Math.round(item.wrong / Math.max(1, item.attempts) * 100))}%`,
      questionIds: item.question_ids || [],
      bankId: item.bank_id,
    }))
  }
  return (trends.value?.weak_points || []).map(point => ({
    key: `point-${point.name}`,
    name: point.name,
    wrong: point.mistakes,
    attempts: 0,
    width: '100%',
    questionIds: [],
    bankId: '',
  }))
})

const { start: startStudy, continueSession, endAndStart, pending: startPending } = useStartStudy(() => props.token)
const showStartPanel = ref(false)
const blockedSessions = ref([])
let blockedPayload = null
const starting = computed(() => startPending.value)

function navigateToSession(session) {
  emit('start-session', session)
}

async function start(payload) {
  if (starting.value) return
  const result = await startStudy(payload, { navigate: navigateToSession })
  if (result?.blocked?.length) {
    blockedSessions.value = result.blocked
    blockedPayload = payload
    showStartPanel.value = true
  }
}

function drillChapter(item) {
  if (!item.questionIds.length || !item.bankId) return
  start({ bank_id: item.bankId, mode: 'PRACTICE', question_ids: item.questionIds })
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
  closeStartPanel()
  if (!payload) return
  await endAndStart(sessions, payload, navigateToSession)
}

function formatDate(value) {
  return String(value || '').slice(0, 10)
}

function openHistory(item) {
  router.push(`/exam/${item.session_id}?report=1`)
}

async function load() {
  loading.value = true
  loadError.value = false
  const results = await Promise.allSettled([
    getLearningTrends(props.token, { window_days: 14 }),
    getLearningSummary(props.token),
    listMistakes(props.token),
    listWeakMistakes(props.token),
    listExamHistory(props.token, { limit: 6 }),
  ])
  const [trendRes, summaryRes, mistakeRes, weakRes, historyRes] = results
  loadError.value = trendRes.status === 'rejected'
  trends.value = trendRes.status === 'fulfilled' ? (trendRes.value || null) : null
  summary.value = summaryRes.status === 'fulfilled' ? (summaryRes.value || {}) : {}
  mistakes.value = mistakeRes.status === 'fulfilled' ? (mistakeRes.value || []) : []
  weakList.value = weakRes.status === 'fulfilled' ? (weakRes.value || []) : []
  history.value = historyRes.status === 'fulfilled' ? (historyRes.value || []) : []
  loading.value = false
}

onMounted(load)
</script>

<style scoped>
.diagnosis-page { padding-top: 0; }
.diagnosis-notice { margin-top: 16px; }
.diagnosis-section { margin-top: 32px; }
.diagnosis-section:first-of-type { margin-top: 24px; }
.diagnosis-chart { margin-top: 14px; padding: 14px 16px 6px; border: 1px solid var(--line); background: var(--surface); }
.diagnosis-chart svg { width: 100%; height: auto; display: block; overflow: visible; }
.chart-grid { stroke: var(--line); stroke-width: 1; stroke-dasharray: 2 4; }
.chart-axis { fill: var(--ink-4); font-family: var(--font-mono); font-size: 10px; }
.chart-line { fill: none; stroke: var(--brand); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.chart-dot { fill: var(--surface); stroke: var(--brand); stroke-width: 2; }
.chart-legend { display: flex; flex-wrap: wrap; gap: 18px; margin-top: 10px; font-size: 12px; color: var(--ink-2); }
.chart-legend b { font-family: var(--font-mono); font-weight: 600; }
.diagnosis-drag-list { margin-top: 4px; border-top: 1px solid var(--line); }
.diagnosis-drag-row { align-items: center; padding: 14px 0; }
.diagnosis-progress { display: block; height: 4px; margin-top: 8px; background: var(--surface-2); border-radius: 2px; overflow: hidden; }
.diagnosis-progress i { display: block; height: 100%; background: var(--bad); border-radius: 2px; }
.diagnosis-full { border-top: 1px solid var(--line); padding-top: 22px; }
.diagnosis-full-body { margin-top: 20px; }
.diagnosis-stats { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.diagnosis-subhead { margin-top: 28px; }
.diagnosis-daily { margin-top: 8px; }
.diagnosis-inline-empty { padding: 20px 0; }
.diagnosis-history-row { align-items: center; padding: 13px 0; border-bottom: 1px solid var(--line); }
.diagnosis-history-side { display: flex; align-items: center; gap: 10px; }
.link-btn { background: none; border: 0; padding: 0; color: var(--brand-ink); font: inherit; font-size: 13px; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
@media (max-width: 900px) {
  .diagnosis-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .diagnosis-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .diagnosis-history-side { flex-wrap: wrap; justify-content: flex-end; }
}
</style>
