(function () {
  "use strict";

  const D = window.EasyExamData;
  let TODAY = D.TODAY;
  const KEY = "easyexam.next.v2";
  const LEGACY = "easyexam.next.prototype.v1";
  const root = document.documentElement;

  function pad(n) { return String(n).padStart(2, "0"); }
  function shift(n) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + n);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function refreshToday() {
    const value = shift(0);
    if (value === TODAY) return false;
    TODAY = value;
    if (state.plan && !state.plan.paused) ensurePlan();
    return true;
  }
  function cnDate(value) {
    const parts = String(value).split("-").map(Number);
    return parts[1] + "月" + parts[2] + "日";
  }
  function weekday(value) {
    return "周" + "日一二三四五六"[new Date(value + "T12:00:00").getDay()];
  }
  function dayDiff(value) {
    const a = new Date(value + "T12:00:00").getTime();
    const b = new Date(TODAY + "T12:00:00").getTime();
    return Math.round((a - b) / 86400000);
  }
  function countdown(value) {
    const d = dayDiff(value);
    if (d === 0) return "今天考试";
    if (d === 1) return "明天考试";
    if (d > 1) return "还剩 " + d + " 天";
    return "已过 " + Math.abs(d) + " 天";
  }
  function minutesLabel(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return pad(m) + ":" + pad(s);
  }
  function minutesText(sec) {
    const m = Math.max(1, Math.round(sec / 60));
    return m + " 分钟";
  }
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }
  function icon(name, cls) {
    return '<svg class="icon' + (cls ? " " + cls : "") + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }
  function pct(a, b) { return b ? Math.round((a / b) * 100) : 0; }
  function ring(percent, size, stroke) {
    const s = size || 48;
    const sw = stroke || 3;
    const r = (s - sw) / 2;
    const c = 2 * Math.PI * r;
    const offset = c - (Math.max(0, Math.min(100, percent)) / 100) * c;
    return '<svg class="ring" width="' + s + '" height="' + s + '" viewBox="0 0 ' + s + " " + s + '" aria-hidden="true">' +
      '<circle class="ring-track" cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" fill="none" stroke-width="' + sw + '"/>' +
      '<circle class="ring-fill" cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" fill="none" stroke-dasharray="' + c + '" stroke-dashoffset="' + offset + '"/></svg>';
  }
  function shuffle(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = copy[i]; copy[i] = copy[j]; copy[j] = t;
    }
    return copy;
  }
  function dayLabel(value) {
    const diff = dayDiff(value);
    if (diff === 0) return "今天";
    if (diff === -1) return "昨天";
    if (diff === 1) return "明天";
    if (diff > 1 && diff < 7) return diff + " 天后";
    if (diff < -1 && diff > -7) return Math.abs(diff) + " 天前";
    return cnDate(value);
  }

  function normalize(parsed) {
    const state = parsed;
    state.version = 2;
    if (!state.sessions) state.sessions = { practice: [], mock: null };
    if (!Array.isArray(state.sessions.practice)) state.sessions.practice = state.sessions.practice ? [state.sessions.practice] : [];
    if (!state.drafts) state.drafts = [];
    if (!state.notes) state.notes = {};
    if (!state.mockHistory) state.mockHistory = [];
    state.mockHistory.forEach(function (m) {
      if (!m.kind) m.kind = m.countsForTrend === false ? "retry" : "fixed";
      if (!m.kindLabel) m.kindLabel = m.kind === "fixed" ? "全真模拟" : m.kind === "quick" ? "快速测评" : m.kind === "retry" ? "错题再练" : m.kind === "custom" ? "自定义试卷" : "原卷重考";
      if (typeof m.countsForTrend !== "boolean") m.countsForTrend = m.kind === "fixed" || m.kind === "quick";
    });
    if (!state.practiceHistory) state.practiceHistory = [];
    if (!state.seq) state.seq = {};
    if (!state.settings) state.settings = { theme: "editorial", mode: "system", density: "comfortable", timer: true, instantJudge: false };
    if (!state.settings.reading) state.settings.reading = { size: "m", leading: "normal", measure: "normal" };
    if (!state.records) state.records = {};
    if (state.goal && typeof state.goal.enabled !== "boolean") state.goal.enabled = true;
    if (state.plan && !state.plan.paused && !state.plan.days) state.plan.days = [];
    return state;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === 2 && parsed.questions && parsed.banks) return normalize(parsed);
      }
    } catch (error) {}
    const seeded = D.seedState();
    try {
      const legacyRaw = localStorage.getItem(LEGACY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw);
        if (legacy && legacy.settings) {
          seeded.settings.theme = legacy.settings.theme || seeded.settings.theme;
          seeded.settings.mode = legacy.settings.mode || seeded.settings.mode;
          seeded.settings.density = legacy.settings.density || seeded.settings.density;
          seeded.settings.timer = legacy.settings.timer !== false;
          seeded.settings.instantJudge = Boolean(legacy.settings.instantJudge);
        }
        if (legacy && legacy.notes) seeded.notes = Object.assign({}, legacy.notes, seeded.notes);
      }
    } catch (error) {}
    return normalize(seeded);
  }

  const state = loadState();
  const ui = {
    view: "home",
    reviewTab: "due",
    reviewQuery: "",
    reviewBank: "all",
    reviewOpen: new Set(),
    reviewSel: new Set(),
    bankTab: "questions",
    bankId: "b-gaochu",
    bankChapter: "all",
    bankQuery: "",
    bankType: "all",
    bankDifficulty: "all",
    bankSelected: "q1",
    planDay: 0,
    runnerSessionId: null,
    runnerKind: null,
    reportId: null,
    setup: null,
    mockCfg: null,
    ticker: null,
    lastFocus: null,
    drawerOpen: null,
    summary: null,
    searchActive: 0
  };

  let saveTimer = null;
  let storageFailed = false;
  function writeStorage() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      if (storageFailed) { storageFailed = false; if (window.__eeToast) window.__eeToast("已恢复保存到本机"); }
      return true;
    } catch (error) {
      if (!storageFailed) {
        storageFailed = true;
        if (window.__eeToast) window.__eeToast("本机保存失败：存储空间可能已满。本次改动只在当前页面有效，请导出或清理后重试。");
      }
      return false;
    }
  }
  function save() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      writeStorage();
      saveTimer = null;
    }, 60);
  }
  function saveNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    writeStorage();
  }

  function qById(id) { return state.questions.find(function (q) { return q.id === id; }); }
  function bankById(id) { return state.banks.find(function (b) { return b.id === id; }); }
  function bankOf(q) { return bankById(q.bankId); }
  function goalActive() {
    return Boolean(state.goal && state.goal.enabled !== false && bankById(state.goal.bankId));
  }
  function focusBankId() {
    if (goalActive()) return state.goal.bankId;
    if (state.lastBankId && bankById(state.lastBankId)) return state.lastBankId;
    return state.banks.length ? state.banks[0].id : null;
  }
  function setGoalEnabled(on) {
    state.goal.enabled = Boolean(on);
    if (state.goal.enabled && !bankById(state.goal.bankId)) {
      state.goal.bankId = focusBankId();
    }
    saveNow();
  }
  function chapterOf(q) {
    const bank = bankOf(q);
    return bank ? bank.chapters.find(function (c) { return c.id === q.chapterId; }) : null;
  }
  function questionTitle(q) {
    const chapter = chapterOf(q);
    return chapter ? chapter.name : "";
  }
  function rec(id) {
    if (!state.records[id]) state.records[id] = { attempts: [], read: { count: 0, lastAt: null } };
    const r = state.records[id];
    if (!Array.isArray(r.attempts)) r.attempts = [];
    if (!r.read) r.read = { count: 0, lastAt: null };
    return r;
  }
  function attemptsOf(id) { return rec(id).attempts || []; }
  function statsOf(id) {
    const attempts = attemptsOf(id);
    const correct = attempts.filter(function (a) { return a.correct; }).length;
    return {
      attempts: attempts.length,
      correct: correct,
      accuracy: pct(correct, attempts.length),
      last: attempts.length ? attempts[attempts.length - 1] : null,
      answered: attempts.length > 0
    };
  }
  function isExcluded(q) { return Boolean(rec(q.id).excluded); }
  function isWrong(q) { const r = rec(q.id); return Boolean(r.wrong) && !r.excluded; }
  function isWeak(q) { const r = rec(q.id); return Boolean(r.weak) && !r.excluded; }
  function isDue(q) {
    const r = rec(q.id);
    return Boolean(r.card && r.card.due) && r.card.due <= TODAY && !r.excluded;
  }
  function accessibleQuestions() { return state.questions.filter(function (q) { return !isExcluded(q); }); }
  function everAttempted(q) { return attemptsOf(q.id).length > 0; }
  function dueLabel(value) {
    const d = dayDiff(value);
    if (d < 0) return "逾期 " + Math.abs(d) + " 天";
    if (d === 0) return "今天到期";
    return d + " 天后到期";
  }
  function reviewSets() {
    const accessible = accessibleQuestions();
    return {
      due: accessible.filter(isDue).sort(function (a, b) { return String(rec(a.id).card.due).localeCompare(String(rec(b.id).card.due)); }),
      wrong: accessible.filter(isWrong),
      weak: accessible.filter(isWeak),
      excluded: state.questions.filter(isExcluded)
    };
  }

  /* 简化版 FSRS：按难度、间隔和可提取度推进稳定性，不伪造精确百分比。
     评分只作用于最近一次作答，避免旧评分把新的复习状态覆盖回去。 */
  function nextCard(base, rating, elapsedDays) {
    const prev = base || {};
    const S = Math.max(0.4, Number(prev.stability) || 1.2);
    const D = Math.min(10, Math.max(1, Number(prev.difficulty) || 5));
    const elapsed = Math.max(0, Number(elapsedDays) || 0);
    const retrievability = Math.exp(-elapsed / Math.max(0.5, S));
    const grade = rating === "again" ? "again" : rating === "hard" ? "hard" : rating === "easy" ? "easy" : "good";
    const gain = grade === "again" ? 0 : grade === "hard" ? 0.45 : grade === "easy" ? 1.3 : 1;
    let stability;
    let interval;
    if (grade === "again") {
      stability = Math.max(0.4, S * (0.18 + 0.12 * retrievability));
      interval = 1;
    } else {
      stability = Math.min(365, S * (1 + 0.9 * (1 - retrievability) * gain * (11 - D) / 6) + 0.15);
      interval = Math.max(1, Math.round(stability * (grade === "hard" ? 0.7 : grade === "easy" ? 1.25 : 1)));
    }
    const difficulty = Math.min(10, Math.max(1, D + (grade === "again" ? 1.1 : grade === "hard" ? 0.4 : grade === "easy" ? -0.7 : -0.2)));
    return {
      stability: Math.round(stability * 100) / 100,
      difficulty: Math.round(difficulty * 100) / 100,
      interval: interval,
      due: shift(interval),
      reps: (prev.reps || 0) + (grade === "again" ? 0 : 1),
      lapses: (prev.lapses || 0) + (grade === "again" ? 1 : 0),
      lastReview: TODAY,
      lastRating: grade
    };
  }

  function cardSnapshot(card) {
    if (!card) return null;
    return {
      stability: card.stability, difficulty: card.difficulty, due: card.due,
      reps: card.reps, lapses: card.lapses, lastReview: card.lastReview, lastRating: card.lastRating
    };
  }

  function recordAttempt(qid, correct, meta) {
    meta = meta || {};
    const r = rec(qid);
    const at = {
      id: "a" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      at: Date.now(),
      date: TODAY,
      correct: Boolean(correct),
      chosen: (meta.chosen || []).slice(),
      elapsed: Math.max(0, Math.round(meta.elapsed || 0)),
      mode: meta.mode || "practice",
      sessionId: meta.sessionId || null,
      partial: Boolean(meta.partial),
      rating: meta.rating || null,
      cardBase: null
    };
    r.attempts.push(at);
    if (!correct) {
      r.everWrong = true;
      r.wrong = true;
      r.wrongStreak = 0;
      if (r.excluded) {
        r.excluded = false;
        delete r.excludedAt;
      }
    } else {
      r.wrongStreak = (r.wrongStreak || 0) + 1;
      if (r.wrong && r.wrongStreak >= 2) r.wrong = false;
    }
    if (r.weak || r.everWrong || r.card) {
      const before = cardSnapshot(r.card);
      at.cardBase = before || { stability: 1.2, difficulty: 5, reps: 0, lapses: 0, lastReview: null };
      const elapsed = before && before.lastReview ? Math.max(0, -dayDiff(before.lastReview)) : 0;
      r.card = nextCard(before, correct ? "good" : "again", elapsed);
    }
    save();
    return at;
  }

  function rateCard(qid, rating, attemptId) {
    const r = rec(qid);
    if (!r.card) return false;
    const attempts = r.attempts || [];
    if (!attempts.length) return false;
    const latest = attempts[attempts.length - 1];
    let at = attemptId ? attempts.find(function (a) { return a.id === attemptId; }) : latest;
    // 只允许评价最近一次作答；旧作答的评分不能改写当前复习状态。
    if (!at || at !== latest) return false;
    const base = at.cardBase || cardSnapshot(r.card);
    const elapsed = base && base.lastReview ? Math.max(0, -dayDiff(base.lastReview)) : 0;
    r.card = nextCard(base, rating, elapsed);
    at.rating = rating;
    save();
    return true;
  }

  function toggleWeak(qid) {
    const r = rec(qid);
    if (r.weak) {
      delete r.weak;
      delete r.weakAt;
      return false;
    }
    r.weak = true;
    r.weakAt = TODAY;
    if (!r.card) r.card = { stability: 1, due: shift(1), reps: 0, lapses: 0, lastRating: "again" };
    return true;
  }

  function estimateQuestionMinutes(type) {
    const byType = {};
    state.questions.forEach(function (q) {
      const secs = attemptsOf(q.id).map(function (a) { return a.elapsed; }).filter(function (n) { return n > 0 && n < 600; });
      if (!secs.length) return;
      const avg = secs.reduce(function (sum, n) { return sum + n; }, 0) / secs.length;
      if (!byType[q.type]) byType[q.type] = [];
      byType[q.type].push(avg);
    });
    const typeMean = {};
    Object.keys(byType).forEach(function (k) {
      const list = byType[k];
      typeMean[k] = list.reduce(function (s, n) { return s + n; }, 0) / list.length;
    });
    const all = Object.keys(typeMean).map(function (k) { return typeMean[k]; });
    const fallback = all.length ? all.reduce(function (s, n) { return s + n; }, 0) / all.length : 75;
    if (type && typeMean[type]) return Math.min(240, Math.max(20, typeMean[type])) / 60;
    return Math.min(240, Math.max(20, fallback)) / 60;
  }
  function estimateItemsMinutes(items) {
    if (!items || !items.length) return 0;
    return items.reduce(function (sum, q) { return sum + estimateQuestionMinutes(q && q.type); }, 0);
  }

  function markRead(qid) {
    const r = rec(qid);
    r.read = r.read || { count: 0, lastAt: null };
    r.read.count += 1;
    r.read.lastAt = TODAY;
    save();
  }

  function chapterStats(bankId) {
    const out = [];
    state.banks.forEach(function (bank) {
      if (bankId && bank.id !== bankId) return;
      bank.chapters.forEach(function (chapter) {
        const questions = state.questions.filter(function (q) { return q.bankId === bank.id && q.chapterId === chapter.id; });
        let attempts = 0, correct = 0, covered = 0, wrong = 0, due = 0;
        questions.forEach(function (q) {
          const st = statsOf(q.id);
          attempts += st.attempts;
          correct += st.correct;
          if (st.answered) covered += 1;
          if (isWrong(q)) wrong += 1;
          if (isDue(q)) due += 1;
        });
        out.push({
          bankId: bank.id, bankName: bank.short, chapterId: chapter.id, name: chapter.name,
          total: questions.length, attempts: attempts, correct: correct, covered: covered,
          wrong: wrong, due: due, accuracy: pct(correct, attempts), coverage: pct(covered, questions.length)
        });
      });
    });
    return out;
  }

  function allAttempts() {
    const list = [];
    state.questions.forEach(function (q) {
      attemptsOf(q.id).forEach(function (a) { list.push({ qid: q.id, attempt: a }); });
    });
    return list;
  }

  function overallStats(bankId) {
    const questions = accessibleQuestions().filter(function (q) { return !bankId || q.bankId === bankId; });
    let attempts = 0, correct = 0, covered = 0;
    questions.forEach(function (q) {
      const st = statsOf(q.id);
      attempts += st.attempts;
      correct += st.correct;
      if (st.answered) covered += 1;
    });
    return {
      total: questions.length,
      attempts: attempts,
      correct: correct,
      covered: covered,
      accuracy: pct(correct, attempts),
      coverage: pct(covered, questions.length),
      bankId: bankId || null
    };
  }

  function dailyStats(days) {
    const out = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const date = shift(-i);
      const items = allAttempts().filter(function (x) { return x.attempt.date === date; });
      const correct = items.filter(function (x) { return x.attempt.correct; }).length;
      out.push({
        date: date,
        count: items.length,
        correct: correct,
        accuracy: pct(correct, items.length),
        minutes: Math.round(items.reduce(function (sum, x) { return sum + (x.attempt.elapsed || 0); }, 0) / 60)
      });
    }
    return out;
  }

  function activityToday() {
    const items = allAttempts().filter(function (x) { return x.attempt.date === TODAY; });
    const correct = items.filter(function (x) { return x.attempt.correct; }).length;
    return {
      count: items.length,
      correct: correct,
      accuracy: pct(correct, items.length),
      minutes: Math.max(0, Math.round(items.reduce(function (sum, x) { return sum + (x.attempt.elapsed || 0); }, 0) / 60))
    };
  }

  function streakDays() {
    let streak = 0;
    for (let i = 0; i < 60; i += 1) {
      const date = shift(-i);
      const has = allAttempts().some(function (x) { return x.attempt.date === date; });
      if (has) streak += 1;
      else if (i === 0) continue;
      else break;
    }
    return streak;
  }

  function recommendedPlan(budgetMinutes, bankId, opts) {
    opts = opts || {};
    const sets = reviewSets();
    const scope = bankId || focusBankId();
    function inScope(q) { return !scope || q.bankId === scope; }
    const budget = budgetMinutes || (state.plan && state.plan.budget) || 60;
    const spentToday = Math.round(allAttempts().filter(function (x) {
      return x.attempt.date === TODAY;
    }).reduce(function (sum, x) { return sum + (x.attempt.elapsed || 0); }, 0) / 60);
    const remaining = Math.max(0, budget - spentToday);
    const chosen = [];
    const seen = new Set();
    let usedMinutes = 0;
    function room(q) {
      const need = estimateQuestionMinutes(q.type);
      if (remaining <= 0 || need > remaining) return false;
      if (!chosen.length) return true;
      return usedMinutes + need <= remaining + 0.001;
    }
    function push(q, reason) {
      if (!q || seen.has(q.id)) return;
      seen.add(q.id);
      chosen.push({ qid: q.id, reason: reason });
      usedMinutes += estimateQuestionMinutes(q.type);
    }
    const scopedDue = sets.due.filter(inScope);
    scopedDue.forEach(function (q) { if (room(q)) push(q, "due"); });
    const hiddenDue = Math.max(0, scopedDue.length - chosen.length);
    sets.wrong.filter(inScope).forEach(function (q) { if (room(q)) push(q, "wrong"); });
    sets.weak.filter(inScope).forEach(function (q) { if (room(q)) push(q, "weak"); });
    if (!opts.noNew) accessibleQuestions().filter(inScope).forEach(function (q) {
      if (room(q) && !everAttempted(q) && !isExcluded(q)) push(q, "new");
    });
    const minutes = chosen.length ? Math.max(1, Math.round(usedMinutes)) : 0;
    return {
      items: chosen,
      qids: chosen.map(function (item) { return item.qid; }),
      minutes: minutes,
      perQuestion: chosen.length ? Math.round((usedMinutes / chosen.length) * 10) / 10 : estimateQuestionMinutes(),
      budget: budget,
      spentToday: spentToday,
      remaining: remaining,
      limit: chosen.length,
      dueTotal: scopedDue.length,
      dueAll: sets.due.length,
      otherDue: Math.max(0, sets.due.length - scopedDue.length),
      hiddenDue: hiddenDue,
      counts: {
        due: chosen.filter(function (i) { return i.reason === "due"; }).length,
        wrong: chosen.filter(function (i) { return i.reason === "wrong"; }).length,
        weak: chosen.filter(function (i) { return i.reason === "weak"; }).length,
        new: chosen.filter(function (i) { return i.reason === "new"; }).length
      }
    };
  }

  function seqInfo(bankId) {
    const bank = bankById(bankId) || state.banks[0];
    const list = state.questions.filter(function (q) { return q.bankId === bank.id && !isExcluded(q); });
    const st = state.seq[bank.id] || { completed: [], cursor: 0 };
    const inList = new Set(list.map(function (q) { return q.id; }));
    const doneSet = new Set(st.completed.filter(function (id) { return inList.has(id); }));
    const remaining = list.filter(function (q) { return !doneSet.has(q.id); });
    return {
      bankId: bank.id,
      total: list.length,
      done: doneSet.size,
      remaining: remaining.length,
      next: remaining[0] || null,
      list: remaining,
      percent: pct(doneSet.size, list.length)
    };
  }

  function markSequentialDone(bankId, qids) {
    if (!state.seq[bankId]) state.seq[bankId] = { completed: [], cursor: 0 };
    qids.forEach(function (id) {
      if (state.seq[bankId].completed.indexOf(id) === -1) state.seq[bankId].completed.push(id);
    });
    state.seq[bankId].cursor = state.seq[bankId].completed.length;
    save();
  }

  function resetSequential(bankId) {
    state.seq[bankId] = { completed: [], cursor: 0 };
    save();
  }

  function nextUncovered(limit, bankId) {
    return state.questions.filter(function (q) {
      return !isExcluded(q) && !everAttempted(q) && (!bankId || q.bankId === bankId);
    }).slice(0, limit || 12);
  }

  function makeTask(id, type, title, desc, count, minutes, preset, reason) {
    return {
      id: id, type: type, title: title, desc: desc, count: Math.max(1, count),
      minutes: Math.max(1, Math.round(minutes)), preset: preset,
      status: "todo", sessionId: null, reason: reason || "",
      progress: { count: 0, seconds: 0, sessions: [] }
    };
  }

  function planPhase(index, total) {
    if (index >= total - 1) return "考前";
    const ratio = index / Math.max(1, total - 1);
    if (total > 16) {
      if (ratio < 0.45) return "基础";
      if (ratio < 0.82) return "强化";
      return "冲刺";
    }
    if (ratio < 0.35) return "基础";
    if (ratio < 0.72) return "强化";
    return "冲刺";
  }
  function phaseForDate(date) {
    const goal = state.goal;
    const left = dayDiff(goal.date);
    if (date === goal.date) return "考试日";
    if (left < 0) return "考后";
    if (left === 1) return "考前";
    if (left <= 7) return "冲刺";
    if (left <= 21) return "强化";
    return "基础";
  }

  function buildPlanDays() {
    const goal = state.goal;
    const bankId = goal.bankId;
    const sets = reviewSets();
    function scoped(list) { return list.filter(function (q) { return q.bankId === bankId; }); }
    const stats = overallStats(bankId);
    const uncovered = Math.max(0, stats.total - stats.covered);
    const dueCount = scoped(sets.due).length;
    const wrongCount = scoped(sets.wrong).length;
    const weakCount = scoped(sets.weak).length;
    const goalDiff = dayDiff(goal.date);
    const horizon = goalDiff < 0 ? 1 : Math.min(goalDiff + 1, 28);
    const qpm = estimateQuestionMinutes();
    const budget = (state.plan && state.plan.budget) || 60;
    function minutesOf(count, preset) {
      if (!preset) return Math.max(6, Math.round(count * qpm));
      return Math.max(6, Math.round(count * estimateQuestionMinutes(preset === "judge" ? "judge" : preset === "multiple" ? "multiple" : "single")));
    }
    const days = [];
    for (let i = 0; i < horizon; i += 1) {
      const date = shift(i);
      const phase = phaseForDate(date);
      const tasks = [];
      if (phase === "考试日") {
        const n = Math.min(8, Math.max(3, wrongCount));
        tasks.push(makeTask("t-" + date + "-exam", "状态维持", "考前过一遍错题与笔记", "只看已做过的错题和笔记，不再开新题或长模考", n, 10, "wrong", "maintain"));
      } else if (phase === "冲刺") {
        const mockGap = i % 3 === 0 || i === horizon - 2;
        if (mockGap) tasks.push(makeTask("t-" + date + "-mock", "独立模考", "模拟卷 · 20 题", "按真实限时独立作答，交卷后只补最弱章节", 20, 20, "mock", "mock"));
        if (wrongCount) { const n = Math.min(16, wrongCount); tasks.push(makeTask("t-" + date + "-wrong", "错题巩固", "错题巩固 · " + n + " 题", "把仍在错的题练到连续两次独立答对", n, minutesOf(n), "wrong", "wrong")); }
        if (dueCount) { const n = Math.min(16, dueCount); tasks.push(makeTask("t-" + date + "-due", "到期复习", "到期复习 · " + n + " 题", "先清到期，再决定是否加练", n, minutesOf(n), "due", "due")); }
      } else if (phase === "强化") {
        if (wrongCount) { const n = Math.min(14, wrongCount); tasks.push(makeTask("t-" + date + "-wrong", "错题巩固", "错题巩固 · " + n + " 题", "用错题范围做短练，不重复整套模考", n, minutesOf(n), "wrong", "wrong")); }
        if (weakCount) { const n = Math.min(10, weakCount); tasks.push(makeTask("t-" + date + "-weak", "薄弱突破", "薄弱突破 · " + n + " 题", "只练你主动标记的题", n, minutesOf(n), "weak", "weak")); }
        if (dueCount) { const n = Math.min(18, dueCount); tasks.push(makeTask("t-" + date + "-due", "到期复习", "到期复习 · " + n + " 题", "保持到期队列清空", n, minutesOf(n), "due", "due")); }
        if (uncovered) { const n = Math.min(10, uncovered); tasks.push(makeTask("t-" + date + "-new", "顺序通刷", "顺序通刷 · 新题 " + n + " 题", "按题库顺序扩大覆盖，不跳章", n, minutesOf(n), "sequential", "coverage")); }
        if (i % 6 === 5) tasks.push(makeTask("t-" + date + "-mock", "独立模考", "阶段测评 · 20 题", "用一次完整模考检验阶段效果", 20, 20, "mock", "mock"));
      } else {
        if (uncovered) { const n = Math.min(12, uncovered); tasks.push(makeTask("t-" + date + "-new", "顺序通刷", "顺序通刷 · 新题 " + n + " 题", "先把题库过一遍，再决定重点", n, minutesOf(n), "sequential", "coverage")); }
        if (dueCount) { const n = Math.min(16, dueCount); tasks.push(makeTask("t-" + date + "-due", "到期复习", "到期复习 · " + n + " 题", "到期题优先，避免积压", n, minutesOf(n), "due", "due")); }
        if (weakCount) { const n = Math.min(8, weakCount); tasks.push(makeTask("t-" + date + "-weak", "薄弱突破", "薄弱突破 · " + n + " 题", "主动标记的题优先处理", n, minutesOf(n), "weak", "weak")); }
        if (!tasks.length) tasks.push(makeTask("t-" + date + "-new", "顺序通刷", "顺序通刷 · 新题 10 题", "从本题库第一道未做题开始", 10, minutesOf(10), "sequential", "coverage"));
      }
      if (phase !== "考试日") {
        let used = tasks.reduce(function (sum, task) { return sum + task.minutes; }, 0);
        const extras = [];
        if (wrongCount) extras.push({ type: "错题巩固", preset: "wrong", desc: "用剩余预算巩固当前错题", pool: wrongCount });
        if (uncovered && phase !== "冲刺") extras.push({ type: "顺序通刷", preset: "sequential", desc: "继续按题库顺序扩大覆盖", pool: uncovered });
        if (weakCount) extras.push({ type: "薄弱突破", preset: "weak", desc: "处理主动标记的薄弱题", pool: weakCount });
        let extraIndex = 0;
        while (used < budget - 8 && extraIndex < extras.length) {
          const extra = extras[extraIndex];
          const usedPresets = tasks.map(function (t) { return t.preset + "|" + t.type; });
          if (usedPresets.indexOf(extra.preset + "|" + extra.type) !== -1) { extraIndex += 1; continue; }
          const remaining = budget - used;
          const count = Math.min(12, extra.pool, Math.max(4, Math.floor(remaining / qpm)));
          if (count < 4) { extraIndex += 1; continue; }
          tasks.push(makeTask("t-" + date + "-extra" + extraIndex, extra.type, extra.type + " · 加练 " + count + " 题", extra.desc, count, minutesOf(count), extra.preset, extra.preset));
          used += minutesOf(count);
          extraIndex += 1;
        }
      }
      tasks.forEach(function (task) { task.phase = phase; task.date = date; });
      days.push({ date: date, tasks: tasks, phase: phase });
    }
    return days;
  }

  function ensurePlan() {
    if (!state.plan) return;
    if (state.plan.paused) return;
    if (!state.plan.days || !state.plan.days.length) {
      state.plan.start = TODAY;
      state.plan.days = buildPlanDays();
      save();
      return;
    }
    if (state.plan.start !== TODAY) {
      const prior = {};
      allTasks().forEach(function (task) {
        if (task.status !== "todo" || (task.progress && task.progress.count)) prior[task.id] = task;
      });
      const past = state.plan.days.filter(function (day) { return day.date < TODAY; }).slice(-21);
      const fresh = buildPlanDays();
      fresh.forEach(function (day) {
        day.tasks.forEach(function (task) {
          const old = prior[task.id];
          if (old) {
            task.status = old.status;
            task.sessionId = old.sessionId || null;
            task.progress = old.progress || task.progress;
          }
        });
      });
      state.plan.start = TODAY;
      state.plan.days = past.concat(fresh);
      save();
    }
  }

  function activePlan() {
    if (!state.plan) return null;
    ensurePlan();
    return state.plan;
  }

  function togglePlan() {
    if (state.plan && state.plan.paused) {
      state.plan.paused = false;
      ensurePlan();
      save();
      return true;
    }
    if (state.plan) {
      state.plan.paused = true;
      save();
      return false;
    }
    state.plan = { start: TODAY, budget: 60, paused: false, days: buildPlanDays() };
    save();
    return true;
  }

  function allTasks() {
    if (!state.plan || !state.plan.days) return [];
    return state.plan.days.reduce(function (acc, day) { return acc.concat(day.tasks); }, []);
  }

  function findTask(id) {
    return allTasks().find(function (task) { return task.id === id; });
  }

  function taskForDate(date) {
    if (!state.plan || !state.plan.days) return [];
    const day = state.plan.days.find(function (d) { return d.date === date; });
    return day ? day.tasks : [];
  }

  function completeTask(taskId, sessionId, outcome) {
    const task = findTask(taskId);
    if (!task) return;
    outcome = outcome || {};
    const count = Math.max(0, outcome.count || 0);
    const seconds = Math.max(0, outcome.seconds || 0);
    task.progress = task.progress || { count: 0, seconds: 0, sessions: [] };
    if (sessionId && task.progress.sessions.indexOf(sessionId) !== -1) return;
    task.progress.count += count;
    task.progress.seconds += seconds;
    if (sessionId) task.progress.sessions.push(sessionId);
    task.sessionId = sessionId || task.sessionId || null;
    if (!count) return;
    task.status = task.progress.count >= task.count ? "done" : "partial";
    save();
  }

  function applyLearningToPlan(info) {
    if (!state.plan || state.plan.paused || !info || !info.recorded) return null;
    if (info.bankId && state.goal && info.bankId !== state.goal.bankId) return null;
    const today = taskForDate(TODAY).filter(function (task) { return task.status !== "done" && task.status !== "skipped"; });
    if (!today.length) return null;
    if (info.taskId) {
      const linked = today.find(function (task) { return task.id === info.taskId; });
      if (linked) {
        completeTask(linked.id, info.sessionId, { count: info.count || 0, seconds: info.seconds || 0 });
        return linked;
      }
    }
    const preset = info.preset || "custom";
    const compatible = function (task) {
      if (task.preset === preset) return true;
      if (preset === "today") return ["due", "wrong", "weak", "sequential"].indexOf(task.preset) !== -1;
      if (preset === "report" || preset === "retry" || preset === "retry-same") return task.preset === "wrong";
      if (preset === "fixed" || preset === "quick" || preset === "blueprint") return task.preset === "mock";
      return false;
    };
    const task = today.find(compatible);
    if (!task) return null;
    completeTask(task.id, info.sessionId, { count: info.count || 0, seconds: info.seconds || 0 });
    return task;
  }

  function skipTask(taskId) {
    const task = findTask(taskId);
    if (!task || task.status === "done") return;
    task.status = task.status === "skipped" ? "todo" : "skipped";
    save();
  }

  function resetPlanFuture() {
    if (!state.plan) return;
    const prior = {};
    allTasks().forEach(function (task) {
      if (task.date >= TODAY && (task.status !== "todo" || (task.progress && task.progress.count))) prior[task.id] = task;
    });
    const past = (state.plan.days || []).filter(function (day) { return day.date < TODAY; });
    const fresh = buildPlanDays();
    fresh.forEach(function (day) {
      day.tasks.forEach(function (task) {
        const old = prior[task.id];
        if (old) {
          task.status = old.status;
          task.sessionId = old.sessionId || null;
          task.progress = old.progress || task.progress;
        }
      });
    });
    state.plan.days = past.concat(fresh);
    state.plan.start = TODAY;
    save();
  }

  function setGoal(patch) {
    const goal = state.goal;
    patch = patch || {};
    const bankChanged = Boolean(patch.bankId && patch.bankId !== goal.bankId && bankById(patch.bankId));
    if (bankChanged) {
      goal.bankId = patch.bankId;
      const bank = bankById(patch.bankId);
      goal.name = bank.name + " · 特种作业操作证";
    }
    if (patch.date) goal.date = patch.date;
    if (patch.pass) goal.pass = Math.max(1, Math.min(100, Number(patch.pass)));
    if (patch.target) goal.target = Math.max(goal.pass, Math.min(100, Number(patch.target)));
    if (patch.enabled !== undefined) goal.enabled = Boolean(patch.enabled);
    if (state.plan) {
      const past = (state.plan.days || []).filter(function (day) { return day.date < TODAY; });
      state.plan.days = past.concat(buildPlanDays());
      state.plan.start = TODAY;
      state.plan.paused = false;
    }
    state.seq = state.seq || {};
    save();
  }

  function resolvedMode() {
    if (state.settings.mode === "system") {
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return state.settings.mode;
  }
  function openGoalEditor() {
    const goal = state.goal;
    showModalContent({
      title: "考试目标",
      sub: "更换题库或日期后，推荐和计划会重新安排；已有作答和模考记录不会删除。",
      size: "narrow",
      body:
        '<label class="field"><span class="field-label">目标题库</span><select class="select" id="goalBank">' +
          state.banks.map(function (b) { return '<option value="' + b.id + '"' + (goal.bankId === b.id ? " selected" : "") + ">" + esc(b.name) + "</option>"; }).join("") +
        "</select></label>" +
        '<label class="field"><span class="field-label">考试日期</span><input class="input" type="date" id="goalDate" value="' + esc(goal.date) + '"></label>' +
        '<div class="setup-grid"><label class="field"><span class="field-label">及格分</span><input class="input" type="number" min="1" max="100" id="goalPass" value="' + goal.pass + '"></label>' +
        '<label class="field"><span class="field-label">目标分</span><input class="input" type="number" min="1" max="100" id="goalTarget" value="' + goal.target + '"></label></div>' +
        '<div class="note">' + icon("alert") + "<span>已有练习、错题和模考记录会保留；推荐和计划会按新目标重新安排。</span></div>",
      footer: '<button class="btn btn-secondary" data-close>取消</button><div class="grow"></div><button class="btn btn-primary" data-act="goal-save">保存目标</button>',
      onMount: function (node) {
        node.querySelector("#goalDate").min = shift(0);
      }
    });
  }

  function saveGoalFromModal() {
    const modal = document.getElementById("modal");
    if (!modal) return;
    const bankId = modal.querySelector("#goalBank").value;
    const date = modal.querySelector("#goalDate").value;
    const pass = Number(modal.querySelector("#goalPass").value);
    const target = Number(modal.querySelector("#goalTarget").value);
    if (!date) { showToast("请选择考试日期"); return; }
    if (target < pass) { showToast("目标分不能低于及格分"); return; }
    setGoal({ bankId: bankId, date: date, pass: pass, target: target });
    closeModal();
    renderView();
    showToast("考试目标已更新");
  }

  function applySettings() {
    root.dataset.theme = state.settings.theme;
    root.dataset.mode = resolvedMode();
    root.dataset.density = state.settings.density;
  }

  const toastEl = document.getElementById("toast");
  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, 2600);
  }
  window.__eeToast = showToast;

  function showModalContent(spec) {
    const modal = document.getElementById("modal");
    modal.className = "modal" + (spec.size ? " " + spec.size : "") + (spec.extraClass ? " " + spec.extraClass : "");
    modal.setAttribute("aria-labelledby", "modalTitle");
    modal.innerHTML =
      '<div class="modal-head"><div>' +
      '<h2 class="modal-title" id="modalTitle">' + esc(spec.title) + "</h2>" +
      (spec.sub ? '<p class="modal-sub">' + spec.sub + "</p>" : "") +
      '</div><button class="modal-close" data-close aria-label="关闭">' + icon("x") + "</button></div>" +
      (spec.body === false ? "" : '<div class="modal-body">' + (spec.body || "") + "</div>") +
      (spec.footer ? '<div class="modal-foot">' + spec.footer + "</div>" : "");
    if (!modal.open) modal.showModal();
    if (spec.onMount) spec.onMount(modal);
  }
  function closeModal() {
    const modal = document.getElementById("modal");
    if (modal.open) modal.close();
  }

  function openSettings() {
    const themes = [
      { id: "editorial", name: "Editorial", desc: "纸张与墨色", dots: ["#f7f4ec", "#2b2723", "#2c6c68"] },
      { id: "gruvbox", name: "Gruvbox", desc: "暖黄与砖红", dots: ["#fbf1c7", "#3c3836", "#c35a0c"] },
      { id: "everforest", name: "Everforest", desc: "苔绿与米白", dots: ["#f3f0e2", "#5c6a72", "#5c7a2e"] },
      { id: "catppuccin", name: "Catppuccin", desc: "淡紫与雾蓝", dots: ["#eff1f5", "#4c4f69", "#6d5bd0"] }
    ];
    const themeCards = themes.map(function (t) {
      return '<button class="theme-card" data-setting-theme="' + t.id + '" aria-pressed="' + (state.settings.theme === t.id) + '">' +
        '<span class="name"><span>' + t.name + "</span>" + (state.settings.theme === t.id ? icon("check") : "") + "</span>" +
        '<span class="swatches">' + t.dots.map(function (color) { return '<span class="swatch" style="background:' + color + '"></span>'; }).join("") + "</span>" +
        '<span class="desc">' + t.desc + "</span></button>";
    }).join("");
    const modes = [["light", "浅色"], ["dark", "深色"], ["system", "跟随系统"]];
    const modeButtons = modes.map(function (m) {
      return '<button data-setting-mode="' + m[0] + '" aria-pressed="' + (state.settings.mode === m[0]) + '">' + m[1] + "</button>";
    }).join("");
    const densities = [["comfortable", "舒适"], ["compact", "紧凑"]];
    const densityButtons = densities.map(function (d) {
      return '<button data-setting-density="' + d[0] + '" aria-pressed="' + (state.settings.density === d[0]) + '">' + d[1] + "</button>";
    }).join("");
    showModalContent({
      title: "外观与设置",
      sub: "外观、信息密度和练习偏好即时生效，保存在本机。",
      size: "wide",
      body:
        '<div class="settings-block"><div class="sec-label"><span>配色</span><span>每套都支持明暗</span></div><div class="theme-grid">' + themeCards + "</div></div>" +
        '<div class="settings-block"><div class="row wrap" style="justify-content:space-between"><div><div class="field-label">明暗模式</div><div class="hint">跟随系统会随设备外观自动切换</div></div><div class="seg" role="group" aria-label="明暗模式">' + modeButtons + "</div></div></div>" +
        '<div class="settings-block"><div class="row wrap" style="justify-content:space-between"><div><div class="field-label">信息密度</div><div class="hint">仅调整间距，不缩小字号</div></div><div class="seg" role="group" aria-label="信息密度">' + densityButtons + "</div></div></div>" +
        '<div class="settings-block"><div class="setting-row"><div class="copy"><div class="t">显示练习计时</div><div class="s">关闭后仍会记录实际用时，限时模式除外</div></div><button class="switch" role="switch" data-setting-toggle="timer" aria-checked="' + state.settings.timer + '" aria-label="显示练习计时"></button></div>' +
        '<div class="setting-row"><div class="copy"><div class="t">单选和判断点选后直接判分</div><div class="s">关闭后先选答案，再点提交</div></div><button class="switch" role="switch" data-setting-toggle="instantJudge" aria-checked="' + state.settings.instantJudge + '" aria-label="单选和判断点选后直接判分"></button></div></div>' +
        '<div class="settings-block"><div class="setting-row"><div class="copy"><div class="t">AI 讲解</div><div class="s">暂未开放，刷题、复习和模考不受影响</div></div><button class="btn btn-secondary btn-sm" data-act="ai-info">查看说明</button></div></div>' +
        '<div class="settings-block"><div class="setting-row"><div class="copy"><div class="t">演示数据</div><div class="s">141 道演示题 · 非真实考试原题</div></div><span class="badge">已标注</span></div>' +
        '<div class="setting-row"><div class="copy"><div class="t">账户</div><div class="s">林澈 · 个人账户</div></div><span class="avatar" aria-hidden="true">林</span></div></div>',
      footer: '<div class="grow">快捷键：Ctrl K 搜索 · Esc 关闭</div><button class="btn btn-primary" data-close>完成</button>',
      onMount: function (node) {
        node.querySelectorAll("[data-setting-theme]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            state.settings.theme = btn.dataset.settingTheme;
            applySettings(); saveNow();
            node.querySelectorAll("[data-setting-theme]").forEach(function (el) {
              el.setAttribute("aria-pressed", String(el.dataset.settingTheme === state.settings.theme));
              const hasCheck = el.querySelector(".name .icon");
              if (el.dataset.settingTheme === state.settings.theme && !hasCheck) {
                el.querySelector(".name").insertAdjacentHTML("beforeend", icon("check"));
              } else if (el.dataset.settingTheme !== state.settings.theme && hasCheck) {
                hasCheck.remove();
              }
            });
          });
        });
        node.querySelectorAll("[data-setting-mode]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            state.settings.mode = btn.dataset.settingMode;
            applySettings(); saveNow();
            node.querySelectorAll("[data-setting-mode]").forEach(function (el) {
              el.setAttribute("aria-pressed", String(el.dataset.settingMode === state.settings.mode));
            });
          });
        });
        node.querySelectorAll("[data-setting-density]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            state.settings.density = btn.dataset.settingDensity;
            applySettings(); saveNow();
            node.querySelectorAll("[data-setting-density]").forEach(function (el) {
              el.setAttribute("aria-pressed", String(el.dataset.settingDensity === state.settings.density));
            });
          });
        });
        node.querySelectorAll("[data-setting-toggle]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const key = btn.dataset.settingToggle;
            state.settings[key] = !state.settings[key];
            btn.setAttribute("aria-checked", String(state.settings[key]));
            saveNow();
          });
        });
      }
    });
  }

  function openSearch() {
    if (activeMock()) {
      showToast("考试进行中，交卷后才能搜索题库");
      return;
    }
    ui.searchActive = 0;
    showModalContent({
      title: "搜索",
      body: false,
      size: "wide",
      extraClass: "search-modal",
      onMount: function (node) {
        node.innerHTML =
          '<div class="search-big">' + icon("search") +
          '<input id="globalSearch" type="search" autocomplete="off" placeholder="搜索题目、题库，或输入一个动作" aria-label="全局搜索">' +
          '<span class="kbd">Esc</span></div>' +
          '<div class="search-results" id="searchResults"></div>' +
          '<div class="modal-foot"><div class="grow">Enter 打开第一条 · 支持题目、题库与常用动作</div><button class="btn btn-secondary" data-close>关闭</button></div>';
        const input = node.querySelector("#globalSearch");
        const results = node.querySelector("#searchResults");
        function paint() {
          const query = input.value.trim();
          results.innerHTML = searchMarkup(query);
          results.querySelectorAll("[data-sr-type]").forEach(function (btn) {
            btn.addEventListener("click", function () {
              const type = btn.dataset.srType;
              const id = btn.dataset.srId;
              closeModal();
              if (type === "question") {
                const q = qById(id);
                if (!q) return;
                ui.bankId = q.bankId; ui.bankTab = "questions"; ui.bankChapter = "all"; ui.bankQuery = ""; ui.bankType = "all"; ui.bankSelected = q.id;
                EE.openBankQuestion(q);
              } else if (type === "action") {
                runSearchAction(id);
              } else if (type === "bank") {
                ui.bankId = id; ui.bankTab = "questions"; ui.bankChapter = "all"; ui.bankQuery = ""; ui.bankSelected = firstQuestionOfBank(id);
                navigate("bank");
              }
            });
          });
        }
        input.addEventListener("input", paint);
        input.addEventListener("keydown", function (event) {
          if (event.key === "Enter") {
            const first = results.querySelector("[data-sr-type]");
            if (first) { event.preventDefault(); first.click(); }
          }
        });
        paint();
        setTimeout(function () { input.focus(); }, 30);
      }
    });
  }

  function searchMarkup(query) {
    const actions = [
      { id: "today", label: "开始今日推荐", desc: "按预算组合到期、错题与新题", icon: "play" },
      { id: "review", label: "打开复习集合", desc: "待复习、错题、薄弱与已排除", icon: "refresh" },
      { id: "mock", label: "开始一次模考", desc: "限时独立作答并生成报告", icon: "target" },
      { id: "plan", label: "查看学习计划", desc: "今日任务与预算安排", icon: "calendar" },
      { id: "settings", label: "外观与设置", desc: "四套配色、密度与练习偏好", icon: "palette" }
    ];
    const matchedActions = actions.filter(function (a) { return !query || a.label.indexOf(query) !== -1 || a.desc.indexOf(query) !== -1; });
    const banks = state.banks.filter(function (b) { return !query || (b.name + b.short).indexOf(query) !== -1; });
    const questions = !query ? [] : state.questions.filter(function (q) {
      const chapter = chapterOf(q);
      return q.stem.indexOf(query) !== -1 || (chapter && chapter.name.indexOf(query) !== -1);
    }).slice(0, 8);
    let html = "";
    if (matchedActions.length) {
      html += '<div class="sr-group">快捷动作</div>' + matchedActions.map(function (a) {
        return '<button class="sr-item" data-sr-type="action" data-sr-id="' + a.id + '">' + icon(a.icon) +
          '<span class="body"><span class="t">' + a.label + '</span><span class="s" style="display:block">' + a.desc + "</span></span>" + icon("arrow-right", "icon-sm") + "</button>";
      }).join("");
    }
    if (banks.length) {
      html += '<div class="sr-group">题库</div>' + banks.map(function (b) {
        const total = state.questions.filter(function (q) { return q.bankId === b.id; }).length;
        return '<button class="sr-item" data-sr-type="bank" data-sr-id="' + b.id + '">' + icon("bank") +
          '<span class="body"><span class="t">' + esc(b.name) + '</span><span class="s" style="display:block">' + total + " 题 · " + b.chapters.length + " 个章节</span></span>" + icon("arrow-right", "icon-sm") + "</button>";
      }).join("");
    }
    if (questions.length) {
      html += '<div class="sr-group">题目</div>' + questions.map(function (q) {
        const chapter = chapterOf(q);
        return '<button class="sr-item" data-sr-type="question" data-sr-id="' + q.id + '">' + icon("file") +
          '<span class="body"><span class="t">' + esc(q.stem) + '</span><span class="s" style="display:block">' + esc((chapter ? chapter.name : "") + " · " + EE.TYPE_LABEL[q.type]) + "</span></span></button>";
      }).join("");
    }
    if (!html) html = '<div class="search-empty">没有找到匹配的题目或动作，换一个关键词试试。</div>';
    return html;
  }

  function runSearchAction(id) {
    if (id === "today") EE.openSetup("today");
    else if (id === "review") navigate("review");
    else if (id === "mock") EE.openMockConfig("fixed");
    else if (id === "plan") navigate("plan");
    else if (id === "settings") openSettings();
  }

  function navigate(name) {
    if (!name) return;
    if (ui.drawerOpen) EE.closeDrawer();
    ui.view = name;
    renderChrome();
    renderView();
    const viewport = document.getElementById("viewport");
    if (viewport) viewport.scrollTop = 0;
  }

  function renderChrome() {
    const sets = reviewSets();
    const nav = [
      { id: "home", label: "刷题", icon: "home" },
      { id: "bank", label: "题库", icon: "bank" },
      { id: "mock", label: "模考", icon: "target" },
      { id: "profile", label: "档案", icon: "chart" }
    ];
    const sideNav = document.getElementById("sideNav");
    const tabbar = document.getElementById("tabbar");
    const crumbs = document.getElementById("crumbs");
    const sideGoal = document.getElementById("sideGoal");
    sideNav.innerHTML =
      '<div class="nav-group eyebrow">主学习</div>' +
      nav.map(function (n) {
        const active = ui.view === n.id || (n.id === "bank" && ui.view === "import");
        return '<button class="nav-item' + (active ? " is-active" : "") + '" data-nav="' + n.id + '"' + (active ? ' aria-current="page"' : "") + ">" + icon(n.icon) + '<span class="nav-label">' + n.label + "</span></button>";
      }).join("") +
      '<div class="nav-group eyebrow">复习与计划</div>' +
      '<button class="nav-item' + (ui.view === "review" ? " is-active" : "") + '" data-nav="review">' + icon("refresh") + '<span class="nav-label">复习</span><span class="nav-count">' + sets.due.length + "</span></button>" +
      '<button class="nav-item' + (ui.view === "plan" ? " is-active" : "") + '" data-nav="plan">' + icon("calendar") + '<span class="nav-label">学习计划</span></button>';
    tabbar.innerHTML = nav.map(function (n) {
      const active = ui.view === n.id || (ui.view === "report" && n.id === "mock") || (ui.view === "import" && n.id === "bank");
      return '<button class="m-tab' + (active ? " is-active" : "") + '" data-nav="' + n.id + '">' + icon(n.icon) + "<span>" + n.label + "</span></button>";
    }).join("");

    const goal = state.goal;
    const latest = state.mockHistory[0];
    sideGoal.innerHTML =
      '<div class="goal-name">' + esc(goal.name) + "</div>" +
      '<div class="goal-line"><span>' + cnDate(goal.date) + " · " + weekday(goal.date) + "</span><span>" + countdown(goal.date) + "</span></div>" +
      (latest ? '<div class="goal-line"><span>最近模考</span><span style="color:var(--fg);font-weight:600">' + latest.score + " / " + latest.total + "</span></div>" : '<div class="goal-line"><span>模考成绩</span><span>尚无</span></div>') +
      '<div class="progress-line"><i style="width:' + Math.min(100, latest ? pct(latest.score, goal.target) : 0) + '%"></i></div>';

    const crumbMap = {
      home: ["刷题", "首页"], review: ["刷题", "复习"], plan: ["刷题", "学习计划"],
      bank: ["题库", "题目列表"], mock: ["模考", "模考中心"], profile: ["档案", "备考情况"], report: ["模考", "成绩报告"],
      import: ["题库", "导入与校对"]
    };
    const crumb = crumbMap[ui.view] || ["工作台", ""];
    crumbs.innerHTML = '<span class="crumb-root">EASYEXAM</span><span class="sep" aria-hidden="true">/</span><span>' + crumb[0] + '</span><span class="sep" aria-hidden="true">/</span><span class="crumb-now">' + crumb[1] + "</span>";
  }

  function renderView() {
    if (ui.view === "home") EE.renderHome();
    else if (ui.view === "review") EE.renderReview();
    else if (ui.view === "bank") EE.renderBank();
    else if (ui.view === "mock") EE.renderMock();
    else if (ui.view === "report") EE.renderReport();
    else if (ui.view === "profile") EE.renderProfile();
    else if (ui.view === "plan") EE.renderPlan();
    else if (ui.view === "import") EE.renderImportWorkspace();
    renderChrome();
  }

  function firstQuestionOfBank(bankId) {
    const q = state.questions.find(function (item) { return item.bankId === bankId; });
    return q ? q.id : "";
  }

  function practiceSessions() {
    return state.sessions.practice.filter(function (s) { return s && !s.finished; });
  }

  function sessionById(id) {
    const p = state.sessions.practice.find(function (s) { return s.id === id; });
    if (p) return p;
    if (state.sessions.mock && state.sessions.mock.id === id) return state.sessions.mock;
    return null;
  }

  function currentSession() {
    return ui.runnerSessionId ? sessionById(ui.runnerSessionId) : null;
  }

  function activeMock() {
    const s = state.sessions.mock;
    return s && !s.finished ? s : null;
  }

  function removePracticeSession(id) {
    state.sessions.practice = state.sessions.practice.filter(function (s) { return s.id !== id; });
    save();
  }

  window.EE = {
    D: D,
    get TODAY() { return TODAY; },
    KEYS: { current: KEY, legacy: LEGACY },
    TYPE_LABEL: { single: "单选", multiple: "多选", judge: "判断" },
    PRESET_LABEL: {
      today: "今日推荐", sequential: "顺序通刷", random: "随机刷题", recite: "快速背题",
      due: "到期复习", wrong: "错题攻克", weak: "薄弱突破", timed: "限时练习",
      custom: "自由组题", single: "单题练习", selected: "自选题目", excluded: "查漏补缺",
      report: "报告失分训练", fixed: "模拟卷 A", quick: "快速测评", retry: "错题再练"
    },
    state: state,
    ui: ui,
    save: save,
    saveNow: saveNow,
    pad: pad,
    shift: shift,
    cnDate: cnDate,
    weekday: weekday,
    dayDiff: dayDiff, countdown: countdown,
    dayLabel: dayLabel,
    minutesLabel: minutesLabel,
    minutesText: minutesText,
    esc: esc,
    icon: icon,
    pct: pct,
    ring: ring,
    shuffle: shuffle,
    qById: qById,
    bankById: bankById,
    bankOf: bankOf,
    chapterOf: chapterOf,
    questionTitle: questionTitle,
    rec: rec,
    attemptsOf: attemptsOf,
    statsOf: statsOf,
    isExcluded: isExcluded,
    isWrong: isWrong,
    isWeak: isWeak,
    isDue: isDue,
    accessibleQuestions: accessibleQuestions,
    everAttempted: everAttempted,
    dueLabel: dueLabel,
    reviewSets: reviewSets,
    recordAttempt: recordAttempt,
    rateCard: rateCard,
    toggleWeak: toggleWeak,
    estimateQuestionMinutes: estimateQuestionMinutes,
    estimateItemsMinutes: estimateItemsMinutes,
    goalActive: goalActive,
    focusBankId: focusBankId,
    setGoalEnabled: setGoalEnabled,
    phaseForDate: phaseForDate,
    markRead: markRead,
    chapterStats: chapterStats,
    overallStats: overallStats,
    dailyStats: dailyStats,
    activityToday: activityToday,
    streakDays: streakDays,
    recommendedPlan: recommendedPlan,
    seqInfo: seqInfo,
    markSequentialDone: markSequentialDone,
    resetSequential: resetSequential,
    nextUncovered: nextUncovered,
    ensurePlan: ensurePlan,
    activePlan: activePlan,
    togglePlan: togglePlan,
    allTasks: allTasks,
    findTask: findTask,
    taskForDate: taskForDate,
    completeTask: completeTask,
    applyLearningToPlan: applyLearningToPlan,
    skipTask: skipTask,
    resetPlanFuture: resetPlanFuture,
    setGoal: setGoal,
    refreshToday: refreshToday,
    resolvedMode: resolvedMode,
    applySettings: applySettings,
    showToast: showToast,
    showModalContent: showModalContent,
    closeModal: closeModal,
    openSettings: openSettings,
    openGoalEditor: openGoalEditor,
    saveGoalFromModal: saveGoalFromModal,
    openSearch: openSearch,
    navigate: navigate,
    renderChrome: renderChrome,
    renderView: renderView,
    firstQuestionOfBank: firstQuestionOfBank,
    practiceSessions: practiceSessions,
    sessionById: sessionById,
    currentSession: currentSession,
    activeMock: activeMock,
    removePracticeSession: removePracticeSession
  };

  setInterval(function () {
    if (refreshToday()) { renderChrome(); renderView(); }
  }, 60000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && refreshToday()) { renderChrome(); renderView(); }
  });
})();
