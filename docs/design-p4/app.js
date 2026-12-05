(function () {
  "use strict";

  const DATA = window.EasyExamData;
  const TODAY = DATA.TODAY;
  const KEY = "easyexam.next.prototype.v1";
  const root = document.documentElement;
  const appEl = document.getElementById("app");
  const viewEl = document.getElementById("view");
  const viewport = document.getElementById("viewport");
  const sideNav = document.getElementById("sideNav");
  const tabbar = document.getElementById("tabbar");
  const crumbs = document.getElementById("crumbs");
  const sideGoal = document.getElementById("sideGoal");
  const runner = document.getElementById("runner");
  const drawer = document.getElementById("drawer");
  const scrim = document.getElementById("scrim");
  const modal = document.getElementById("modal");
  const toastEl = document.getElementById("toast");

  const TYPE_LABEL = { single: "单选", multiple: "多选", judge: "判断" };
  const PRESET_LABEL = {
    today: "今日推荐", sequential: "顺序通刷", random: "随机刷题", recite: "快速背题",
    due: "到期复习", wrong: "错题攻克", weak: "薄弱突破", timed: "限时练习",
    custom: "自由组题", single: "单题练习", selected: "自选题目", excluded: "查漏补缺",
    report: "报告失分训练", fixed: "模拟卷 A", quick: "快速测评"
  };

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
    bankSelected: "q1",
    planDay: 0,
    runnerKind: null,
    reportId: null,
    setup: null,
    mockCfg: null,
    ticker: null,
    timer: null,
    lastFocus: null,
    searchActive: 0,
    drawerOpen: null,
    skipAdvance: false
  };

  function pad(n) { return String(n).padStart(2, "0"); }
  function shift(n) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + n);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function cnDate(value) {
    const parts = value.split("-").map(Number);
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
  function minutesLabel(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return pad(m) + ":" + pad(s);
  }
  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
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
      '<circle class="ring-fill" cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" fill="none" stroke-width="' + sw + '" stroke-dasharray="' + c + '" stroke-dashoffset="' + offset + '"/></svg>';
  }

  const load = (function () {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.questions && parsed.banks && parsed.settings) return parsed;
      }
    } catch (error) {}
    return DATA.seedState();
  })();

  const state = load;
  if (!state.sessions) state.sessions = { practice: null, mock: null };
  if (!state.drafts) state.drafts = [];
  if (!state.notes) state.notes = {};
  if (!state.settings) state.settings = { theme: "editorial", mode: "system", density: "comfortable", timer: true, instantJudge: false };

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (error) {}
  }
  function qById(id) { return state.questions.find(function (q) { return q.id === id; }); }
  function bankById(id) { return state.banks.find(function (b) { return b.id === id; }); }
  function bankOf(q) { return bankById(q.bankId); }
  function chapterOf(q) {
    const bank = bankOf(q);
    return bank ? bank.chapters.find(function (c) { return c.id === q.chapterId; }) : null;
  }
  function rec(id) {
    if (!state.records[id]) state.records[id] = {};
    return state.records[id];
  }
  function isExcluded(q) { return Boolean(rec(q.id).excluded); }
  function isWrong(q) { const r = rec(q.id); return Boolean(r.wrong) && !r.excluded; }
  function isWeak(q) { const r = rec(q.id); return Boolean(r.weak) && !r.excluded; }
  function isDue(q) {
    const r = rec(q.id);
    return Boolean(r.due) && r.due <= TODAY && !r.excluded;
  }
  function accessibleQuestions() { return state.questions.filter(function (q) { return !isExcluded(q); }); }
  function dueLabel(value) {
    const d = dayDiff(value);
    if (d < 0) return "已逾期 " + Math.abs(d) + " 天";
    if (d === 0) return "今天到期";
    return d + " 天后到期";
  }
  function reviewSets() {
    const accessible = accessibleQuestions();
    return {
      due: accessible.filter(isDue).sort(function (a, b) { return rec(a.id).due.localeCompare(rec(b.id).due); }),
      wrong: accessible.filter(isWrong),
      weak: accessible.filter(isWeak),
      excluded: state.questions.filter(isExcluded)
    };
  }
  function recommendedPool() {
    const due = reviewSets().due.slice();
    const base = due.slice();
    const wrong = reviewSets().wrong.filter(function (q) { return !isDue(q); });
    const weak = reviewSets().weak.filter(function (q) { return !isDue(q) && !isWrong(q); });
    const fresh = accessibleQuestions().filter(function (q) { return !rec(q.id).answered && !isDue(q) && !isWrong(q) && !isWeak(q); });
    [wrong, weak, fresh].forEach(function (group) {
      group.forEach(function (q) {
        if (!base.some(function (item) { return item.id === q.id; })) base.push(q);
      });
    });
    return base;
  }
  function questionCountByChapter(bankId) {
    const map = {};
    state.questions.forEach(function (q) {
      if (q.bankId === bankId) map[q.chapterId] = (map[q.chapterId] || 0) + 1;
    });
    return map;
  }
  function chapterStats() {
    const stats = [];
    state.banks.forEach(function (bank) {
      bank.chapters.forEach(function (chapter) {
        const questions = state.questions.filter(function (q) { return q.bankId === bank.id && q.chapterId === chapter.id; });
        let answered = 0, correct = 0, wrong = 0, due = 0;
        questions.forEach(function (q) {
          const r = rec(q.id);
          if (r.answered) { answered += 1; if (r.correct) correct += 1; }
          if (r.wrong && !r.excluded) wrong += 1;
          if (isDue(q)) due += 1;
        });
        stats.push({
          bankId: bank.id, bankName: bank.short, chapterId: chapter.id, name: chapter.name,
          total: questions.length, answered: answered, correct: correct, wrong: wrong, due: due,
          accuracy: pct(correct, answered), coverage: pct(answered, questions.length)
        });
      });
    });
    return stats;
  }
  function studyStats() {
    const questions = accessibleQuestions();
    let answered = 0, correct = 0, wrong = 0;
    questions.forEach(function (q) {
      const r = rec(q.id);
      if (r.answered) { answered += 1; if (r.correct) correct += 1; }
      if (r.wrong) wrong += 1;
    });
    return {
      total: questions.length,
      answered: answered,
      correct: correct,
      wrong: wrong,
      accuracy: pct(correct, answered),
      coverage: pct(answered, questions.length)
    };
  }
  function activePractice() {
    const s = state.sessions.practice;
    return s && !s.finished ? s : null;
  }
  function formatDateFull(value) { return cnDate(value) + " · " + weekday(value); }
  function greeting() {
    const h = new Date().getHours();
    if (h < 6) return "夜深了";
    if (h < 11) return "早上好";
    if (h < 14) return "中午好";
    if (h < 19) return "下午好";
    return "晚上好";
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
  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, 2600);
  }

  function showModalContent(spec) {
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
  function closeModal() { if (modal.open) modal.close(); }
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
      sub: "主题、阅读密度与练习偏好会即时生效，并保存在本机。",
      size: "wide",
      body:
        '<div class="settings-block"><div class="sec-label"><span>配色家族</span><span>每套独立支持明暗</span></div><div class="theme-grid">' + themeCards + "</div></div>" +
        '<div class="settings-block"><div class="row wrap" style="justify-content:space-between"><div><div class="field-label">明暗模式</div><div class="hint">跟随系统会随设备外观自动切换</div></div><div class="seg" role="group" aria-label="明暗模式">' + modeButtons + "</div></div></div>" +
        '<div class="settings-block"><div class="row wrap" style="justify-content:space-between"><div><div class="field-label">信息密度</div><div class="hint">仅调整间距，不缩小字号</div></div><div class="seg" role="group" aria-label="信息密度">' + densityButtons + "</div></div></div>" +
        '<div class="settings-block"><div class="setting-row"><div class="copy"><div class="t">显示练习计时</div><div class="s">关闭后计时仍在后台记录，限时模式除外</div></div><button class="switch" role="switch" data-setting-toggle="timer" aria-checked="' + state.settings.timer + '" aria-label="显示练习计时"></button></div>' +
        '<div class="setting-row"><div class="copy"><div class="t">单选与判断点选即判</div><div class="s">关闭时统一先选答案、再点提交</div></div><button class="switch" role="switch" data-setting-toggle="instantJudge" aria-checked="' + state.settings.instantJudge + '" aria-label="单选与判断点选即判"></button></div></div>' +
        '<div class="settings-block"><div class="setting-row"><div class="copy"><div class="t">AI 增强</div><div class="s">未配置模型 · 核心刷题不受影响</div></div><button class="btn btn-secondary btn-sm" data-act="ai-info">查看说明</button></div></div>' +
        '<div class="settings-block"><div class="setting-row"><div class="copy"><div class="t">语言</div><div class="s">简体中文 · zh-CN</div></div><span class="badge">当前</span></div>' +
        '<div class="setting-row"><div class="copy"><div class="t">账户</div><div class="s">林澈 · 实例管理员 · 个人自托管实例</div></div><span class="avatar" aria-hidden="true">林</span></div></div>',
      footer: '<div class="grow">快捷键：⌘K 搜索 · Esc 关闭</div><button class="btn btn-primary" data-close>完成</button>',
      onMount: function (node) {
        node.querySelectorAll("[data-setting-theme]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            state.settings.theme = btn.dataset.settingTheme;
            applySettings(); save();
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
            applySettings(); save();
            node.querySelectorAll("[data-setting-mode]").forEach(function (el) {
              el.setAttribute("aria-pressed", String(el.dataset.settingMode === state.settings.mode));
            });
          });
        });
        node.querySelectorAll("[data-setting-density]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            state.settings.density = btn.dataset.settingDensity;
            applySettings(); save();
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
            save();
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
                openBankQuestion(q);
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
      { id: "today", label: "开始今日推荐", desc: "按到期、错题与新题自动组合", icon: "play" },
      { id: "review", label: "打开复习集合", desc: "待复习、错题、薄弱与已排除", icon: "refresh" },
      { id: "mock", label: "开始一次模考", desc: "限时独立作答并生成报告", icon: "target" },
      { id: "plan", label: "查看学习计划", desc: "今日任务与预算安排", icon: "calendar" },
      { id: "settings", label: "外观与设置", desc: "四套配色、密度与练习偏好", icon: "palette" }
    ];
    const matchedActions = actions.filter(function (a) { return !query || a.label.includes(query) || a.desc.includes(query); });
    const banks = state.banks.filter(function (b) { return !query || (b.name + b.short).includes(query); });
    const questions = !query ? [] : state.questions.filter(function (q) {
      const chapter = chapterOf(q);
      return q.stem.includes(query) || (chapter && chapter.name.includes(query));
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
          '<span class="body"><span class="t">' + esc(q.stem) + '</span><span class="s" style="display:block">' + esc((chapter ? chapter.name : "") + " · " + TYPE_LABEL[q.type]) + "</span></span></button>";
      }).join("");
    }
    if (!html) html = '<div class="search-empty">没有找到匹配的题目或动作，换一个关键词试试。</div>';
    return html;
  }
  function runSearchAction(id) {
    if (id === "today") openSetup("today");
    else if (id === "review") navigate("review");
    else if (id === "mock") openMockConfig("fixed");
    else if (id === "plan") navigate("plan");
    else if (id === "settings") openSettings();
  }

  function navigate(name) {
    if (!name) return;
    closeDrawer();
    ui.view = name;
    renderChrome();
    renderView();
    viewport.scrollTop = 0;
  }
  function renderChrome() {
    const sets = reviewSets();
    const nav = [
      { id: "home", label: "刷题", icon: "home" },
      { id: "bank", label: "题库", icon: "bank" },
      { id: "mock", label: "模考", icon: "target" },
      { id: "profile", label: "档案", icon: "chart" }
    ];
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
    const days = dayDiff(goal.date);
    sideGoal.innerHTML =
      '<div class="goal-name">' + esc(goal.name) + "</div>" +
      '<div class="goal-line"><span>' + cnDate(goal.date) + " · " + weekday(goal.date) + "</span><span>" + (days >= 0 ? "还剩 " + days + " 天" : "已过 " + Math.abs(days) + " 天") + "</span></div>" +
      (latest ? '<div class="goal-line"><span>最近模考</span><span style="color:var(--fg);font-weight:600">' + latest.score + " / " + latest.total + "</span></div>" : "") +
      '<div class="progress-line"><i style="width:' + Math.min(100, latest ? pct(latest.score, goal.target) : 0) + '%"></i></div>';

    const crumbMap = {
      home: ["刷题", "首页"], review: ["刷题", "复习"], plan: ["刷题", "学习计划"],
      bank: ["题库", "工作区"], mock: ["模考", "模考中心"], profile: ["档案", "备考诊断"], report: ["模考", "成绩报告"]
    };
    const crumb = crumbMap[ui.view] || ["工作台", ""];
    crumbs.innerHTML = '<span class="crumb-root">EASYEXAM</span><span class="sep">/</span><span>' + crumb[0] + '</span><span class="sep">/</span><span class="crumb-now">' + crumb[1] + "</span>";
  }
  function renderView() {
    if (ui.view === "home") renderHome();
    else if (ui.view === "review") renderReview();
    else if (ui.view === "bank") renderBank();
    else if (ui.view === "mock") renderMock();
    else if (ui.view === "report") renderReport();
    else if (ui.view === "profile") renderProfile();
    else if (ui.view === "plan") renderPlan();
    renderChrome();
  }

  function renderHome() {
    const sets = reviewSets();
    const stats = studyStats();
    const recPool = recommendedPool().slice(0, 12);
    const recCount = recPool.length;
    const recMinutes = Math.max(4, Math.round(recCount * 1.4));
    const practice = activePractice();
    const latest = state.mockHistory[0];
    const todayTasks = state.plan.days[0].tasks;
    const doneTasks = todayTasks.filter(function (t) { return t.done && !t.skipped; }).length;
    const chapters = chapterStats().filter(function (c) { return c.answered > 0; }).sort(function (a, b) { return (a.accuracy - b.accuracy) || (b.wrong - a.wrong); }).slice(0, 3);
    const goal = state.goal;
    const days = dayDiff(goal.date);
    const latestPass = latest && latest.score >= goal.pass;
    const latestTarget = latest && latest.score >= goal.target;

    const continueRow = practice ? (
      '<div class="continue-row" data-od-id="continue-practice">' +
        '<span class="icon-wrap">' + icon("play") + "</span>" +
        '<div class="copy"><div class="t">继续上次练习 · 第 ' + (practice.index + 1) + " 题</div><div class=\"s\">" + esc(practice.title) + " · " + practice.qids.length + " 题 · 已提交 " + Object.keys(practice.answers).length + " 题</div></div>" +
        '<div class="bar"><div class="progress-line"><i style="width:' + pct(practice.index, practice.qids.length) + '%"></i></div></div>' +
        '<button class="btn btn-primary btn-sm" data-act="resume-practice">继续</button>' +
      "</div>"
    ) : "";

    viewEl.innerHTML =
      '<div data-od-id="home-view">' +
      '<div class="home-head" style="display:flex;justify-content:space-between;gap:20px;align-items:flex-end;flex-wrap:wrap;margin-bottom:24px">' +
        '<div><span class="eyebrow">' + greeting() + "，林澈 · " + formatDateFull(TODAY) + "</span>" +
        '<h1 class="serif" style="font-size:clamp(27px,2.8vw,36px);line-height:1.25;margin-top:8px">刷题，从今天最该拿的分开始。</h1></div>' +
        '<div style="font-size:12px;color:var(--muted);display:flex;gap:14px;flex-wrap:wrap">' +
          '<span>' + icon("target", "icon-sm") + ' ' + esc(goal.name) + "</span>" +
          '<span>' + icon("clock", "icon-sm") + " 距离考试 " + (days >= 0 ? days + " 天" : "已结束") + "</span>" +
        "</div>" +
      "</div>" +
      '<div class="home-grid"><div class="home-main">' +
        continueRow +
        '<section class="hero" data-od-id="today-recommendation">' +
          '<div class="hero-kicker"><span class="pill">TODAY</span><span class="eyebrow">今日推荐 · 按真实状态生成</span></div>' +
          "<h2>先处理到期、反复答错和尚未覆盖的内容。</h2>" +
          "<p>这一组按到期复习、错题与薄弱证据、未覆盖新题依次组合。预算不足时可以缩短，但真实的到期任务不会被隐藏。</p>" +
          '<div class="reason-row">' +
            '<span class="reason-chip"><b>' + sets.due.length + "</b> 到期</span>" +
            '<span class="reason-chip"><b>' + sets.wrong.length + "</b> 错题</span>" +
            '<span class="reason-chip"><b>' + sets.weak.length + "</b> 薄弱</span>" +
            '<span class="reason-chip"><b>' + (stats.total - stats.answered) + "</b> 未覆盖</span>" +
          "</div>" +
          '<div class="hero-actions">' +
            '<button class="btn ' + (practice ? "btn-secondary" : "btn-primary") + ' btn-lg" data-act="open-setup" data-preset="today">' +
              icon("play") + " " + (practice ? "开始今日推荐" : "开始今日推荐 · " + recCount + " 题") + "</button>" +
            '<span class="meta">约 ' + recMinutes + " 分钟 · 不计入 AI 调用 · 可随时暂停</span>" +
            '<button class="btn btn-ghost btn-sm" data-act="open-custom">调整范围</button>' +
          "</div>" +
        "</section>" +
        '<div class="quick-grid" aria-label="练习入口">' +
          quickCard("sequential", "顺序通刷", "按题库真实顺序推进", (stats.answered + " / " + stats.total + " 已覆盖"), stats.coverage) +
          quickCard("recite", "快速背题", "直接读答案与解析，只记阅读进度", "不计入独立答对", 0) +
          quickCard("custom", "自主练习", "自选题库、章节、题型与数量", "高级设置渐进展开", 0) +
          '<button class="quick-card" data-nav="review"><div class="q-top"><span class="q-name">专项复习</span><span>' + icon("arrow-right") + "</span></div><span class=\"q-desc\">待复习 " + sets.due.length + " · 错题 " + sets.wrong.length + " · 薄弱 " + sets.weak.length + " · 已排除 " + sets.excluded.length + "</span></button>" +
        "</div>" +
        '<div class="stat-strip" aria-label="学习状态">' +
          '<button class="stat" data-act="go-review" data-tab="due"><span class="stat-value">' + sets.due.length + '</span><span class="stat-label">' + icon("refresh", "icon-sm") + " 待复习</span></button>" +
          '<button class="stat" data-act="go-review" data-tab="wrong"><span class="stat-value">' + sets.wrong.length + '</span><span class="stat-label">' + icon("alert", "icon-sm") + " 未清除错题</span></button>" +
          '<button class="stat" data-act="go-review" data-tab="weak"><span class="stat-value">' + sets.weak.length + '</span><span class="stat-label">' + icon("flag", "icon-sm") + " 主动标记薄弱</span></button>" +
          '<button class="stat" data-nav="profile"><span class="stat-value">' + state.activity.todayCount + '<span class="unit">题</span></span><span class="stat-label">' + icon("clock", "icon-sm") + " 今日已练</span></button>" +
        "</div>" +
      "</div>" +
      '<aside class="home-side">' +
        '<div class="panel goal-card" data-od-id="exam-goal">' +
          '<div class="goal-head"><div><div class="t">' + esc(goal.name) + '</div><div class="d">' + cnDate(goal.date) + " · " + weekday(goal.date) + " · 及格线 " + goal.pass + " / 目标 " + goal.target + '</div></div><span class="badge ' + (latestTarget ? "badge-ok" : latestPass ? "badge-warn" : "badge-bad") + '">' + (latestTarget ? "已达目标" : latestPass ? "已过及格线" : "未达及格线") + "</span></div>" +
          '<div class="goal-numbers">' +
            '<div><span class="num">' + (latest ? latest.score : "—") + '<span> / ' + (latest ? latest.total : 100) + '</span></span><span class="lbl">最近独立模考</span></div>' +
            '<div><span class="num">' + goal.target + '<span> 分</span></span><span class="lbl">目标分数</span></div>' +
          "</div>" +
          '<div class="progress-line"><i style="width:' + Math.min(100, latest ? pct(latest.score, goal.target) : 0) + '%"></i></div>' +
          '<div class="note">' + icon("alert") + "<span>" + (latestTarget ? "最近一次独立成绩达到目标，但仍需维持稳定。" : "距目标还差 " + Math.max(0, goal.target - (latest ? latest.score : 0)) + " 分。分数是独立模考结果，不表示通过概率。") + "</span></div>" +
          '<button class="link-btn" data-nav="mock">进入模考与历史报告 ' + icon("arrow-right") + "</button>" +
        "</div>" +
        '<div class="panel plan-mini" data-od-id="plan-today">' +
          '<div class="plan-mini-top"><div><div class="section-title" style="font-size:16px">今日计划</div><div class="section-note">' + doneTasks + " / " + todayTasks.length + " 个任务已完成</div></div>" + ring(pct(doneTasks, todayTasks.length), 46) + "</div>" +
          todayTasks.slice(0, 3).map(function (t) {
            return '<div class="task ' + (t.done ? "is-done" : "") + '"><span class="tick">' + (t.done ? icon("check") : "") + "</span><span>" + esc(t.title) + "</span></div>";
          }).join("") +
          '<button class="link-btn" data-nav="plan">查看完整计划 ' + icon("arrow-right") + "</button>" +
        "</div>" +
        '<div class="panel weak-list" data-od-id="weak-chapters">' +
          '<div class="section-head" style="margin-bottom:2px"><span class="section-title" style="font-size:16px">最容易失分</span><span class="section-note">按正确率</span></div>' +
          (chapters.length ? chapters.map(function (c) {
            return '<button class="weak-row" data-act="weak-chapter" data-bank="' + c.bankId + '" data-chapter="' + c.chapterId + '"><span class="top"><b>' + esc(c.name) + "</b><span class=\"pct\">" + c.accuracy + "% · " + c.wrong + " 题错</span></span><span class=\"bar\"><i style=\"width:" + (100 - c.accuracy) + '%"></i></span></button>';
          }).join("") : '<p class="small muted">暂无足够作答数据，先完成一组练习。</p>') +
        "</div>" +
      "</aside></div></div>";
  }
  function quickCard(preset, name, desc, meta, percent) {
    return '<button class="quick-card" data-act="open-setup" data-preset="' + preset + '">' +
      '<div class="q-top"><span class="q-name">' + name + "</span><span>" + icon("arrow-right") + "</span></div>" +
      '<span class="q-desc">' + desc + "</span>" +
      '<span class="q-desc mono" style="font-size:10.5px;color:var(--muted)">' + meta + "</span>" +
      (percent ? '<div class="q-meter"><div class="progress-line soft"><i style="width:' + percent + '%"></i></div></div>' : "") +
      "</button>";
  }

  function renderReview() {
    const sets = reviewSets();
    const tabs = [
      { id: "due", label: "待复习" },
      { id: "wrong", label: "错题" },
      { id: "weak", label: "薄弱" },
      { id: "excluded", label: "已排除" }
    ];
    const current = sets[ui.reviewTab] || [];
    const bankOptions = '<option value="all">全部题库</option>' + state.banks.map(function (b) {
      return '<option value="' + b.id + '"' + (ui.reviewBank === b.id ? " selected" : "") + ">" + esc(b.short) + "</option>";
    }).join("");
    const filtered = filterReview(current);
    const startLabel = ui.reviewTab === "excluded" ? "查漏补缺" : "开始本集合练习";
    viewEl.innerHTML =
      '<div data-od-id="review-view">' +
      '<div class="view-head"><div class="head-copy"><span class="eyebrow">REVIEW</span><h1>复习</h1><p class="sub">四类真实集合独立管理。未到期错题与薄弱题仍可主动练习；排除题保留历史，只用查漏补缺恢复。</p></div>' +
        '<div class="head-actions"><button class="btn btn-primary" data-act="review-start-tab">' + icon("play") + startLabel + "</button></div></div>" +
      '<div class="tabs" role="tablist">' + tabs.map(function (t) {
        return '<button class="tab' + (ui.reviewTab === t.id ? " is-active" : "") + '" data-act="review-tab" data-tab="' + t.id + '" role="tab" aria-selected="' + (ui.reviewTab === t.id) + '">' + t.label + '<span class="count">' + sets[t.id].length + "</span></button>";
      }).join("") + "</div>" +
      '<div class="review-toolbar">' +
        '<div class="search-inline grow">' + icon("search") + '<input id="reviewSearch" type="search" value="' + esc(ui.reviewQuery) + '" placeholder="搜索题干、章节或标签" aria-label="搜索复习题目"></div>' +
        '<div class="field" style="min-width:150px"><label class="sr-only" for="reviewBank">题库范围</label><select class="select" id="reviewBank">' + bankOptions + "</select></div>" +
        '<span class="small muted" style="margin-left:auto">当前筛选 <b class="mono" style="color:var(--fg)">' + filtered.length + "</b> 题</span>" +
      "</div>" +
      '<div class="batch-bar" id="batchBar"' + (ui.reviewSel.size ? "" : " hidden") + '><span class="grow">已选 <b class="mono">' + ui.reviewSel.size + '</b> 题</span><button class="btn btn-sm" data-act="review-select-all">全选当前</button><button class="btn btn-sm" data-act="review-start-selected">' + icon("play") + " 开始所选</button><button class=\"btn btn-sm\" data-act=\"review-clear-sel\">取消选择</button></div>" +
      '<div id="reviewListWrap">' + reviewListMarkup(filtered) + "</div>" +
      "</div>";
  }
  function filterReview(list) {
    return list.filter(function (q) {
      if (ui.reviewBank !== "all" && q.bankId !== ui.reviewBank) return false;
      if (!ui.reviewQuery) return true;
      const chapter = chapterOf(q);
      return q.stem.includes(ui.reviewQuery) || (chapter && chapter.name.includes(ui.reviewQuery));
    });
  }
  function reviewListMarkup(list) {
    if (!list.length) {
      return '<div class="empty"><span>' + icon("refresh") + '</span><div><div class="empty-title">这个集合目前是空的</div><p class="small" style="margin-top:4px">' + emptyReviewHint() + "</p></div></div>";
    }
    return '<div class="review-list" data-od-id="review-list">' + list.map(function (q) {
      const r = rec(q.id);
      const chapter = chapterOf(q);
      const bank = bankOf(q);
      const open = ui.reviewOpen.has(q.id);
      const selected = ui.reviewSel.has(q.id);
      let badge = '<span class="badge">' + TYPE_LABEL[q.type] + "</span>";
      let reason = "";
      if (ui.reviewTab === "due") { reason = dueLabel(r.due); badge += '<span class="badge badge-warn">' + dueLabel(r.due) + "</span>"; }
      else if (ui.reviewTab === "wrong") { reason = "作答 " + (r.attempts || 1) + " 次仍答错"; badge += '<span class="badge badge-bad">错题</span>'; }
      else if (ui.reviewTab === "weak") { reason = "你主动标记为薄弱"; badge += '<span class="badge badge-accent">薄弱</span>'; }
      else { reason = "排除于 " + cnDate(r.excludedAt || TODAY); badge += '<span class="badge">已排除</span>'; }
      const actions = ui.reviewTab === "excluded"
        ? '<button class="link-btn" data-act="review-restore" data-qid="' + q.id + '">' + icon("refresh") + " 恢复题目</button>"
        : '<button class="link-btn" data-act="review-single" data-qid="' + q.id + '">练这题 ' + icon("arrow-right") + "</button>";
      let detailActs = '<button class="btn btn-secondary btn-sm" data-act="review-single" data-qid="' + q.id + '">开始练习</button>';
      if (ui.reviewTab === "wrong") detailActs += '<button class="btn btn-ghost btn-sm" data-act="review-clear-wrong" data-qid="' + q.id + '">清除错题</button>';
      if (ui.reviewTab === "weak") detailActs += '<button class="btn btn-ghost btn-sm" data-act="review-cancel-weak" data-qid="' + q.id + '">取消薄弱标记</button>';
      if (ui.reviewTab === "excluded") detailActs += '<button class="btn btn-ghost btn-sm" data-act="review-restore" data-qid="' + q.id + '">恢复题目</button>';
      return '<div class="review-item' + (open ? " is-open" : "") + '" data-od-id="review-' + q.id + '">' +
        '<div class="review-row">' +
          '<button class="check" data-act="review-check" data-qid="' + q.id + '" aria-pressed="' + selected + '" aria-label="选择这道题">' + (selected ? icon("check") : "") + "</button>" +
          '<button class="review-main" data-act="review-toggle" data-qid="' + q.id + '" aria-expanded="' + open + '">' +
            '<span class="stem">' + esc(q.stem) + "</span>" +
            '<span class="meta-line">' + badge + "<span>" + esc(bank.short) + " · " + esc(chapter.name) + "</span><span>" + reason + "</span></span>" +
          "</button>" +
          '<span class="side">' + actions + '<span class="toggle-icon">' + icon("chevron-down") + "</span></span>" +
        "</div>" +
        '<div class="review-detail">' +
          '<div class="options">' + q.options.map(function (o) {
            return '<div class="opt' + (q.answer.includes(o.key) ? " is-correct" : "") + '"><b>' + o.key + ".</b> " + esc(o.text) + "</div>";
          }).join("") + "</div>" +
          '<div class="explain">正确答案 <b class="mono">' + q.answer.join("") + "</b> · " + esc(q.explanation) + "</div>" +
          '<div class="acts">' + detailActs + "</div>" +
        "</div></div>";
    }).join("") + "</div>";
  }
  function emptyReviewHint() {
    if (ui.reviewTab === "due") return "当前没有真正到期的卡片。未到期内容仍可在错题、薄弱或自主练习中主动学习。";
    if (ui.reviewTab === "wrong") return "错题清空后不会自动生成新错题；继续练习或导入内容后，这里只展示真实错答。";
    if (ui.reviewTab === "weak") return "遇到需要特别注意的题，可在解析区主动标记为薄弱。";
    return "排除题会保留历史与卡片，恢复后会重新进入正常候选。";
  }
  function paintReviewList() {
    const wrap = document.getElementById("reviewListWrap");
    if (!wrap) return;
    const list = filterReview(reviewSets()[ui.reviewTab] || []);
    wrap.innerHTML = reviewListMarkup(list);
    const count = document.querySelector(".review-toolbar b.mono");
    if (count) count.textContent = String(list.length);
    const bar = document.getElementById("batchBar");
    if (bar) {
      bar.hidden = !ui.reviewSel.size;
      const n = bar.querySelector("b");
      if (n) n.textContent = String(ui.reviewSel.size);
    }
  }

  function renderBank() {
    const bank = bankById(ui.bankId) || state.banks[0];
    const tabs = [
      { id: "questions", label: "题目" }, { id: "process", label: "内容加工" },
      { id: "members", label: "成员" }, { id: "settings", label: "设置" }
    ];
    const headAction = ui.bankTab === "questions"
      ? '<button class="btn btn-secondary" data-act="import-open">' + icon("upload") + " 导入</button><button class=\"btn btn-primary\" data-act=\"new-question\">" + icon("plus") + " 新建题目</button>"
      : ui.bankTab === "members"
        ? '<button class="btn btn-primary" data-act="member-add">' + icon("plus") + " 添加成员</button>"
        : "";
    viewEl.innerHTML =
      '<div data-od-id="bank-view">' +
      '<div class="view-head"><div class="head-copy"><span class="eyebrow">LIBRARY</span><h1>题库</h1><p class="sub">专业工作区：题目、章节、导入校对、内容加工与成员权限，共享同一份真实数据。</p></div><div class="head-actions">' + headAction + "</div></div>" +
      '<div class="bank-context"><label class="sr-only" for="bankSelect">选择题库</label><select class="select" id="bankSelect" style="width:auto;min-width:230px">' + state.banks.map(function (b) {
        return '<option value="' + b.id + '"' + (b.id === bank.id ? " selected" : "") + ">" + esc(b.name) + "</option>";
      }).join("") + "</select><span class=\"small muted\">" + esc(bank.description) + "</span><span class=\"badge\">" + state.questions.filter(function (q) { return q.bankId === bank.id; }).length + " 题</span>" +
        '<span class="badge">' + bank.chapters.length + " 章节</span></div>" +
      '<div class="tabs" role="tablist">' + tabs.map(function (t) {
        return '<button class="tab' + (ui.bankTab === t.id ? " is-active" : "") + '" data-act="bank-tab" data-tab="' + t.id + '" role="tab" aria-selected="' + (ui.bankTab === t.id) + '">' + t.label + "</button>";
      }).join("") + "</div>" +
      '<div style="margin-top:18px">' + bankTabContent(bank) + "</div>" +
      "</div>";
  }
  function bankTabContent(bank) {
    if (ui.bankTab === "process") return bankProcess(bank);
    if (ui.bankTab === "members") return bankMembers(bank);
    if (ui.bankTab === "settings") return bankSettings(bank);
    return bankQuestions(bank);
  }
  function bankQuestions(bank) {
    const counts = questionCountByChapter(bank.id);
    const bankQuestionsList = state.questions.filter(function (q) { return q.bankId === bank.id; });
    const accessible = bankQuestionsList.filter(function (q) { return !isExcluded(q); });
    const tree = '<div class="bank-tree"><div class="tree-head"><span class="t">章节与内容</span><span class="n">' + bankQuestionsList.length + ' 题</span></div>' +
      '<button class="tree-item' + (ui.bankChapter === "all" ? " is-active" : "") + '" data-act="bank-chapter" data-chapter="all"><span class="name">全部题目</span><span class="n">' + bankQuestionsList.length + "</span></button>" +
      bank.chapters.map(function (c) {
        return '<button class="tree-item' + (ui.bankChapter === c.id ? " is-active" : "") + '" data-act="bank-chapter" data-chapter="' + c.id + '"><span class="name">' + esc(c.name) + '</span><span class="n">' + (counts[c.id] || 0) + "</span></button>";
      }).join("") +
      '<div class="tree-foot"><span>可练 ' + accessible.length + " 题 · 已排除 " + (bankQuestionsList.length - accessible.length) + " 题</span><span>排序按真实题库顺序，不使用字符串字典序。</span></div></div>";
    const typeOptions = [["all", "全部题型"], ["single", "单选"], ["multiple", "多选"], ["judge", "判断"]].map(function (t) {
      return '<option value="' + t[0] + '"' + (ui.bankType === t[0] ? " selected" : "") + ">" + t[1] + "</option>";
    }).join("");
    const filtered = bankQuestionsList.filter(function (q) {
      if (ui.bankChapter !== "all" && q.chapterId !== ui.bankChapter) return false;
      if (ui.bankType !== "all" && q.type !== ui.bankType) return false;
      if (ui.bankQuery && !q.stem.includes(ui.bankQuery)) return false;
      return true;
    });
    const list = filtered.length ? filtered.map(function (q, index) {
      const chapter = chapterOf(q);
      const active = ui.bankSelected === q.id;
      return '<button class="q-row' + (active ? " is-active" : "") + '" data-act="bank-open" data-qid="' + q.id + '">' +
        '<span class="idx">' + String(index + 1).padStart(2, "0") + "</span>" +
        '<span class="qt"><span class="s">' + esc(q.stem) + '</span><span class="m"><span>' + esc(chapter.name) + "</span><span>" + (isExcluded(q) ? "已排除" : rec(q.id).answered ? "有作答" : "未作答") + "</span></span></span>" +
        '<span class="tp">' + TYPE_LABEL[q.type] + '</span><span class="df"><span class="badge">' + esc(q.difficulty) + "</span></span></button>";
    }).join("") : '<div class="bank-empty">没有符合筛选条件的题目。清空搜索或切换章节。</div>';
    const selected = qById(ui.bankSelected) || filtered[0] || bankQuestionsList[0];
    const preview = selected ? bankPreview(selected) : '<div class="bank-preview"><div class="preview-empty">' + icon("file") + "<div>选择左侧题目查看完整内容</div></div></div>";
    return '<div class="bank-layout">' + tree +
      '<div class="bank-list"><div class="bank-list-head"><div class="search-inline grow">' + icon("search") +
        '<input id="bankSearch" type="search" value="' + esc(ui.bankQuery) + '" placeholder="搜索题干" aria-label="搜索题目"></div>' +
        '<select class="select" id="bankType" style="width:116px">' + typeOptions + "</select>" +
        '<button class="icon-btn" data-act="quality-open" aria-label="质量检查" title="质量检查">' + icon("shield") + "</button></div>" +
        '<div class="bank-table-head"><span>#</span><span>题干</span><span>题型</span><span style="text-align:right">难度</span></div>' + list + "</div>" +
      preview + "</div>";
  }
  function bankPreview(q) {
    const chapter = chapterOf(q);
    const bank = bankOf(q);
    const answered = rec(q.id).answered;
    return '<div class="bank-preview" data-od-id="question-preview">' +
      '<div class="preview-head"><span class="t">题目预览</span><span class="badge">' + (answered ? "有作答历史" : "未作答") + "</span></div>" +
      '<div class="preview-body">' +
        '<div class="row wrap" style="gap:6px"><span class="badge">' + TYPE_LABEL[q.type] + '</span><span class="badge">' + esc(q.difficulty) + '</span><span class="badge">v' + q.version + "</span></div>" +
        '<div class="p-stem">' + esc(q.stem) + "</div>" +
        '<div class="p-options">' + q.options.map(function (o) {
          return '<div class="p-opt' + (q.answer.includes(o.key) ? " is-correct" : "") + '">' + o.key + ". " + esc(o.text) + "</div>";
        }).join("") + "</div>" +
        '<div class="p-explain"><b style="color:var(--fg)">解析</b><br>' + esc(q.explanation) + "</div>" +
        '<div class="p-src"><span>' + esc(chapter.name) + " · " + esc(bank.short) + "</span><span>" + esc(q.source) + "</span></div>" +
      "</div>" +
      '<div class="preview-foot"><button class="btn btn-ghost btn-sm" data-act="q-practice" data-qid="' + q.id + '">' + icon("play") + ' 练这题</button><button class="btn btn-secondary btn-sm" data-act="q-edit" data-qid="' + q.id + '">' + icon("edit") + " 编辑</button></div>" +
      "</div>";
  }
  function bankProcess(bank) {
    const unknown = state.questions.filter(function (q) { return q.difficulty === "未知"; }).length;
    const noExplain = state.questions.filter(function (q) { return !q.explanation; }).length;
    const drafts = state.drafts.length;
    return '<div class="process-grid">' +
      '<div class="panel process-card"><div class="pc-top"><span class="pc-title">导入与校对</span><span class="badge ' + (drafts ? "badge-warn" : "badge-ok") + '">' + drafts + (drafts ? " 份待处理" : " 无待处理") + '</span></div><p class="pc-desc">原始材料先进入预检草稿，确认字段、重复项与章节映射后才会写入正式题库。预检失败不会产生正式题目。</p><div class="pc-meta">支持 文本 · CSV · Excel · JSON · PDF 预检</div><div class="pc-actions"><button class="btn btn-secondary btn-sm" data-act="import-open">新建导入</button>' + (drafts ? '<button class="btn btn-ghost btn-sm" data-act="drafts-open">校对草稿</button>' : "") + "</div></div>" +
      '<div class="panel process-card"><div class="pc-top"><span class="pc-title">批量 AI 解析</span><span class="badge">未配置</span></div><p class="pc-desc">按题目版本持久化解释草稿，人工确认后才进入正式共享解析。核心刷题不依赖模型调用。</p><div class="pc-meta">0 个待生成 · 费用未知（未定价）</div><div class="pc-actions"><button class="btn btn-secondary btn-sm" data-act="ai-batch">查看说明</button></div></div>' +
      '<div class="panel process-card"><div class="pc-top"><span class="pc-title">质量检查</span><span class="badge ' + (unknown + noExplain ? "badge-warn" : "badge-ok") + '">' + (unknown + noExplain) + ' 项提示</span></div><p class="pc-desc">确定性问题优先：完全重复、答案冲突、缺失字段、难度未知。语义建议必须可审核，不会自动改写标准答案。</p><div class="pc-meta">难度未知 ' + unknown + " · 解析缺失 " + noExplain + "</div><div class=\"pc-actions\"><button class=\"btn btn-secondary btn-sm\" data-act=\"quality-open\">运行检查</button></div></div>" +
      '<div class="panel process-card"><div class="pc-top"><span class="pc-title">导入历史</span><span class="badge">' + state.importHistory.length + ' 次</span></div><p class="pc-desc">保留每次导入的来源、题量与结果，可回到校对记录核对，不用截图代替真实操作。</p><div class="pc-meta">最近：' + (state.importHistory[0] ? esc(state.importHistory[0].title) + " · " + state.importHistory[0].count + " 题" : "暂无") + '</div><div class="pc-actions"><button class="btn btn-secondary btn-sm" data-act="history-open">查看全部</button></div></div>' +
      "</div>";
  }
  function bankMembers(bank) {
    const roleName = { owner: "所有者", editor: "编辑", viewer: "只读" };
    return '<div class="panel" data-od-id="bank-members"><div class="section-head" style="padding:16px 18px 12px;margin:0"><div><div class="section-title" style="font-size:17px">共享成员</div><div class="section-note">实例角色与题库角色严格独立；只读成员仍可管理自己的学习状态。</div></div><span class="badge">' + state.members.length + " 人</span></div>" +
      state.members.map(function (m) {
        return '<div class="member-row"><span class="avatar" aria-hidden="true">' + esc(m.name.charAt(0)) + '</span><div class="grow"><div class="mn">' + esc(m.name) + (m.role === "owner" ? ' <span class="badge badge-accent">所有者</span>' : "") + '</div><div class="me">' + esc(m.account) + "</div></div>" +
          (m.role === "owner" ? '<span class="badge">' + roleName[m.role] + "</span>" :
            '<select class="select role-select" data-member-role="' + m.id + '" aria-label="' + esc(m.name) + ' 的角色"><option value="editor"' + (m.role === "editor" ? " selected" : "") + '>编辑</option><option value="viewer"' + (m.role === "viewer" ? " selected" : "") + ">只读</option></select>" +
            '<button class="icon-btn" data-act="member-remove" data-id="' + m.id + '" aria-label="移除 ' + esc(m.name) + '">' + icon("trash") + "</button>") +
          "</div>";
      }).join("") + "</div>";
  }
  function bankSettings(bank) {
    return '<div class="panel panel-pad" style="max-width:680px" data-od-id="bank-settings">' +
      '<div class="field" style="margin-bottom:14px"><label for="bankName">题库名称</label><input class="input" id="bankName" value="' + esc(bank.name) + '" maxlength="40"></div>' +
      '<div class="field" style="margin-bottom:14px"><label for="bankDesc">题库说明</label><textarea class="input" id="bankDesc" rows="3">' + esc(bank.description) + "</textarea></div>" +
      '<div class="field" style="margin-bottom:18px"><label>题库标识</label><div class="row"><span class="mono small muted">' + esc(bank.id) + '</span><span class="badge">只读</span></div><span class="hint">标识用于历史记录与学习事实绑定，不随名称变化。</span></div>' +
      '<div class="row" style="justify-content:flex-end"><button class="btn btn-primary" data-act="bank-save-settings">保存更改</button></div>' +
      "</div>";
  }

  function openBankQuestion(q) {
    if (!q) return;
    ui.bankId = q.bankId;
    ui.bankChapter = "all";
    ui.bankSelected = q.id;
    if (window.innerWidth <= 1180) {
      openReadonlyQuestion(q, "题库预览");
    } else {
      navigate("bank");
    }
  }
  function openReadonlyQuestion(q, title) {
    showModalContent({
      title: title || "题目预览",
      sub: TYPE_LABEL[q.type] + " · " + esc(chapterOf(q) ? chapterOf(q).name : "") + " · " + esc(q.difficulty),
      size: "wide",
      body: '<div style="display:grid;gap:12px"><div style="font-size:16px;line-height:1.7">' + esc(q.stem) + "</div>" +
        '<div class="p-options">' + q.options.map(function (o) {
          return '<div class="p-opt' + (q.answer.includes(o.key) ? " is-correct" : "") + '"><b>' + o.key + ".</b> " + esc(o.text) + "</div>";
        }).join("") + "</div><div class=\"divider\" style=\"margin:4px 0\"></div><div class=\"small muted\" style=\"line-height:1.7\"><b style=\"color:var(--fg)\">解析：</b>" + esc(q.explanation) + '</div><div class="row small muted"><span>答案 <b class="mono" style="color:var(--ok)">' + q.answer.join("") + "</span></div></div>",
      footer: '<button class="btn btn-secondary" data-close>关闭</button><button class="btn btn-primary" data-act="q-practice" data-qid="' + q.id + '">' + icon("play") + " 练这题</button>"
    });
  }

  function openQuestionEditor(q, chapterId) {
    const isNew = !q;
    const bank = bankById(ui.bankId);
    const chapter = q && chapterOf(q) ? chapterOf(q) : (bank.chapters.find(function (c) { return c.id === chapterId; }) || bank.chapters[0]);
    const options = q ? q.options : [{ key: "A", text: "" }, { key: "B", text: "" }, { key: "C", text: "" }, { key: "D", text: "" }];
    const optionRows = options.map(function (o) {
      return '<div class="opt-edit-row"><span class="key mono">' + o.key + '</span><input class="input" data-opt-key="' + o.key + '" value="' + esc(o.text) + '" placeholder="选项 ' + o.key + ' 内容"></div>';
    }).join("");
    showModalContent({
      title: isNew ? "新建题目" : "编辑题目",
      sub: isNew ? "保存后立即进入当前题库，可继续编辑版本。" : "修改不会改变历史报告中的既有判分快照。",
      size: "wide",
      body: '<div class="setup-grid">' +
        '<div class="field"><label for="editType">题型</label><select class="select" id="editType"><option value="single"' + (q && q.type === "single" ? " selected" : "") + '>单选</option><option value="multiple"' + (q && q.type === "multiple" ? " selected" : "") + '>多选</option><option value="judge"' + (q && q.type === "judge" ? " selected" : "") + ">判断</option></select></div>" +
        '<div class="field"><label for="editDiff">难度</label><select class="select" id="editDiff"><option value="简单"' + (q && q.difficulty === "简单" ? " selected" : "") + '>简单</option><option value="中等"' + (q && q.difficulty === "中等" ? " selected" : "") + '>中等</option><option value="较难"' + (q && q.difficulty === "较难" ? " selected" : "") + '>较难</option><option value="未知"' + (q && q.difficulty === "未知" ? " selected" : "") + ">未知</option></select></div>" +
        "</div>" +
        '<div class="field mt-12"><label for="editStem">题干</label><textarea class="input" id="editStem" rows="3">' + esc(q ? q.stem : "") + "</textarea></div>" +
        '<div class="field mt-12"><label>' + (q && q.type === "judge" ? "判断项" : "选项") + '</label><div class="opt-edit-list">' + optionRows + "</div></div>" +
        '<div class="setup-grid mt-12"><div class="field"><label for="editAnswer">正确答案</label><input class="input mono" id="editAnswer" value="' + esc(q ? q.answer.join("") : "") + '" placeholder="如 B 或 ACD"><span class="hint">多选请填写完整集合，例如 ABD；判断题为 A 或 B。</span></div>' +
        '<div class="field"><label for="editChapter">章节</label><select class="select" id="editChapter">' + bank.chapters.map(function (c) {
          return '<option value="' + c.id + '"' + (c.id === (chapter ? chapter.id : "") ? " selected" : "") + ">" + esc(c.name) + "</option>";
        }).join("") + "</select></div></div>" +
        '<div class="field mt-12"><label for="editExplain">解析</label><textarea class="input" id="editExplain" rows="4">' + esc(q ? q.explanation : "") + "</textarea></div>" +
        '<div id="editErr" class="form-error" hidden></div>',
      footer: '<div class="grow">标准答案与解释分离保存；保存前会校验答案键。</div><button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="editSave">' + (isNew ? "创建题目" : "保存修改") + "</button>",
      onMount: function (node) {
        const err = node.querySelector("#editErr");
        node.querySelector("#editSave").addEventListener("click", function () {
          const type = node.querySelector("#editType").value;
          const stem = node.querySelector("#editStem").value.trim();
          const answerRaw = node.querySelector("#editAnswer").value.replace(/[^A-Da-d]/g, "").toUpperCase();
          const explanation = node.querySelector("#editExplain").value.trim();
          const opts = [];
          node.querySelectorAll("[data-opt-key]").forEach(function (input) {
            const text = input.value.trim();
            if (text) opts.push({ key: input.dataset.optKey, text: text });
          });
          err.hidden = true;
          if (!stem) { err.hidden = false; err.innerHTML = icon("alert") + " 请填写题干。"; node.querySelector("#editStem").focus(); return; }
          if (opts.length < 2) { err.hidden = false; err.innerHTML = icon("alert") + " 至少需要两个有效选项。"; return; }
          if (!answerRaw) { err.hidden = false; err.innerHTML = icon("alert") + " 请填写正确答案。"; return; }
          const keys = answerRaw.split("");
          if (keys.some(function (k) { return !opts.some(function (o) { return o.key === k; }); })) {
            err.hidden = false; err.innerHTML = icon("alert") + " 答案键必须来自现有选项。"; return;
          }
          if (type === "judge" && (keys.length !== 1 || !["A", "B"].includes(keys[0]))) {
            err.hidden = false; err.innerHTML = icon("alert") + " 判断题答案只能为 A 或 B。"; return;
          }
          if (type === "single" && keys.length !== 1) {
            err.hidden = false; err.innerHTML = icon("alert") + " 单选题只能有一个正确答案。"; return;
          }
          if (type !== "multiple" && keys.length > 1) {
            err.hidden = false; err.innerHTML = icon("alert") + " 当前题型只允许一个正确答案。"; return;
          }
          if (!explanation) { err.hidden = false; err.innerHTML = icon("alert") + " 请填写解析，便于后续复习。"; return; }
          const chapterId = node.querySelector("#editChapter").value;
          const difficulty = node.querySelector("#editDiff").value;
          if (isNew) {
            const id = "q-user-" + Date.now();
            const created = {
              id: id, bankId: ui.bankId, chapterId: chapterId, type: type, stem: stem,
              options: opts, answer: keys, explanation: explanation, difficulty: difficulty,
              source: "手动创建", version: 1
            };
            state.questions.push(created);
            ui.bankSelected = id;
            showToast("题目已创建，可在题库中继续编辑。");
          } else {
            q.stem = stem; q.type = type; q.answer = keys; q.explanation = explanation;
            q.difficulty = difficulty; q.chapterId = chapterId; q.options = opts; q.version = (q.version || 1) + 1;
            showToast("题目已保存，新版本 v" + q.version + "。");
          }
          save(); closeModal(); renderBank(); renderChrome();
        });
      }
    });
  }

  function openImport() {
    const bank = bankById(ui.bankId);
    const sample = "1. 高处作业前，作业人员应重点确认（　）。\nA. 天气与风力\nB. 安全带与安全帽\nC. 作业平台与护栏\nD. 以上都是\n答案：D\n解析：天气、防护用品与平台设施都是作业前必须确认的条件。\n\n2. 安全帽受冲击后外观完好即可继续使用。\nA. 正确\nB. 错误\n答案：B\n解析：受冲击后内部结构可能损伤，应报废更换。";
    showModalContent({
      title: "导入与预检",
      sub: "原始材料先进入草稿，确认字段与章节映射后才写入正式题库。",
      size: "wide",
      body:
        '<div class="import-steps"><span class="step on"><i>1</i> 材料与映射</span><span class="line"></span><span class="step"><i>2</i> 预检草稿</span><span class="line"></span><span class="step"><i>3</i> 确认入库</span></div>' +
        '<div class="setup-grid"><div class="field"><label for="importBank">目标题库</label><select class="select" id="importBank">' + state.banks.map(function (b) {
          return '<option value="' + b.id + '"' + (b.id === bank.id ? " selected" : "") + ">" + esc(b.name) + "</option>";
        }).join("") + '</select></div><div class="field"><label for="importFormat">原始格式</label><select class="select" id="importFormat"><option>文本</option><option>CSV</option><option>Excel</option><option>JSON</option><option>PDF</option></select></div></div>' +
        '<div class="field mt-12"><label for="importText">粘贴文本或载入示例</label><textarea class="input" id="importText" rows="8">' + esc(sample) + '</textarea><span class="hint">支持题号、选项、答案与解析；空行分隔题目。图片或复杂文档需在正式版中走识别流程。</span></div>' +
        '<div id="importErr" class="form-error mt-8" hidden></div>',
      footer: '<div class="grow">预检失败不会产生正式题目。</div><button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="importParse">预检并解析</button>',
      onMount: function (node) {
        node.querySelector("#importParse").addEventListener("click", function () {
          const text = node.querySelector("#importText").value;
          const bankId = node.querySelector("#importBank").value;
          const drafts = parseImport(text, bankId);
          const err = node.querySelector("#importErr");
          if (!drafts.length) {
            err.hidden = false;
            err.innerHTML = icon("alert") + " 未识别到完整题目，请确认每题包含题干与“答案：”字段。";
            return;
          }
          importPreview(drafts, bankId, node.querySelector("#importBank").selectedOptions[0].textContent);
        });
      }
    });
  }
  function parseImport(text, bankId) {
    const bank = bankById(bankId);
    return text.trim().split(/\n\s*\n/).map(function (block) {
      const lines = block.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
      if (!lines.length) return null;
      const stem = lines[0].replace(/^\d+[.、)]\s*/, "");
      const options = [];
      let answer = "";
      let explanation = "";
      let mode = "stem";
      lines.slice(1).forEach(function (line) {
        const opt = line.match(/^([A-D])[.、)]\s*(.+)$/);
        if (opt) { options.push({ key: opt[1], text: opt[2].trim() }); mode = "opt"; return; }
        const ans = line.match(/^答案[：:]\s*(.+)$/);
        if (ans) { answer = ans[1].replace(/[^A-Da-d]/g, "").toUpperCase(); mode = "answer"; return; }
        const exp = line.match(/^解析[：:]\s*(.+)$/);
        if (exp) { explanation = exp[1].trim(); mode = "explain"; return; }
        if (mode === "explain") explanation += " " + line;
        else if (mode === "stem") return;
      });
      if (!stem || !options.length || !answer) return null;
      const keys = answer.split("");
      if (keys.some(function (k) { return !options.some(function (o) { return o.key === k; }); })) return null;
      const type = options.length === 2 && options[0].key === "A" && options[1].key === "B" ? "judge" : keys.length > 1 ? "multiple" : "single";
      return {
        id: "draft-" + Date.now() + "-" + Math.random().toString(16).slice(2, 6),
        stem: stem, options: options, answer: keys, explanation: explanation || "（待补充解析）",
        type: type, chapterId: bank.chapters[0].id, difficulty: "未知", bankId: bankId
      };
    }).filter(Boolean);
  }
  function importPreview(drafts, bankId, bankName) {
    const bank = bankById(bankId);
    showModalContent({
      title: "预检结果",
      sub: "确认字段与章节映射。预检通过后才会写入正式题库。",
      size: "wide",
      body:
        '<div class="import-steps"><span class="step on"><i>1</i> 材料与映射</span><span class="line"></span><span class="step on"><i>2</i> 预检草稿</span><span class="line"></span><span class="step"><i>3</i> 确认入库</span></div>' +
        '<div class="scope-summary"><span>识别到 <b>' + drafts.length + '</b> 题</span><span class="dot"></span><span>字段完整 <b>' + drafts.length + '</b> 题</span><span class="dot"></span><span>目标：' + esc(bankName) + '</span></div>' +
        '<div class="setup-grid mt-16"><div class="field"><label for="draftChapter">统一章节映射</label><select class="select" id="draftChapter">' + bank.chapters.map(function (c) {
          return '<option value="' + c.id + '">' + esc(c.name) + "</option>";
        }).join("") + '</select></div><div class="field"><label for="draftDiff">来源</label><input class="input" id="draftDiff" value="本地文本导入" readonly></div></div>' +
        '<div class="draft-list">' + drafts.map(function (d, i) {
          return '<div class="draft-item"><div class="dt">' + (i + 1) + ". " + esc(d.stem) + '</div><div class="dm"><span>' + TYPE_LABEL[d.type] + "</span><span>答案 " + d.answer.join("") + "</span><span>" + d.options.length + " 个选项</span><span>" + esc(d.explanation.slice(0, 28)) + "…</span></div></div>";
        }).join("") + "</div>",
      footer: '<div class="grow">确认后会立即计入题库，不产生假成功。</div><button class="btn btn-secondary" data-act="import-back">返回修改</button><button class="btn btn-primary" id="importConfirm">确认入库 · ' + drafts.length + " 题</button>",
      onMount: function (node) {
        node.querySelector("#importConfirm").addEventListener("click", function () {
          const chapterId = node.querySelector("#draftChapter").value;
          drafts.forEach(function (d) {
            state.questions.push({
              id: "q-import-" + Date.now() + "-" + Math.random().toString(16).slice(2, 5),
              bankId: bankId, chapterId: chapterId, type: d.type, stem: d.stem, options: d.options,
              answer: d.answer, explanation: d.explanation, difficulty: "未知", source: "导入 · 本地文本", version: 1
            });
          });
          state.importHistory.unshift({ id: "imp-" + Date.now(), title: "本地文本导入 · " + drafts.length + " 题", count: drafts.length, date: TODAY, status: "已入库" });
          save(); closeModal();
          ui.bankTab = "questions"; ui.bankChapter = "all"; ui.bankType = "all";
          showToast("已入库 " + drafts.length + " 题，题目进入当前题库。");
          renderBank(); renderChrome();
        });
      }
    });
  }
  function openDrafts() {
    const drafts = state.drafts;
    if (!drafts.length) { showToast("当前没有待校对草稿。"); return; }
    showModalContent({
      title: "待校对草稿",
      sub: "草稿尚未进入正式题库。确认后写入当前题库，预检失败不产生正式题目。",
      size: "wide",
      body: '<div class="draft-list">' + drafts.map(function (d, i) {
        const chapter = bankById(ui.bankId).chapters.find(function (c) { return c.id === d.chapterId; });
        return '<div class="draft-item"><div class="dt">' + (i + 1) + ". " + esc(d.stem) + '</div><div class="dm"><span>' + TYPE_LABEL[d.type] + "</span><span>答案 " + d.answer.join("") + "</span><span>" + esc(chapter ? chapter.name : "") + "</span></div></div>";
      }).join("") + "</div>",
      footer: '<div class="grow">共 ' + drafts.length + ' 份草稿</div><button class="btn btn-secondary" data-close>稍后处理</button><button class="btn btn-primary" id="draftConfirm">全部入库</button>',
      onMount: function (node) {
        node.querySelector("#draftConfirm").addEventListener("click", function () {
          drafts.forEach(function (d) {
            const bank = bankById(ui.bankId);
            state.questions.push({
              id: "q-draft-" + Date.now() + "-" + Math.random().toString(16).slice(2, 6),
              bankId: ui.bankId, chapterId: d.chapterId || bank.chapters[0].id,
              type: d.type, stem: d.stem, options: d.options, answer: d.answer,
              explanation: d.explanation, difficulty: d.difficulty || "未知", source: "导入草稿 · 已校对", version: 1
            });
          });
          state.drafts = [];
          save(); closeModal(); showToast("草稿已全部入库。");
          renderBank(); renderChrome();
        });
      }
    });
  }
  function openQuality() {
    const questions = state.questions;
    const byStem = {};
    questions.forEach(function (q) {
      const norm = q.stem.replace(/\s/g, "");
      byStem[norm] = (byStem[norm] || 0) + 1;
    });
    const duplicates = Object.keys(byStem).filter(function (k) { return byStem[k] > 1; }).length;
    const groupSig = {};
    questions.filter(function (q) { return q.type === "multiple"; }).forEach(function (q) {
      const sig = q.chapterId + "|" + q.answer.join("");
      groupSig[sig] = (groupSig[sig] || 0) + 1;
    });
    const near = Object.keys(groupSig).filter(function (k) { return groupSig[k] > 1; }).length;
    const unknown = questions.filter(function (q) { return q.difficulty === "未知"; }).length;
    const noExplain = questions.filter(function (q) { return !q.explanation; }).length;
    const invalid = questions.filter(function (q) { return q.answer.some(function (k) { return !q.options.some(function (o) { return o.key === k; }); }); }).length;
    const lines = [
      { ok: duplicates === 0, label: "完全重复", n: duplicates, note: duplicates ? "存在完全相同题干" : "未发现完全相同题干" },
      { ok: near === 0, label: "近似题建议", n: near, note: near ? "同一章节、同一答案的多选题建议人工核对" : "未发现同构多选" },
      { ok: unknown === 0, label: "难度未知", n: unknown, note: unknown ? "保留未知，不从答错次数推定难度" : "全部已标注" },
      { ok: invalid === 0, label: "答案与选项冲突", n: invalid, note: invalid ? "答案键不在选项中" : "未发现空答案或无效键" },
      { ok: noExplain === 0, label: "解析缺失", n: noExplain, note: noExplain ? "缺少解析的题目需要补齐" : "全部题目均有解析" }
    ];
    showModalContent({
      title: "质量检查",
      sub: "确定性检查优先；语义建议只作为草稿，不会自动改写标准答案。",
      body: '<div class="check-list">' + lines.map(function (l) {
        return '<div class="check-line">' + icon(l.ok ? "check" : "alert", l.ok ? "ok" : "warn") + '<span class="grow">' + l.label + '<span class="small muted" style="display:block">' + l.note + "</span></span><span class=\"n\">" + l.n + "</span></div>";
      }).join("") + '</div><p class="small muted mt-16">检查是只读的。修复建议需要进入题目编辑器或导入校对，由有权限的用户确认。</p>',
      footer: '<div class="grow">检查范围：全部 ' + questions.length + ' 题</div><button class="btn btn-primary" data-close>知道了</button>'
    });
  }
  function openHistory() {
    showModalContent({
      title: "导入历史",
      sub: "每次导入的真实结果与题目数量。",
      body: state.importHistory.length ? '<div class="simple-history">' + state.importHistory.map(function (h) {
        return '<div class="simple-line"><span class="t">' + esc(h.title) + '</span><span class="d">' + cnDate(h.date) + '</span><span class="r">' + h.count + " 题 · " + esc(h.status) + "</span></div>";
      }).join("") + "</div>" : '<div class="empty"><div class="empty-title">暂无导入记录</div><p class="small">通过“导入”开始第一次预检。</p></div>',
      footer: '<button class="btn btn-primary" data-close>关闭</button>'
    });
  }
  function openAiInfo(batch) {
    showModalContent({
      title: batch ? "批量 AI 解析" : "AI 增强说明",
      sub: "核心刷题、判分、复习调度与模考都不依赖模型调用。",
      body: '<div class="check-list">' +
        '<div class="check-line">' + icon("check", "ok") + '<span class="grow">当前状态<span class="small muted" style="display:block">未配置模型，核心功能完整可用</span></span><span class="badge">未配置</span></div>' +
        '<div class="check-line">' + icon("file") + '<span class="grow">批量解析<span class="small muted" style="display:block">按题目版本持久化草稿，人工确认后写入正式解析</span></span><span class="n">0 待生成</span></div>' +
        '<div class="check-line">' + icon("shield", "ok") + '<span class="grow">费用边界<span class="small muted" style="display:block">无定价时显示未知，不伪造 Token 费用</span></span><span class="n">未知</span></div>' +
        '<div class="check-line">' + icon("spark") + '<span class="grow">能力范围<span class="small muted" style="display:block">文档提取、答案核查、错题归纳、个性化讲解；不接管客观判分</span></span></div>' +
        '</div><p class="small muted mt-16">原型未接入真实模型服务，因此不会生成任何伪造的 AI 结果。正式产品可在设置中配置个人密钥、实例默认或不启用。</p>',
      footer: '<div class="grow">未配置不会影响练习、复习、模考与报告。</div><button class="btn btn-primary" data-close>知道了</button>'
    });
  }
  function openMemberAdd() {
    showModalContent({
      title: "添加题库成员",
      sub: "成员权限只作用于当前题库；实例角色不会自动带来自习数据访问权。",
      body: '<div class="field"><label for="memberName">姓名</label><input class="input" id="memberName" placeholder="例如 王宁" maxlength="20"></div>' +
        '<div class="field mt-12"><label for="memberAccount">账户</label><input class="input" id="memberAccount" type="email" placeholder="按实例账户搜索或输入邮箱"></div>' +
        '<div class="field mt-12"><label for="memberRole">题库角色</label><select class="select" id="memberRole"><option value="editor">编辑 · 可修改共享内容</option><option value="viewer">只读 · 只能管理自己的学习状态</option></select></div>' +
        '<div id="memberErr" class="form-error mt-12" hidden></div>',
      footer: '<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="memberSave">添加成员</button>',
      onMount: function (node) {
        node.querySelector("#memberSave").addEventListener("click", function () {
          const name = node.querySelector("#memberName").value.trim();
          const account = node.querySelector("#memberAccount").value.trim();
          const role = node.querySelector("#memberRole").value;
          const err = node.querySelector("#memberErr");
          err.hidden = true;
          if (!name) { err.hidden = false; err.innerHTML = icon("alert") + " 请填写成员姓名。"; return; }
          if (!account.includes("@")) { err.hidden = false; err.innerHTML = icon("alert") + " 请输入有效的账户地址。"; return; }
          state.members.push({ id: "m-" + Date.now(), name: name, account: account, role: role });
          save(); closeModal(); showToast("已添加成员 " + name + "。");
          renderBank();
        });
      }
    });
  }

  function renderMock() {
    const active = state.sessions.mock && !state.sessions.mock.finished ? state.sessions.mock : null;
    const latest = state.mockHistory[0];
    const papers = [
      { id: "fixed", kind: "FIXED PAPER", title: "高处作业 · 模拟卷 A", desc: "20 题 · 20 分钟 · 100 分制", meta: "冻结题目快照 · 不显示解析" },
      { id: "quick", kind: "QUICK TEST", title: "快速测评", desc: "10 题 · 10 分钟 · 检查当前状态", meta: "按当前可练范围抽取" },
      { id: "custom", kind: "BLUEPRINT", title: "自定义组卷", desc: "自选题量与时长 · 规则可调整", meta: "按章节权重与真实缺口组卷" }
    ];
    viewEl.innerHTML =
      '<div data-od-id="mock-view">' +
      '<div class="view-head"><div class="head-copy"><span class="eyebrow">EXAM</span><h1>模考</h1><p class="sub">独立限时作答，分数优先报告。模考不计入学习时，不会修改任何学习记录、卡片或复习负担。</p></div>' +
        '<div class="head-actions"><button class="btn btn-primary" data-act="mock-config" data-preset="fixed">' + icon("play") + " 开始模考</button></div></div>" +
      (active ? '<div class="continue-row"><span class="icon-wrap">' + icon("clock") + '</span><div class="copy"><div class="t">未完成的模考 · ' + esc(active.title) + '</div><div class="s">第 ' + (active.index + 1) + " / " + active.qids.length + " 题 · 剩余 " + minutesLabel(active.remaining) + ' · 离开后计时暂停（原型限制）</div></div><button class="btn btn-secondary btn-sm" data-act="resume-mock">继续考试</button></div>' : "") +
      '<div class="mock-grid">' + papers.map(function (p) {
        return '<button class="paper" data-act="mock-config" data-preset="' + p.id + '"><div class="paper-top"><span class="paper-kind">' + p.kind + '</span><span class="arrow">' + icon("arrow-right") + "</span></div><h3>" + p.title + "</h3><span class=\"paper-meta\">" + p.desc + "</span><span class=\"paper-meta\" style=\"color:var(--muted);font-size:10.5px\">" + p.meta + "</span></button>";
      }).join("") + "</div>" +
      '<div class="mock-lower">' +
        '<div><div class="section-head" style="margin:22px 0 10px"><span class="section-title">历史试卷与报告</span><span class="section-note">历史裁定永久保留</span></div>' +
          '<div class="history-table">' + (state.mockHistory.length ? state.mockHistory.map(function (a) {
            return '<button class="history-row" data-act="mock-history" data-id="' + a.id + '"><span class="h-t"><span class="t">' + esc(a.title) + '</span><span class="d">' + cnDate(a.date) + " · " + a.correctCount + "/" + a.items.length + " 题 · " + esc(a.finishMode) + '</span></span><span class="h-score">' + a.score + '<span> / ' + a.total + '</span></span><span class="h-ok"><span class="badge ' + (a.score >= a.pass ? "badge-ok" : "badge-bad") + '">' + (a.score >= a.pass ? "达标" : "未达标") + '</span></span><span class="h-date">' + cnDate(a.date) + "</span></button>";
          }).join("") : '<div class="bank-empty">还没有模考记录。</div>') + "</div>" +
          '<p class="small muted mt-12">报告区分手动交卷与到期收卷；本原型以本机倒计时模拟服务端截止，刷新或离开页面后不会继续计时。</p>' +
        "</div>" +
        '<aside class="panel" style="padding:18px;display:grid;gap:12px;align-content:start">' +
          '<div class="section-title" style="font-size:17px">考试档案</div>' +
          '<div class="field-row"><div class="copy"><div class="t">目标考试</div><div class="s">' + esc(state.goal.name) + '</div></div><span class="badge">固定题库</span></div>' +
          '<div class="field-row"><div class="copy"><div class="t">及格线 / 目标分</div><div class="s">稳定过线优先于追求满分</div></div><span class="mono small">' + state.goal.pass + " / " + state.goal.target + "</span></div>" +
          '<div class="field-row"><div class="copy"><div class="t">规则</div><div class="s">单选 · 多选精确集合 · 判断</div></div><span class="small muted">100 分制</span></div>' +
          '<div class="field-row"><div class="copy"><div class="t">最近独立成绩</div><div class="s">' + (latest ? (latest.score >= state.goal.pass ? "已达及格线" : "尚未及格") : "暂无记录") + '</div></div><span class="mono" style="font-size:18px;font-weight:600">' + (latest ? latest.score : "—") + "</span></div>" +
          '<div class="note small muted" style="display:flex;gap:7px;align-items:flex-start">' + icon("alert", "icon-sm") + "<span>不显示“通过概率”。只有足够的独立成绩与代表性证据，才能判断是否稳定达到要求。</span></div>" +
        "</aside>" +
      "</div></div>";
  }
  function openMockConfig(preset) {
    const accessible = accessibleQuestions();
    const defaults = preset === "quick"
      ? { count: Math.min(10, accessible.length), minutes: 10, title: "快速测评" }
      : preset === "custom"
        ? { count: Math.min(20, accessible.length), minutes: 25, title: "自定义模拟卷" }
        : { count: Math.min(20, accessible.length), minutes: 20, title: "高处作业 · 模拟卷 A" };
    ui.mockCfg = { preset: preset, count: defaults.count, minutes: defaults.minutes, record: false, title: defaults.title };
    showModalContent({
      title: "开始模考",
      sub: "开考后冻结题目与标准答案快照；交卷前不显示解析、提示或 AI 辅助。",
      body: '<div class="scope-summary"><span>可练范围 <b>' + accessible.length + '</b> 题</span><span class="dot"></span><span>计分 <b>100</b> 分制</b></span><span class="dot"></span><span>及格线 <b>' + state.goal.pass + "</b></span></div>" +
        '<div class="setup-grid mt-16">' +
          '<div class="field"><label for="mockCount">题量</label><input class="input" id="mockCount" type="number" min="3" max="' + accessible.length + '" value="' + ui.mockCfg.count + '"></div>' +
          '<div class="field"><label for="mockMinutes">限时（分钟）</label><input class="input" id="mockMinutes" type="number" min="3" max="120" value="' + ui.mockCfg.minutes + '"></div>' +
        "</div>" +
        '<div class="field mt-16" style="display:flex;align-items:center;justify-content:space-between;gap:14px;border-top:1px solid var(--border);padding-top:14px"><div><div class="field-label" style="color:var(--fg)">计入学习记录</div><span class="hint">关闭时只保留成绩报告，不修改错题、覆盖、卡片或练习统计</span></div><button class="switch" id="mockRecord" role="switch" aria-checked="' + ui.mockCfg.record + '" aria-label="模考计入学习记录"></button></div>' +
        '<div class="note small muted mt-12" style="display:flex;gap:7px;align-items:flex-start">' + icon("alert", "icon-sm") + "<span>原型以本机倒计时模拟服务端截止。关掉页面后计时停止；正式产品应由服务端在到期时收卷。</span></div>",
      footer: '<div class="grow">总分按正确率折算为 100 分制</div><button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="mockStart">进入考试</button>',
      onMount: function (node) {
        const recordBtn = node.querySelector("#mockRecord");
        recordBtn.addEventListener("click", function () {
          ui.mockCfg.record = !ui.mockCfg.record;
          recordBtn.setAttribute("aria-checked", String(ui.mockCfg.record));
        });
        node.querySelector("#mockStart").addEventListener("click", function () {
          const count = Number(node.querySelector("#mockCount").value);
          const minutes = Number(node.querySelector("#mockMinutes").value);
          if (!count || count < 3 || count > accessible.length) { showToast("题量需在 3 到 " + accessible.length + " 之间。"); return; }
          if (!minutes || minutes < 3 || minutes > 120) { showToast("限时需在 3 到 120 分钟之间。"); return; }
          startMock(count, minutes);
        });
      }
    });
  }
  function startMock(count, minutes) {
    const factory = function () {
      const pool = accessibleQuestions();
      const qids = shuffle(pool.map(function (q) { return q.id; })).slice(0, count);
      const session = {
        kind: "mock", title: ui.mockCfg.title, qids: qids, index: 0, answers: {}, flags: {},
        timed: true, limitSec: minutes * 60, remaining: minutes * 60, elapsed: 0,
        record: ui.mockCfg.record, pass: state.goal.pass, finished: false, startedAt: Date.now()
      };
      state.sessions.mock = session; save(); closeModal();
      openRunner("mock");
    };
    if (state.sessions.mock && !state.sessions.mock.finished) {
      openConflict("mock", "已有未完成的模考", factory, function () { openRunner("mock"); });
    } else factory();
  }
  function openConflict(kind, title, replace, resume) {
    const s = kind === "mock" ? state.sessions.mock : state.sessions.practice;
    showModalContent({
      title: title || "已有未完成的练习",
      sub: "同一种模式已有会话。可以继续上次、结束并新建，或取消。不同模式可以并存。",
      body: '<div class="continue-row" style="border-color:var(--border)"><span class="icon-wrap">' + icon("refresh") + '</span><div class="copy"><div class="t">' + esc(s.title) + '</div><div class="s">第 ' + (s.index + 1) + " / " + s.qids.length + " 题 · 已作答 " + Object.keys(s.answers).length + " 题</div></div></div>",
      footer: '<button class="btn btn-ghost" data-close>取消</button><button class="btn btn-danger" id="conflictNew">结束并新建</button><button class="btn btn-primary" id="conflictResume">继续上次</button>',
      onMount: function (node) {
        node.querySelector("#conflictResume").addEventListener("click", function () { closeModal(); if (resume) resume(); else openRunner(kind); });
        node.querySelector("#conflictNew").addEventListener("click", function () { closeModal(); replace(); });
      }
    });
  }

  function renderReport() {
    const attempt = state.mockHistory.find(function (a) { return a.id === ui.reportId; }) || state.mockHistory[0];
    if (!attempt) {
      viewEl.innerHTML = '<div class="empty"><div class="empty-title">还没有成绩报告</div><p class="small">完成一次模考后，这里会保留分数、分科情况与逐题复盘。</p><button class="btn btn-primary mt-8" data-act="mock-config" data-preset="fixed">开始第一次模考</button></div>';
      return;
    }
    const lowest = attempt.sections.slice().sort(function (a, b) { return a.correct - b.correct; })[0];
    const wrongItems = attempt.items.filter(function (i) { return !i.correct; });
    viewEl.innerHTML =
      '<div data-od-id="report-view">' +
      '<div class="view-head"><div class="head-copy"><span class="eyebrow">EXAM REPORT · ' + cnDate(attempt.date) + '</span><h1>成绩报告</h1><p class="sub">先看实际得分与达标条件，再看失分、用时与逐题复盘。历史报告永久保留，不因题库编辑重新计算。</p></div>' +
        '<div class="head-actions"><button class="btn btn-ghost" data-act="report-back">' + icon("arrow-left") + ' 返回模考</button><button class="btn btn-secondary" data-act="report-retake">重考试卷</button><button class="btn btn-primary" data-act="report-retrain">' + icon("play") + " 针对失分再练</button></div></div>" +
      '<div class="panel report-hero">' +
        '<div class="rh-left"><span class="eyebrow">FINAL SCORE</span><div class="report-score">' + attempt.score + '<span> / ' + attempt.total + "</span></div>" +
          '<div class="sub"><span class="badge ' + (attempt.score >= attempt.pass ? "badge-ok" : "badge-bad") + '">' + (attempt.score >= attempt.pass ? "达到及格线" : "未达及格线") + "</span><span>及格线 " + attempt.pass + "</span><span>目标 " + state.goal.target + "</span><span>" + esc(attempt.finishMode) + "</span></div>" +
        "</div>" +
        '<div class="rh-right"><span class="meta-line">作答正确率 ' + attempt.accuracy + "%</span><span class=\"meta-line\">答对 " + attempt.correctCount + " / " + attempt.items.length + " 题</span><span class=\"meta-line\">用时 " + minutesLabel(attempt.durationSec) + "</span><span class=\"meta-line\">未答 " + attempt.unanswered + " 题</span></div>" +
      "</div>" +
      '<div class="report-grid">' +
        '<div class="panel section-score-list"><div class="section-head" style="margin-bottom:2px"><span class="section-title" style="font-size:17px">分科与得分结构</span><span class="section-note">客观分数 ≠ 作答正确率</span></div>' +
          attempt.sections.map(function (s) {
            const p = pct(s.correct, s.count);
            return '<div class="section-score"><div class="top"><span>' + esc(s.name) + '</span><span class="n">' + s.correct + " / " + s.count + " 题 · " + p + '%</span></div><div class="bar"><i style="width:' + p + '%"></i><i class="lost" style="width:' + (100 - p) + '%"></i></div></div>';
          }).join("") + "</div>" +
        '<div class="panel report-notes"><div class="section-head" style="margin-bottom:2px"><span class="section-title" style="font-size:17px">可执行结论</span></div>' +
          (attempt.unanswered ? '<div class="report-note">' + icon("alert") + "<span>有 " + attempt.unanswered + " 题未答。先练答题卡与跳题策略，避免会做的题没有提交。</span></div>" : "") +
          (lowest && lowest.correct < lowest.count ? '<div class="report-note">' + icon("alert") + "<span>“" + esc(lowest.name) + "”失分最多（" + (lowest.count - lowest.correct) + " 题）。已生成可直接开始的专项训练。</span></div>" : '<div class="report-note">' + icon("check", "icon-sm") + "<span>各分科均有得分，整体稳定；继续用独立模考验证，而不是重复熟悉题。</span></div>") +
          '<div class="report-note">' + icon("clock") + "<span>用时 " + minutesLabel(attempt.durationSec) + "。模考记录" + (attempt.recorded ? "已计入学习" : "未计入学习") + "，因此本次不改变错题与复习负担。</span></div>" +
        "</div>" +
      "</div>" +
      '<div class="section-head" style="margin:22px 0 10px"><span class="section-title">逐题复盘</span><span class="section-note">共 ' + attempt.items.length + " 题 · 点开查看题目快照</span></div>" +
      '<div class="q-review">' + attempt.items.map(function (item, i) {
        return '<button class="q-review-row" data-act="report-q" data-idx="' + i + '"><span class="num">' + String(i + 1).padStart(2, "0") + '</span><span class="body"><span class="s">' + esc(item.stem) + '</span><span class="ans"><span>你的答案 <b>' + (item.chosen ? item.chosen.join("") : "未答") + "</b></span><span>正确答案 <b>" + item.answer.join("") + "</b></span><span>" + esc(item.chapter) + "</span></span></span><span class=\"badge " + (item.correct ? "badge-ok" : "badge-bad") + '">' + (item.correct ? "正确" : item.chosen ? "错误" : "未答") + "</span></button>";
      }).join("") + "</div>" +
      "</div>";
  }
  function openReportQuestion(index) {
    const attempt = state.mockHistory.find(function (a) { return a.id === ui.reportId; }) || state.mockHistory[0];
    if (!attempt) return;
    const item = attempt.items[index];
    if (!item) return;
    const q = qById(item.qid);
    showModalContent({
      title: "第 " + (index + 1) + " 题 · 当时快照",
      sub: esc(item.chapter) + " · " + (item.correct ? "回答正确" : item.chosen ? "回答错误" : "未作答"),
      size: "wide",
      body: '<div style="font-size:15px;line-height:1.7">' + esc(item.stem) + "</div>" +
        (q ? '<div class="p-options mt-12">' + q.options.map(function (o) {
          return '<div class="p-opt' + (item.answer.includes(o.key) ? " is-correct" : "") + '">' + o.key + ". " + esc(o.text) + "</div>";
        }).join("") + "</div>" : "") +
        '<div class="simple-line mt-12" style="grid-template-columns:1fr 1fr;padding-left:0;padding-right:0"><span class="t">你的答案 <b class="mono">' + (item.chosen ? item.chosen.join("") : "未答") + '</b></span><span class="t">正确答案 <b class="mono" style="color:var(--ok)">' + item.answer.join("") + "</b></span></div>" +
        (q ? '<div class="small muted mt-12" style="line-height:1.7"><b style="color:var(--fg)">当前解析：</b>' + esc(q.explanation) + '</div><p class="tiny muted mt-8">解析来自当前题目版本；成绩与答案为考时快照。</p>' : ""),
      footer: '<button class="btn btn-primary" data-close>关闭</button>'
    });
  }

  function renderProfile() {
    const stats = studyStats();
    const chapters = chapterStats();
    const weak = chapters.filter(function (c) { return c.answered > 0; }).sort(function (a, b) { return (a.accuracy - b.accuracy) || (b.wrong - a.wrong); });
    const topWeak = weak.slice(0, 2);
    const totalWrong = state.questions.filter(function (q) { return isWrong(q); }).length;
    const due = reviewSets().due.length;
    const latest = state.mockHistory[0];
    const history = state.activity.history.slice(-7);
    const minAcc = Math.max(40, Math.min.apply(null, history.map(function (h) { return h.accuracy; })) - 5);
    const chart = accuracyChart(history, minAcc);
    const diagnosis = [];
    topWeak.forEach(function (c, i) {
      diagnosis.push({
        rank: i + 1, title: esc(c.name), tag: '<span class="badge badge-bad">正确率 ' + c.accuracy + "%</span>",
        desc: esc(c.bankName) + " · 已答 " + c.answered + " 题 · 相关错题 " + c.wrong + " 题",
        value: "-" + c.wrong, label: "错题", act: '<button class="btn btn-secondary btn-sm" data-act="profile-chapter" data-bank="' + c.bankId + '" data-chapter="' + c.chapterId + '">去专项</button>'
      });
    });
    diagnosis.push({
      rank: diagnosis.length + 1, title: "尚未覆盖的内容", tag: '<span class="badge">覆盖 ' + stats.coverage + "%</span>",
      desc: "还有 " + (stats.total - stats.answered) + " 题从未作答，不能由抽样答对推断已掌握。",
      value: String(stats.total - stats.answered), label: "未覆盖", act: '<button class="btn btn-secondary btn-sm" data-act="profile-unseen">补覆盖</button>'
    });
    if (diagnosis.length < 3) {
      diagnosis.push({
        rank: diagnosis.length + 1, title: "到期复习负担", tag: '<span class="badge badge-warn">真实队列</span>',
        desc: "当前有 " + due + " 张卡片到期。预算不足时也不会隐藏到期任务。",
        value: String(due), label: "待复习", act: '<button class="btn btn-secondary btn-sm" data-act="profile-due">去复习</button>'
      });
    }
    viewEl.innerHTML =
      '<div data-od-id="profile-view">' +
      '<div class="view-head"><div class="head-copy"><span class="eyebrow">PROFILE</span><h1>档案</h1><p class="sub">哪里容易失分、为什么值得处理、下一步直接开始。统计口径与练习、复习、模考共享同一份业务规则。</p></div><div class="head-actions"><button class="btn btn-primary" data-act="profile-train">' + icon("play") + " 开始弱项训练</button></div></div>" +
      '<div class="diagnosis" data-od-id="profile-diagnosis"><div class="section-head" style="padding:16px 18px 12px;margin:0"><span class="section-title" style="font-size:17px">先处理这三件事</span><span class="section-note">按真实作答证据排序</span></div>' +
        diagnosis.slice(0, 3).map(function (d) {
          return '<div class="diag-row"><span class="rank">' + String(d.rank).padStart(2, "0") + '</span><div class="copy"><div class="t">' + d.title + d.tag + '</div><div class="s">' + d.desc + '</div></div><div class="diag-stat"><span class="v">' + d.value + '</span><span class="l">' + d.label + '</span></div><div class="act">' + d.act + "</div></div>";
        }).join("") + "</div>" +
      '<div class="stat-strip" style="margin-bottom:20px"><div class="stat"><span class="stat-value">' + stats.accuracy + '<span class="unit">%</span></span><span class="stat-label">学习正确率 · 已答 ' + stats.answered + " 题</span></div>" +
        '<div class="stat"><span class="stat-value">' + stats.coverage + '<span class="unit">%</span></span><span class="stat-label">题库覆盖率 · ' + stats.total + " 题</span></div>" +
        '<div class="stat"><span class="stat-value">' + state.activity.minutes + '<span class="unit">分钟</span></span><span class="stat-label">今日有效学习</span></div>' +
        '<div class="stat"><span class="stat-value">' + state.activity.streak + '<span class="unit">天</span></span><span class="stat-label">连续学习</span></div></div>' +
      '<div class="profile-grid"><div>' +
        '<div class="panel chart-panel"><div class="section-head"><div><div class="section-title" style="font-size:17px">最近 7 次练习正确率</div><div class="section-note">正确率只统计独立作答，不含快速背题阅读</div></div><div class="chart-legend"><span class="key"><i></i>正确率</span></div></div>' + chart + "</div>" +
        '<div class="history-block"><div class="section-head"><span class="section-title">练习历史</span><span class="section-note">最近 ' + state.activity.history.length + ' 次</span></div><div class="simple-history">' + state.activity.history.slice().reverse().slice(0, 6).map(function (h) {
          return '<div class="simple-line"><span class="t">' + cnDate(h.date) + " · " + weekday(h.date) + " 练习</span><span class=\"d\">" + h.count + " 题 / " + h.minutes + ' 分钟</span><span class="r">' + h.accuracy + "%</span></div>";
        }).join("") + '</div><div class="section-head" style="margin-top:20px"><span class="section-title">模考历史</span><span class="section-note">独立成绩，不重判</span></div><div class="simple-history">' + state.mockHistory.slice(0, 3).map(function (a) {
          return '<button class="simple-line" data-act="mock-history" data-id="' + a.id + '" style="width:100%;text-align:left;background:none;border-left:0;border-right:0;border-top:0"><span class="t">' + esc(a.title) + '</span><span class="d">' + cnDate(a.date) + '</span><span class="r">' + a.score + " / " + a.total + "</span></button>";
        }).join("") + "</div></div>" +
      "</div>" +
      '<aside><div class="panel chapter-bars"><div class="section-head" style="margin-bottom:0"><span class="section-title" style="font-size:17px">章节正确率</span><span class="section-note">低样本谨慎解读</span></div>' +
        chapters.filter(function (c) { return c.answered > 0; }).sort(function (a, b) { return a.accuracy - b.accuracy; }).slice(0, 6).map(function (c) {
          return '<button class="ch-row" data-act="profile-chapter" data-bank="' + c.bankId + '" data-chapter="' + c.chapterId + '" style="text-align:left"><span class="top"><span>' + esc(c.name) + '</span><span class="n">' + c.correct + "/" + c.answered + '</span></span><span class="bar"><i style="width:' + c.accuracy + '%"></i></span><span class="pct">' + c.accuracy + "%</span></button>";
        }).join("") + "</div>" +
        '<div class="panel panel-pad mt-16"><div class="section-title" style="font-size:16px">口径说明</div><p class="small muted mt-8" style="line-height:1.7">覆盖率回答“做过多少题”，正确率回答“已答题中答对多少”，得分率属于模考报告，三者不是同一指标。零值与无数据分开呈现。</p></div>' +
        '<div class="panel panel-pad mt-16"><div class="section-title" style="font-size:16px">考试准备</div><p class="small muted mt-8">最近独立模考 <b class="mono" style="color:var(--fg)">' + (latest ? latest.score : "—") + '</b> 分，目标 ' + state.goal.target + ' 分。分数波动与代表性比单次成绩更重要；不显示通过概率。</p><button class="link-btn mt-8" data-nav="mock">查看独立成绩 ' + icon("arrow-right") + '</button></div>' +
      "</aside></div></div>";
  }
  function accuracyChart(history, minAcc) {
    const W = 640, H = 210, L = 42, R = 18, T = 18, B = 30;
    const maxAcc = 100;
    const span = maxAcc - minAcc || 1;
    const xStep = (W - L - R) / Math.max(1, history.length - 1);
    const y = function (value) { return T + (maxAcc - value) / span * (H - T - B); };
    const points = history.map(function (h, i) { return { x: L + i * xStep, y: y(h.accuracy), acc: h.accuracy, date: h.date }; });
    const line = points.map(function (p) { return p.x.toFixed(1) + "," + p.y.toFixed(1); }).join(" ");
    const area = "M" + points[0].x + "," + (H - B) + " L" + points.map(function (p) { return p.x + "," + p.y; }).join(" L") + " L" + points[points.length - 1].x + "," + (H - B) + " Z";
    const grid = [minAcc, Math.round(minAcc + span / 3), Math.round(minAcc + span * 2 / 3), 100].map(function (v) {
      return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--border)" stroke-width="1"/>' +
        '<text x="' + (L - 8) + '" y="' + (y(v) + 3.5) + '" text-anchor="end" font-family="var(--f-mono)" font-size="10" fill="var(--muted)">' + v + "</text>";
    }).join("");
    const dots = points.map(function (p) {
      return '<circle cx="' + p.x + '" cy="' + p.y + '" r="3.5" fill="var(--accent)"/>';
    }).join("");
    const labels = points.map(function (p, i) {
      if (history.length > 6) return "";
      return '<text x="' + p.x + '" y="' + (H - 10) + '" text-anchor="middle" font-family="var(--f-mono)" font-size="10" fill="var(--muted)">' + cnDate(p.date).replace("月", "/").replace("日", "") + "</text>";
    }).join("");
    return '<div class="chart-wrap"><svg class="chart-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="最近练习正确率趋势，' + history.map(function (h) { return h.accuracy + "%"; }).join("、") + '">' +
      grid + '<path d="' + area + '" fill="color-mix(in oklab, var(--accent) 16%, transparent)"/>' +
      '<polyline points="' + line + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>' + dots + labels + "</svg></div>";
  }

  function renderPlan() {
    const day = state.plan.days[ui.planDay] || state.plan.days[0];
    const allTasks = state.plan.days.flatMap(function (d) { return d.tasks; });
    const done = allTasks.filter(function (t) { return t.done && !t.skipped; }).length;
    const todayTasks = state.plan.days[0].tasks;
    const todayDone = todayTasks.filter(function (t) { return t.done && !t.skipped; }).length;
    const scheduled = todayTasks.filter(function (t) { return !t.skipped; }).reduce(function (a, t) { return a + t.minutes; }, 0);
    const nextTask = todayTasks.find(function (t) { return !t.done && !t.skipped; });
    const budget = state.plan.budget;
    const startDay = state.plan.days[0].date;
    const endDay = state.plan.days[state.plan.days.length - 1].date;
    viewEl.innerHTML =
      '<div data-od-id="plan-view">' +
      '<div class="view-head"><div class="head-copy"><span class="eyebrow">PLAN · 真实日期</span><h1>学习计划</h1><p class="sub">计划回答“以后怎样安排”。每日任务来自真实题量与预算，完成后保留历史，不因重新规划被改写。</p></div>' +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="plan-adjust">调整剩余安排</button><button class="btn btn-primary" data-act="plan-start-today"' + (nextTask ? "" : " disabled") + ">" + icon("play") + " " + (nextTask ? "开始今日任务" : "今日任务已完成") + "</button></div></div>" +
      '<div class="panel plan-head-card"><div class="ph-left"><span class="range">' + cnDate(startDay) + " — " + cnDate(endDay) + " · 7 天计划</span>" +
        '<div class="section-title" style="font-size:22px">今天完成 ' + todayDone + " / " + todayTasks.length + ' 个任务</div>' +
        '<div class="budget"><span>今日预算 <b>' + budget + '</b> 分钟</span><span>已安排 <b>' + scheduled + '</b> 分钟</span><span>未安排差额 <b>' + Math.max(0, budget - scheduled) + '</b> 分钟</span><span>考试 ' + cnDate(state.goal.date) + '</span></div></div>' +
        '<div class="ph-right">' + ring(pct(done, allTasks.length), 64, 4) + '<div class="small muted">本周<br>' + done + " / " + allTasks.length + " 任务</div></div></div>" +
      '<div class="day-rail" role="tablist" aria-label="计划日期">' + state.plan.days.map(function (d, i) {
        const isToday = d.date === TODAY;
        const count = d.tasks.filter(function (t) { return !t.done && !t.skipped; }).length;
        return '<button class="day-cell' + (ui.planDay === i ? " " : "") + (isToday ? "today" : "") + '" data-act="plan-day" data-index="' + i + '" aria-pressed="' + (ui.planDay === i) + '" role="tab"><span class="dw">' + (isToday ? "今天 · " + weekday(d.date) : weekday(d.date)) + '</span><span class="dd">' + Number(d.date.slice(8)) + '</span><span class="dm">' + (count ? count + " 项待完成" : "已完成") + "</span></button>";
      }).join("") + "</div>" +
      '<div class="plan-layout"><div class="task-list">' + day.tasks.map(function (t) {
        return '<div class="task-row' + (t.done ? " is-done" : "") + '"><button class="task-check" data-act="plan-toggle" data-id="' + t.id + '" aria-checked="' + Boolean(t.done) + '" aria-label="' + (t.done ? "取消完成" : "标记完成") + '">' + (t.done ? icon("check") : "") + "</button>" +
          '<div class="body"><div class="t">' + esc(t.title) + (t.skipped ? ' <span class="badge">已跳过</span>' : t.done ? ' <span class="badge badge-ok">已完成</span>' : "") + '</div><div class="s"><span>' + esc(t.type) + "</span><span>" + t.count + " 题 · 预计 " + t.minutes + ' 分钟</span><span>' + esc(t.desc) + "</span></div></div>" +
          '<div class="side"><span class="time">' + (t.preset === "mock" ? "模考" : "练习") + '</span>' + (!t.done && !t.skipped ? '<button class="btn btn-secondary btn-sm" data-act="plan-start" data-id="' + t.id + '">开始</button>' : "") + "</div></div>";
      }).join("") + "</div>" +
      '<aside class="plan-side"><div class="panel panel-pad"><div class="section-title" style="font-size:16px">任务构成</div><div class="field-row"><span class="small">今日任务</span><span class="mono small">' + todayTasks.length + '</span></div><div class="field-row"><span class="small">未完成</span><span class="mono small">' + (todayTasks.filter(function (t) { return !t.done && !t.skipped; }).length) + '</span></div><div class="field-row"><span class="small">跳过</span><span class="mono small">' + todayTasks.filter(function (t) { return t.skipped; }).length + '</span></div><p class="tiny muted mt-8">已完成任务与历史不会被重新规划改写。手动完成标记沿用同一任务事实。</p></div>' +
        '<div class="panel panel-pad"><div class="section-title" style="font-size:16px">推荐与计划</div><p class="small muted mt-8" style="line-height:1.7">推荐回答“现在练什么”，计划回答“以后怎样安排”。没有计划时，每日推荐、到期复习与自主练习仍然可用。</p><button class="link-btn mt-8" data-nav="home">回到今日推荐 ' + icon("arrow-right") + "</button></div>" +
        '<div class="panel panel-pad"><div class="section-title" style="font-size:16px">临近考试</div><p class="small muted mt-8">' + (dayDiff(state.goal.date) >= 0 ? "距离考试还有 " + dayDiff(state.goal.date) + " 天。考前优先高频易错与适量模考，不堆叠新题。" : "考试日期已过，建议归档本计划或设置新目标。") + "</p></div></aside></div></div>";
  }

  function openPlanAdjust() {
    showModalContent({
      title: "调整剩余安排",
      sub: "只影响尚未完成的任务；已完成任务和历史保持不变。",
      body: '<div class="field"><label for="planBudget">每日学习预算（分钟）</label><input class="input" id="planBudget" type="number" min="15" max="300" value="' + state.plan.budget + '"><span class="hint">预算扣除当天实际有效学习时间。预算不足时缩减新题与巩固，不隐藏到期队列。</span></div>' +
        '<div class="field mt-16"><label>今日剩余任务</label><p class="small muted">' + state.plan.days[0].tasks.filter(function (t) { return !t.done && !t.skipped; }).length + ' 项未完成。跳过会标记为“已跳过”，不伪造学习记录。</p></div>',
      footer: '<button class="btn btn-danger" id="planSkip">跳过今日剩余</button><div class="grow"></div><button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="planSave">保存预算</button>',
      onMount: function (node) {
        node.querySelector("#planSave").addEventListener("click", function () {
          const budget = Number(node.querySelector("#planBudget").value);
          if (!budget || budget < 15 || budget > 300) { showToast("预算需在 15 到 300 分钟之间。"); return; }
          state.plan.budget = budget; save(); closeModal(); renderPlan(); renderChrome();
          showToast("每日预算已更新为 " + budget + " 分钟。");
        });
        node.querySelector("#planSkip").addEventListener("click", function () {
          state.plan.days[0].tasks.forEach(function (t) { if (!t.done) { t.skipped = true; } });
          save(); closeModal(); renderPlan(); renderChrome();
          showToast("今日剩余任务已跳过，可随时调整后续安排。");
        });
      }
    });
  }

  function presetSetup(preset, opts) {
    opts = opts || {};
    const accessible = accessibleQuestions();
    const sets = reviewSets();
    const cfg = {
      preset: preset, bankId: opts.bankId || "all", chapterId: opts.chapterId || "all",
      order: "original", mode: "independent", feedback: "instant", record: true,
      timed: false, minutes: 15, count: 10, advanced: false, title: PRESET_LABEL[preset] || "练习"
    };
    if (preset === "today") cfg.count = Math.min(12, recommendedPool().length);
    else if (preset === "due") cfg.count = sets.due.length;
    else if (preset === "wrong") cfg.count = sets.wrong.length;
    else if (preset === "weak") cfg.count = sets.weak.length;
    else if (preset === "excluded") { cfg.count = sets.excluded.length; cfg.record = false; }
    else if (preset === "sequential") cfg.count = Math.min(10, accessible.length);
    else if (preset === "recite") { cfg.count = Math.min(10, accessible.length); cfg.mode = "recite"; cfg.record = false; }
    else if (preset === "timed") { cfg.count = Math.min(10, accessible.length); cfg.timed = true; cfg.minutes = 10; }
    else if (preset === "random") cfg.order = "random";
    else if (preset === "custom") cfg.count = Math.min(10, accessible.length);
    if (opts.count) cfg.count = opts.count;
    if (opts.timed) { cfg.timed = true; cfg.minutes = opts.minutes || 10; }
    if (opts.mode) cfg.mode = opts.mode;
    return cfg;
  }
  function setupPool(cfg) {
    let pool;
    if (cfg.preset === "today") pool = recommendedPool();
    else if (cfg.preset === "due") pool = reviewSets().due;
    else if (cfg.preset === "wrong") pool = reviewSets().wrong;
    else if (cfg.preset === "weak") pool = reviewSets().weak;
    else if (cfg.preset === "excluded") pool = reviewSets().excluded;
    else pool = accessibleQuestions();
    if (cfg.bankId !== "all") pool = pool.filter(function (q) { return q.bankId === cfg.bankId; });
    if (cfg.chapterId !== "all") pool = pool.filter(function (q) { return q.chapterId === cfg.chapterId; });
    return pool;
  }
  function openSetup(preset, opts) {
    opts = opts || {};
    ui.setup = presetSetup(preset, opts);
    renderSetupModal();
  }
  function renderSetupModal() {
    const cfg = ui.setup;
    const pool = setupPool(cfg);
    const maxCount = Math.max(1, pool.length);
    if (cfg.count > maxCount) cfg.count = maxCount;
    const bank = cfg.bankId === "all" ? null : bankById(cfg.bankId);
    const chapterOptions = '<option value="all">全部章节</option>' + (bank ? bank.chapters.map(function (c) {
      return '<option value="' + c.id + '"' + (cfg.chapterId === c.id ? " selected" : "") + ">" + esc(c.name) + "</option>";
    }).join("") : "");
    const presetChips = ["today", "sequential", "random", "recite", "due", "wrong", "weak", "timed", "custom"].map(function (p) {
      return '<button class="chip" data-setup-preset="' + p + '" aria-pressed="' + (cfg.preset === p) + '">' + PRESET_LABEL[p] + "</button>";
    }).join("");
    const bankOpts = '<option value="all"' + (cfg.bankId === "all" ? " selected" : "") + ">全部题库</option>" + state.banks.map(function (b) {
      return '<option value="' + b.id + '"' + (cfg.bankId === b.id ? " selected" : "") + ">" + esc(b.short) + "</option>";
    }).join("");
    const min = Math.max(1, Math.round(cfg.count * 1.2));
    showModalContent({
      title: "开始练习",
      sub: esc(cfg.title) + " · 先确认真实范围与题量，高级设置按需展开。",
      size: "wide",
      body:
        '<div class="setup-section"><div class="sec-label"><span>练习方式</span><span>来源明确时免重复配置</span></div><div class="preset-rail">' + presetChips + "</div></div>" +
        '<div class="scope-summary"><span>当前范围 <b>' + pool.length + '</b> 题</span><span class="dot"></span><span>已排除 <b>' + reviewSets().excluded.length + "</b> 题</span><span class=\"dot\"></span><span>预计 <b>" + Math.max(2, Math.round(cfg.count * 1.4)) + '</b> 分钟</span><span class="dot"></span><span>' + (cfg.record ? "计入学习" : "不计入学习") + "</span></div>" +
        '<div class="setup-grid mt-16">' +
          '<div class="field"><label for="setupBank">题库</label><select class="select" id="setupBank">' + bankOpts + "</select></div>" +
          '<div class="field"><label for="setupChapter">章节</label><select class="select" id="setupChapter">' + chapterOptions + "</select></div>" +
          '<div class="field"><label for="setupCount">题量</label><input class="input" id="setupCount" type="number" min="1" max="' + maxCount + '" value="' + Math.min(cfg.count, maxCount) + '"><span class="hint" id="setupPoolHint">当前范围最多 ' + pool.length + " 题</span></div>" +
          '<div class="field"><label>顺序</label><div class="seg" role="group" aria-label="题目顺序"><button data-setup-order="original" aria-pressed="' + (cfg.order === "original") + '">原始顺序</button><button data-setup-order="random" aria-pressed="' + (cfg.order === "random") + '">随机</button></div></div>' +
        "</div>" +
        '<div class="setup-section mt-16"><div class="sec-label"><span>作答与记录</span><button class="link-btn" id="setupAdvBtn" aria-expanded="' + cfg.advanced + '">' + (cfg.advanced ? "收起高级设置" : "高级设置") + " " + icon("chevron-down") + "</button></div>" +
          '<div class="setup-grid"><div class="field"><label>作答方式</label><div class="seg" role="group" aria-label="作答方式"><button data-setup-mode="independent" aria-pressed="' + (cfg.mode === "independent") + '">独立答题</button><button data-setup-mode="recite" aria-pressed="' + (cfg.mode === "recite") + '">快速背题</button></div></div>' +
          '<div class="field"><label>记录策略</label><div class="seg" role="group" aria-label="记录策略"><button data-setup-record="true" aria-pressed="' + cfg.record + '">计入学习</button><button data-setup-record="false" aria-pressed="' + !cfg.record + '">临时测试</button></div><span class="hint">临时测试不修改错题、覆盖与卡片</span></div></div>' +
          '<div id="setupAdvanced"' + (cfg.advanced ? "" : " hidden") + ">" +
            '<div class="setup-grid mt-12"><div class="field"><label>判分反馈</label><div class="seg" role="group" aria-label="判分反馈"><button data-setup-feedback="instant" aria-pressed="' + (cfg.feedback === "instant") + '">即时判分</button><button data-setup-feedback="deferred" aria-pressed="' + (cfg.feedback === "deferred") + '">完成后回看</button></div></div>' +
            '<div class="field"><label>限时</label><div class="row" style="height:40px"><button class="switch" id="setupTimed" role="switch" aria-checked="' + cfg.timed + '" aria-label="限时练习"></button><span class="hint">限时练习在倒计时结束后收卷</span></div></div></div>' +
            '<div class="field mt-12" id="setupMinutesWrap"' + (cfg.timed ? "" : " hidden") + '><label for="setupMinutes">限时分钟数</label><input class="input" id="setupMinutes" type="number" min="1" max="120" value="' + cfg.minutes + '"></div>' +
          "</div></div>" +
        '<div id="setupErr" class="form-error mt-8" hidden></div>',
      footer: '<div class="grow" id="setupFooterHint">开始后会冻结本题目的渲染；范围加载失败不会悄悄变成全库。</div><button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="setupStart"' + (pool.length ? "" : " disabled") + ">" + icon("play") + " 开始 " + (cfg.mode === "recite" ? "背题" : "练习") + "</button>",
      onMount: function (node) {
        const refresh = function () {
          const current = setupPool(ui.setup);
          const hint = node.querySelector("#setupPoolHint");
          if (hint) hint.textContent = "当前范围最多 " + current.length + " 题";
          const start = node.querySelector("#setupStart");
          if (start) start.disabled = !current.length;
          const summary = node.querySelector(".scope-summary");
          if (summary) summary.innerHTML = '<span>当前范围 <b>' + current.length + '</b> 题</span><span class="dot"></span><span>已排除 <b>' + reviewSets().excluded.length + '</b> 题</span><span class="dot"></span><span>预计 <b>' + Math.max(2, Math.round((Number(node.querySelector("#setupCount").value) || 0) * 1.4)) + '</b> 分钟</span><span class="dot"></span><span>' + (ui.setup.record ? "计入学习" : "不计入学习") + "</span>";
        };
        node.querySelectorAll("[data-setup-preset]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const preset = btn.dataset.setupPreset;
            const cfg2 = presetSetup(preset, {});
            ui.setup = cfg2;
            renderSetupModal();
            setTimeout(function () { const el = modal.querySelector('[data-setup-preset="' + preset + '"]'); if (el) el.focus(); }, 10);
          });
        });
        node.querySelector("#setupBank").addEventListener("change", function (event) {
          const val = event.target.value;
          const keepBank = ui.setup.bankId;
          ui.setup.bankId = val;
          ui.setup.chapterId = "all";
          ui.setup.count = Math.min(ui.setup.count, Math.max(1, setupPool(ui.setup).length));
          renderSetupModal();
        });
        node.querySelector("#setupChapter").addEventListener("change", function (event) {
          ui.setup.chapterId = event.target.value;
          ui.setup.count = Math.min(ui.setup.count, Math.max(1, setupPool(ui.setup).length));
          renderSetupModal();
        });
        node.querySelector("#setupCount").addEventListener("input", function (event) {
          ui.setup.count = Number(event.target.value) || 1;
          refresh();
        });
        node.querySelectorAll("[data-setup-order]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            ui.setup.order = btn.dataset.setupOrder;
            node.querySelectorAll("[data-setup-order]").forEach(function (el) { el.setAttribute("aria-pressed", String(el.dataset.setupOrder === ui.setup.order)); });
          });
        });
        node.querySelectorAll("[data-setup-mode]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            ui.setup.mode = btn.dataset.setupMode;
            node.querySelectorAll("[data-setup-mode]").forEach(function (el) { el.setAttribute("aria-pressed", String(el.dataset.setupMode === ui.setup.mode)); });
            node.querySelector("#setupStart").innerHTML = icon("play") + " 开始 " + (ui.setup.mode === "recite" ? "背题" : "练习");
            if (ui.setup.mode === "recite") node.querySelector("#setupFooterHint").textContent = "背题只记录阅读进度，不计为独立答对。";
          });
        });
        node.querySelectorAll("[data-setup-record]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            ui.setup.record = btn.dataset.setupRecord === "true";
            node.querySelectorAll("[data-setup-record]").forEach(function (el) { el.setAttribute("aria-pressed", String((el.dataset.setupRecord === "true") === ui.setup.record)); });
            refresh();
          });
        });
        node.querySelectorAll("[data-setup-feedback]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            ui.setup.feedback = btn.dataset.setupFeedback;
            node.querySelectorAll("[data-setup-feedback]").forEach(function (el) { el.setAttribute("aria-pressed", String(el.dataset.setupFeedback === ui.setup.feedback)); });
          });
        });
        node.querySelector("#setupAdvBtn").addEventListener("click", function () {
          ui.setup.advanced = !ui.setup.advanced;
          node.querySelector("#setupAdvanced").hidden = !ui.setup.advanced;
          node.querySelector("#setupAdvBtn").setAttribute("aria-expanded", String(ui.setup.advanced));
          node.querySelector("#setupAdvBtn").innerHTML = (ui.setup.advanced ? "收起高级设置" : "高级设置") + " " + icon("chevron-down");
        });
        node.querySelector("#setupTimed").addEventListener("click", function () {
          ui.setup.timed = !ui.setup.timed;
          node.querySelector("#setupTimed").setAttribute("aria-checked", String(ui.setup.timed));
          node.querySelector("#setupMinutesWrap").hidden = !ui.setup.timed;
        });
        node.querySelector("#setupStart").addEventListener("click", function () {
          const err = node.querySelector("#setupErr");
          err.hidden = true;
          const count = Number(node.querySelector("#setupCount").value);
          const poolNow = setupPool(ui.setup);
          if (!poolNow.length) { err.hidden = false; err.innerHTML = icon("alert") + " 这个范围没有可练题目。"; return; }
          if (!count || count < 1) { err.hidden = false; err.innerHTML = icon("alert") + " 题量至少为 1。"; return; }
          if (count > poolNow.length) { err.hidden = false; err.innerHTML = icon("alert") + " 题量超过当前范围（最多 " + poolNow.length + " 题）。"; return; }
          ui.setup.count = count;
          if (ui.setup.timed) {
            const mins = Number(node.querySelector("#setupMinutes").value);
            if (!mins || mins < 1 || mins > 120) { err.hidden = false; err.innerHTML = icon("alert") + " 限时需在 1 到 120 分钟之间。"; return; }
            ui.setup.minutes = mins;
          }
          const ids = poolNow.map(function (q) { return q.id; });
          if (ui.setup.order === "random") shuffleInPlace(ids);
          const qids = ids.slice(0, count);
          const cfgFinal = JSON.parse(JSON.stringify(ui.setup));
          closeModal();
          requestPractice(qids, cfgFinal);
        });
      }
    });
  }
  function requestPractice(qids, cfg) {
    if (!qids.length) { showToast("没有可练题目。"); return; }
    const factory = function () {
      const session = {
        kind: "practice", title: cfg.title || PRESET_LABEL[cfg.preset] || "练习",
        preset: cfg.preset, qids: qids, index: 0,
        answers: {}, flags: {},
        mode: cfg.mode, feedback: cfg.feedback, record: cfg.record,
        timed: cfg.timed, limitSec: (cfg.minutes || 15) * 60, remaining: (cfg.minutes || 15) * 60,
        elapsed: 0, startedAt: Date.now(), finished: false
      };
      state.sessions.practice = session; save();
      openRunner("practice");
    };
    if (state.sessions.practice) {
      const old = state.sessions.practice;
      if (old.finished) { state.sessions.practice = null; factory(); return; }
      openConflict("practice", "已有未完成的练习", factory, function () { openRunner("practice"); });
    } else factory();
  }
  function shuffle(list) { const copy = list.slice(); shuffleInPlace(copy); return copy; }
  function shuffleInPlace(list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }

  function openRunner(kind) {
    const session = kind === "mock" ? state.sessions.mock : state.sessions.practice;
    if (!session) return;
    ui.lastFocus = document.activeElement;
    ui.runnerKind = kind;
    runner.hidden = false;
    appEl.inert = true;
    renderRunner();
    ensureTicker();
    setTimeout(function () {
      const exit = runner.querySelector(".exit") || runner.querySelector("button");
      if (exit) exit.focus();
    }, 30);
  }
  function closeRunnerHard() {
    runner.hidden = true;
    appEl.inert = false;
    ui.runnerKind = null;
    stopTicker();
    if (ui.lastFocus && document.contains(ui.lastFocus)) {
      try { ui.lastFocus.focus(); } catch (error) {}
    }
  }
  function currentSession() { return ui.runnerKind === "mock" ? state.sessions.mock : state.sessions.practice; }
  function ensureTicker() {
    stopTicker();
    const session = currentSession();
    if (!session || session.finished) return;
    ui.ticker = setInterval(function () {
      const s = currentSession();
      if (!s || s.finished) { stopTicker(); return; }
      s.elapsed += 1;
      if (s.timed && s.remaining > 0) s.remaining -= 1;
      if (s.timed && s.remaining <= 0) {
        handleTimeUp(s);
        return;
      }
      paintTimer();
      if (s.elapsed % 15 === 0) save();
    }, 1000);
  }
  function stopTicker() { if (ui.ticker) { clearInterval(ui.ticker); ui.ticker = null; } }
  function paintTimer() {
    const s = currentSession();
    const pill = document.getElementById("timerPill");
    if (!s || !pill) return;
    const text = document.getElementById("timerText");
    if (text) text.textContent = s.timed ? minutesLabel(s.remaining) : minutesLabel(s.elapsed);
    pill.classList.toggle("warn", s.timed && s.remaining <= 60);
  }
  function handleTimeUp(session) {
    if (session.kind === "mock") {
      finishMock(true);
    } else {
      session.finished = true; session.finishedBy = "计时结束";
      save(); stopTicker(); renderRunner();
      showToast("计时结束，本组练习已自动完成。");
    }
  }
  function answeredCount(session, mode) {
    if (!session) return 0;
    if (mode === "mock") return session.qids.filter(function (qid) { return session.answers[qid] && session.answers[qid].chosen && session.answers[qid].chosen.length; }).length;
    return session.qids.filter(function (qid) { return session.answers[qid] && session.answers[qid].submitted; }).length;
  }
  function renderRunner() {
    const s = currentSession();
    if (!s) { closeRunnerHard(); return; }
    if (s.finished) { renderPracticeSummary(s); return; }
    if (s.kind === "mock") { renderMockRunner(s); return; }
    if (s.mode === "recite") { renderReciteRunner(s); return; }
    renderPracticeRunner(s);
  }
  function runnerHeader(session, extra) {
    const answered = answeredCount(session, "practice");
    const timer = (session.timed || state.settings.timer) ? '<div class="timer-pill" id="timerPill"' + (session.timed && session.remaining <= 60 ? ' class="timer-pill warn"' : "") + '>' + icon("clock") + '<span id="timerText">' + (session.timed ? minutesLabel(session.remaining) : minutesLabel(session.elapsed)) + "</span></div>" : "";
    const segs = session.qids.map(function (qid, i) {
      let cls = "is-idle";
      const ans = session.answers[qid];
      if (i === session.index) cls = "is-now";
      else if (ans && ans.submitted) cls = (ans.revealed || session.feedback === "instant") ? (ans.correct ? "is-correct" : "is-wrong") : "is-done";
      else if (ans && ans.chosen && ans.chosen.length) cls = "is-done";
      return '<i class="' + cls + '"></i>';
    }).join("");
    return '<div class="runner-head"><button class="exit" data-act="runner-exit">' + icon("arrow-left") + "<span>退出</span></button>" +
      '<div class="runner-progress"><span class="count">' + extra + " · <b>" + (session.index + 1) + "</b> / " + session.qids.length + '</span><div class="seg-progress">' + segs + "</div></div>" +
      '<div class="r-tools">' + timer + '<button class="btn btn-secondary btn-sm" data-act="open-card">' + icon("grid") + ' <span class="label">答题卡</span> <span class="mono" style="font-size:10.5px;color:var(--muted)">' + answered + "/" + session.qids.length + "</span></button></div></div>";
  }
  function optionMarkup(q, session) {
    const ans = session.answers[q.id] || {};
    const chosen = ans.chosen || [];
    const submitted = Boolean(ans.submitted) && session.feedback === "instant";
    return '<div class="q-options" role="group" aria-label="选项">' + q.options.map(function (o) {
      const isChosen = chosen.includes(o.key);
      let cls = "option";
      let mark = "";
      if (submitted) {
        if (q.answer.includes(o.key)) { cls += " is-correct"; mark = '<span class="mark mark-ok">' + icon("check") + "</span>"; }
        else if (isChosen) { cls += " is-wrong"; mark = '<span class="mark mark-bad">' + icon("x") + "</span>"; }
        else cls += " is-muted";
      } else if (isChosen) cls += " is-chosen";
      return '<button class="' + cls + '" data-act="reader-option" data-key="' + o.key + '" aria-checked="' + isChosen + '"' + (submitted || session.mode === "recite" ? " disabled" : "") + ">" +
        '<span class="key">' + o.key + "</span><span>" + esc(o.text) + "</span>" + mark + "</button>";
    }).join("") + "</div>";
  }
  function renderPracticeRunner(session) {
    const qid = session.qids[session.index];
    const q = qById(qid);
    if (!q) { closeRunnerHard(); return; }
    const chapter = chapterOf(q);
    const bank = bankOf(q);
    const ans = session.answers[qid] || {};
    const submitted = Boolean(ans.submitted);
    const instant = session.feedback === "instant";
    const revealed = submitted && instant;
    const chosen = ans.chosen || [];
    const correct = submitted ? isCorrect(q, chosen) : false;
    const isLast = session.index === session.qids.length - 1;
    const canSubmit = chosen.length > 0;
    const feedback = revealed
      ? '<div class="feedback"><div class="feedback-head">' + icon(correct ? "check" : "x") + '<span class="verdict ' + (correct ? "ok" : "bad") + '">' + (correct ? "回答正确" : "回答错误") + '</span><span class="ans-note">正确答案 ' + q.answer.join("") + "</span></div>" +
        '<div class="feedback-body"><div class="explain-label">主解析 <b>' + esc(q.source) + '</b><span style="margin-left:auto">' + esc(q.difficulty) + "</span></div><div class=\"explain-text\">" + esc(q.explanation) + '</div><div class="source"><span>' + esc(bank.name) + " · " + esc(chapter.name) + "</span><span>v" + q.version + " · 学习记录已更新</span></div></div>" +
        '<div class="feedback-tools"><button class="tool-chip" data-act="reader-weak" data-qid="' + q.id + '" aria-pressed="' + Boolean(rec(q.id).weak) + '">' + icon("flag") + " " + (rec(q.id).weak ? "已标记薄弱" : "标记薄弱") + '</button><button class="tool-chip" data-act="reader-exclude" data-qid="' + q.id + '">' + icon("x") + ' 排除本题</button><button class="tool-chip" data-act="reader-note" data-qid="' + q.id + '">' + icon("note") + " 记笔记</button><button class=\"tool-chip\" data-act=\"ai-info\">" + icon("spark") + " AI 讲解</button></div></div>"
      : submitted
        ? '<div class="feedback"><div class="feedback-head">' + icon("check") + '<span class="verdict ok">已提交</span><span class="ans-note">完成后统一回顾答案与正确率</span></div><div style="padding:0 15px 14px" class="small muted">' + icon("keyboard", "icon-sm") + ' 可以先继续下一题，完成本组后再集中复盘。</div></div>'
        : "";
    runner.innerHTML = runnerHeader(session, "练习") +
      '<div class="runner-body"><div class="runner-inner">' +
        '<div class="q-meta"><span class="badge">' + TYPE_LABEL[q.type] + '</span><span class="qno">第 ' + (session.index + 1) + ' 题</span><span class="tag">' + esc(chapter.name) + '</span><span class="tag">' + esc(q.difficulty) + '</span><span class="tag">' + esc(bank.short) + "</span></div>" +
        '<h1 class="q-stem">' + esc(q.stem) + "</h1>" +
        '<div class="q-sub"><span>' + (q.type === "multiple" ? "多选题：选择全部正确项后提交" : "单选 / 判断：确认答案后提交") + '</span><span>' + esc(q.source) + " · v" + q.version + "</span></div>" +
        optionMarkup(q, session) +
        feedback +
        (q.type === "multiple" && submitted && revealed ? '<p class="small muted mt-12">已按精确集合判分；漏选、多选不得分。</p>' : "") +
      "</div></div>" +
      '<div class="runner-foot"><div class="runner-foot-inner"><div class="hint"><span class="kbd">A–D</span> 选择 · <span class="kbd">Enter</span> 提交/下一题 · <span class="kbd">F</span> 标记 · ' + (session.mode === "recite" ? "背题模式" : "随时退出可保存") + '</div><div class="spacer"></div><div class="f-actions">' +
        '<button class="tool-chip" data-act="reader-flag" data-qid="' + q.id + '" aria-pressed="' + Boolean(session.flags[qid]) + '">' + icon("flag") + " " + (session.flags[qid] ? "已标记" : "标记") + "</button>" +
        '<button class="btn btn-ghost" data-act="reader-prev"' + (session.index === 0 ? " disabled" : "") + ">上一题</button>" +
        (!submitted ? '<button class="btn btn-primary" data-act="reader-submit"' + (canSubmit ? "" : " disabled") + ">提交答案</button>"
          : '<button class="btn btn-primary" data-act="reader-next">' + (isLast ? "完成练习" : "下一题") + " " + icon("arrow-right") + "</button>") +
      "</div></div></div>";
  }
  function renderReciteRunner(session) {
    const qid = session.qids[session.index];
    const q = qById(qid);
    if (!q) { closeRunnerHard(); return; }
    const chapter = chapterOf(q);
    const isLast = session.index === session.qids.length - 1;
    runner.innerHTML = runnerHeader(session, "快速背题") +
      '<div class="runner-body"><div class="runner-inner">' +
        '<div class="q-meta"><span class="badge">背题</span><span class="qno">第 ' + (session.index + 1) + ' 题</span><span class="tag">' + esc(chapter.name) + '</span><span class="tag">' + esc(q.difficulty) + "</span></div>" +
        '<h1 class="q-stem">' + esc(q.stem) + "</h1>" +
        '<div class="q-options">' + q.options.map(function (o) {
          return '<div class="option' + (q.answer.includes(o.key) ? " is-correct" : " is-muted") + '" style="cursor:default"' + (q.answer.includes(o.key) ? ' aria-label="正确答案"' : "") + "><span class=\"key\">" + o.key + "</span><span>" + esc(o.text) + "</span>" + (q.answer.includes(o.key) ? '<span class="mark mark-ok">' + icon("check") + "</span>" : "") + "</div>";
        }).join("") + "</div>" +
        '<div class="recite-box"><div class="t">正确答案</div><div class="ans mono">' + q.answer.join("") + '</div><div class="ex">' + esc(q.explanation) + "</div></div>" +
        '<div class="row wrap mt-16"><button class="tool-chip" data-act="reader-note" data-qid="' + q.id + '">' + icon("note") + " 记笔记</button><button class=\"tool-chip\" data-act=\"ai-info\">" + icon("spark") + " AI 讲解</button><span class=\"small muted\" style=\"margin-left:auto\">背题只记录阅读进度，不计独立答对。</span></div>" +
      "</div></div>" +
      '<div class="runner-foot"><div class="runner-foot-inner"><div class="hint"><span class="kbd">← →</span> 切题 · 阅读进度自动保存</div><div class="spacer"></div><div class="f-actions">' +
        '<button class="tool-chip" data-act="reader-flag" data-qid="' + q.id + '" aria-pressed="' + Boolean(session.flags[qid]) + '">' + icon("flag") + " " + (session.flags[qid] ? "已标记" : "标记") + "</button>" +
        '<button class="btn btn-ghost" data-act="reader-prev"' + (session.index === 0 ? " disabled" : "") + ">上一题</button>" +
        '<button class="btn btn-primary" data-act="reader-next">' + (isLast ? "完成背题" : "下一题") + " " + icon("arrow-right") + "</button>" +
      "</div></div></div>";
  }
  function renderMockRunner(session) {
    const qid = session.qids[session.index];
    const q = qById(qid);
    if (!q) { closeRunnerHard(); return; }
    const chapter = chapterOf(q);
    const ans = session.answers[qid] || { chosen: [] };
    const chosen = ans.chosen || [];
    const isLast = session.index === session.qids.length - 1;
    const segs = session.qids.map(function (id, i) {
      let cls = "is-idle";
      if (i === session.index) cls = "is-now";
      else if (session.answers[id] && session.answers[id].chosen && session.answers[id].chosen.length) cls = "is-done";
      return '<i class="' + cls + '"></i>';
    }).join("");
    runner.innerHTML = '<div class="runner-head"><button class="exit" data-act="runner-exit">' + icon("arrow-left") + "<span>退出</span></button>" +
      '<div class="runner-progress"><span class="count">模拟考试 · <b>' + (session.index + 1) + "</b> / " + session.qids.length + '</span><div class="seg-progress">' + segs + "</div></div>" +
      '<div class="r-tools"><div class="timer-pill" id="timerPill"' + (session.remaining <= 60 ? ' class="timer-pill warn"' : "") + ">" + icon("clock") + '<span id="timerText">' + minutesLabel(session.remaining) + '</span></div><button class="btn btn-secondary btn-sm" data-act="open-card">' + icon("grid") + ' <span class="label">答题卡</span> <span class="mono" style="font-size:10.5px;color:var(--muted)">' + answeredCount(session, "mock") + "/" + session.qids.length + '</span></button><button class="btn btn-ghost btn-sm" data-act="mock-submit">交卷</button></div></div>' +
      '<div class="runner-body"><div class="runner-inner">' +
        '<div class="q-meta"><span class="badge">' + TYPE_LABEL[q.type] + '</span><span class="qno">第 ' + (session.index + 1) + ' 题</span><span class="tag">' + esc(chapter.name) + '</span><span class="tag">满分 5 分</span></div>' +
        '<h1 class="q-stem">' + esc(q.stem) + "</h1>" +
        '<div class="q-sub"><span>考试中不显示正确性与解析 · 答案自动保存在本机</span><span>' + (q.type === "multiple" ? "多选：完整选择后提交" : "单选 / 判断") + "</span></div>" +
        '<div class="q-options" role="group" aria-label="选项">' + q.options.map(function (o) {
          const isChosen = chosen.includes(o.key);
          return '<button class="option' + (isChosen ? " is-chosen" : "") + '" data-act="reader-option" data-key="' + o.key + '" aria-checked="' + isChosen + '"><span class="key">' + o.key + '</span><span>' + esc(o.text) + "</span></button>";
        }).join("") + "</div>" +
        '<div class="note small muted mt-24" style="display:flex;gap:8px;align-items:flex-start">' + icon("shield", "icon-sm") + "<span>开考后题目、选项与标准答案已冻结。题库编辑不会影响本次考试。交卷前可修改答案；未答数量会在交卷确认中显示。</span></div>" +
      "</div></div>" +
      '<div class="runner-foot"><div class="runner-foot-inner"><div class="hint"><span class="kbd">A–D</span> 选择 · <span class="kbd">← →</span> 切题 · 本题答案自动保存</div><div class="spacer"></div><div class="f-actions">' +
        '<button class="tool-chip" data-act="reader-flag" data-qid="' + q.id + '" aria-pressed="' + Boolean(session.flags[qid]) + '">' + icon("flag") + " " + (session.flags[qid] ? "已标记" : "标记") + "</button>" +
        '<button class="btn btn-ghost" data-act="reader-prev"' + (session.index === 0 ? " disabled" : "") + ">上一题</button>" +
        '<button class="btn btn-' + (isLast ? "primary" : "secondary") + '" data-act="' + (isLast ? "mock-submit" : "reader-next") + '">' + (isLast ? "交卷" : "下一题 " + icon("arrow-right")) + "</button>" +
      "</div></div></div>";
  }
  function renderPracticeSummary(session) {
    const answered = session.qids.filter(function (qid) { return session.answers[qid] && session.answers[qid].submitted; });
    let correct = 0;
    const wrongQids = [];
    session.qids.forEach(function (qid) {
      const q = qById(qid);
      const ans = session.answers[qid];
      if (!q) return;
      if (ans && ans.submitted && isCorrect(q, ans.chosen)) correct += 1;
      else if (ans && ans.submitted) wrongQids.push(qid);
      else if (ans && ans.chosen && ans.chosen.length) wrongQids.push(qid);
    });
    const isRecite = session.mode === "recite";
    const accuracy = pct(correct, answered.length);
    runner.innerHTML = '<div class="runner-head"><button class="exit" data-act="summary-home">' + icon("arrow-left") + "<span>返回首页</span></button><div class=\"runner-progress\"><span class=\"count\">练习完成</span></div><div class=\"r-tools\"><span class=\"badge badge-ok\">" + (isRecite ? "阅读完成" : "已计入学习记录") + "</span></div></div>" +
      '<div class="runner-body"><div class="runner-wrap" style="max-width:700px;margin:0 auto;display:grid;gap:20px">' +
        '<div class="summary-hero"><span class="eyebrow">' + (isRecite ? "RECITE COMPLETE" : "SESSION COMPLETE") + '</span><h2>' + (isRecite ? "本组背题已完成。" : accuracy >= 80 ? "本组稳定，继续保持。" : "本组先看清失分点。") + "</h2><p>" + esc(session.title) + " · " + session.qids.length + " 题 · 用时 " + minutesLabel(session.elapsed) + " · " + (session.finishedBy || "手动完成") + "</p></div>" +
        '<div class="segmented-summary">' +
          '<div class="summary-cell"><b>' + (isRecite ? session.qids.length : answered.length) + '</b><span>' + (isRecite ? "已阅读" : "已作答") + "</span></div>" +
          '<div class="summary-cell"><b>' + (isRecite ? "—" : correct) + '</b><span>答对</span></div>' +
          '<div class="summary-cell"><b>' + (isRecite ? "—" : accuracy + "%") + '</b><span>正确率</span></div>' +
          '<div class="summary-cell"><b>' + wrongQids.length + '</b><span>失分题</span></div>' +
        "</div>" +
        (!isRecite && wrongQids.length ? '<div><div class="section-head"><span class="section-title" style="font-size:16px">需要复盘的题</span><span class="section-note">错误与未答均不计为掌握</span></div><div class="wrong-mini">' + wrongQids.slice(0, 6).map(function (qid) {
          const q = qById(qid);
          return '<div class="wm-row"><span class="n">!</span><span class="s">' + esc(q.stem) + '</span><button class="link-btn" data-act="summary-review" data-qid="' + qid + '">查看 ' + icon("arrow-right") + "</button></div>";
        }).join("") + "</div></div>" : "") +
        '<div class="row wrap" style="gap:10px"><button class="btn btn-primary" data-act="summary-home">返回刷题首页</button>' +
          (wrongQids.length ? '<button class="btn btn-secondary" data-act="summary-retry">再练这 ' + wrongQids.length + " 题</button>" : "") +
          '<button class="btn btn-ghost" data-act="summary-review-all">查看复习集合</button>' +
        "</div>" +
      "</div></div>";
  }
  function isCorrect(q, chosen) {
    if (!q || !chosen) return false;
    const a = chosen.slice().sort().join("");
    const b = q.answer.slice().sort().join("");
    return a === b && a.length > 0;
  }
  function recordAnswer(qid, correct) {
    const r = rec(qid);
    r.attempts = (r.attempts || 0) + 1;
    r.answered = true;
    r.correct = correct;
    r.lastAt = TODAY;
    if (correct) {
      r.correctCount = (r.correctCount || 0) + 1;
      if (r.due) r.due = shift(3);
    } else {
      r.wrong = true;
      r.due = shift(1);
    }
    state.activity.todayCount += 1;
    if (correct) state.activity.todayCorrect += 1;
    state.activity.minutes += 1;
    save();
  }
  function submitPractice() {
    const session = activePractice();
    if (!session) return;
    const qid = session.qids[session.index];
    const q = qById(qid);
    const ans = session.answers[qid] || { chosen: [] };
    if (!ans.chosen.length) { showToast("请先选择答案。"); return; }
    if (ans.submitted) return;
    ans.submitted = true;
    ans.correct = isCorrect(q, ans.chosen);
    ans.revealed = session.feedback === "instant";
    session.answers[qid] = ans;
    if (session.record && session.mode !== "recite") recordAnswer(qid, ans.correct);
    save();
    const scroll = runner.querySelector(".runner-body") ? runner.querySelector(".runner-body").scrollTop : 0;
    renderRunner();
    const body = runner.querySelector(".runner-body");
    if (body) body.scrollTop = scroll;
    if (session.feedback === "deferred") showToast("已提交，完成后统一回顾。");
    if (ans.correct && state.settings.instantJudge) {}
  }
  function nextPractice() {
    const session = activePractice();
    if (!session) return;
    if (session.index < session.qids.length - 1) {
      session.index += 1;
      save(); renderRunner();
      const body = runner.querySelector(".runner-body");
      if (body) body.scrollTop = 0;
    } else {
      session.finished = true;
      session.finishedBy = "手动完成";
      save(); stopTicker(); renderRunner();
    }
  }
  function chooseOption(key) {
    const session = currentSession();
    if (!session || session.finished) return;
    const qid = session.qids[session.index];
    const q = qById(qid);
    const isMock = session.kind === "mock";
    let ans = session.answers[qid];
    if (!ans) { ans = { chosen: [] }; session.answers[qid] = ans; }
    if (!isMock && ans.submitted) return;
    if (!isMock && session.mode === "recite") return;
    if (q.type === "multiple") {
      const index = ans.chosen.indexOf(key);
      if (index >= 0) ans.chosen.splice(index, 1);
      else ans.chosen.push(key);
      save(); renderRunner();
    } else {
      ans.chosen = [key];
      save();
      if (!isMock && state.settings.instantJudge && session.feedback === "instant") {
        submitPractice();
      } else {
        renderRunner();
      }
    }
  }
  function toggleFlag(qid) {
    const session = currentSession();
    if (!session) return;
    session.flags[qid] = !session.flags[qid];
    save(); renderRunner();
  }
  function exitRunner() {
    const session = currentSession();
    if (!session) { closeRunnerHard(); return; }
    const isMock = session.kind === "mock";
    showModalContent({
      title: isMock ? "退出模拟考试？" : "退出本次练习？",
      sub: isMock ? "原型限制：离开页面后倒计时暂停；正式产品应由服务端持续计时并在到期时收卷。" : "已提交的题目会保留学习记录；未提交的选择不会计入。",
      body: '<div class="continue-row"><span class="icon-wrap">' + icon("clock") + '</span><div class="copy"><div class="t">' + esc(session.title) + '</div><div class="s">第 ' + (session.index + 1) + " / " + session.qids.length + " 题 · 已作答 " + answeredCount(session, isMock ? "mock" : "practice") + " 题 · 已用时 " + minutesLabel(session.elapsed) + "</div></div></div>" +
        '<p class="small muted mt-12">' + (isMock ? "离开后不会丢失已选答案；重新进入可继续。" : "“保存并退出”会保留会话与进度；“放弃本次”只清除未完成会话，不删除已提交记录。") + "</p>",
      footer: '<button class="btn btn-ghost" data-close>继续答题</button><button class="btn btn-danger" id="exitDiscard">放弃本次</button><button class="btn btn-primary" id="exitSave">保存并退出</button>',
      onMount: function (node) {
        node.querySelector("#exitSave").addEventListener("click", function () {
          closeModal(); stopTicker(); closeRunnerHard(); save();
          showToast(isMock ? "模考已保存，可从模考页继续。" : "练习已保存，可从首页继续。");
          renderView(); renderChrome();
        });
        node.querySelector("#exitDiscard").addEventListener("click", function () {
          if (isMock) state.sessions.mock = null; else state.sessions.practice = null;
          save(); closeModal(); closeRunnerHard(); renderView(); renderChrome();
          showToast("未完成会话已放弃，已提交的学习记录保留。");
        });
      }
    });
  }
  function finishMock(auto) {
    const session = state.sessions.mock;
    if (!session || session.finished) return;
    const items = session.qids.map(function (qid) {
      const q = qById(qid);
      const chosen = session.answers[qid] && session.answers[qid].chosen ? session.answers[qid].chosen.slice() : null;
      const correct = chosen ? isCorrect(q, chosen) : false;
      return {
        qid: qid, stem: q ? q.stem : "", type: q ? q.type : "single", chapter: q && chapterOf(q) ? chapterOf(q).name : "",
        answer: q ? q.answer.slice() : [], chosen: chosen, correct: correct
      };
    });
    const answered = items.filter(function (i) { return i.chosen; }).length;
    const correctCount = items.filter(function (i) { return i.correct; }).length;
    const unanswered = items.filter(function (i) { return !i.chosen; }).length;
    const sections = {};
    items.forEach(function (item) {
      if (!sections[item.chapter]) sections[item.chapter] = { name: item.chapter, count: 0, correct: 0 };
      sections[item.chapter].count += 1;
      if (item.correct) sections[item.chapter].correct += 1;
    });
    const attempt = {
      id: "mock-" + Date.now(), title: session.title, date: TODAY,
      score: Math.round((correctCount / items.length) * 100), total: 100, pass: session.pass,
      answeredCount: answered, correctCount: correctCount, unanswered: unanswered,
      accuracy: pct(correctCount, answered), durationSec: session.elapsed,
      finishMode: auto ? "计时结束 · 自动收卷" : "手动交卷",
      recorded: session.record,
      sections: Object.keys(sections).map(function (k) { return sections[k]; }),
      items: items, chosen: session.answers
    };
    state.mockHistory.unshift(attempt);
    if (session.record) {
      items.forEach(function (item) {
        if (item.chosen) recordAnswer(item.qid, item.correct);
      });
    }
    state.sessions.mock = null;
    ui.reportId = attempt.id;
    save(); closeRunnerHard(); navigate("report");
    showToast(auto ? "计时结束，已自动收卷并生成报告。" : "交卷成功，成绩报告已生成。");
  }
  function openMockSubmit() {
    const session = state.sessions.mock;
    if (!session) return;
    const unanswered = session.qids.length - answeredCount(session, "mock");
    showModalContent({
      title: "确认交卷",
      sub: "交卷后答案冻结，成绩与报告立即生成，不能继续修改。",
      body: '<div class="scope-summary"><span>总题量 <b>' + session.qids.length + '</b> 题</span><span class="dot"></span><span>未答 <b>' + unanswered + '</b> 题</span><span class="dot"></span><span>已用时 <b>' + minutesLabel(session.elapsed) + "</b></span></div>" +
        (unanswered ? '<p class="form-error mt-12">' + icon("alert") + " 还有 " + unanswered + " 题未作答，交卷后将按未答计 0 分。</p>" : '<p class="small muted mt-12">全部题目均已作答。</p>') +
        '<p class="small muted mt-8">本次模考' + (session.record ? "会计入学习记录。" : "不计入学习记录，交卷后只保留考试与报告。") + "</p>",
      footer: '<button class="btn btn-secondary" data-close>继续答题</button><button class="btn btn-primary" id="mockConfirm">确认交卷</button>',
      onMount: function (node) {
        node.querySelector("#mockConfirm").addEventListener("click", function () {
          closeModal(); finishMock(false);
        });
      }
    });
  }

  function openDrawer(type) {
    const session = currentSession();
    if (!session) return;
    ui.drawerOpen = type;
    const isMock = session.kind === "mock";
    if (type === "card") {
      const answered = answeredCount(session, isMock ? "mock" : "practice");
      drawer.innerHTML = '<div class="drawer-head"><span class="t">' + icon("grid") + ' 答题卡 · ' + answered + "/" + session.qids.length + '</span><button class="icon-btn" data-act="close-drawer" aria-label="关闭答题卡">' + icon("x") + "</button></div>" +
        '<div class="drawer-body"><div class="card-grid">' + session.qids.map(function (qid, i) {
          const ans = session.answers[qid];
          let cls = "";
          if (i === session.index) cls += " is-now";
          if (ans && ((isMock && ans.chosen && ans.chosen.length) || (!isMock && ans.submitted))) cls += " is-ans";
          if (session.flags[qid]) cls += " is-flag";
          if (!isMock && session.feedback === "instant" && ans && ans.submitted) cls += ans.correct ? " is-ok" : " is-bad";
          return '<button class="card-jump ' + cls + '" data-act="card-jump" data-index="' + i + '">' + (i + 1) + "</button>";
        }).join("") + '</div><div class="card-legend">' +
          '<span class="key"><i style="background:var(--accent-soft);border:1px solid var(--accent)"></i>当前</span>' +
          '<span class="key"><i style="background:var(--surface2);border:1px solid var(--border)"></i>已答</span>' +
          '<span class="key"><i style="background:var(--ok-soft);border:1px solid var(--ok)"></i>正确</span>' +
          '<span class="key"><i style="background:var(--bad-soft);border:1px solid var(--bad)"></i>错误</span>' +
          '<span class="key"><i style="background:var(--flag);border-radius:50%"></i>标记</span></div>' +
          '<p class="small muted mt-16">' + (isMock ? "考试中只显示已答与标记，不泄露正确性。" : "即时判分时显示正确与错误；延迟反馈只显示已答。") + "</p></div>" +
        '<div class="drawer-foot">' + icon("keyboard", "icon-sm") + '<span class="small muted" style="flex:1">← → 可切题</span><button class="btn btn-primary" data-act="close-drawer">关闭</button></div>';
    } else {
      const q = qById(session.qids[session.index]);
      drawer.innerHTML = '<div class="drawer-head"><span class="t">' + icon("note") + ' 题目笔记</span><button class="icon-btn" data-act="close-drawer" aria-label="关闭笔记">' + icon("x") + "</button></div>" +
        '<div class="drawer-body"><p class="small muted" style="line-height:1.6">' + esc(q.stem) + '</p><label class="field-label mt-16" for="noteInput" style="display:block">我的笔记</label><textarea class="note-area mt-8" id="noteInput" placeholder="记录易错点、对比或记忆线索…">' + esc(state.notes[q.id] || "") + '</textarea><p class="tiny muted mt-8">笔记与题目关联保存；AI 讲解不会覆盖你的笔记。</p></div>' +
        '<div class="drawer-foot"><button class="btn btn-secondary" data-act="close-drawer">取消</button><button class="btn btn-primary" id="noteSave">保存笔记</button></div>';
      const btn = drawer.querySelector("#noteSave");
      if (btn) btn.addEventListener("click", function () {
        const val = drawer.querySelector("#noteInput").value.trim();
        if (val) state.notes[q.id] = val; else delete state.notes[q.id];
        save(); closeDrawer(); showToast("笔记已保存。");
      });
    }
    scrim.hidden = false;
    drawer.hidden = false;
    runner.inert = true;
    setTimeout(function () {
      const focus = drawer.querySelector("button");
      if (focus) focus.focus();
    }, 30);
  }
  function closeDrawer() {
    if (drawer.hidden) return;
    drawer.hidden = true;
    scrim.hidden = true;
    ui.drawerOpen = null;
    if (!runner.hidden) {
      runner.inert = false;
      const exit = runner.querySelector(".exit");
      if (exit) exit.focus();
    }
  }
  function jumpTo(index) {
    const s = currentSession();
    if (!s) return;
    const i = Number(index);
    if (i < 0 || i >= s.qids.length) return;
    s.index = i; save(); closeDrawer(); renderRunner();
  }
  function toggleWeak(qid) {
    const r = rec(qid);
    r.weak = !r.weak;
    if (!r.weak) delete r.weak;
    save(); renderRunner(); showToast(r.weak ? "已标记为薄弱，可在复习“薄弱”集合中主动练习。" : "已取消薄弱标记。");
  }

  function handleAction(act, el, event) {
    if (act === "collapse") { appEl.classList.toggle("is-collapsed"); return; }
    if (act === "open-settings") { openSettings(); return; }
    if (act === "open-search") { openSearch(); return; }
    if (act === "open-setup") { openSetup(el.dataset.preset || "custom"); return; }
    if (act === "open-custom") { openSetup("custom"); return; }
    if (act === "weak-chapter") { openSetup("weak", { bankId: el.dataset.bank, chapterId: el.dataset.chapter }); return; }
    if (act === "resume-practice") { const s = activePractice(); if (s) openRunner("practice"); return; }
    if (act === "resume-mock") { if (state.sessions.mock) openRunner("mock"); return; }
    if (act === "go-review") { ui.reviewTab = el.dataset.tab || "due"; ui.reviewOpen.clear(); ui.reviewSel.clear(); navigate("review"); return; }
    if (act === "review-tab") {
      ui.reviewTab = el.dataset.tab;
      ui.reviewOpen.clear(); ui.reviewSel.clear(); ui.reviewQuery = "";
      renderReview(); return;
    }
    if (act === "review-toggle") {
      const qid = el.dataset.qid;
      if (ui.reviewOpen.has(qid)) ui.reviewOpen.delete(qid); else ui.reviewOpen.add(qid);
      const item = el.closest(".review-item");
      if (item) item.classList.toggle("is-open", ui.reviewOpen.has(qid));
      el.setAttribute("aria-expanded", String(ui.reviewOpen.has(qid)));
      return;
    }
    if (act === "review-check") {
      const qid = el.dataset.qid;
      if (ui.reviewSel.has(qid)) ui.reviewSel.delete(qid); else ui.reviewSel.add(qid);
      el.setAttribute("aria-pressed", String(ui.reviewSel.has(qid)));
      el.innerHTML = ui.reviewSel.has(qid) ? icon("check") : "";
      const bar = document.getElementById("batchBar");
      if (bar) {
        bar.hidden = !ui.reviewSel.size;
        const b = bar.querySelector("b"); if (b) b.textContent = String(ui.reviewSel.size);
      }
      return;
    }
    if (act === "review-single") {
      const q = qById(el.dataset.qid);
      if (q) requestPractice([q.id], { preset: "single", title: "单题练习", mode: "independent", feedback: "instant", record: true, timed: false, minutes: 5 });
      return;
    }
    if (act === "review-clear-wrong") {
      const r = rec(el.dataset.qid); delete r.wrong; save(); ui.reviewOpen.delete(el.dataset.qid); ui.reviewSel.delete(el.dataset.qid);
      paintReviewList(); renderChrome(); showToast("已清除错题标记，作答历史与卡片保留。");
      return;
    }
    if (act === "review-cancel-weak") {
      const r = rec(el.dataset.qid); delete r.weak; save(); ui.reviewOpen.delete(el.dataset.qid); paintReviewList(); renderChrome();
      showToast("已取消薄弱标记。"); return;
    }
    if (act === "review-restore") {
      const r = rec(el.dataset.qid); delete r.excluded; delete r.excludedAt; save(); paintReviewList(); renderChrome();
      showToast("题目已恢复，重新进入正常候选。"); return;
    }
    if (act === "review-select-all") {
      filterReview(reviewSets()[ui.reviewTab] || []).forEach(function (q) { ui.reviewSel.add(q.id); });
      paintReviewList(); return;
    }
    if (act === "review-clear-sel") { ui.reviewSel.clear(); paintReviewList(); return; }
    if (act === "review-start-selected") {
      if (!ui.reviewSel.size) { showToast("请先选择题目。"); return; }
      const ids = Array.from(ui.reviewSel);
      ui.reviewSel.clear();
      requestPractice(ids, { preset: "selected", title: "已选题目练习", mode: "independent", feedback: "instant", record: true, timed: false, minutes: Math.max(3, ids.length) });
      return;
    }
    if (act === "review-start-tab") {
      const p = ui.reviewTab === "excluded" ? "excluded" : ui.reviewTab;
      if (!reviewSets()[ui.reviewTab].length) { showToast("这个集合目前没有题目。"); return; }
      openSetup(p);
      return;
    }
    if (act === "bank-tab") { ui.bankTab = el.dataset.tab; renderBank(); renderChrome(); return; }
    if (act === "bank-chapter") { ui.bankChapter = el.dataset.chapter; renderBank(); return; }
    if (act === "bank-open") { ui.bankSelected = el.dataset.qid; if (window.innerWidth <= 1180) openReadonlyQuestion(qById(ui.bankSelected), "题库预览"); else renderBank(); return; }
    if (act === "q-edit") { openQuestionEditor(qById(el.dataset.qid)); return; }
    if (act === "q-practice") { const q = qById(el.dataset.qid); closeModal(); requestPractice([q.id], { preset: "single", title: "单题练习", mode: "independent", feedback: "instant", record: true, timed: false, minutes: 5 }); return; }
    if (act === "new-question") { openQuestionEditor(null, ui.bankChapter === "all" ? undefined : ui.bankChapter); return; }
    if (act === "import-open") { openImport(); return; }
    if (act === "import-back") { openImport(); return; }
    if (act === "drafts-open") { openDrafts(); return; }
    if (act === "quality-open") { openQuality(); return; }
    if (act === "ai-batch" || act === "ai-info") { openAiInfo(act === "ai-batch"); return; }
    if (act === "history-open") { openHistory(); return; }
    if (act === "member-add") { openMemberAdd(); return; }
    if (act === "member-remove") {
      const member = state.members.find(function (m) { return m.id === el.dataset.id; });
      if (!member) return;
      showModalContent({
        title: "移除题库成员",
        sub: "成员移除不等同归档；其私有学习历史会被保留，但不再访问共享内容。",
        body: '<p class="small">确认移除 <b>' + esc(member.name) + "</b>？该操作遵循权限规则，仅当前题库生效。</p>",
        footer: '<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-danger" id="memberDel">确认移除</button>',
        onMount: function (node) {
          node.querySelector("#memberDel").addEventListener("click", function () {
            state.members = state.members.filter(function (m) { return m.id !== member.id; });
            save(); closeModal(); renderBank(); showToast("成员已移除，私有学习历史保留。");
          });
        }
      });
      return;
    }
    if (act === "bank-save-settings") {
      const bank = bankById(ui.bankId);
      const nameEl = document.getElementById("bankName");
      const descEl = document.getElementById("bankDesc");
      if (!nameEl.value.trim()) { showToast("题库名称不能为空。"); return; }
      bank.name = nameEl.value.trim(); bank.description = descEl.value.trim();
      save(); renderBank(); renderChrome(); showToast("题库设置已保存。"); return;
    }
    if (act === "mock-config") { openMockConfig(el.dataset.preset || "fixed"); return; }
    if (act === "mock-history") { ui.reportId = el.dataset.id; navigate("report"); return; }
    if (act === "report-back") { navigate("mock"); return; }
    if (act === "report-q") { openReportQuestion(Number(el.dataset.idx)); return; }
    if (act === "report-retrain") {
      const attempt = state.mockHistory.find(function (a) { return a.id === ui.reportId; }) || state.mockHistory[0];
      if (!attempt) return;
      const ids = attempt.items.filter(function (i) { return !i.correct; }).map(function (i) { return i.qid; }).filter(function (id) { return qById(id); });
      if (!ids.length) { showToast("本次全部答对，没有可再练的失分题。"); return; }
      requestPractice(ids, { preset: "report", title: "报告失分训练", mode: "independent", feedback: "instant", record: true, timed: false, minutes: Math.max(3, ids.length) });
      return;
    }
    if (act === "report-retake") { openMockConfig("fixed"); return; }
    if (act === "profile-chapter") { openSetup("weak", { bankId: el.dataset.bank, chapterId: el.dataset.chapter }); return; }
    if (act === "profile-unseen") { openSetup("sequential", { count: Math.min(12, Math.max(1, studyStats().total - studyStats().answered)) }); return; }
    if (act === "profile-due") { openSetup("due"); return; }
    if (act === "profile-train") { openSetup("weak"); return; }
    if (act === "plan-day") { ui.planDay = Number(el.dataset.index); renderPlan(); return; }
    if (act === "plan-toggle") {
      const task = findTask(el.dataset.id);
      if (!task) return;
      task.done = !task.done;
      if (!task.done) task.skipped = false;
      save(); renderPlan(); renderChrome();
      return;
    }
    if (act === "plan-start") { const task = findTask(el.dataset.id); if (task) startPlanTask(task); return; }
    if (act === "plan-adjust") { openPlanAdjust(); return; }
    if (act === "plan-start-today") {
      const task = state.plan.days[0].tasks.find(function (t) { return !t.done && !t.skipped; });
      if (task) startPlanTask(task); return;
    }
    if (act === "runner-exit") { exitRunner(); return; }
    if (act === "open-card") { openDrawer("card"); return; }
    if (act === "close-drawer") { closeDrawer(); return; }
    if (act === "reader-flag") { toggleFlag(el.dataset.qid); return; }
    if (act === "reader-submit") { submitPractice(); return; }
    if (act === "reader-next") {
      const s = currentSession();
      if (!s) return;
      if (s.kind === "mock") { if (s.index < s.qids.length - 1) { s.index += 1; save(); renderRunner(); } else openMockSubmit(); return; }
      if (s.mode === "recite") {
        if (s.index < s.qids.length - 1) { s.index += 1; save(); renderRunner(); }
        else { s.finished = true; s.finishedBy = "阅读完成"; save(); stopTicker(); renderRunner(); }
        return;
      }
      nextPractice(); return;
    }
    if (act === "reader-prev") {
      const s = currentSession();
      if (!s || s.index === 0) return;
      s.index -= 1; save(); renderRunner();
      const body = runner.querySelector(".runner-body"); if (body) body.scrollTop = 0;
      return;
    }
    if (act === "reader-option") { chooseOption(el.dataset.key); return; }
    if (act === "reader-weak") { toggleWeak(el.dataset.qid); return; }
    if (act === "reader-exclude") {
      const qid = el.dataset.qid;
      showModalContent({
        title: "排除这道题？",
        sub: "排除后移出正常候选，历史、错题与卡片保留。可在复习“已排除”中恢复。",
        body: '<div class="small" style="line-height:1.7">' + esc(qById(qid).stem) + "</div>",
        footer: '<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" id="excludeYes">确认排除</button>',
        onMount: function (node) {
          node.querySelector("#excludeYes").addEventListener("click", function () {
            const r = rec(qid); r.excluded = true; r.excludedAt = TODAY;
            save(); closeModal(); renderRunner(); renderChrome(); showToast("已排除本题，保留历史与卡片。");
          });
        }
      });
      return;
    }
    if (act === "reader-note") { openDrawer("note"); return; }
    if (act === "card-jump") { jumpTo(el.dataset.index); return; }
    if (act === "mock-submit") { openMockSubmit(); return; }
    if (act === "summary-home") {
      clearFinishedPractice(); closeRunnerHard(); navigate("home"); return;
    }
    if (act === "summary-retry") {
      const session = state.sessions.practice;
      if (!session) return;
      const ids = session.qids.filter(function (qid) {
        const q = qById(qid);
        const a = session.answers[qid];
        return q && a && a.submitted && !isCorrect(q, a.chosen);
      });
      if (!ids.length) { showToast("本组没有失分题。"); return; }
      const cfg = { preset: "retry", title: "错题再练", mode: "independent", feedback: "instant", record: true, timed: false, minutes: Math.max(3, Math.round(ids.length * 1.4)) };
      state.sessions.practice = null; save(); closeRunnerHard(); requestPractice(ids, cfg); return;
    }
    if (act === "summary-review-all") {
      clearFinishedPractice(); closeRunnerHard(); ui.reviewTab = "wrong"; ui.reviewQuery = ""; ui.reviewBank = "all"; navigate("review");
      return;
    }
    if (act === "summary-review") {
      const q = qById(el.dataset.qid);
      const s = state.sessions.practice;
      if (!s) return;
      if (s.feedback !== "instant") s.feedback = "instant";
      clearFinishedPractice(); save();
      if (q) requestPractice([q.id], { preset: "single", title: "错题复盘", mode: "independent", feedback: "instant", record: true, timed: false, minutes: 5 });
      return;
    }
    if (act === "toggle-sidebar") { return; }
    if (act === "open-sidebar") { return; }
  }
  function clearFinishedPractice() {
    if (state.sessions.practice && state.sessions.practice.finished) state.sessions.practice = null;
    save();
  }
  function findTask(id) {
    for (let i = 0; i < state.plan.days.length; i++) {
      const task = state.plan.days[i].tasks.find(function (t) { return t.id === id; });
      if (task) return task;
    }
    return null;
  }
  function startPlanTask(task) {
    if (task.preset === "mock") { openMockConfig("fixed"); return; }
    openSetup(task.preset, { count: task.count, timed: task.preset === "timed", minutes: task.minutes });
  }

  document.addEventListener("click", function (event) {
    const closeBtn = event.target.closest("[data-close]");
    if (closeBtn && modal.open) { closeModal(); return; }
    const nav = event.target.closest("[data-nav]");
    if (nav) { event.preventDefault(); navigate(nav.dataset.nav); return; }
    const actEl = event.target.closest("[data-act]");
    if (!actEl) return;
    const act = actEl.dataset.act;
    if (act === "reader-option") { handleAction(act, actEl, event); return; }
    handleAction(act, actEl, event);
  });

  document.addEventListener("change", function (event) {
    const target = event.target;
    if (target.id === "bankSelect") { ui.bankId = target.value; ui.bankChapter = "all"; ui.bankQuery = ""; ui.bankSelected = firstQuestionOfBank(target.value); renderBank(); renderChrome(); return; }
    if (target.id === "reviewBank") { ui.reviewBank = target.value; paintReviewList(); return; }
    if (target.id === "bankType") { ui.bankType = target.value; renderBank(); return; }
    if (target.dataset.memberRole) {
      const member = state.members.find(function (m) { return m.id === target.dataset.memberRole; });
      if (member) { member.role = target.value; save(); showToast("成员角色已更新为" + (target.value === "editor" ? "编辑" : "只读") + "。"); }
      return;
    }
  });

  document.addEventListener("input", function (event) {
    const target = event.target;
    if (target.id === "reviewSearch") { ui.reviewQuery = target.value.trim(); paintReviewList(); return; }
    if (target.id === "bankSearch") {
      ui.bankQuery = target.value.trim();
      const filtered = state.questions.filter(function (q) {
        if (q.bankId !== ui.bankId) return false;
        if (ui.bankChapter !== "all" && q.chapterId !== ui.bankChapter) return false;
        if (ui.bankType !== "all" && q.type !== ui.bankType) return false;
        return !ui.bankQuery || q.stem.includes(ui.bankQuery);
      });
      if (filtered.length) ui.bankSelected = filtered[0].id;
      renderBank();
      const input = document.getElementById("bankSearch");
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
      return;
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && ui.drawerOpen) { closeDrawer(); return; }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (!modal.open) openSearch();
      return;
    }
    if (modal.open || ui.drawerOpen) return;
    if (runner.hidden) return;
    const s = currentSession();
    if (!s || s.finished) return;
    if (event.target && event.target.closest("input, textarea, select")) return;
    if (event.key === "ArrowLeft" && s.index > 0) { event.preventDefault(); s.index -= 1; save(); renderRunner(); return; }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (s.kind === "mock") {
        if (s.index < s.qids.length - 1) { s.index += 1; save(); renderRunner(); }
      } else if (!s.answers[s.qids[s.index]] || !s.answers[s.qids[s.index]].submitted) { return; }
      else if (s.index < s.qids.length - 1) { s.index += 1; save(); renderRunner(); }
      return;
    }
    if (event.key.toLowerCase() === "f") { event.preventDefault(); toggleFlag(s.qids[s.index]); return; }
    if (event.key === "Enter") {
      if (event.target && event.target.closest("button")) return;
      event.preventDefault();
      if (s.kind === "mock") { if (s.index < s.qids.length - 1) { s.index += 1; save(); renderRunner(); } else openMockSubmit(); return; }
      if (s.mode === "recite") {
        if (s.index < s.qids.length - 1) { s.index += 1; save(); renderRunner(); } else { s.finished = true; s.finishedBy = "阅读完成"; save(); stopTicker(); renderRunner(); }
        return;
      }
      const ans = s.answers[s.qids[s.index]];
      if (!ans || !ans.submitted) submitPractice(); else nextPractice();
      return;
    }
    const key = event.key.toUpperCase();
    if (["A", "B", "C", "D"].includes(key)) {
      const q = qById(s.qids[s.index]);
      if (q && q.options.some(function (o) { return o.key === key; })) {
        event.preventDefault();
        chooseOption(key);
      }
    }
  });

  function firstQuestionOfBank(bankId) {
    const q = state.questions.find(function (item) { return item.bankId === bankId; });
    return q ? q.id : "";
  }

  function init() {
    applySettings();
    if (state.settings.mode === "system" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      if (mq.addEventListener) mq.addEventListener("change", function () { applySettings(); });
    }
    if (state.sessions.practice && state.sessions.practice.finished) state.sessions.practice = null;
    renderChrome();
    renderView();
    if (activePractice() || (state.sessions.mock && !state.sessions.mock.finished)) {
      setTimeout(function () { showToast("有未完成会话，可从首页或模考页继续。"); }, 500);
    }
  }

  init();
})();
