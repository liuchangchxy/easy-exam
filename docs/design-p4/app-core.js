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
  function dateDiff(a, b) {
    const x = new Date(a + "T12:00:00").getTime();
    const y = new Date(b + "T12:00:00").getTime();
    return Math.round((x - y) / 86400000);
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
      if (!m.kindLabel) m.kindLabel = m.kind === "fixed" ? "基础模拟" : m.kind === "quick" ? "快速测评" : m.kind === "retry" ? "错题再练" : m.kind === "custom" ? "自定义试卷" : "原卷重考";
      if (m.kind === "fixed" && m.kindLabel === "全真模拟") m.kindLabel = "基础模拟";
      if (typeof m.countsForTrend !== "boolean") m.countsForTrend = m.kind === "fixed";
      if (m.kind !== "fixed") m.countsForTrend = false;
      if (typeof m.representative !== "boolean") m.representative = m.kind === "fixed";
      if (m.planTaskId === undefined) m.planTaskId = null;
      if (m.planCredit === undefined) m.planCredit = null;
      if (m.planId === undefined) m.planId = null;
      if (!Array.isArray(m.bankIds)) m.bankIds = m.bankId ? [m.bankId] : [];
      if (!m.scope) m.scope = { bankIds: m.bankIds.slice(), chapterIds: [], qids: null };
      /* 已保存的报告必须能独立渲染：旧版或手工写入的记录缺少快照字段时补空，
         不伪造题目内容，也不让模考页因一条残缺记录整体崩溃。 */
      if (!Array.isArray(m.items)) m.items = [];
      if (!Array.isArray(m.sections)) m.sections = [];
      if (typeof m.answeredCount !== "number") m.answeredCount = m.items.filter(function (i) { return i && i.answered; }).length;
      if (typeof m.durationSec !== "number") m.durationSec = 0;
      if (typeof m.total !== "number") m.total = 100;
      if (!m.title) m.title = m.kindLabel;
      if (!m.date) m.date = TODAY;
    });
    if (!state.practiceHistory) state.practiceHistory = [];
    state.practiceHistory.forEach(function (h) {
      if (h.planId === undefined) h.planId = null;
      if (h.planTaskId === undefined) h.planTaskId = null;
    });
    if (!Array.isArray(state.planHistory)) state.planHistory = [];
    if (!state.seq) state.seq = {};
    if (!state.settings) state.settings = { theme: "editorial", mode: "system", density: "comfortable", timer: true, instantJudge: false };
    if (!state.settings.reading) state.settings.reading = { size: "m", leading: "normal", measure: "normal" };
    if (["owner", "editor", "viewer"].indexOf(state.previewRole) === -1) state.previewRole = "owner";
    if (!Array.isArray(state.regrades)) state.regrades = [];
    /* CurrentAdjudication 与 Attempt 分开存储：历史事实永远留在 attempts，当前解释单独存放。 */
    if (!state.adjudications || typeof state.adjudications !== "object") state.adjudications = {};
    if (!state.records) state.records = {};
    if (!state.goal) state.goal = { enabled: false, name: "未设置考试目标", date: shift(30), pass: 70, target: 80, bankIds: [], bankId: null, scopeType: "banks" };
    if (typeof state.goal.enabled !== "boolean") state.goal.enabled = true;
    if (!Array.isArray(state.goal.bankIds)) {
      state.goal.bankIds = state.goal.bankId && state.banks && state.banks.some(function (b) { return b.id === state.goal.bankId; }) ? [state.goal.bankId] : [];
    }
    state.goal.bankIds = state.goal.bankIds.filter(function (id) { return state.banks.some(function (b) { return b.id === id; }); });
    if (!state.goal.bankId || !state.goal.bankIds.length) state.goal.bankId = state.goal.bankIds[0] || null;
    if (!state.goal.scopeType) state.goal.scopeType = "banks";
    if (state.goal && state.goal.enabled && !state.goal.bankIds.length) state.goal.enabled = false;
    if (state.plan && !state.plan.paused && !state.plan.days) state.plan.days = [];
    if (state.plan) {
      if (!state.plan.planId) state.plan.planId = nextId("plan");
      if (!state.plan.revision) state.plan.revision = 1;
      if (!state.plan.days) state.plan.days = [];
      state.plan.days.forEach(function (day) {
        (day.tasks || []).forEach(function (task) {
          if (!task.requestedCount) task.requestedCount = Math.max(1, task.count || (task.qids && task.qids.length) || 1);
          if (!task.count) task.count = task.requestedCount;
          if (!Array.isArray(task.completedQids)) task.completedQids = [];
          if (!Array.isArray(task.sessions)) task.sessions = (task.progress && task.progress.sessions) || [];
          if (task.scope === undefined) task.scope = null;
          if (task.qids === undefined) task.qids = null;
          if (task.scopeType === undefined) task.scopeType = task.qids ? "qids" : "set";
          if (task.overBudget === undefined) task.overBudget = false;
          if (!task.date) task.date = day.date;
          if (!task.taskId) task.taskId = task.id || nextId("t");
          task.id = task.taskId;
          task.planId = task.planId || state.plan.planId;
          if (!task.semanticKey) task.semanticKey = taskSemanticKey(task);
          if (!task.progress) task.progress = { count: task.completedQids.length, seconds: 0, sessions: task.sessions.slice() };
        });
      });
    }
    if (!state.importDraft) state.importDraft = null;
    let maxOrder = 0;
    (state.questions || []).forEach(function (q, i) {
      if (typeof q.order !== "number") q.order = i + 1;
      if (q.order > maxOrder) maxOrder = q.order;
      if (!Array.isArray(q.tags)) q.tags = [];
      if (q.subtype === undefined) {
        q.subtype = q.type === "fill" ? "fill" : q.type === "essay" ? "essay" : q.type === "subjective" ? "essay" : null;
      }
      if (q.subjective === undefined) q.subjective = isSubjectiveType(q.type) || q.type === "subjective";
      if (!Array.isArray(q.images)) q.images = [];
      if (q.material === undefined) q.material = "";
      if (!Array.isArray(q.rubric)) q.rubric = [];
      if (q.source === undefined) q.source = "";
    });
    if (typeof state.nextOrder !== "number" || state.nextOrder <= maxOrder) state.nextOrder = maxOrder + 1;
    Object.keys(state.records || {}).forEach(function (id) {
      const r = state.records[id];
      (r.attempts || []).forEach(function (a) {
        if (a.graded === undefined) a.graded = typeof a.correct === "boolean";
        if (a.subjective === undefined) a.subjective = false;
        if (a.qVersion === undefined) a.qVersion = null;
        if (a.answerAt === undefined) a.answerAt = null;
        if (a.evaluator === undefined) a.evaluator = null;
        /* 兼容旧状态：把当时的判定补成显式历史字段，之后不再改写。 */
        if (a.submittedAt === undefined) a.submittedAt = a.at || null;
        if (a.correctnessAtTime === undefined) a.correctnessAtTime = typeof a.correct === "boolean" ? a.correct : null;
        if (a.scoreRatioAtTime === undefined) a.scoreRatioAtTime = typeof a.correct === "boolean" ? (a.correct ? 1 : 0) : null;
        if (a.evaluatorAtTime === undefined) a.evaluatorAtTime = a.evaluator || null;
        if (a.cardSnapshotBeforeAttempt === undefined) a.cardSnapshotBeforeAttempt = a.cardBase || null;
      });
    });
    if (state.lastBankId && !state.banks.some(function (b) { return b.id === state.lastBankId; })) state.lastBankId = null;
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
    reviewType: "all",
    reviewChapter: "all",
    reviewDifficulty: "all",
    reviewOpen: new Set(),
    reviewSel: new Set(),
    bankTab: "questions",
    bankId: "b-gaochu",
    bankChapter: "all",
    bankQuery: "",
    bankType: "all",
    bankDifficulty: "all",
    bankTag: "all",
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
    searchActive: 0,
    homeBudget: 45,
    planBudget: 60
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

  function nextId(prefix) {
    return (prefix || "id") + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  }
  function nextOrder() {
    const value = state.nextOrder || 1;
    state.nextOrder = value + 1;
    return value;
  }

  /* 题型语义：正式产品保留 FILL / ESSAY，界面统一按主观题处理。 */
  function isSubjectiveType(type) {
    return type === "subjective" || type === "essay" || type === "fill";
  }
  function subtypeOf(q) {
    if (!q) return null;
    if (q.subtype) return q.subtype;
    if (q.type === "fill") return "fill";
    if (q.type === "essay") return "essay";
    return q.type === "subjective" ? "essay" : null;
  }
  function subtypeLabel(q) {
    const s = subtypeOf(q);
    return s === "fill" ? "填空题" : s === "essay" ? "简答 / 论述" : "";
  }
  function chapterDisplay(chapter, bank) {
    if (!chapter) return "";
    return (bank ? bank.short + " · " : "") + chapter.name;
  }
  /* 题目配图统一渲染为可放大的缩略图；alt 同时用于图片、按钮和无障碍名称。 */
  function figureMarkup(images) {
    if (!images || !images.length) return "";
    return '<div class="q-figures">' + images.map(function (img, i) {
      const alt = img.alt || ("题目配图 " + (i + 1));
      return '<figure class="q-figure"><button type="button" class="q-figure-btn" data-act="open-lightbox" data-src="' + esc(img.src) + '" data-alt="' + esc(alt) + '" aria-label="放大查看配图：' + esc(alt) + '">' +
        '<img src="' + esc(img.src) + '" alt="' + esc(alt) + '" loading="lazy"></button>' +
        '<figcaption>' + esc(alt) + "</figcaption></figure>";
    }).join("") + "</div>";
  }
  function scopeKeyOf(scope) {
    const s = scopeOf(scope);
    if (s.qids) return "q:" + s.qids.slice().sort().join(",");
    return "b:" + s.bankIds.slice().sort().join("+") + "|c:" + s.chapterIds.slice().sort().join("+");
  }
  function taskSemanticKey(task) {
    const scope = task.scope || { bankIds: [], chapterIds: [], qids: task.qids || null };
    return [
      task.date || "",
      task.reason || "",
      task.preset || "",
      scopeKeyOf(scope)
    ].join("|");
  }
  function versionSnapshot(q) {
    return {
      version: q.version,
      date: TODAY,
      note: "编辑前版本",
      stem: q.stem,
      type: q.type,
      subtype: subtypeOf(q),
      options: (q.options || []).map(function (o) { return { key: o.key, text: o.text }; }),
      answer: (q.answer || []).slice(),
      explanation: q.explanation || "",
      material: q.material || "",
      images: (q.images || []).map(function (img) { return { src: img.src, alt: img.alt }; }),
      rubric: (q.rubric || []).slice(),
      difficulty: q.difficulty || "",
      bankId: q.bankId,
      chapterId: q.chapterId,
      tags: (q.tags || []).slice(),
      source: q.source || ""
    };
  }

  /* 权限：原型只在本机预览角色，不冒充服务端权限。 */
  const ROLE_RANK = { owner: 3, editor: 2, viewer: 1 };
  function currentRole() {
    const role = state.previewRole || "owner";
    return ROLE_RANK[role] ? role : "owner";
  }
  function can(action) {
    const role = currentRole();
    if (action === "practice" || action === "read") return true;
    if (action === "manage-members" || action === "transfer-ownership" || action === "delete-bank") return role === "owner";
    if (action === "export") return true;
    return role === "owner" || role === "editor";
  }

  function qById(id) { return state.questions.find(function (q) { return q.id === id; }); }
  function bankById(id) { return state.banks.find(function (b) { return b.id === id; }); }
  function bankOf(q) { return q ? bankById(q.bankId) : null; }
  function goalActive() {
    return Boolean(state.goal && state.goal.enabled !== false && goalBankIds().length);
  }
  function goalBankIds() {
    const g = state.goal || {};
    const ids = Array.isArray(g.bankIds) ? g.bankIds.filter(function (id) { return bankById(id); }) : [];
    if (ids.length) return ids;
    return g.bankId && bankById(g.bankId) ? [g.bankId] : [];
  }
  function goalScope() {
    if (!goalActive()) return null;
    return { bankIds: goalBankIds(), chapterIds: [], qids: null };
  }
  /* 统计 / 推荐 / 计划 / 模考的默认范围：有目标用目标，无目标用全部题库。
     focusScope() 只服务“当前浏览题库”的局部操作，不能驱动这些默认值。 */
  function defaultScope() {
    return goalScope() || { bankIds: [], chapterIds: [], qids: null };
  }
  function focusScope() {
    const gs = goalScope();
    if (gs) return gs;
    const last = state.lastBankId && bankById(state.lastBankId) ? state.lastBankId : (state.banks[0] && state.banks[0].id);
    return { bankIds: last ? [last] : [], chapterIds: [], qids: null };
  }
  function focusBankId() {
    const scope = focusScope();
    return scope.bankIds && scope.bankIds.length ? scope.bankIds[0] : null;
  }
  function setGoalEnabled(on) {
    state.goal.enabled = Boolean(on) && goalBankIds().length > 0;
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

  /* --------------------------------------------------------------- scopes */
  function scopeOf(spec) {
    if (!spec) return { bankIds: [], chapterIds: [], qids: null };
    if (typeof spec === "string") return { bankIds: [spec], chapterIds: [], qids: null };
    return {
      bankIds: (spec.bankIds || []).slice(),
      chapterIds: (spec.chapterIds || []).slice(),
      qids: spec.qids ? spec.qids.slice() : null
    };
  }
  function chapterDescendantIds(selected) {
    const ids = new Set(selected || []);
    const addChildren = function (bank, parentId) {
      (bank.chapters || []).forEach(function (chapter) {
        const parent = chapter.parentId || chapter.parent || null;
        if (parent === parentId && !ids.has(chapter.id)) {
          ids.add(chapter.id);
          addChildren(bank, chapter.id);
        }
      });
    };
    state.banks.forEach(function (bank) {
      Array.from(ids).forEach(function (id) { addChildren(bank, id); });
    });
    return Array.from(ids);
  }
  function matchesTypeFilter(q, filter) {
    if (!q || !filter || filter === "all") return true;
    const value = String(filter).toLowerCase();
    if (value === "subjective") return isSubjectiveType(q.type) || Boolean(q.subjective);
    if (value === "fill" || value === "essay") return subtypeOf(q) === value || q.type === value;
    return q.type === value;
  }
  function inScope(q, scope) {
    if (!q) return false;
    const s = scope || {};
    if (s.qids) return s.qids.indexOf(q.id) !== -1;
    if (s.bankIds && s.bankIds.length && s.bankIds.indexOf(q.bankId) === -1) return false;
    if (s.chapterIds && s.chapterIds.length && chapterDescendantIds(s.chapterIds).indexOf(q.chapterId) === -1) return false;
    return true;
  }
  function scopeQuestions(scope) {
    return accessibleQuestions().filter(function (q) { return inScope(q, scope); });
  }
  function scopeLabel(scope) {
    const s = scopeOf(scope);
    if (s.qids) return "已选 " + s.qids.length + " 题";
    if (!s.bankIds.length) return "全部题库";
    const names = s.bankIds.map(function (id) { const b = bankById(id); return b ? b.short : id; });
    return names.length > 2 ? names.slice(0, 2).join("、") + " 等 " + names.length + " 个题库" : names.join("、");
  }
  function sameScope(a, b) {
    const x = scopeOf(a), y = scopeOf(b);
    return (x.qids || []).join(",") === (y.qids || []).join(",") &&
      x.bankIds.slice().sort().join("+") === y.bankIds.slice().sort().join("+") &&
      x.chapterIds.slice().sort().join("+") === y.chapterIds.slice().sort().join("+");
  }
  /* 模考趋势只在“完全相同的题库范围”内比较：A↔A、A+B↔A+B 可比，A+B↔A 不可比。
     空 bankIds 表示全部题库，也按一个确定集合参与比较，而不是通配。 */
  function mockScopeBanksOf(record) {
    if (record.scope && Array.isArray(record.scope.bankIds) && record.scope.bankIds.length) return record.scope.bankIds.slice();
    if (Array.isArray(record.bankIds) && record.bankIds.length) return record.bankIds.slice();
    return record.bankId ? [record.bankId] : [];
  }
  function scopeBanksKey(ids) {
    const list = ids && ids.length ? ids.slice().sort() : state.banks.map(function (b) { return b.id; }).sort();
    return list.join(",");
  }
  function mockComparable(record, scope) {
    if (!record) return false;
    const ids = (scope && scope.bankIds) || [];
    return scopeBanksKey(mockScopeBanksOf(record)) === scopeBanksKey(ids);
  }
  function sessionKey(cfg) {
    const scope = scopeOf(cfg.scope || { bankIds: cfg.bankIds, qids: cfg.qids });
    const ids = (cfg.items || []).map(function (item) { return item.qid; }).join(",");
    return [
      cfg.preset || "custom",
      cfg.mode || "practice",
      cfg.feedback || "instant",
      scope.qids ? "q:" + ids : "s:" + scope.bankIds.slice().sort().join("+") + "/" + scope.chapterIds.slice().sort().join("+"),
      cfg.type || "all",
      cfg.difficulty || "all",
      cfg.timed ? "timed:" + (cfg.minutes || 0) : "free",
      cfg.planId || "",
      cfg.planTaskId || "",
      ids
    ].join("|");
  }

  /* -------------------------------------------------------------- records */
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
    const graded = attempts.filter(function (a) { return a.graded !== false && typeof a.correct === "boolean"; });
    const correct = graded.filter(function (a) { return a.correct; }).length;
    return {
      attempts: attempts.length,
      graded: graded.length,
      ungraded: attempts.length - graded.length,
      correct: correct,
      accuracy: pct(correct, graded.length),
      last: attempts.length ? attempts[attempts.length - 1] : null,
      answered: attempts.length > 0
    };
  }
  function isExcluded(q) { return Boolean(rec(q.id).excluded); }
  function isWrong(q) { const r = rec(q.id); return Boolean(r.wrong) && !r.excluded; }
  function isWeak(q) { const r = rec(q.id); return Boolean(r.weak) && !r.excluded; }
  /* 到期必须按“目标日期”判断：未来计划日只看在该日之前（含当天）到期的卡，
     不能把今天的到期状态搬到所有未来日期，也不能让未来到期题提前进入今天。 */
  function isDueOn(q, date) {
    const target = date || TODAY;
    const r = rec(q.id);
    return Boolean(r.card && r.card.due) && r.card.due <= target && !r.excluded;
  }
  function isDue(q) { return isDueOn(q, TODAY); }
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
      wrong: accessible.filter(isWrong).sort(function (a, b) { return (a.order || 0) - (b.order || 0); }),
      weak: accessible.filter(isWeak).sort(function (a, b) { return (a.order || 0) - (b.order || 0); }),
      excluded: state.questions.filter(isExcluded)
    };
  }
  /* §7：基集 ∩ 题库 ∩ 章节（含后代） ∩ 标签 ∩ 题型（类型族） ∩ 难度 */
  function filterSet(kind, filters) {
    filters = filters || {};
    const base = (reviewSets()[kind] || []).slice();
    const scope = scopeOf(filters.scope);
    const wantedTags = Array.isArray(filters.tags)
      ? filters.tags.filter(Boolean)
      : (filters.tag && filters.tag !== "all" ? [filters.tag] : []);
    const chapterIds = filters.chapterId && filters.chapterId !== "all" ? chapterDescendantIds([filters.chapterId]) : null;
    return base.filter(function (q) {
      if (!inScope(q, scope)) return false;
      if (filters.bankId && filters.bankId !== "all" && q.bankId !== filters.bankId) return false;
      if (chapterIds && chapterIds.indexOf(q.chapterId) === -1) return false;
      if (wantedTags.length && !wantedTags.every(function (tag) { return (q.tags || []).indexOf(tag) !== -1; })) return false;
      if (!matchesTypeFilter(q, filters.type)) return false;
      if (filters.difficulty && filters.difficulty !== "all" && q.difficulty !== filters.difficulty) return false;
      return true;
    });
  }

  /* 简化版 FSRS：按难度、间隔和可提取度推进稳定性，不伪造精确百分比。
     评分只作用于最近一次作答，避免旧评分把新的复习状态覆盖回去。
     reviewDate 显式指定本次复习日期：实时作答传 TODAY，历史重放传 attempt.date，
     否则历史重放会把每一次都当成今天，算错 elapsed。 */
  function nextCard(base, rating, elapsedDays, reviewDate) {
    const prev = base || {};
    const review = reviewDate || TODAY;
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
      due: shiftBy(review, interval),
      reps: (prev.reps || 0) + (grade === "again" ? 0 : 1),
      lapses: (prev.lapses || 0) + (grade === "again" ? 1 : 0),
      lastReview: review,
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

  function applyOutcome(r, correct, at) {
    if (correct === null || correct === undefined) return;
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
      at.cardSnapshotBeforeAttempt = at.cardBase;
      const elapsed = before && before.lastReview ? Math.max(0, -dayDiff(before.lastReview)) : 0;
      r.card = nextCard(before, correct ? "good" : "again", elapsed);
    }
  }

  function recordAttempt(qid, correct, meta) {
    meta = meta || {};
    const q = qById(qid);
    const r = rec(qid);
    const subjective = Boolean(meta.subjective) || (q ? isSubjectiveType(q.type) : false);
    /* 主观题永远不是自动判分：即使调用方传入布尔值，也只记录“已答未判”。 */
    const graded = !subjective && typeof correct === "boolean";
    const now = Date.now();
    /* Attempt 是永久不可变的历史事实：correct / graded / evaluator 以及下面的
       *AtTime / submittedAt / cardBase 只在这里写入一次，之后任何编辑、
       CurrentAdjudication 或学习状态重算都不得改写。 */
    const at = {
      id: nextId("a"),
      at: now,
      date: TODAY,
      submittedAt: now,
      qid: qid,
      qVersion: q ? q.version : null,
      type: q ? q.type : null,
      subtype: subtypeOf(q),
      bankId: q ? q.bankId : null,
      chapterId: q ? q.chapterId : null,
      answerAt: q ? (q.answer || []).slice() : [],
      correct: graded ? Boolean(correct) : null,
      correctnessAtTime: graded ? Boolean(correct) : null,
      scoreRatioAtTime: graded ? (correct ? 1 : 0) : null,
      graded: graded,
      evaluator: graded ? "auto" : null,
      evaluatorAtTime: graded ? "auto" : null,
      selfAssessment: null,
      selfWeak: null,
      subjective: subjective,
      chosen: (meta.chosen || []).slice(),
      answerText: meta.answerText || "",
      elapsed: Math.max(0, Math.round(meta.elapsed || 0)),
      mode: meta.mode || "practice",
      sessionId: meta.sessionId || null,
      partial: Boolean(meta.partial),
      rating: meta.rating || null,
      cardBase: null,
      cardSnapshotBeforeAttempt: null
    };
    r.attempts.push(at);
    applyOutcome(r, at.correct, at);
    save();
    return at;
  }

  /* 主观题自评：只写独立 selfAssessment，不升格为正式判分，
     不进入客观正确率、错题集合或 FSRS。原型不提供人工评判。 */
  function gradeAttempt(attemptId, correct, evaluator) {
    let found = null;
    Object.keys(state.records).some(function (qid) {
      const at = (state.records[qid].attempts || []).find(function (a) { return a.id === attemptId; });
      if (at) { found = { qid: qid, at: at }; return true; }
      return false;
    });
    if (!found) return false;
    const at = found.at;
    if (at.graded || at.evaluator) return false;
    const mastered = Boolean(correct);
    /* 只写独立自评字段；历史判定字段（correct / graded / evaluator）创建后不再改动。 */
    at.selfAssessment = mastered ? "mastered" : "not_mastered";
    at.selfWeak = mastered ? null : true;
    const r = rec(found.qid);
    if (mastered) delete r.selfWeak;
    else r.selfWeak = true;
    save();
    return true;
  }

  /* 按新答案更新当前学习状态：历史 Attempt 与历史报告永久不动。
     题目改版后的新解释写入独立的 CurrentAdjudication，当前错题 / FSRS 由它推导。 */
  function sameSet(a, b) {
    const x = (a || []).slice().sort().join("");
    const y = (b || []).slice().sort().join("");
    return x.length > 0 && x === y;
  }
  function currentAdjudication(attemptId) {
    return state.adjudications && state.adjudications[attemptId] ? state.adjudications[attemptId] : null;
  }
  function currentCorrectnessOf(attempt) {
    const adj = currentAdjudication(attempt.id);
    return adj ? adj.currentCorrectness : attempt.correct;
  }
  function regradeQuestion(qid, opts) {
    opts = opts || {};
    const q = qById(qid);
    if (!q) return null;
    const r = rec(qid);
    let evaluated = 0;
    let changed = 0;
    let skipped = 0;
    r.attempts.forEach(function (a) {
      if (!a.graded || a.subjective || isSubjectiveType(q.type)) { skipped += 1; return; }
      if (!Array.isArray(a.chosen) || !a.chosen.length) { skipped += 1; return; }
      evaluated += 1;
      const next = sameSet(a.chosen, q.answer || []);
      const prior = currentAdjudication(a.id);
      const priorValue = prior ? prior.currentCorrectness : a.correct;
      if (next === a.correct) {
        /* 当前答案与历史判定一致：不需要独立解释，清掉旧 adjudication。 */
        if (prior) {
          delete state.adjudications[a.id];
          if (priorValue !== next) changed += 1;
        }
        return;
      }
      if (!prior || prior.currentCorrectness !== next || prior.basedOnQuestionVersion !== q.version) {
        state.adjudications[a.id] = {
          attemptId: a.id,
          questionId: qid,
          basedOnQuestionVersion: q.version,
          currentCorrectness: next,
          currentScoreRatio: next ? 1 : 0,
          previousCorrectnessAtTime: typeof a.correct === "boolean" ? a.correct : null,
          adjudicatedAt: Date.now(),
          adjudicatedDate: TODAY,
          reason: "question_answer_changed"
        };
        if (priorValue !== next) changed += 1;
      }
    });
    /* 清掉已经不属于这道题的旧 adjudication。 */
    Object.keys(state.adjudications).forEach(function (id) {
      if (state.adjudications[id].questionId !== qid) return;
      if (!r.attempts.some(function (a) { return a.id === id; })) delete state.adjudications[id];
    });
    let wrong = false;
    let streak = 0;
    r.attempts.forEach(function (a) {
      if (!a.graded || a.subjective) return;
      const value = currentCorrectnessOf(a);
      if (typeof value !== "boolean") return;
      if (!value) { wrong = true; streak = 0; }
      else { streak += 1; if (wrong && streak >= 2) wrong = false; }
    });
    r.wrong = wrong;
    r.wrongStreak = streak;
    const graded = r.attempts.filter(function (a) {
      return a.graded && !a.subjective && typeof a.correct === "boolean";
    }).slice().sort(function (a, b) {
      const x = typeof a.at === "number" ? a.at : new Date(String(a.date || TODAY) + "T12:00:00").getTime();
      const y = typeof b.at === "number" ? b.at : new Date(String(b.date || TODAY) + "T12:00:00").getTime();
      return x - y;
    });
    const hasSnapshot = graded.every(function (a) { return Boolean(a.cardBase); });
    const hasDate = graded.every(function (a) { return typeof a.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.date); });
    const canReplay = graded.length > 0 && hasSnapshot && hasDate;
    let fsrsReplayed = false;
    let fsrsRefusedReason = null;
    if (opts.applyReview) {
      if (!canReplay) {
        /* 缺快照或缺真实作答时间时 fail closed：只改当前判定与错题，不猜 FSRS。 */
        fsrsRefusedReason = graded.length === 0 ? "no_objective_attempts"
          : !hasSnapshot ? "missing_card_snapshot" : "missing_attempt_time";
      } else {
        /* 严格按真实作答时间顺序回放：initialCard → attempt1 @ T1 → card1 → attempt2 @ T2 → card2。
           elapsed 取相邻两次真实日期差，不能用 TODAY。 */
        let card = graded[0].cardBase;
        graded.forEach(function (a) {
          const review = a.date;
          const elapsed = card && card.lastReview ? Math.max(0, dateDiff(review, card.lastReview)) : 0;
          card = nextCard(card, currentCorrectnessOf(a) ? "good" : "again", elapsed, review);
        });
        r.card = card;
        fsrsReplayed = Boolean(card);
      }
    }
    state.regrades.unshift({
      id: nextId("rg"), qid: qid, at: Date.now(), date: TODAY,
      kind: "current_learning_update",
      version: q.version, evaluated: evaluated, changed: changed,
      applyReview: Boolean(opts.applyReview), fsrsReplayed: fsrsReplayed,
      fsrsRefusedReason: fsrsRefusedReason
    });
    save();
    return {
      evaluated: evaluated, changed: changed, skipped: skipped,
      wrong: Boolean(r.wrong), fsrsReplayed: fsrsReplayed,
      fsrsRefusedReason: fsrsRefusedReason
    };
  }

  function rateCard(qid, rating, attemptId) {    const r = rec(qid);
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
    if (type === "fill") return typeMean[type] ? Math.min(240, Math.max(20, typeMean[type])) / 60 : 1.5;
    if (type === "essay" || type === "subjective") return typeMean[type] ? Math.min(240, Math.max(20, typeMean[type])) / 60 : 3;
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

  /* ------------------------------------------------------------ statistics */
  function scopedAttempts(scope) {
    const list = [];
    state.questions.forEach(function (q) {
      if (!inScope(q, scope)) return;
      attemptsOf(q.id).forEach(function (a) { list.push({ qid: q.id, attempt: a }); });
    });
    return list;
  }
  function allAttempts() { return scopedAttempts(null); }

  function overallStats(scopeArg) {
    const scope = scopeOf(scopeArg);
    const questions = accessibleQuestions().filter(function (q) { return inScope(q, scope); });
    let attempts = 0, graded = 0, correct = 0, covered = 0;
    questions.forEach(function (q) {
      const st = statsOf(q.id);
      attempts += st.attempts;
      graded += st.graded;
      correct += st.correct;
      if (st.answered) covered += 1;
    });
    return {
      total: questions.length,
      attempts: attempts,
      graded: graded,
      correct: correct,
      covered: covered,
      accuracy: pct(correct, graded),
      coverage: pct(covered, questions.length),
      bankIds: scope.bankIds,
      label: scopeLabel(scope)
    };
  }

  function chapterStats(scopeArg) {
    const scope = scopeOf(scopeArg);
    const out = [];
    state.banks.forEach(function (bank) {
      if (scope.bankIds.length && scope.bankIds.indexOf(bank.id) === -1) return;
      bank.chapters.forEach(function (chapter) {
        if (scope.chapterIds.length && scope.chapterIds.indexOf(chapter.id) === -1) return;
        const questions = state.questions.filter(function (q) { return q.bankId === bank.id && q.chapterId === chapter.id; });
        let attempts = 0, graded = 0, correct = 0, covered = 0, wrong = 0, due = 0;
        questions.forEach(function (q) {
          const st = statsOf(q.id);
          attempts += st.attempts;
          graded += st.graded;
          correct += st.correct;
          if (st.answered) covered += 1;
          if (isWrong(q)) wrong += 1;
          if (isDue(q)) due += 1;
        });
        out.push({
          bankId: bank.id, bankName: bank.short, chapterId: chapter.id, name: chapter.name,
          total: questions.length, attempts: attempts, graded: graded, correct: correct, covered: covered,
          wrong: wrong, due: due, accuracy: pct(correct, graded), coverage: pct(covered, questions.length)
        });
      });
    });
    return out;
  }

  function dailyStats(days, scopeArg) {
    const scope = scopeOf(scopeArg);
    const items = scopedAttempts(scope);
    const out = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const date = shift(-i);
      const dayItems = items.filter(function (x) { return x.attempt.date === date; });
      const graded = dayItems.filter(function (x) { return x.attempt.graded !== false && typeof x.attempt.correct === "boolean"; });
      const correct = graded.filter(function (x) { return x.attempt.correct; }).length;
      out.push({
        date: date,
        count: dayItems.length,
        graded: graded.length,
        correct: correct,
        accuracy: pct(correct, graded.length),
        minutes: Math.round(dayItems.reduce(function (sum, x) { return sum + (x.attempt.elapsed || 0); }, 0) / 60)
      });
    }
    return out;
  }

  function activityToday(scopeArg) {
    const items = scopedAttempts(scopeArg).filter(function (x) { return x.attempt.date === TODAY; });
    const graded = items.filter(function (x) { return x.attempt.graded !== false && typeof x.attempt.correct === "boolean"; });
    const correct = graded.filter(function (x) { return x.attempt.correct; }).length;
    return {
      count: items.length,
      graded: graded.length,
      correct: correct,
      accuracy: pct(correct, graded.length),
      minutes: Math.max(0, Math.round(items.reduce(function (sum, x) { return sum + (x.attempt.elapsed || 0); }, 0) / 60))
    };
  }

  function streakDays(scopeArg) {
    const items = scopedAttempts(scopeArg);
    let streak = 0;
    for (let i = 0; i < 60; i += 1) {
      const date = shift(-i);
      const has = items.some(function (x) { return x.attempt.date === date; });
      if (has) streak += 1;
      else if (i === 0) continue;
      else break;
    }
    return streak;
  }

  function practiceStats(scopeArg) {
    const scope = scopeOf(scopeArg);
    const list = [];
    state.questions.forEach(function (q) {
      if (!inScope(q, scope)) return;
      attemptsOf(q.id).forEach(function (a) {
        if (a.mode === "recite" || a.mode === "temp") return;
        list.push(a);
      });
    });
    const graded = list.filter(function (a) { return a.graded !== false && typeof a.correct === "boolean"; });
    return {
      attempts: list.length,
      graded: graded.length,
      correct: graded.filter(function (a) { return a.correct; }).length,
      seconds: list.reduce(function (s, a) { return s + (a.elapsed || 0); }, 0)
    };
  }

  /* P1-3：只统计绑定到“当前 planId”的计划任务会话；旧计划归历史。 */
  function planActualSeconds(planId) {
    const pid = planId || (state.plan && state.plan.planId);
    if (!pid) return 0;
    const practice = state.practiceHistory.reduce(function (sum, s) {
      return sum + (s.planId === pid && s.planTaskId ? (s.durationSec || 0) : 0);
    }, 0);
    const mock = state.mockHistory.reduce(function (sum, m) {
      return sum + (m.planId === pid && m.planTaskId ? (m.durationSec || 0) : 0);
    }, 0);
    return practice + mock;
  }

  function recommendedPlan(budgetMinutes, scopeArg, opts) {
    opts = opts || {};
    const sets = reviewSets();
    const scope = scopeOf(scopeArg || defaultScope());
    const budget = budgetMinutes || (state.plan && state.plan.budget) || 60;
    const spentToday = Math.round(scopedAttempts(scope).filter(function (x) {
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
    /* BR-234 确定性优先级：错题(100+超时加分) > 薄弱(90) > 到期(80) > 新题(50) > 巩固(20)。 */
    const scopedDue = sets.due.filter(function (q) { return inScope(q, scope); });
    sets.wrong.filter(function (q) { return inScope(q, scope); }).forEach(function (q) { if (room(q)) push(q, "wrong"); });
    sets.weak.filter(function (q) { return inScope(q, scope); }).forEach(function (q) { if (room(q)) push(q, "weak"); });
    scopedDue.forEach(function (q) { if (room(q)) push(q, "due"); });
    const hiddenDue = Math.max(0, scopedDue.length - chosen.filter(function (i) { return i.reason === "due"; }).length);
    if (!opts.noNew) accessibleQuestions().filter(function (q) { return inScope(q, scope); }).forEach(function (q) {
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
      scope: scope,
      counts: {
        due: chosen.filter(function (i) { return i.reason === "due"; }).length,
        wrong: chosen.filter(function (i) { return i.reason === "wrong"; }).length,
        weak: chosen.filter(function (i) { return i.reason === "weak"; }).length,
        new: chosen.filter(function (i) { return i.reason === "new"; }).length
      }
    };
  }

  function orderedQuestions(bankIds) {
    return state.questions.filter(function (q) {
      if (bankIds && bankIds.length && bankIds.indexOf(q.bankId) === -1) return false;
      return true;
    }).slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  }

  function seqInfo(bankId) {
    const bank = bankById(bankId) || state.banks[0];
    const list = orderedQuestions(bank ? [bank.id] : null).filter(function (q) { return !isExcluded(q); });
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

  function nextUncovered(limit, scopeArg) {
    const scope = scopeOf(scopeArg);
    return orderedQuestions().filter(function (q) {
      return inScope(q, scope) && !isExcluded(q) && !everAttempted(q);
    }).slice(0, limit || 12);
  }

  /* ------------------------------------------------------------ plan model */
  function makeTask(spec) {
    const requested = Math.max(1, spec.requestedCount || (spec.qids ? spec.qids.length : 1));
    const taskId = spec.taskId || spec.id || nextId("t");
    const task = {
      id: taskId,
      taskId: taskId,
      planId: spec.planId || (state.plan && state.plan.planId) || null,
      type: spec.type,
      title: spec.title,
      desc: spec.desc,
      preset: spec.preset,
      reason: spec.reason || "",
      scope: spec.scope ? scopeOf(spec.scope) : null,
      scopeType: spec.scopeType || (spec.qids ? "qids" : "set"),
      qids: spec.qids ? spec.qids.slice(0, requested) : null,
      requestedCount: requested,
      count: requested,
      minutes: Math.max(1, Math.round(spec.minutes || 1)),
      date: spec.date,
      phase: spec.phase || "",
      overBudget: Boolean(spec.overBudget),
      status: "todo",
      sessionId: null,
      completedQids: [],
      sessions: [],
      manual: false,
      progress: { count: 0, seconds: 0, sessions: [] }
    };
    task.semanticKey = taskSemanticKey(task);
    return task;
  }

  /* P0-1：阶段只由“计划日期与考试日期的距离”决定，一条规则覆盖六个阶段。 */
  function phaseForDate(date) {
    const goal = state.goal;
    if (!goal || !goal.date) return "基础";
    const d = dateDiff(date, goal.date);
    if (d > 0) return "考后";
    if (d === 0) return "考试日";
    if (d === -1) return "考前";
    if (d >= -7) return "冲刺";
    if (d >= -21) return "强化";
    return "基础";
  }

  function planBudget() { return (state.plan && state.plan.budget) || 60; }
  function planHorizonEnd() {
    if (!goalActive()) return null;
    const left = dayDiff(state.goal.date);
    if (left < 0) return shift(0);
    return left >= 27 ? shift(27) : state.goal.date;
  }

  function candidateSets(scope, date) {
    const sets = reviewSets();
    const target = date || TODAY;
    const due = accessibleQuestions().filter(function (q) { return isDueOn(q, target); })
      .sort(function (a, b) { return String(rec(a.id).card.due).localeCompare(String(rec(b.id).card.due)); });
    return {
      due: due.filter(function (q) { return inScope(q, scope); }),
      wrong: sets.wrong.filter(function (q) { return inScope(q, scope); }),
      weak: sets.weak.filter(function (q) { return inScope(q, scope); }),
      uncovered: orderedQuestions(scope.bankIds).filter(function (q) {
        return inScope(q, scope) && !isExcluded(q) && !everAttempted(q);
      }),
      total: scopeQuestions(scope).length
    };
  }

  function buildDayTasks(date, phase, index, sets, ctx) {
    const budget = planBudget();
    let remaining = budget;
    const tasks = [];
    const used = new Set();
    const qpm = estimateQuestionMinutes();
    const scope = ctx.scope;
    const allocatedNew = ctx.allocatedNew || new Set();
    const lastScheduled = ctx.lastScheduled || {};

    /* 新题在整个计划内只分配一次；到期/错题/薄弱按 3 天间隔做明确复习，
       不因为每天重新读取同一份候选数组而偶然重复。 */
    function spacingOk(q, reason) {
      if (used.has(q.id)) return false;
      if (reason === "coverage") return !allocatedNew.has(q.id);
      const last = lastScheduled[q.id];
      return last === undefined || Math.abs(index - last) >= 3;
    }
    function take(list, max, reason) {
      const out = [];
      for (let i = 0; i < list.length && out.length < max; i += 1) {
        const q = list[i];
        if (!spacingOk(q, reason)) continue;
        out.push(q);
      }
      return out;
    }
    function addTask(spec) {
      const task = makeTask(Object.assign({
        date: date,
        phase: phase,
        planId: ctx.planId,
        scope: scope
      }, spec));
      tasks.push(task);
      (task.qids || []).forEach(function (id) {
        used.add(id);
        lastScheduled[id] = index;
        if (task.reason === "coverage") allocatedNew.add(id);
      });
      return task;
    }

    const specs = [];
    if (phase === "考试日") {
      const pool = sets.wrong.length ? sets.wrong : sets.weak;
      if (pool.length) {
        specs.push({
          kind: "exam", type: "状态维持", preset: "wrong", reason: "maintain",
          title: "考前过一遍错题与笔记",
          desc: "只看已做过的错题和笔记，不再开新题或长模考",
          pool: pool, max: 8, minutesPer: 0.5, core: true
        });
      }
    } else if (phase === "冲刺") {
      const mockPossible = sets.total >= 20;
      if (mockPossible && (index % 3 === 0 || index === ctx.lastIndex - 1)) {
        specs.push({
          kind: "mock", type: "基础模拟", preset: "mock", reason: "mock",
          title: "基础模拟 · 20 题", desc: "按真实限时独立作答，交卷后只补最弱章节",
          pool: [], max: 20, requestedCount: 20, minutes: 20, indivisible: true, core: true
        });
      }
      if (sets.wrong.length) specs.push({ kind: "wrong", type: "错题巩固", preset: "wrong", reason: "wrong", title: "错题巩固", desc: "把仍在错的题练到连续两次独立答对", pool: sets.wrong, max: 16, core: true });
      if (sets.due.length) specs.push({ kind: "due", type: "到期复习", preset: "due", reason: "due", title: "到期复习", desc: "先清到期，再决定是否加练", pool: sets.due, max: 16, core: true });
    } else if (phase === "强化") {
      if (sets.wrong.length) specs.push({ kind: "wrong", type: "错题巩固", preset: "wrong", reason: "wrong", title: "错题巩固", desc: "用错题范围做短练，不重复整套模考", pool: sets.wrong, max: 14, core: true });
      if (sets.weak.length) specs.push({ kind: "weak", type: "薄弱突破", preset: "weak", reason: "weak", title: "薄弱突破", desc: "只练你主动标记的题", pool: sets.weak, max: 10, core: true });
      if (sets.due.length) specs.push({ kind: "due", type: "到期复习", preset: "due", reason: "due", title: "到期复习", desc: "保持到期队列清空", pool: sets.due, max: 18, core: true });
      if (sets.uncovered.length) specs.push({ kind: "new", type: "顺序通刷", preset: "sequential", reason: "coverage", title: "顺序通刷", desc: "按题库顺序扩大覆盖，不跳章", pool: sets.uncovered, max: 10 });
      if (sets.total >= 20 && index % 6 === 5) specs.push({ kind: "mock", type: "阶段测评", preset: "mock", reason: "mock", title: "阶段测评 · 20 题", desc: "用一次完整模考检验阶段效果", pool: [], max: 20, requestedCount: 20, minutes: 20, indivisible: true });
    } else {
      if (sets.uncovered.length) specs.push({ kind: "new", type: "顺序通刷", preset: "sequential", reason: "coverage", title: "顺序通刷", desc: "先把题库过一遍，再决定重点", pool: sets.uncovered, max: 12, core: true });
      if (sets.due.length) specs.push({ kind: "due", type: "到期复习", preset: "due", reason: "due", title: "到期复习", desc: "到期题优先，避免积压", pool: sets.due, max: 16 });
      if (sets.weak.length) specs.push({ kind: "weak", type: "薄弱突破", preset: "weak", reason: "weak", title: "薄弱突破", desc: "主动标记的题优先处理", pool: sets.weak, max: 8 });
    }

    specs.forEach(function (spec) {
      const pool = spec.pool || [];
      if (spec.indivisible) {
        if (remaining >= spec.minutes) {
          const task = addTask({
            kind: spec.kind, type: spec.type, preset: spec.preset, reason: spec.reason,
            title: spec.title, desc: spec.desc, requestedCount: spec.requestedCount,
            minutes: spec.minutes, scopeType: "mock"
          });
          task.qids = null;
          remaining -= spec.minutes;
        } else if (!tasks.length) {
          const task = addTask({
            kind: spec.kind, type: spec.type, preset: spec.preset, reason: spec.reason,
            title: spec.title, desc: spec.desc, requestedCount: spec.requestedCount,
            minutes: spec.minutes, overBudget: true, scopeType: "mock"
          });
          task.qids = null;
          remaining = 0;
        }
        return;
      }
      const per = spec.minutesPer || qpm;
      const byBudget = Math.floor((remaining + 0.001) / per);
      let count = Math.min(spec.max, pool.length, Math.max(0, byBudget));
      let over = false;
      if (count < 1) {
        if (!spec.core || tasks.length) return;
        count = Math.min(spec.max, pool.length, 1);
        over = count * per > remaining + 0.001;
      }
      if (count < 1) return;
      let picked = take(pool, count, spec.reason);
      if (!picked.length) return;
      /* 可拆任务按剩余预算收缩：估算时长不得超过剩余分钟；
         只有“第一件核心任务连一题都放不下”时才明确标为超出预算。 */
      let minutes = Math.max(1, Math.round(picked.length * per));
      if (minutes > remaining + 0.001) {
        const fit = Math.floor((remaining + 0.001) / per);
        if (fit >= 1) {
          picked = picked.slice(0, fit);
          minutes = Math.max(1, Math.round(picked.length * per));
        } else if (!spec.core || tasks.length) {
          return;
        } else {
          over = true;
        }
      }
      const task = addTask({
        kind: spec.kind, type: spec.type, preset: spec.preset, reason: spec.reason,
        title: spec.title + " · " + picked.length + " 题", desc: spec.desc,
        qids: picked.map(function (q) { return q.id; }), requestedCount: picked.length,
        minutes: minutes, overBudget: over || minutes > remaining + 0.001
      });
      remaining = Math.max(0, remaining - minutes);
      if (task.overBudget) remaining = 0;
    });
    return tasks;
  }

  function planDates(start, end) {
    const dates = [];
    for (let d = start; d <= end; d = shiftBy(d, 1)) dates.push(d);
    return dates;
  }

  function buildPlanDays() {
    const scope = defaultScope();
    const start = (state.plan && state.plan.start) || TODAY;
    const end = planHorizonEnd() || TODAY;
    const dates = planDates(start, end);
    const ctx = {
      scope: scope,
      planId: state.plan && state.plan.planId,
      lastIndex: Math.max(0, dates.length - 1),
      allocatedNew: new Set(),
      lastScheduled: {}
    };
    return dates.map(function (date, index) {
      const phase = phaseForDate(date);
      /* 到期候选按“该任务日期”判断，未来任务不会提前拿到未来才到期的题，
         今天已到期的题也不会被静默推到未来。 */
      const sets = candidateSets(scope, date);
      return { date: date, phase: phase, tasks: buildDayTasks(date, phase, index, sets, ctx) };
    });
  }

  function shiftBy(date, n) {
    const d = new Date(date + "T12:00:00");
    d.setDate(d.getDate() + n);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function planAppendContext(scope, start, end) {
    const ctx = {
      scope: scope,
      planId: state.plan.planId,
      lastIndex: Math.max(0, dateDiff(end, start)),
      allocatedNew: new Set(),
      lastScheduled: {}
    };
    allTasks().forEach(function (task) {
      const index = Math.max(0, dateDiff(task.date, start));
      (task.qids || []).forEach(function (id) {
        if (task.reason === "coverage") ctx.allocatedNew.add(id);
        const prev = ctx.lastScheduled[id];
        ctx.lastScheduled[id] = prev === undefined ? index : Math.max(prev, index);
      });
    });
    return ctx;
  }

  function ensurePlan() {
    if (!state.plan) return;
    if (state.plan.paused) return;
    if (!goalActive()) return;
    if (!state.plan.planId) state.plan.planId = nextId("plan");
    if (!state.plan.revision) state.plan.revision = 1;
    if (!state.plan.days || !state.plan.days.length) {
      state.plan.start = TODAY;
      state.plan.days = buildPlanDays();
      save();
      return;
    }
    const end = planHorizonEnd();
    const last = state.plan.days[state.plan.days.length - 1].date;
    if (!end || last >= end) {
      prunePlan();
      return;
    }
    // P1-1：日期推进只追加新的一天，不重写已有的未来任务。
    const scope = defaultScope();
    const start = state.plan.start || state.plan.days[0].date || TODAY;
    const ctx = planAppendContext(scope, start, end);
    planDates(shiftBy(last, 1), end).forEach(function (date) {
      const phase = phaseForDate(date);
      const index = Math.max(0, dateDiff(date, start));
      const sets = candidateSets(scope, date);
      state.plan.days.push({ date: date, phase: phase, tasks: buildDayTasks(date, phase, index, sets, ctx) });
    });
    prunePlan();
    save();
  }

  function prunePlan() {
    if (!state.plan || !state.plan.days) return;
    const floor = shift(-21);
    state.plan.days = state.plan.days.filter(function (d) { return d.date >= floor; });
  }

  function activePlan() {
    if (!state.plan) return null;
    ensurePlan();
    return state.plan;
  }

  function togglePlan() {
    if (!goalActive()) return null;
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
    state.plan = {
      planId: nextId("plan"),
      revision: 1,
      start: TODAY,
      budget: ui.planBudget || 60,
      paused: false,
      days: []
    };
    state.plan.days = buildPlanDays();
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

  function taskScope(task) {
    if (task.qids && task.qids.length) return { bankIds: [], chapterIds: [], qids: task.qids };
    return task.scope || { bankIds: [], chapterIds: [], qids: null };
  }

  function taskRemaining(task) {
    if (!task) return 0;
    return Math.max(0, task.requestedCount - (task.completedQids || []).length);
  }

  /* 启动时只使用“冻结题号 ∩ 当前可访问题目”，不偷偷换题。 */
  function taskCandidates(task) {
    if (!task) return [];
    const done = new Set(task.completedQids || []);
    if (task.qids && task.qids.length) {
      return task.qids.filter(function (id) {
        const q = qById(id);
        return q && !done.has(id) && !isExcluded(q);
      }).map(qById).filter(Boolean);
    }
    const scope = taskScope(task);
    if (task.reason === "due") return accessibleQuestions().filter(function (q) { return isDueOn(q, task.date) && inScope(q, scope) && !done.has(q.id); });
    if (task.reason === "wrong") return reviewSets().wrong.filter(function (q) { return inScope(q, scope) && !done.has(q.id); });
    if (task.reason === "weak") return reviewSets().weak.filter(function (q) { return inScope(q, scope) && !done.has(q.id); });
    if (task.reason === "coverage") return nextUncovered(999, scope).filter(function (q) { return !done.has(q.id); });
    return scopeQuestions(scope).filter(function (q) { return !done.has(q.id); });
  }

  function taskUnavailable(task) {
    if (!task) return [];
    if (!task.qids || !task.qids.length) return [];
    const done = new Set(task.completedQids || []);
    return task.qids.filter(function (id) {
      const q = qById(id);
      return !done.has(id) && (!q || isExcluded(q));
    });
  }

  function taskEffectiveRemaining(task) {
    return Math.min(taskRemaining(task), taskCandidates(task).length);
  }

  function taskInvalid(task) {
    if (!task) return false;
    return task.status !== "done" && taskRemaining(task) > 0 && taskCandidates(task).length === 0;
  }

  /* 任务抵扣：证据是“实际完成题号”，同一题在同一任务只计一次，跨会话不超额。 */
  function creditTask(task, sessionId, evidence, seconds) {
    if (!task) return { status: "none", reason: "missing", credited: 0, completed: 0, requested: 0 };
    if (task.planId && state.plan && task.planId !== state.plan.planId) {
      return { status: "none", reason: "archived-plan", task: task, credited: 0, completed: (task.completedQids || []).length, requested: task.requestedCount };
    }
    if (sessionId && (task.sessions || []).indexOf(sessionId) !== -1) {
      return { status: task.status, reason: "already", task: task, credited: 0, completed: (task.completedQids || []).length, requested: task.requestedCount };
    }
    if (task.status === "done" && !(task.completedQids || []).length) {
      return { status: "done", reason: "manual", task: task, credited: 0, completed: task.requestedCount, requested: task.requestedCount };
    }
    const scope = taskScope(task);
    const known = new Set(task.completedQids || []);
    const fresh = (evidence || []).filter(function (qid) {
      return qById(qid) && !known.has(qid) && inScope(qById(qid), scope);
    });
    fresh.forEach(function (qid) { known.add(qid); });
    task.completedQids = Array.from(known);
    if (sessionId) {
      task.sessions = task.sessions || [];
      if (task.sessions.indexOf(sessionId) === -1) task.sessions.push(sessionId);
      task.sessionId = sessionId;
      task.progress = task.progress || { count: 0, seconds: 0, sessions: [] };
      task.progress.sessions = task.sessions.slice();
      task.progress.seconds += Math.max(0, seconds || 0);
    }
    task.progress.count = task.completedQids.length;
    const completed = task.completedQids.length;
    task.status = completed >= task.requestedCount ? "done" : completed > 0 ? "partial" : task.status;
    save();
    return {
      status: task.status,
      reason: fresh.length ? "credited" : "no-evidence",
      task: task,
      credited: fresh.length,
      completed: completed,
      requested: task.requestedCount
    };
  }

  /* P0-5：带任务 ID 的会话只绑定该任务，与“今天”无关；只有无任务 ID 时才按日期 + 范围自动匹配。 */
  function applyLearningToPlan(info) {
    if (!state.plan || state.plan.paused) return { status: "none", reason: "no-plan" };
    info = info || {};
    if (info.planId && info.planId !== state.plan.planId) {
      return { status: "none", reason: "archived-plan" };
    }
    if (info.planId && state.plan && info.planId !== state.plan.planId) return { status: "none", reason: "archived-plan" };
    const evidence = (info.qids || []).filter(function (qid) { return qById(qid); });
    if (info.taskId) {
      const task = findTask(info.taskId);
      if (!task) return { status: "none", reason: "missing-task" };
      if (task.planId && task.planId !== state.plan.planId) return { status: "none", reason: "archived-plan" };
      return creditTask(task, info.sessionId, evidence, info.seconds);
    }
    if (!info.recorded) return { status: "none", reason: "not-recorded" };
    if (!evidence.length) return { status: "none", reason: "no-evidence" };
    const date = info.date || TODAY;
    const pool = taskForDate(date).filter(function (t) { return t.status !== "done" && t.status !== "skipped"; });
    const preset = info.preset || "custom";
    const compatible = function (task) {
      if (task.preset === preset) return true;
      if (preset === "today") return ["due", "wrong", "weak", "sequential"].indexOf(task.preset) !== -1;
      if (preset === "report" || preset === "retry" || preset === "retry-same") return task.preset === "wrong";
      if (preset === "fixed" || preset === "basic" || preset === "quick" || preset === "blueprint") return task.preset === "mock";
      return false;
    };
    const scored = pool.map(function (task) {
      const scope = taskScope(task);
      const overlap = evidence.filter(function (qid) { return inScope(qById(qid), scope); }).length;
      return { task: task, overlap: overlap, preset: compatible(task) ? 1 : 0 };
    }).filter(function (row) { return row.overlap > 0; })
      .sort(function (a, b) { return (b.preset - a.preset) || (b.overlap - a.overlap); });
    if (!scored.length) return { status: "none", reason: "no-match" };
    return creditTask(scored[0].task, info.sessionId, evidence, info.seconds);
  }

  function skipTask(taskId) {
    const task = findTask(taskId);
    if (!task || task.status === "done") return;
    task.status = task.status === "skipped" ? "todo" : "skipped";
    save();
  }

  function archivePlan(reason) {
    if (!state.plan) return null;
    const snapshot = JSON.parse(JSON.stringify(state.plan));
    snapshot.archivedAt = new Date().toISOString();
    snapshot.archiveReason = reason || "replaced";
    snapshot.actualSeconds = planActualSeconds(snapshot.planId);
    state.planHistory.unshift(snapshot);
    if (state.planHistory.length > 12) state.planHistory.length = 12;
    return snapshot;
  }

  /* P1-1：显式“重新安排”只重建未开始的任务；
     已完成 / 部分 / 跳过 / 手动完成的任务和它们真实的 Evidence 原样保留。 */
  function resetPlanFuture() {
    if (!state.plan) return;
    if (!goalActive()) return;
    if (!state.plan.planId) state.plan.planId = nextId("plan");
    const preserved = allTasks().filter(function (task) {
      return task.date >= TODAY && (
        task.status === "done" || task.status === "partial" || task.status === "skipped" ||
        task.manual || (task.completedQids || []).length > 0 || (task.sessions || []).length > 0
      );
    });
    const preservedByDate = {};
    preserved.forEach(function (task) {
      if (!preservedByDate[task.date]) preservedByDate[task.date] = [];
      preservedByDate[task.date].push(task);
    });
    /* 所有保留的未来任务共同占用题号；重建任何一天都不能重新分配这些题，
       否则 Day+3 保留的 q1 会被重建后的 Day0/1/2 再次拿到。 */
    const reservedCoverageQids = new Set();
    preserved.forEach(function (task) {
      (task.qids || []).forEach(function (id) { reservedCoverageQids.add(id); });
    });
    const past = (state.plan.days || []).filter(function (day) { return day.date < TODAY; });
    const fresh = buildPlanDays().filter(function (day) { return day.date >= TODAY; });
    fresh.forEach(function (day) {
      const keep = preservedByDate[day.date] || [];
      const rebuilt = day.tasks.map(function (task) {
        if (!task.qids || !task.qids.length) return task;
        const ids = task.qids.filter(function (id) { return !reservedCoverageQids.has(id); });
        if (!ids.length) return null;
        if (ids.length === task.qids.length) return task;
        task.qids = ids;
        task.requestedCount = ids.length;
        task.count = ids.length;
        task.minutes = Math.max(1, Math.round(estimateItemsMinutes(ids.map(qById))));
        task.title = task.title.replace(/ · \d+ 题$/, " · " + ids.length + " 题");
        task.semanticKey = taskSemanticKey(task);
        return task;
      }).filter(Boolean);
      day.tasks = keep.concat(rebuilt);
    });
    state.plan.days = past.concat(fresh);
    state.plan.start = state.plan.start || TODAY;
    state.plan.revision = (state.plan.revision || 1) + 1;
    save();
  }

  function goalSignature() {
    return goalBankIds().slice().sort().join(",") + "|" + (state.goal && state.goal.date ? state.goal.date : "");
  }

  function setGoal(patch) {
    const goal = state.goal;
    patch = patch || {};
    const beforeSig = goalSignature();
    if (patch.bankIds) {
      const ids = patch.bankIds.filter(function (id) { return bankById(id); });
      if (ids.length) {
        goal.bankIds = ids;
        goal.bankId = ids[0];
        goal.scopeType = "banks";
        goal.name = ids.map(function (id) { return bankById(id).name; }).join(" · ");
        if (ids.length > 1) goal.name += " · 联合目标";
      }
    }
    if (patch.date) goal.date = patch.date;
    if (patch.pass) goal.pass = Math.max(1, Math.min(100, Number(patch.pass)));
    if (patch.target) goal.target = Math.max(goal.pass, Math.min(100, Number(patch.target)));
    if (patch.enabled !== undefined) goal.enabled = Boolean(patch.enabled) && goalBankIds().length > 0;
    const afterSig = goalSignature();
    // 目标范围或考试日期变化 = 新的计划语义。旧计划原样归档，不跨范围继承任务进度。
    if (state.plan && beforeSig !== afterSig) {
      const archived = archivePlan("goal-changed");
      state.plan = null;
      if (goalActive()) {
        state.plan = {
          planId: nextId("plan"),
          revision: 1,
          start: TODAY,
          budget: (archived && archived.budget) || ui.planBudget || 60,
          paused: false,
          days: []
        };
        state.plan.days = buildPlanDays();
      }
    } else if (state.plan && !goalActive() && patch.enabled !== undefined) {
      archivePlan("goal-disabled");
      state.plan = null;
    }
    state.seq = state.seq || {};
    save();
  }

  /* ------------------------------------------------------------- question identity */
  function normalizeStem(text) {
    return String(text || "")
      .replace(/[\s　]+/g, "")
      .replace(/[（）()【】\[\]「」『』]/g, "")
      .replace(/[，。；：、！？,.;:!?"'“”‘’]/g, "")
      .toLowerCase();
  }
  function optionsSignature(options) {
    return (options || []).map(function (o) { return String(o.text || "").replace(/\s+/g, ""); }).join("|");
  }
  /* P0-4：同题干 ≠ 同一道题；联合题干、选项、答案与题库判定。 */
  function questionIdentity(q) {
    return [
      normalizeStem(q.stem),
      optionsSignature(q.options),
      (q.answer || []).slice().sort().join(""),
      q.bankId || ""
    ].join("||");
  }

  /* ------------------------------------------------------------------ theme */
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

  /* --------------------------------------------------------------- goal UI */
  function openGoalEditor() {
    const goal = state.goal;
    const active = goalActive();
    showModalContent({
      title: "考试目标",
      sub: "目标可以关联一个或多个题库；关闭目标后，练习、复习、题库和档案仍然可用，只是不再显示倒计时、及格线和目标分。",
      size: "narrow",
      body:
        '<div class="field"><span class="field-label">目标题库（可多选）</span><div class="goal-banks">' +
          state.banks.map(function (b) {
            const checked = goalBankIds().indexOf(b.id) !== -1;
            return '<label class="goal-bank"><input type="checkbox" name="goalBank" value="' + b.id + '"' + (checked ? " checked" : "") + '><span><b>' + esc(b.short) + '</b><span class="tiny muted">' + esc(b.name) + "</span></span></label>";
          }).join("") +
        "</div></div>" +
        '<label class="switch-row"><span><span class="t">启用考试目标</span><span class="s">关闭后隐藏倒计时、目标分和达线判断</span></span><button class="switch" id="goalEnabled" role="switch" aria-checked="' + active + '" aria-label="启用考试目标"></button></label>' +
        '<label class="field"><span class="field-label">考试日期</span><input class="input" type="date" id="goalDate" value="' + esc(goal.date) + '"></label>' +
        '<div class="setup-grid"><label class="field"><span class="field-label">及格分</span><input class="input" type="number" min="1" max="100" id="goalPass" value="' + goal.pass + '"></label>' +
        '<label class="field"><span class="field-label">目标分</span><input class="input" type="number" min="1" max="100" id="goalTarget" value="' + goal.target + '"></label></div>' +
        '<div class="note">' + icon("alert") + "<span>已有练习、错题和模考记录都会保留；修改目标后，计划会按新范围重新安排未来任务。</span></div>",
      footer: '<button class="btn btn-secondary" data-close>取消</button><div class="grow"></div><button class="btn btn-primary" data-act="goal-save">保存目标</button>',
      onMount: function (node) {
        node.querySelector("#goalDate").min = shift(0);
        node.querySelector("#goalEnabled").addEventListener("click", function () {
          const next = this.getAttribute("aria-checked") !== "true";
          this.setAttribute("aria-checked", String(next));
        });
      }
    });
  }

  function saveGoalFromModal() {
    const modal = document.getElementById("modal");
    if (!modal) return;
    const bankIds = Array.prototype.filter.call(modal.querySelectorAll('input[name="goalBank"]:checked'), function (el) { return el.value; }).map(function (el) { return el.value; });
    const date = modal.querySelector("#goalDate").value;
    const pass = Number(modal.querySelector("#goalPass").value);
    const target = Number(modal.querySelector("#goalTarget").value);
    const enabled = modal.querySelector("#goalEnabled").getAttribute("aria-checked") === "true";
    if (enabled && !bankIds.length) { showToast("启用目标时至少要选择一个题库"); return; }
    if (!date) { showToast("请选择考试日期"); return; }
    if (target < pass) { showToast("目标分不能低于及格分"); return; }
    setGoal({ bankIds: bankIds.length ? bankIds : goalBankIds(), date: date, pass: pass, target: target, enabled: enabled });
    closeModal();
    renderView();
    showToast(enabled ? "考试目标已更新" : "已关闭考试目标，练习与复习不受影响");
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
        '<div class="settings-block"><div class="setting-row"><div class="copy"><div class="t">演示数据</div><div class="s">145 道演示题 · 非真实考试原题</div></div><span class="badge">已标注</span></div>' +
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
    const active = goalActive();
    const latest = state.mockHistory.find(function (m) {
      return m.countsForTrend !== false && (!goalBankIds().length || !m.bankId || goalBankIds().indexOf(m.bankId) !== -1);
    });
    sideGoal.innerHTML = active
      ? '<div class="goal-name">' + esc(goal.name) + "</div>" +
        '<div class="goal-line"><span>' + cnDate(goal.date) + " · " + weekday(goal.date) + "</span><span>" + countdown(goal.date) + "</span></div>" +
        (latest ? '<div class="goal-line"><span>最近模考</span><span style="color:var(--fg);font-weight:600">' + latest.score + " / " + latest.total + "</span></div>" : '<div class="goal-line"><span>模考成绩</span><span>尚无</span></div>') +
        '<div class="progress-line"><i style="width:' + Math.min(100, latest ? pct(latest.score, goal.target) : 0) + '%"></i></div>'
      : '<div class="goal-name">未设置考试目标</div><div class="goal-line"><span>练习、复习与题库不受影响</span></div>' +
        '<button class="link-btn" data-act="edit-goal" style="margin-top:6px">设置目标</button>';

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
    TYPE_LABEL: { single: "单选", multiple: "多选", judge: "判断", fill: "填空", essay: "简答 / 论述", subjective: "主观题" },
    PREVIEW_ROLE_LABEL: { owner: "所有者", editor: "编辑者", viewer: "成员（只读）" },
    PRESET_LABEL: {
      today: "今日推荐", sequential: "顺序通刷", random: "随机刷题", recite: "快速背题",
      due: "到期复习", wrong: "错题攻克", weak: "薄弱突破", timed: "限时练习",
      custom: "自由组题", single: "单题练习", selected: "自选题目", excluded: "查漏补缺",
      report: "报告失分训练", fixed: "基础模拟", basic: "基础模拟", quick: "快速测评", retry: "错题再练"
    },
    state: state,
    ui: ui,
    save: save,
    saveNow: saveNow,
    pad: pad,
    shift: shift,
    shiftBy: shiftBy,
    cnDate: cnDate,
    weekday: weekday,
    dayDiff: dayDiff,
    dateDiff: dateDiff,
    countdown: countdown,
    dayLabel: dayLabel,
    minutesLabel: minutesLabel,
    minutesText: minutesText,
    esc: esc,
    icon: icon,
    pct: pct,
    ring: ring,
    shuffle: shuffle,
    nextId: nextId,
    nextOrder: nextOrder,
    qById: qById,
    bankById: bankById,
    bankOf: bankOf,
    chapterOf: chapterOf,
    questionTitle: questionTitle,
    isSubjectiveType: isSubjectiveType,
    subtypeOf: subtypeOf,
    subtypeLabel: subtypeLabel,
    chapterDisplay: chapterDisplay,
    figureMarkup: figureMarkup,
    scopeKeyOf: scopeKeyOf,
    versionSnapshot: versionSnapshot,
    regradeQuestion: regradeQuestion,
    currentAdjudication: currentAdjudication,
    currentCorrectnessOf: currentCorrectnessOf,
    currentRole: currentRole,
    can: can,
    rec: rec,
    attemptsOf: attemptsOf,
    statsOf: statsOf,
    isExcluded: isExcluded,
    isWrong: isWrong,
    isWeak: isWeak,
    isDue: isDue,
    isDueOn: isDueOn,
    matchesTypeFilter: matchesTypeFilter,
    chapterDescendantIds: chapterDescendantIds,
    accessibleQuestions: accessibleQuestions,
    everAttempted: everAttempted,
    dueLabel: dueLabel,
    reviewSets: reviewSets,
    candidateSets: candidateSets,
    filterSet: filterSet,
    scopeOf: scopeOf,
    inScope: inScope,
    scopeQuestions: scopeQuestions,
    scopeLabel: scopeLabel,
    sameScope: sameScope,
    mockComparable: mockComparable,
    sessionKey: sessionKey,
    recordAttempt: recordAttempt,
    gradeAttempt: gradeAttempt,
    rateCard: rateCard,
    toggleWeak: toggleWeak,
    estimateQuestionMinutes: estimateQuestionMinutes,
    estimateItemsMinutes: estimateItemsMinutes,
    goalActive: goalActive,
    goalBankIds: goalBankIds,
    goalScope: goalScope,
    defaultScope: defaultScope,
    focusScope: focusScope,
    focusBankId: focusBankId,
    setGoalEnabled: setGoalEnabled,
    phaseForDate: phaseForDate,
    markRead: markRead,
    chapterStats: chapterStats,
    overallStats: overallStats,
    dailyStats: dailyStats,
    activityToday: activityToday,
    streakDays: streakDays,
    practiceStats: practiceStats,
    planActualSeconds: planActualSeconds,
    recommendedPlan: recommendedPlan,
    orderedQuestions: orderedQuestions,
    seqInfo: seqInfo,
    markSequentialDone: markSequentialDone,
    resetSequential: resetSequential,
    nextUncovered: nextUncovered,
    makeTask: makeTask,
    planBudget: planBudget,
    ensurePlan: ensurePlan,
    activePlan: activePlan,
    togglePlan: togglePlan,
    allTasks: allTasks,
    findTask: findTask,
    taskForDate: taskForDate,
    taskScope: taskScope,
    taskRemaining: taskRemaining,
    taskCandidates: taskCandidates,
    taskUnavailable: taskUnavailable,
    taskEffectiveRemaining: taskEffectiveRemaining,
    taskInvalid: taskInvalid,
    creditTask: creditTask,
    applyLearningToPlan: applyLearningToPlan,
    skipTask: skipTask,
    resetPlanFuture: resetPlanFuture,
    archivePlan: archivePlan,
    setGoal: setGoal,
    normalizeStem: normalizeStem,
    questionIdentity: questionIdentity,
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
