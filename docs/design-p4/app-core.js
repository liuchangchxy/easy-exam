(function () {
  "use strict";

  const D = window.EasyExamData;
  const TODAY = D.TODAY;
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
    if (!state.practiceHistory) state.practiceHistory = [];
    if (!state.seq) state.seq = {};
    if (!state.settings) state.settings = { theme: "editorial", mode: "system", density: "comfortable", timer: true, instantJudge: false };
    if (!state.records) state.records = {};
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
    return seeded;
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
  function save() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (error) {}
      saveTimer = null;
    }, 60);
  }
  function saveNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (error) {}
  }

  function qById(id) { return state.questions.find(function (q) { return q.id === id; }); }
  function bankById(id) { return state.banks.find(function (b) { return b.id === id; }); }
  function bankOf(q) { return bankById(q.bankId); }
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

  function updateCard(r, correct, rating) {
    if (!correct) {
      const c = r.card || { stability: 0.8, reps: 0, lapses: 0 };
      c.lapses = (c.lapses || 0) + 1;
      c.stability = Math.max(0.4, (c.stability || 0.8) * 0.35);
      c.due = shift(1);
      c.reps = 0;
      c.lastRating = "again";
      r.card = c;
      return;
    }
    const grade = rating || "good";
    const factor = grade === "easy" ? 2.6 : grade === "hard" ? 1.35 : grade === "again" ? 1 : 2.1;
    const c = r.card || { stability: 0.8, reps: 0, lapses: 0 };
    c.stability = Math.min(60, Math.max(1, (c.stability || 0.8) * factor + 0.3));
    c.reps = (c.reps || 0) + 1;
    c.due = shift(Math.max(1, Math.round(c.stability)));
    c.lastRating = grade;
    r.card = c;
  }

  function recordAttempt(qid, correct, meta) {
    meta = meta || {};
    const r = rec(qid);
    const at = {
      at: Date.now(),
      date: TODAY,
      correct: Boolean(correct),
      chosen: (meta.chosen || []).slice(),
      elapsed: Math.max(0, Math.round(meta.elapsed || 0)),
      mode: meta.mode || "practice",
      sessionId: meta.sessionId || null,
      partial: Boolean(meta.partial),
      rating: meta.rating || null
    };
    r.attempts.push(at);
    if (r.attempts.length > 120) r.attempts.shift();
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
    if (r.weak || r.everWrong || r.card) updateCard(r, correct, meta.rating);
    save();
  }

  function rateCard(qid, rating) {
    const r = rec(qid);
    if (!r.card) return;
    const c = r.card;
    if (rating === "again") {
      c.stability = Math.max(0.4, (c.stability || 1) * 0.4);
      c.due = shift(1);
      c.lapses = (c.lapses || 0) + 1;
    } else if (rating === "hard") {
      c.stability = Math.max(1, (c.stability || 1) * 0.8);
      c.due = shift(Math.max(1, Math.round(c.stability)));
    } else if (rating === "easy") {
      c.stability = Math.min(90, (c.stability || 1) * 1.4);
      c.due = shift(Math.max(2, Math.round(c.stability)));
    } else {
      c.due = shift(Math.max(1, Math.round(c.stability || 1)));
    }
    c.lastRating = rating;
    save();
  }

  function markRead(qid) {
    const r = rec(qid);
    r.read = r.read || { count: 0, lastAt: null };
    r.read.count += 1;
    r.read.lastAt = TODAY;
    save();
  }

  function chapterStats() {
    const out = [];
    state.banks.forEach(function (bank) {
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

  function overallStats() {
    const questions = accessibleQuestions();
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
      coverage: pct(covered, questions.length)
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

  function recommendedPlan(budgetMinutes, bankId) {
    const sets = reviewSets();
    const scope = bankId || (state.goal && state.goal.bankId) || null;
    function inScope(q) { return !scope || q.bankId === scope; }
    const budget = budgetMinutes || (state.plan && state.plan.budget) || 60;
    const limit = Math.max(4, Math.floor(budget / 1.4));
    const chosen = [];
    const seen = new Set();
    function push(q, reason) {
      if (!q || seen.has(q.id)) return;
      seen.add(q.id);
      chosen.push({ qid: q.id, reason: reason });
    }
    const dueAll = sets.due.length;
    const scopedDue = sets.due.filter(inScope);
    scopedDue.forEach(function (q) { if (chosen.length < limit) push(q, "due"); });
    const hiddenDue = Math.max(0, scopedDue.length - chosen.length);
    sets.wrong.filter(inScope).forEach(function (q) { if (chosen.length < limit) push(q, "wrong"); });
    sets.weak.filter(inScope).forEach(function (q) { if (chosen.length < limit) push(q, "weak"); });
    accessibleQuestions().filter(inScope).forEach(function (q) {
      if (chosen.length < limit && !everAttempted(q) && !isExcluded(q)) push(q, "new");
    });
    return {
      items: chosen,
      qids: chosen.map(function (item) { return item.qid; }),
      minutes: Math.max(2, Math.round(chosen.length * 1.4)),
      budget: budget,
      limit: limit,
      dueTotal: scopedDue.length,
      dueAll: dueAll,
      otherDue: Math.max(0, dueAll - scopedDue.length),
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
    const doneSet = new Set(st.completed.filter(function (id) { return qById(id); }));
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

  function nextUncovered(limit) {
    return state.questions.filter(function (q) {
      return !isExcluded(q) && !everAttempted(q);
    }).slice(0, limit || 12);
  }

  function makeTask(id, type, title, desc, count, minutes, preset, reason) {
    return { id: id, type: type, title: title, desc: desc, count: count, minutes: Math.max(1, Math.round(minutes)), preset: preset, status: "todo", sessionId: null, reason: reason || "" };
  }

  function buildPlanDays() {
    const sets = reviewSets();
    const stats = overallStats();
    const uncovered = stats.total - stats.covered;
    const dueCount = sets.due.length;
    const weakCount = sets.weak.length;
    const wrongCount = sets.wrong.length;
    const days = [];
    const goalDiff = dayDiff(state.goal.date);
    const horizon = goalDiff >= 0 && goalDiff <= 6 ? goalDiff + 1 : 7;
    for (let i = 0; i < horizon; i += 1) {
      const date = shift(i);
      const tasks = [];
      const isExamDay = goalDiff >= 0 && goalDiff <= 6 && i === goalDiff;
      if (isExamDay) {
        tasks.push(makeTask("t-" + date + "-exam", "状态维持", "考试日 · 只看错题与笔记", "不安排新题，不做长模考", Math.min(8, Math.max(3, wrongCount)), 10, "wrong", "maintain"));
      } else if (i === 0) {
        if (dueCount) tasks.push(makeTask("t-" + date + "-due", "到期复习", "到期复习 · " + Math.min(dueCount, 20) + " 题", "按真实到期队列巩固，不因预算隐藏", Math.min(dueCount, 20), Math.max(8, Math.min(dueCount, 20) * 1.2), "due", "due"));
        if (weakCount) tasks.push(makeTask("t-" + date + "-weak", "薄弱突破", "薄弱突破 · " + Math.min(weakCount, 10) + " 题", "聚焦你主动标记的薄弱题", Math.min(weakCount, 10), Math.max(8, Math.min(weakCount, 10) * 1.4), "weak", "weak"));
        if (uncovered) tasks.push(makeTask("t-" + date + "-new", "顺序通刷", "顺序通刷 · 新题 " + Math.min(uncovered, 10) + " 题", "按题库真实顺序推进，不跳章", Math.min(uncovered, 10), 16, "sequential", "coverage"));
        if (!tasks.length) tasks.push(makeTask("t-" + date + "-wrong", "错题巩固", "错题巩固 · 全部错题", "错题清空后不会自动生成", Math.max(1, wrongCount), 12, "wrong", "wrong"));
      } else if (i === 1 || i === 4) {
        tasks.push(makeTask("t-" + date + "-mock", "独立模考", "模拟卷 A · 20 题", "限时 20 分钟，独立作答并生成报告", 20, 20, "mock", "mock"));
        if (dueCount) tasks.push(makeTask("t-" + date + "-due", "到期复习", "到期复习 · 预计 " + Math.min(dueCount + 2, 16) + " 题", "到期量随前一日作答更新", Math.min(dueCount + 2, 16), 12, "due", "due"));
      } else {
        if (dueCount) tasks.push(makeTask("t-" + date + "-due", "到期复习", "到期复习 · 预计 " + Math.min(dueCount + i, 18) + " 题", "保持到期队列清空", Math.min(dueCount + i, 18), 12, "due", "due"));
        if (uncovered) tasks.push(makeTask("t-" + date + "-new", "顺序通刷", "顺序通刷 · 新题 " + Math.min(uncovered, 8) + " 题", "扩大题库覆盖", Math.min(uncovered, 8), 15, "sequential", "coverage"));
        if (weakCount) tasks.push(makeTask("t-" + date + "-weak", "专项训练", "弱项专项 · " + Math.min(weakCount, 8) + " 题", "针对当前最薄弱章节", Math.min(weakCount, 8), 12, "weak", "weak"));
      }
      if (!isExamDay) {
        let used = tasks.reduce(function (sum, task) { return sum + task.minutes; }, 0);
        const budget = (state.plan && state.plan.budget) || 60;
        const extras = [];
        if (wrongCount) extras.push({ type: "错题巩固", preset: "wrong", desc: "用剩余预算巩固当前错题", pool: wrongCount });
        if (uncovered) extras.push({ type: "顺序通刷", preset: "sequential", desc: "继续按真实顺序扩大覆盖", pool: uncovered });
        if (weakCount) extras.push({ type: "薄弱突破", preset: "weak", desc: "处理主动标记的薄弱题", pool: weakCount });
        let extraIndex = 0;
        while (used < budget - 8 && extraIndex < extras.length) {
          const extra = extras[extraIndex];
          const remaining = budget - used;
          const count = Math.min(12, extra.pool, Math.max(4, Math.floor(remaining / 1.5)));
          if (count < 4) { extraIndex += 1; continue; }
          const minutes = Math.max(6, Math.round(count * 1.5));
          tasks.push(makeTask("t-" + date + "-extra" + extraIndex, extra.type, extra.type + " · 加练 " + count + " 题", extra.desc, count, minutes, extra.preset, extra.preset));
          used += minutes;
          extraIndex += 1;
        }
      }
      days.push({ date: date, tasks: tasks });
    }
    return days;
  }

  function ensurePlan() {
    if (!state.plan) return;
    if (state.plan.paused) return;
    if (!state.plan.days || !state.plan.days.length || state.plan.start !== TODAY) {
      const priorDone = {};
      if (state.plan && state.plan.days) {
        state.plan.days.forEach(function (day) {
          day.tasks.forEach(function (task) {
            if (task.status === "done") priorDone[task.id] = true;
          });
        });
      }
      state.plan.start = TODAY;
      state.plan.days = buildPlanDays();
      state.plan.days.forEach(function (day) {
        day.tasks.forEach(function (task) {
          if (priorDone[task.id]) task.status = "done";
        });
      });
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

  function completeTask(taskId, sessionId) {
    const task = findTask(taskId);
    if (!task) return;
    task.status = "done";
    task.sessionId = sessionId || null;
    save();
  }

  function skipTask(taskId) {
    const task = findTask(taskId);
    if (!task || task.status === "done") return;
    task.status = task.status === "skipped" ? "todo" : "skipped";
    save();
  }

  function resetPlanFuture() {
    if (!state.plan) return;
    const fresh = buildPlanDays();
    const doneMap = {};
    allTasks().forEach(function (task) {
      if (task.status === "done") doneMap[task.id] = task;
    });
    state.plan.days = fresh.map(function (day) {
      return {
        date: day.date,
        tasks: day.tasks.map(function (task) { return doneMap[task.id] || task; })
      };
    });
    state.plan.start = TODAY;
    save();
  }

  function resolvedMode() {
    if (state.settings.mode === "system") {
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return state.settings.mode;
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
      { id: "editorial", name: "Editorial", desc: "温润阅读 · 纸张与墨色", dots: ["#f7f4ec", "#2b2723", "#2c6c68"] },
      { id: "gruvbox", name: "Gruvbox", desc: "沉稳复古 · 暖黄与砖红", dots: ["#fbf1c7", "#3c3836", "#c35a0c"] },
      { id: "everforest", name: "Everforest", desc: "自然柔和 · 苔绿与米白", dots: ["#f3f0e2", "#5c6a72", "#5c7a2e"] },
      { id: "catppuccin", name: "Catppuccin", desc: "现代柔和 · 淡紫与雾蓝", dots: ["#eff1f5", "#4c4f69", "#6d5bd0"] }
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
      sub: "主题、阅读密度与练习偏好即时生效，并保存在本机。",
      size: "wide",
      body:
        '<div class="settings-block"><div class="sec-label"><span>配色家族</span><span>每套独立支持明暗</span></div><div class="theme-grid">' + themeCards + "</div></div>" +
        '<div class="settings-block"><div class="row wrap" style="justify-content:space-between"><div><div class="field-label">明暗模式</div><div class="hint">跟随系统会随设备外观自动切换</div></div><div class="seg" role="group" aria-label="明暗模式">' + modeButtons + "</div></div></div>" +
        '<div class="settings-block"><div class="row wrap" style="justify-content:space-between"><div><div class="field-label">信息密度</div><div class="hint">仅调整间距，不缩小字号</div></div><div class="seg" role="group" aria-label="信息密度">' + densityButtons + "</div></div></div>" +
        '<div class="settings-block"><div class="setting-row"><div class="copy"><div class="t">显示练习计时</div><div class="s">关闭后计时仍在后台记录，限时模式除外</div></div><button class="switch" role="switch" data-setting-toggle="timer" aria-checked="' + state.settings.timer + '" aria-label="显示练习计时"></button></div>' +
        '<div class="setting-row"><div class="copy"><div class="t">单选与判断点选即判</div><div class="s">关闭时统一先选答案、再点提交</div></div><button class="switch" role="switch" data-setting-toggle="instantJudge" aria-checked="' + state.settings.instantJudge + '" aria-label="单选与判断点选即判"></button></div></div>' +
        '<div class="settings-block"><div class="setting-row"><div class="copy"><div class="t">AI 增强</div><div class="s">未配置模型 · 核心刷题不受影响</div></div><button class="btn btn-secondary btn-sm" data-act="ai-info">查看说明</button></div></div>' +
        '<div class="settings-block"><div class="setting-row"><div class="copy"><div class="t">演示数据</div><div class="s">141 道演示题 · 非真实考试原题</div></div><span class="badge">已标注</span></div>' +
        '<div class="setting-row"><div class="copy"><div class="t">账户</div><div class="s">林澈 · 实例管理员 · 个人自托管实例</div></div><span class="avatar" aria-hidden="true">林</span></div></div>',
      footer: '<div class="grow">快捷键：⌘K 搜索 · Esc 关闭</div><button class="btn btn-primary" data-close>完成</button>',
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
    ui.searchActive = 0;
    showModalContent({
      title: "搜索与命令",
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
      { id: "today", label: "开始今日推荐", desc: "按预算组合到期、错题与未覆盖题", icon: "play" },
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
        return '<button class="nav-item' + (ui.view === n.id ? " is-active" : "") + '" data-nav="' + n.id + '"' + (ui.view === n.id ? ' aria-current="page"' : "") + ">" + icon(n.icon) + '<span class="nav-label">' + n.label + "</span></button>";
      }).join("") +
      '<div class="nav-group eyebrow">复习与计划</div>' +
      '<button class="nav-item' + (ui.view === "review" ? " is-active" : "") + '" data-nav="review">' + icon("refresh") + '<span class="nav-label">复习</span><span class="nav-count">' + sets.due.length + "</span></button>" +
      '<button class="nav-item' + (ui.view === "plan" ? " is-active" : "") + '" data-nav="plan">' + icon("calendar") + '<span class="nav-label">学习计划</span></button>';
    tabbar.innerHTML = nav.map(function (n) {
      return '<button class="m-tab' + (ui.view === n.id || (ui.view === "report" && n.id === "mock") ? " is-active" : "") + '" data-nav="' + n.id + '">' + icon(n.icon) + "<span>" + n.label + "</span></button>";
    }).join("");

    const goal = state.goal;
    const latest = state.mockHistory[0];
    sideGoal.innerHTML =
      '<div class="goal-name">' + esc(goal.name) + "</div>" +
      '<div class="goal-line"><span>' + cnDate(goal.date) + " · " + weekday(goal.date) + "</span><span>" + countdown(goal.date) + "</span></div>" +
      (latest ? '<div class="goal-line"><span>最近模考</span><span style="color:var(--fg);font-weight:600">' + latest.score + " / " + latest.total + "</span></div>" : '<div class="goal-line"><span>独立成绩</span><span>尚无</span></div>') +
      '<div class="progress-line"><i style="width:' + Math.min(100, latest ? pct(latest.score, goal.target) : 0) + '%"></i></div>';

    const crumbMap = {
      home: ["刷题", "首页"], review: ["刷题", "复习"], plan: ["刷题", "学习计划"],
      bank: ["题库", "工作区"], mock: ["模考", "模考中心"], profile: ["档案", "备考诊断"], report: ["模考", "成绩报告"]
    };
    const crumb = crumbMap[ui.view] || ["工作台", ""];
    crumbs.innerHTML = '<span class="crumb-root">EASYEXAM</span><span class="sep">/</span><span>' + crumb[0] + '</span><span class="sep">/</span><span class="crumb-now">' + crumb[1] + "</span>";
  }

  function renderView() {
    if (ui.view === "home") EE.renderHome();
    else if (ui.view === "review") EE.renderReview();
    else if (ui.view === "bank") EE.renderBank();
    else if (ui.view === "mock") EE.renderMock();
    else if (ui.view === "report") EE.renderReport();
    else if (ui.view === "profile") EE.renderProfile();
    else if (ui.view === "plan") EE.renderPlan();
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
    TODAY: TODAY,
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
    skipTask: skipTask,
    resetPlanFuture: resetPlanFuture,
    resolvedMode: resolvedMode,
    applySettings: applySettings,
    showToast: showToast,
    showModalContent: showModalContent,
    closeModal: closeModal,
    openSettings: openSettings,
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
})();
