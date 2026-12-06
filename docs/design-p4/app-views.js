(function () {
  "use strict";
  const E = window.EE;
  const view = document.getElementById("viewport");
  const stage = document.getElementById("view");

  function $ (selector, scope) { return (scope || stage).querySelector(selector); }
  function $$ (selector, scope) { return Array.prototype.slice.call((scope || stage).querySelectorAll(selector)); }
  function on (selector, event, fn) {
    $$(selector).forEach(function (el) { el.addEventListener(event, fn); });
  }
  function statusBadges(q) {
    let html = "";
    if (E.isDue(q)) html += '<span class="badge badge-warn">到期</span>';
    if (E.isWrong(q)) html += '<span class="badge badge-bad">错题</span>';
    if (E.isWeak(q)) html += '<span class="badge">薄弱</span>';
    if (E.isExcluded(q)) html += '<span class="badge badge-muted">已排除</span>';
    return html;
  }
  function reasonLabel(reason) {
    return { due: "到期", wrong: "错题", weak: "薄弱", new: "新题" }[reason] || reason;
  }
  function typeBadge(q) {
    return '<span class="badge">' + E.TYPE_LABEL[q.type] + "</span>";
  }
  function emptyState(iconName, title, desc, action) {
    return '<div class="empty">' + E.icon(iconName, "icon-lg") + '<div class="empty-title">' + E.esc(title) + "</div><p>" + E.esc(desc) + "</p>" + (action || "") + "</div>";
  }
  function scopeNow() {
    if (E.goalActive()) return E.goalScope();
    return { bankIds: [], chapterIds: [], qids: null };
  }
  function scopeName(scope) {
    if (!scope || !scope.bankIds || !scope.bankIds.length) return "全部题库";
    return scope.bankIds.map(function (id) { const b = E.bankById(id); return b ? b.short : id; }).join(" + ");
  }
  function latestTrendMock(scope) {
    return E.state.mockHistory.find(function (m) {
      if (!m || m.countsForTrend === false || m.representative === false) return false;
      if (m.kind !== "fixed") return false;
      return E.mockComparable(m, scope);
    }) || null;
  }

  /* ------------------------------------------------------------------ home */
  function renderHome() {
    const sets = E.reviewSets();
    const goal = E.state.goal;
    const active = E.goalActive();
    const scope = scopeNow();
    const scopeLabel = scopeName(scope);
    const inScope = function (q) { return E.inScope(q, scope); };
    const scoped = {
      due: sets.due.filter(inScope),
      wrong: sets.wrong.filter(inScope),
      weak: sets.weak.filter(inScope),
      excluded: sets.excluded.filter(inScope)
    };
    const otherDue = sets.due.length - scoped.due.length;
    const stats = E.overallStats(scope);
    const act = E.activityToday(scope);
    const days = active ? E.dayDiff(goal.date) : null;
    const budget = E.ui.homeBudget || 45;
    const rec = E.recommendedPlan(budget, scope, { noNew: active && days >= 0 && days <= 7 });
    const bankId = E.focusBankId();
    const seq = bankId ? E.seqInfo(bankId) : { done: 0, remaining: 0, total: 0 };
    const latestFull = latestTrendMock(scope);
    const latestQuick = E.state.mockHistory.find(function (m) { return m.kind === "quick" && (!m.bankId || inScope({ bankId: m.bankId })); }) || null;
    const sessions = E.practiceSessions();
    const mock = E.activeMock();
    const plan = E.state.plan;
    const planTasks = plan && !plan.paused ? E.taskForDate(E.TODAY) : [];
    const planDone = planTasks.filter(function (t) { return t.status === "done"; }).length;
    const weak = E.chapterStats(scope).filter(function (c) { return c.attempts >= 3 && c.accuracy < 70; }).sort(function (a, b) { return a.accuracy - b.accuracy; })[0];
    const bankTotal = E.scopeQuestions(scope).length;
    const openSessions = sessions.length;
    const backlog = scoped.due.length + scoped.wrong.length + scoped.weak.length;
    const gap = latestFull ? Math.max(0, goal.target - latestFull.score) : null;
    const achieved = active && latestFull && latestFull.score >= goal.target;

    /* 主行动由真实状态决定：没有题→导入；有进行中→继续；没学过→顺序起步；
       临近考试→错题与模考；已达标→减少新题、保持到期复习；其余→按预算推荐。 */
    let launch;
    if (!bankTotal) {
      launch = {
        kicker: active ? "目标范围为空" : "题库为空",
        title: "先往「" + scopeLabel + "」里放题",
        desc: "没有题目时无法练习或模考。粘贴文本导入，解析后逐题核对再入库。",
        action: "open-import", primary: "导入题目", secondaryAction: "edit-goal", secondary: active ? "调整目标范围" : "设置考试目标",
        meta: "支持粘贴文本；Excel、PDF、图片暂不能直接读取"
      };
    } else if (mock) {
      const rem = Math.max(0, Math.round((mock.deadline - Date.now()) / 1000));
      launch = {
        kicker: "模考进行中",
        title: rem <= 0 ? "本次模考已到时间，先收卷" : "先把这次模考做完",
        desc: "倒计时按真实时间走，退出不暂停。当前已答 " + mock.items.filter(function (i) { return i.chosen && i.chosen.length; }).length + " / " + mock.items.length + " 题。",
        action: "resume-mock", primary: rem <= 0 ? "进入并收卷" : "继续模考", secondaryAction: "nav", secondaryId: "mock", secondary: "查看模考中心",
        meta: rem <= 0 ? "进入后会立即生成报告" : "剩余 " + E.minutesLabel(rem)
      };
    } else if (openSessions) {
      const s = sessions[0];
      const done = s.mode === "recite" ? s.items.filter(function (i) { return i.readDone; }).length : s.items.filter(function (i) { return i.submitted; }).length;
      launch = {
        kicker: "上次练习还没做完",
        title: "接着上次的" + (s.mode === "recite" ? "背题" : "练习") + "继续",
        desc: E.esc(s.title) + " · 已完成 " + done + " / " + s.items.length + " 题。进度已经保存，不会从头再来。",
        action: "resume-session", actionId: s.id, primary: "继续练习", secondaryAction: "start-today", secondary: "另起一组今日推荐",
        meta: "计入学习记录"
      };
    } else if (!stats.attempts) {
      launch = {
        kicker: "还没有开始 · " + scopeLabel,
        title: "从第一题开始，先把题库过一遍",
        desc: "顺序通刷会记住读到哪；不确定水平时，也可以先做一次 20 题基础模拟再决定重点。",
        action: "seq-continue", primary: "开始顺序刷题", secondaryAction: "open-mock", secondaryPaper: "fixed", secondary: "先做一次模考",
        meta: bankTotal + " 题 · 按每题实际用时累计"
      };
    } else if (active && days >= 0 && days <= 7 && backlog) {
      launch = {
        kicker: "距考试 " + days + " 天 · 考前收敛",
        title: "停止铺新题，先清到期、错题和薄弱",
        desc: "考前一周做新题的收益低于把已知失分补稳。今天有 " + scoped.due.length + " 道到期、" + scoped.wrong.length + " 道错题、" + scoped.weak.length + " 道薄弱。",
        action: "start-today", primary: "开始考前复习", secondaryAction: "open-mock", secondaryPaper: "fixed", secondary: "做一次基础模拟",
        meta: "按预算排出 " + rec.qids.length + " 题 · 约 " + rec.minutes + " 分钟"
      };
    } else if (achieved) {
      launch = {
        kicker: "已达到目标 " + goal.target + " 分",
        title: "减少新题，保持到期复习和手感",
        desc: "最近一次基础模拟 " + latestFull.score + " 分。单次达标不等于稳定，接下来用短复习和间歇测评保持。",
        action: "start-today", primary: backlog ? "做今天的到期复习" : "做一次 10 题快速测评", secondaryAction: "open-mock", secondaryPaper: "quick", secondary: "快速测评",
        meta: "到期 " + scoped.due.length + " · 错题 " + scoped.wrong.length + " · 今日已学 " + act.minutes + " 分钟"
      };
    } else {
      launch = {
        kicker: active
          ? (latestFull ? "最近基础模拟 " + latestFull.score + " 分 · 差目标 " + gap + " 分" : "尚未模考 · 目标 " + goal.target + " 分")
          : "未设置考试目标 · 练习与复习照常可用",
        title: backlog ? "先清今天的 " + backlog + " 道到期、错题与薄弱" : "按今天的预算继续推进",
        desc: (active ? "" : "设置目标后会出现倒计时和达线判断。") + "到期 " + scoped.due.length + " · 错题 " + scoped.wrong.length + " · 薄弱 " + scoped.weak.length + " · 未做 " + Math.max(0, stats.total - stats.covered) + "。预算内优先安排能直接减少失分的题。",
        action: "start-today", primary: "开始今日推荐", secondaryAction: active ? "start-today-setup" : "edit-goal", secondary: active ? "调整范围" : "设置考试目标",
        meta: "排出 " + rec.qids.length + " 题 · 约 " + rec.minutes + " 分钟 · 随时可暂停"
      };
    }

    const recRows = rec.items.slice(0, 4).map(function (item, i) {
      const q = E.qById(item.qid);
      if (!q) return "";
      const chapter = E.chapterOf(q);
      return '<div class="rec-row">' +
        '<span class="rec-idx">' + E.pad(i + 1) + "</span>" +
        '<span class="rec-body"><span class="rec-stem">' + E.esc(q.stem) + "</span>" +
        '<span class="rec-meta">' + E.esc(E.chapterDisplay(chapter, E.bankOf(q))) + " · " + E.TYPE_LABEL[q.type] + "</span></span>" +
        '<span class="reason-chip">' + reasonLabel(item.reason) + "</span></div>";
    }).join("");

    const continueHtml = (openSessions || mock) ? '<div class="continue-list">' +
      (mock && launch.action !== "resume-mock" ? (function () {
        const rem = Math.max(0, Math.round((mock.deadline - Date.now()) / 1000));
        return '<div class="continue-row"><span class="icon-wrap">' + E.icon("target") + "</span>" +
          '<span class="copy"><span class="t">模考进行中 · ' + E.esc(mock.title) + "</span>" +
          '<span class="s">' + (rem <= 0 ? "已到截止时间，等待收卷" : "剩余 " + E.minutesLabel(rem)) + " · 倒计时不会暂停</span></span>" +
          '<button class="btn btn-secondary btn-sm" data-act="resume-mock">继续</button></div>';
      })() : "") +
      (launch.action !== "resume-session" ? sessions.map(function (s) {
        const total = s.items.length;
        const done = s.mode === "recite"
          ? s.items.filter(function (item) { return item.readDone; }).length
          : s.items.filter(function (item) { return item.submitted; }).length;
        return '<div class="continue-row"><span class="icon-wrap">' + E.icon(s.mode === "recite" ? "book" : "play") + "</span>" +
          '<span class="copy"><span class="t">' + E.esc((E.PRESET_LABEL[s.preset] || "练习") + " · " + (s.mode === "recite" ? "背题" : "练习")) + "</span>" +
          '<span class="s">' + (s.recorded ? "计入学习记录" : "不计入学习记录") + " · " + (s.mode === "recite" ? "已读 " : "已答 ") + done + " / " + total + " 题</span></span>" +
          '<span class="bar"><i style="width:' + E.pct(done, total) + '%"></i></span>' +
          '<button class="btn btn-secondary btn-sm" data-act="resume-session" data-id="' + s.id + '">继续</button>' +
          '<button class="link-btn" data-act="discard-session" data-id="' + s.id + '">放弃</button></div>';
      }).join("") : "") + "</div>" : "";

    stage.innerHTML =
      '<div class="home-launch">' +
        '<section class="panel launch-hero">' +
          '<div class="launch-copy">' +
            '<div class="launch-kicker">' + (active
              ? '<span class="pill">' + E.countdown(goal.date) + '</span><span class="tiny muted">' + E.esc(scopeLabel) + " · 及格 " + goal.pass + " · 目标 " + goal.target + "</span>"
              : '<span class="pill">未设目标</span><span class="tiny muted">' + E.esc(scopeLabel) + " · 练习、复习与模考不受影响</span>") + "</div>" +
            "<h1 class=\"serif\">" + launch.title + "</h1>" +
            "<p>" + launch.desc + "</p>" +
            '<div class="launch-actions"><button class="btn btn-primary btn-lg" data-act="' + launch.action + '"' +
              (launch.actionId ? ' data-id="' + launch.actionId + '"' : "") + ">" + E.icon(launch.action === "open-import" ? "upload" : launch.action === "resume-mock" ? "target" : "play") + launch.primary + "</button>" +
              '<button class="btn btn-secondary" data-act="' + launch.secondaryAction + '"' +
                (launch.secondaryId ? ' data-id="' + launch.secondaryId + '"' : "") +
                (launch.secondaryPaper ? ' data-paper="' + launch.secondaryPaper + '"' : "") + ">" + launch.secondary + "</button>" +
            "</div>" +
            '<div class="launch-meta tiny muted">' + launch.meta + "</div>" +
          "</div>" +
          '<div class="launch-side">' +
            '<div class="launch-fact"><span class="n">' + stats.coverage + '<span>%</span></span><span class="l">范围覆盖 · ' + stats.covered + " / " + stats.total + '</span></div>' +
            '<div class="launch-fact"><span class="n">' + (act.count ? act.accuracy + '<span>%</span>' : "—") + '</span><span class="l">' + (act.count ? "今日正确率 · " + act.count + " 次" : "今天还没有作答") + "</span></div>" +
            '<div class="launch-fact"><span class="n">' + stats.accuracy + '<span>%</span></span><span class="l">' + (active ? "目标范围累计正确率" : "全部题库累计正确率") + "</span></div>" +
          "</div>" +
        "</section>" +
        continueHtml +
        '<section class="mode-strip" aria-label="刷题方式">' +
          '<button class="mode-card" data-act="seq-continue"><span class="m-ico">' + E.icon("list") + '</span><span class="m-body"><b>顺序刷题</b><span>' + (seq.remaining ? "从第 " + (seq.done + 1) + " 题继续 · 剩 " + seq.remaining + " 题" : "本题库已过一轮") + "</span></span>" + E.icon("arrow-right", "icon-sm") + "</button>" +
          '<button class="mode-card" data-act="quick" data-id="wrong"><span class="m-ico">' + E.icon("refresh") + '</span><span class="m-body"><b>错题重做</b><span>' + scoped.wrong.length + " 道待清 · 连续答对 2 次移出</span></span>" + E.icon("arrow-right", "icon-sm") + "</button>" +
          '<button class="mode-card" data-act="quick" data-id="recite"><span class="m-ico">' + E.icon("book") + '</span><span class="m-body"><b>背题模式</b><span>先回忆再看答案，只记录读到哪</span></span>' + E.icon("arrow-right", "icon-sm") + "</button>" +
          '<button class="mode-card" data-act="open-setup"><span class="m-ico">' + E.icon("filter") + '</span><span class="m-body"><b>自定义练习</b><span>按题库、章节、题型和数量组题</span></span>' + E.icon("arrow-right", "icon-sm") + "</button>" +
        "</section>" +
        '<section class="panel rec-panel">' +
          '<div class="section-head"><div><div class="section-title">今天的安排</div><div class="section-note">先到期，再错题和薄弱，最后补没做过的题；预算在开始前可改。</div></div>' +
            '<div class="seg" role="group" aria-label="今日预算">' + [30, 45, 60, 90].map(function (m) {
              return '<button data-budget="' + m + '" aria-pressed="' + (budget === m) + '">' + m + " 分</button>";
            }).join("") + "</div></div>" +
          '<div class="rec-summary"><span><b>' + rec.qids.length + "</b> 题 · 约 <b>" + rec.minutes + "</b> 分钟</span>" +
            '<span class="tiny muted">到期 ' + rec.counts.due + " · 错题 " + rec.counts.wrong + " · 薄弱 " + rec.counts.weak + " · 新题 " + rec.counts.new + "</span></div>" +
          (rec.spentToday ? '<div class="tiny muted">今天已学 ' + rec.spentToday + " 分钟，预算还剩 " + rec.remaining + " 分钟。</div>" : "") +
          (rec.remaining <= 0 && budget ? '<div class="inline-warn">' + E.icon("alert") + "<span>今天的预算已经用完。想继续可以调高预算，或只做几道到期题。</span></div>" : "") +
          (rec.hiddenDue ? '<div class="inline-warn">' + E.icon("alert") + "<span>今天还有 " + rec.hiddenDue + " 道到期题没排进这组；提高预算或单独复习都可以。</span></div>" : "") +
          (otherDue ? '<div class="rec-more tiny muted">另有 ' + otherDue + " 道到期题在当前范围之外。<button class=\"link-btn\" data-act=\"nav\" data-id=\"review\">去复习查看</button></div>" : "") +
          '<div class="rec-list">' + (recRows || '<div class="bank-empty">当前没有可推荐的题。可以调整范围、切换目标，或先导入题目。</div>') + "</div>" +
          (rec.items.length > 4 ? '<div class="rec-more tiny muted">还有 ' + (rec.items.length - 4) + " 题，会按同样顺序出现在本次练习中。</div>" : "") +
          (rec.qids.length ? '<div class="rec-foot"><button class="btn btn-primary" data-act="start-today">开始这 ' + rec.qids.length + " 题 · " + rec.minutes + ' 分钟</button><button class="btn btn-secondary" data-act="start-today-setup">调整范围</button></div>' : "") +
        "</section>" +
        '<div class="home-lower">' +
          '<section class="panel plan-line">' +
            '<div class="grow"><div class="section-title">学习计划</div><div class="section-note">' +
              (!active ? "设置考试目标后才能按考试日期排计划；不建计划也能用全部练习功能。"
                : plan ? (plan.paused ? "已暂停 · 核心刷题不受影响" : "今日 " + planDone + " / " + planTasks.length + " 项完成" + (planTasks.length ? " · 下一项：" + E.esc((planTasks.find(function (t) { return t.status !== "done"; }) || {}).title || "已全部完成") : "")) : "可选 · 按考试日期和每天可用时间排任务，不建也能用全部功能") +
            "</div></div>" +
            (!active ? '<button class="link-btn" data-act="edit-goal">设置目标 ' + E.icon("arrow-right", "icon-sm") + "</button>"
              : plan ? '<button class="link-btn" data-act="nav" data-id="plan">打开计划 ' + E.icon("arrow-right", "icon-sm") + "</button>"
              : '<button class="btn btn-secondary btn-sm" data-act="nav" data-id="plan">生成计划</button>') +
          "</section>" +
          '<section class="panel space-line">' +
            '<button class="space-item" data-act="nav" data-id="bank"><span class="si-top">' + E.icon("bank") + "题库</span><span class=\"si-num\">" + bankTotal + " 题</span><span class=\"si-note\">" + (E.state.importHistory.some(function (h) { return (h.failedRaw || []).length; }) ? "有导入待修正" : "管理、导入与校对") + "</span></button>" +
            '<button class="space-item" data-act="nav" data-id="mock"><span class="si-top">' + E.icon("target") + "模考</span><span class=\"si-num\">" + (latestFull ? latestFull.score + " / 100" : latestQuick ? "快速 " + latestQuick.score : "未测") + "</span><span class=\"si-note\">" + (latestFull ? "最近基础模拟" + (active ? " · 目标 " + goal.target : "") : "基础模拟与快速测评分开记录") + "</span></button>" +
            '<button class="space-item" data-act="nav" data-id="profile"><span class="si-top">' + E.icon("chart") + "档案</span><span class=\"si-num\">" + (weak ? weak.accuracy + "%" : stats.accuracy + "%") + "</span><span class=\"si-note\">" + (weak ? "最弱章节 · " + E.esc(weak.name) : "看失分结构和下一步") + "</span></button>" +
          "</section>" +
        "</div>" +
      "</div>";

    on("[data-budget]", "click", function () {
      E.ui.homeBudget = Number(this.dataset.budget);
      renderHome();
    });
  }

  /* ---------------------------------------------------------------- review */
  const TAB_META = {
    due: { title: "待复习", desc: "按到期时间排序，逾期优先。" },
    wrong: { title: "错题", desc: "答错后自动加入；连续两次独立答对后移出。" },
    weak: { title: "薄弱", desc: "你主动标记的题，和章节正确率分开算。" },
    excluded: { title: "已排除", desc: "暂时不做，也不进推荐；答错或手动恢复后回来。" }
  };

  function chapterOptions(bankId) {
    const list = [];
    E.state.banks.forEach(function (b) {
      if (bankId !== "all" && b.id !== bankId) return;
      b.chapters.forEach(function (c) { list.push({ id: c.id, name: c.name, bank: b }); });
    });
    return list;
  }

  function renderReview() {
    const sets = E.reviewSets();
    const tab = E.ui.reviewTab;
    const bankFilter = E.ui.reviewBank;
    const chapterFilter = E.ui.reviewChapter;
    const typeFilter = E.ui.reviewType;
    const diffFilter = E.ui.reviewDifficulty;
    const query = (E.ui.reviewQuery || "").trim();
    /* §7：复习集合作为基集，再叠加题库 / 章节 / 题型 / 难度，而不是整库先筛再取集合。 */
    let list = E.filterSet(tab, {
      bankId: bankFilter,
      chapterId: chapterFilter,
      type: typeFilter,
      difficulty: diffFilter
    });
    if (query) list = list.filter(function (q) { return q.stem.indexOf(query) !== -1; });
    const selected = E.ui.reviewSel;
    if (selected.size) {
      const visible = new Set(list.map(function (q) { return q.id; }));
      Array.from(selected).forEach(function (id) { if (!visible.has(id)) selected.delete(id); });
    }
    const counts = { due: sets.due.length, wrong: sets.wrong.length, weak: sets.weak.length, excluded: sets.excluded.length };
    const meta = TAB_META[tab];
    const chapters = chapterOptions(bankFilter);

    const rows = list.map(function (q) {
      const st = E.statsOf(q.id);
      const card = E.rec(q.id).card;
      const open = E.ui.reviewOpen.has(q.id);
      const chapter = E.chapterOf(q);
      const checked = selected.has(q.id);
      const due = tab === "due" && card ? E.dueLabel(card.due) : tab === "excluded" ? "排除于 " + E.cnDate(E.rec(q.id).excludedAt || E.TODAY) : "累计 " + st.attempts + " 次 · 正确 " + st.correct + " 次";
      const detail =
        (q.material ? '<div class="material-body">' + E.esc(q.material) + "</div>" : "") +
        (q.images && q.images.length ? E.figureMarkup(q.images) : "") +
        (q.subjective
          ? '<div class="explain"><b>参考答案：</b>' + (q.explanation ? E.esc(q.explanation) : '<span class="warn">本题暂无参考答案。</span>') + "</div>"
          : '<div class="options">' + q.options.map(function (o) {
            return '<div class="opt' + (q.answer.indexOf(o.key) !== -1 ? " is-correct" : "") + '"><b>' + o.key + ".</b> " + E.esc(o.text) + "</div>";
          }).join("") + '</div><div class="explain">' + (q.explanation ? E.esc(q.explanation) : '<span class="warn">本题缺解析，题库质量检查中标记为不完整。</span>') + "</div>") +
        '<div class="acts">' +
          '<button class="btn btn-secondary btn-sm" data-act="practice-one" data-id="' + q.id + '">练这一题</button>' +
          '<button class="btn btn-ghost btn-sm" data-act="toggle-weak" data-id="' + q.id + '">' + (E.isWeak(q) ? "取消薄弱" : "标记薄弱") + "</button>" +
          (tab === "excluded"
            ? '<button class="btn btn-ghost btn-sm" data-act="restore" data-id="' + q.id + '">恢复到练习</button>'
            : '<button class="btn btn-ghost btn-sm" data-act="exclude" data-id="' + q.id + '">排除</button>') +
          '<span class="grow"></span><span class="tiny muted">' + (card ? "下次复习 " + E.cnDate(card.due) + " · 约 " + (card.interval || Math.max(1, E.dayDiff(card.due))) + " 天后" : "还没有复习安排") + "</span>" +
        "</div>";
      return '<div class="review-item' + (open ? " is-open" : "") + '" data-qid="' + q.id + '">' +
        '<div class="review-row" data-act="review-toggle" data-id="' + q.id + '" role="button" tabindex="0">' +
          '<span class="check" role="checkbox" aria-checked="' + checked + '" data-check="' + q.id + '" tabindex="0" aria-label="选择题目">' + (checked ? E.icon("check") : "") + "</span>" +
          '<span class="body"><span class="stem">' + E.esc(q.stem) + "</span>" +
            '<span class="meta-line">' + typeBadge(q) + '<span>' + E.esc(E.chapterDisplay(chapter, E.bankOf(q))) + "</span><span>·</span><span>" + due + "</span>" +
            (st.attempts ? '<span>·</span><span>正确率 ' + st.accuracy + "%</span>" : "") + "</span></span>" +
          '<span class="side">' + statusBadges(q) + E.icon("chevron-down", "toggle-icon icon-sm") + "</span>" +
        "</div>" +
        '<div class="review-detail">' + detail + "</div></div>";
    }).join("");

    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">复习</div><h1 class="serif">' + meta.title + "</h1><p>" + meta.desc.replace(/。$/, "") + "，当前筛选下共 " + list.length + " 题。</p></div>" +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="open-setup">自由组题</button>' +
        '<button class="btn btn-primary" data-act="review-start" data-preset="' + tab + '">' + E.icon("play") + (tab === "excluded" ? "恢复并练习" : "开始复习") + "</button></div></div>" +
      '<div class="seg" role="tablist" aria-label="复习集合">' + ["due", "wrong", "weak", "excluded"].map(function (key) {
        return '<button role="tab" data-review-tab="' + key + '" aria-pressed="' + (tab === key) + '">' + TAB_META[key].title + ' <span class="mono tiny">' + counts[key] + "</span></button>";
      }).join("") + "</div>" +
      '<div class="review-toolbar">' +
        '<label class="search-inline grow">' + E.icon("search") + '<input id="reviewSearch" type="search" placeholder="搜索题干…" value="' + E.esc(query) + '" aria-label="搜索复习题"></label>' +
        '<select class="select" id="reviewBank" aria-label="按题库筛选"><option value="all">全部题库</option>' + E.state.banks.map(function (b) {
          return '<option value="' + b.id + '"' + (bankFilter === b.id ? " selected" : "") + ">" + E.esc(b.short) + "</option>";
        }).join("") + "</select>" +
        '<select class="select" id="reviewChapter" aria-label="按章节筛选"><option value="all">全部章节</option>' + chapters.map(function (c) {
          return '<option value="' + c.id + '"' + (chapterFilter === c.id ? " selected" : "") + ">" + (bankFilter === "all" ? E.esc(c.bank.short) + " · " : "") + E.esc(c.name) + "</option>";
        }).join("") + "</select>" +
        '<select class="select" id="reviewType" aria-label="按题型筛选"><option value="all">全部题型</option>' +
          ["single", "multiple", "judge", "subjective"].map(function (t) { return '<option value="' + t + '"' + (typeFilter === t ? " selected" : "") + ">" + E.TYPE_LABEL[t] + "</option>"; }).join("") + "</select>" +
        '<select class="select" id="reviewDifficulty" aria-label="按难度筛选"><option value="all">全部难度</option>' +
          ["简单", "中等", "较难"].map(function (d) { return '<option value="' + d + '"' + (diffFilter === d ? " selected" : "") + ">" + d + "</option>"; }).join("") + "</select>" +
      "</div>" +
      '<div class="review-toolbar" style="padding-top:0;border-top:0"><span class="tiny muted grow">' + (tab === "excluded" ? "恢复后重新进入练习与统计" : "展开可看答案和解析；勾选后可批量处理") + " · 当前范围：" + E.esc(scopeName(scopeNow())) + "</span>" +
        (bankFilter !== "all" || chapterFilter !== "all" || typeFilter !== "all" || diffFilter !== "all" || query ? '<button class="link-btn" data-act="review-clear-filters">清除筛选</button>' : "") +
      "</div>" +
      (selected.size ? '<div class="batch-bar"><span>已选 <b>' + selected.size + '</b> 题</span><span class="grow"></span>' +
        '<button class="btn btn-sm" data-act="review-selected-practice">练习所选</button>' +
        (tab === "wrong" ? '<button class="btn btn-sm" data-act="review-bulk-clear">清空所选错题</button>' : "") +
        (tab === "excluded" ? "" : '<button class="btn btn-sm" data-act="review-bulk-exclude">排除所选</button>') +
        '<button class="btn btn-sm" data-act="review-clear-selection">取消选择</button></div>' : "") +
      (list.length ? '<div class="review-list">' + rows + "</div>" : emptyState("refresh", "这里现在没有题", tab === "due" ? "当前筛选下没有到期题。练习中答错的题会自动进入复习。" : "换个集合，或清除搜索和筛选。", '<button class="btn btn-secondary" data-act="nav" data-id="home">回到今日推荐</button>'));

    on("[data-review-tab]", "click", function () {
      E.ui.reviewTab = this.dataset.reviewTab;
      E.ui.reviewSel.clear();
      renderReview();
    });
    const search = $("#reviewSearch");
    if (search) search.addEventListener("input", function () {
      E.ui.reviewQuery = search.value;
      renderReview();
      const next = $("#reviewSearch");
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    });
    const bankSel = $("#reviewBank");
    if (bankSel) bankSel.addEventListener("change", function () {
      E.ui.reviewBank = bankSel.value;
      E.ui.reviewChapter = "all";
      renderReview();
    });
    const chapterSel = $("#reviewChapter");
    if (chapterSel) chapterSel.addEventListener("change", function () { E.ui.reviewChapter = chapterSel.value; renderReview(); });
    const typeSel = $("#reviewType");
    if (typeSel) typeSel.addEventListener("change", function () { E.ui.reviewType = typeSel.value; renderReview(); });
    const diffSel = $("#reviewDifficulty");
    if (diffSel) diffSel.addEventListener("change", function () { E.ui.reviewDifficulty = diffSel.value; renderReview(); });
    const clear = $("[data-act='review-clear-filters']");
    if (clear) clear.addEventListener("click", function () {
      E.ui.reviewBank = "all"; E.ui.reviewChapter = "all"; E.ui.reviewType = "all"; E.ui.reviewDifficulty = "all"; E.ui.reviewQuery = "";
      renderReview();
    });
    on("[data-check]", "click", function (event) {
      event.stopPropagation();
      const id = this.dataset.check;
      if (E.ui.reviewSel.has(id)) E.ui.reviewSel.delete(id); else E.ui.reviewSel.add(id);
      renderReview();
    });
  }

  /* ------------------------------------------------------------------ bank */
  function ensureVersions() {
    if (E.state.metaVersionsSeeded) return;
    E.state.metaVersionsSeeded = true;
    E.state.versions = E.state.versions || {};
    const q = E.qById("q75");
    if (q) {
      q.version = 2;
      E.state.versions.q75 = [{
        version: 1,
        date: E.shift(-18),
        stem: q.stem,
        options: q.options.map(function (o) { return { key: o.key, text: o.text }; }),
        answer: ["A"],
        explanation: "旧版解析：电气火灾先灭火再断电。",
        note: "初次导入（答案和解析已在 v2 修正）"
      }];
    }
    E.save();
  }

  function renderBank() {
    ensureVersions();
    const canEdit = E.can("edit");
    const tabs = [["questions", "题目"], ["drafts", "草稿"], ["imports", "导入记录"], ["members", "成员"]];
    let body = "";
    if (E.ui.bankTab === "questions") body = bankQuestions();
    else if (E.ui.bankTab === "drafts") body = bankDrafts();
    else if (E.ui.bankTab === "imports") body = bankImports();
    else body = bankMembers();
    const roleName = E.PREVIEW_ROLE_LABEL ? E.PREVIEW_ROLE_LABEL[E.currentRole()] : E.currentRole();
    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">题库</div><h1 class="serif">题库</h1>' +
        '<p>当前 ' + E.state.questions.length + " 道演示题 · 不是真实考试原题 · 可搜索、编辑和导入。</p></div>" +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="quality-check">' + E.icon("shield") + '质量检查</button>' +
        '<button class="btn btn-secondary" data-act="export-bank">' + E.icon("file") + '导出题库</button>' +
        '<button class="btn btn-secondary" data-act="open-import"' + (canEdit ? "" : ' disabled title="只读角色不能导入"') + ">" + E.icon("upload") + "导入题目</button>" +
        '<button class="btn btn-primary" data-act="new-question"' + (canEdit ? "" : ' disabled title="只读角色不能新建题目"') + ">" + E.icon("plus") + "新建题目</button></div></div>" +
      (canEdit ? "" : '<div class="inline-warn">' + E.icon("shield") + "<span>当前是本机权限预览的「" + E.esc(roleName) + "」：可以浏览、练习和导出，编辑、导入与成员管理已禁用。正式产品的权限由服务端判定，这里只做交互演示。</span></div>") +
      '<div class="seg" role="tablist" aria-label="题库视图">' + tabs.map(function (t) {
        return '<button role="tab" data-bank-tab="' + t[0] + '" aria-pressed="' + (E.ui.bankTab === t[0]) + '">' + t[1] + "</button>";
      }).join("") + "</div>" + body;

    on("[data-bank-tab]", "click", function () { E.ui.bankTab = this.dataset.bankTab; renderBank(); });
    on("[data-bank-select]", "click", function () {
      E.ui.bankId = this.dataset.bankSelect; E.ui.bankChapter = "all"; E.ui.bankSelected = E.firstQuestionOfBank(E.ui.bankId); renderBank();
    });
    on("[data-chapter]", "click", function () { E.ui.bankChapter = this.dataset.chapter; renderBank(); });
    on("[data-bank-question]", "click", function () {
      E.ui.bankSelected = this.dataset.bankQuestion;
      E.ui.bankMobileDetail = true;
      renderBank();
    });
    on("[data-preview-role]", "click", function () {
      E.state.previewRole = this.dataset.previewRole;
      E.saveNow();
      renderBank();
      E.showToast("已切换到「" + (E.PREVIEW_ROLE_LABEL[E.state.previewRole] || E.state.previewRole) + "」预览；只影响本机界面权限");
    });
    const search = $("#bankSearch");
    if (search) search.addEventListener("input", function () {
      E.ui.bankQuery = search.value; renderBank();
      const next = $("#bankSearch");
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    });
    const typeSel = $("#bankType");
    if (typeSel) typeSel.addEventListener("change", function () { E.ui.bankType = typeSel.value; renderBank(); });
    const tagSel = $("#bankTag");
    if (tagSel) tagSel.addEventListener("change", function () { E.ui.bankTag = tagSel.value; renderBank(); });
    const mobileBank = $("#bankMobile");
    if (mobileBank) mobileBank.addEventListener("change", function () {
      E.ui.bankId = mobileBank.value; E.ui.bankChapter = "all"; E.ui.bankSelected = E.firstQuestionOfBank(E.ui.bankId); renderBank();
    });
    const diffSel = $("#bankDifficulty");
    if (diffSel) diffSel.addEventListener("change", function () { E.ui.bankDifficulty = diffSel.value; renderBank(); });
    on("[data-bank-back]", "click", function () { E.ui.bankMobileDetail = false; renderBank(); });
  }

  function bankQuestions() {
    const bank = E.bankById(E.ui.bankId) || E.state.banks[0];
    const bankQuestions = E.state.questions.filter(function (q) { return q.bankId === bank.id; });
    const list = bankQuestions.filter(function (q) {
      if (E.ui.bankChapter !== "all" && q.chapterId !== E.ui.bankChapter) return false;
      if (E.ui.bankType !== "all") {
        const typeMatch = q.type === E.ui.bankType || (E.ui.bankType === "essay" && q.type === "subjective");
        if (!typeMatch) return false;
      }
      if (E.ui.bankDifficulty !== "all" && q.difficulty !== E.ui.bankDifficulty) return false;
      if (E.ui.bankTag !== "all" && (q.tags || []).indexOf(E.ui.bankTag) === -1) return false;
      if (E.ui.bankQuery) {
        const hay = q.stem + " " + (q.tags || []).join(" ");
        if (hay.indexOf(E.ui.bankQuery) === -1) return false;
      }
      return true;
    }).sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    const tagPool = [];
    bankQuestions.forEach(function (q) { (q.tags || []).forEach(function (t) { if (tagPool.indexOf(t) === -1) tagPool.push(t); }); });
    tagPool.sort();
    const selected = E.qById(E.ui.bankSelected);
    const bankTree = E.state.banks.map(function (b) {
      const total = E.state.questions.filter(function (q) { return q.bankId === b.id; }).length;
      const due = E.state.questions.filter(function (q) { return q.bankId === b.id && E.isDue(q); }).length;
      return '<button class="tree-item' + (b.id === bank.id ? " is-active" : "") + '" data-bank-select="' + b.id + '">' +
        '<span class="name">' + E.esc(b.short) + '</span><span class="n">' + total + "</span>" + (due ? '<span class="badge badge-warn">' + due + " 到期</span>" : "") + "</button>";
    }).join("");
    const chapters = '<button class="chip" data-chapter="all" aria-pressed="' + (E.ui.bankChapter === "all") + '">全部 ' + bankQuestions.length + "</button>" +
      bank.chapters.map(function (c) {
        const n = bankQuestions.filter(function (q) { return q.chapterId === c.id; }).length;
        return '<button class="chip" data-chapter="' + c.id + '" aria-pressed="' + (E.ui.bankChapter === c.id) + '">' + E.esc(c.name) + " " + n + "</button>";
      }).join("");
    const rows = list.map(function (q, i) {
      const chapter = E.chapterOf(q);
      return '<button class="q-row' + (selected && selected.id === q.id ? " is-active" : "") + '" data-bank-question="' + q.id + '">' +
        '<span class="idx">' + E.pad(i + 1) + "</span>" +
        '<span class="qt"><span class="s">' + E.esc(q.stem) + '</span><span class="m"><span>' + E.esc(chapter ? chapter.name : "") + "</span><span>·</span><span>" + E.esc(q.difficulty) + "</span>" +
          (E.isWrong(q) ? " · 错题" : "") + (E.isWeak(q) ? " · 薄弱" : "") + (E.isExcluded(q) ? " · 已排除" : "") +
          ((q.tags || []).length ? " · " + E.esc(q.tags.join(" / ")) : "") + "</span></span>" +
        '<span class="tp">' + E.TYPE_LABEL[q.type] + '</span><span class="df">' + (q.explanation ? '<span class="badge badge-ok">完整</span>' : '<span class="badge badge-warn">缺解析</span>') + "</span></button>";
    }).join("");
    const preview = selected ? bankPreview(selected) : '<div class="preview-empty">' + E.icon("file", "icon-lg") + "<span>从左侧选择一道题查看详情</span></div>";
    return '<div class="bank-layout' + (E.ui.bankMobileDetail ? " show-detail" : "") + '">' +
      '<aside class="bank-tree"><div class="tree-head"><span class="t">题库</span><span class="n">' + E.state.questions.length + " 题</span></div>" + bankTree +
        '<div class="tree-foot"><span>数据来源：' + E.esc(E.state.dataNote) + "</span>" +
        '<button class="link-btn" data-act="open-import"' + (E.can("edit") ? "" : ' disabled title="只读角色不能导入"') + ">导入补充题 " + E.icon("arrow-right", "icon-sm") + "</button></div></aside>" +
      '<section class="bank-list"><div class="bank-list-head">' +
        '<label class="search-inline grow">' + E.icon("search") + '<input id="bankSearch" type="search" placeholder="搜索题干…" value="' + E.esc(E.ui.bankQuery) + '" aria-label="搜索题目"></label>' +
        '<select class="select mobile-bank" id="bankMobile" aria-label="切换题库">' + E.state.banks.map(function (b) {
          return '<option value="' + b.id + '"' + (b.id === bank.id ? " selected" : "") + ">" + E.esc(b.short) + "</option>";
        }).join("") + "</select>" +
        '<select class="select" id="bankType" aria-label="题型筛选"><option value="all">全部题型</option>' +
          ["single", "multiple", "judge", "fill", "essay"].map(function (t) { return '<option value="' + t + '"' + (E.ui.bankType === t ? " selected" : "") + ">" + E.TYPE_LABEL[t] + "</option>"; }).join("") + "</select>" +
        '<select class="select" id="bankDifficulty" aria-label="难度筛选"><option value="all">全部难度</option>' +
          ["简单", "中等", "较难"].map(function (d) { return '<option value="' + d + '"' + (E.ui.bankDifficulty === d ? " selected" : "") + ">" + d + "</option>"; }).join("") + "</select>" +
        '<select class="select" id="bankTag" aria-label="标签筛选"><option value="all">全部标签</option>' +
          tagPool.map(function (t) { return '<option value="' + E.esc(t) + '"' + (E.ui.bankTag === t ? " selected" : "") + ">" + E.esc(t) + "</option>"; }).join("") + "</select>" +
        "</div>" +
        '<div class="bank-list-head" style="border-bottom:0;padding-bottom:4px"><div class="row wrap" style="gap:6px">' + chapters + "</div></div>" +
        '<div class="bank-table-head"><span>#</span><span>题干 / 章节</span><span>题型</span><span style="text-align:right">解析</span></div>' +
        (rows || '<div class="bank-empty">没有符合条件的题目。</div>') +
        '<div class="tree-foot" style="border-top:1px solid var(--border)"><span>显示 ' + list.length + " / " + bankQuestions.length + " 题 · 修改只影响之后的练习</span></div></section>" +
      '<aside class="bank-preview" data-bank-preview-pane><div class="preview-head"><span class="t">题目详情</span>' +
        '<button class="link-btn" data-bank-back>' + E.icon("arrow-left", "icon-sm") + "列表</button></div>" + preview + "</aside>" +
      "</div>";
  }

  function bankPreview(q) {
    const chapter = E.chapterOf(q);
    const st = E.statsOf(q.id);
    return '<div class="preview-body">' +
      '<div class="meta-line row wrap"><span class="badge">' + E.TYPE_LABEL[q.type] + "</span><span class=\"badge\">" + E.esc(q.difficulty) + "</span>" +
        (E.isExcluded(q) ? '<span class="badge badge-warn">已排除</span>' : "") + '<span class="tiny muted mono">第 ' + q.version + " 版</span></div>" +
      '<div class="p-stem">' + E.esc(q.stem) + "</div>" +
      ((q.tags || []).length ? '<div class="meta-line row wrap">' + q.tags.map(function (t) { return '<span class="badge">' + E.esc(t) + "</span>"; }).join("") + "</div>" : "") +
      (q.material ? '<div class="material-body">' + E.esc(q.material) + "</div>" : "") +
      (q.images && q.images.length ? E.figureMarkup(q.images) : "") +
      (q.subjective
        ? '<div class="p-explain"><b>参考答案：</b>' + (q.explanation ? E.esc(q.explanation) : '<span class="warn">缺参考答案。</span>') + "</div>"
        : '<div class="p-options">' + q.options.map(function (o) {
          return '<div class="p-opt' + (q.answer.indexOf(o.key) !== -1 ? " is-correct" : "") + '"><b>' + o.key + ".</b> " + E.esc(o.text) + (q.answer.indexOf(o.key) !== -1 ? " ✓" : "") + "</div>";
        }).join("") + "</div>" +
          '<div class="p-explain">' + (q.explanation ? E.esc(q.explanation) : '<span class="warn">缺解析：题库质量检查会标记为不完整。</span>') + "</div>") +
      '<div class="p-src"><span>' + E.esc(q.source) + " · " + E.esc(chapter ? chapter.name : "") + "</span><span>第 " + q.version + " 版</span></div>" +
      '<div class="meta-line tiny muted">累计作答 ' + st.attempts + " 次 · 正确 " + st.correct + " 次" + (st.attempts ? " · 正确率 " + st.accuracy + "%" : "") + (st.ungraded ? " · 待判 " + st.ungraded + " 次" : "") + "</div>" +
      (E.state.notes[q.id] ? '<div class="note-area tiny">' + E.icon("note") + " " + E.esc(E.state.notes[q.id]) + "</div>" : "") +
      "</div>" +
      '<div class="preview-foot"><button class="btn btn-secondary btn-sm" data-act="edit-question" data-id="' + q.id + '"' + (E.can("edit") ? "" : ' disabled title="只读角色不能编辑题目"') + ">" + E.icon("edit") + "编辑</button>" +
        '<button class="btn btn-secondary btn-sm" data-act="toggle-weak" data-id="' + q.id + '">' + (E.isWeak(q) ? "取消薄弱" : "标记薄弱") + "</button>" +
        '<button class="btn btn-primary btn-sm" data-act="practice-one" data-id="' + q.id + '">练这题</button></div>';
  }

  function bankDrafts() {
    const drafts = E.state.drafts;
    return '<div class="panel" style="margin-top:18px"><div class="section-head"><div><div class="section-title">未提交草稿</div><div class="section-note">草稿不计入题库、不参与组卷；提交后进入校对。</div></div><span class="badge">' + drafts.length + " 份</span></div>" +
      (drafts.length ? '<div class="draft-list">' + drafts.map(function (d) {
        return '<div class="draft-item"><div class="grow"><div class="t">' + E.esc(d.stem) + '</div><div class="s">' + E.esc(d.type ? E.TYPE_LABEL[d.type] : "未设题型") + " · " + d.options.length + " 个选项 · " + (d.explanation ? "含解析" : "缺解析") + "</div></div>" +
          '<button class="btn btn-secondary btn-sm" data-act="edit-draft" data-id="' + d.id + '">继续编辑</button>' +
          '<button class="icon-btn" data-act="delete-draft" data-id="' + d.id + '" aria-label="删除草稿">' + E.icon("trash") + "</button></div>";
      }).join("") + "</div>" : '<div class="bank-empty">没有草稿。新建题目时可以先保存草稿。</div>') + "</div>";
  }

  function bankImports() {
    return '<div class="panel" style="margin-top:18px"><div class="section-head"><div><div class="section-title">导入记录</div><div class="section-note">每次导入的可导入数量、缺解析和待修正题都留在这里。</div></div>' +
      '<button class="btn btn-secondary btn-sm" data-act="open-import">' + E.icon("upload") + "再次导入</button></div>" +
      '<div class="history-table">' + (E.state.importHistory.length ? E.state.importHistory.map(function (h) {
        return '<div class="history-row" style="grid-template-columns:minmax(0,1fr) 90px 90px 130px"><div class="h-t"><div class="t">' + E.esc(h.title) + '</div><div class="d">' + E.cnDate(h.date) + '</div></div><div class="mono tiny">' + h.count + ' 题</div><div><span class="badge ' + (h.count ? "badge-ok" : "badge-warn") + '">' + E.esc(h.status) + '</span></div><div class="h-date">' + (h.note ? E.esc(h.note) : "—") +
          (h.failedRaw && h.failedRaw.length ? ' <button class="link-btn" data-act="import-resume" data-id="' + h.id + '">继续修正</button>' : "") + "</div></div>";
      }).join("") : '<div class="bank-empty">还没有导入记录。</div>') + "</div>" +
      '<div class="note" style="padding:14px 18px">' + E.icon("alert") + "<span>目前只能读取粘贴的文本。Excel、PDF 和图片入口会说明暂不支持，不会给出假结果。</span></div></div>";
  }

  const MEMBER_ROLE_LABEL = { owner: "所有者", editor: "编辑者", viewer: "成员（只读）" };
  function bankMembers() {
    const roles = ["owner", "editor", "viewer"];
    return '<div class="panel" style="margin-top:18px"><div class="section-head"><div><div class="section-title">题库成员</div><div class="section-note">这里只展示本机演示成员，不提供真实角色变更；正式成员与权限由服务端管理。</div></div>' +
      '<button class="btn btn-secondary btn-sm" data-act="invite-info">邀请成员</button></div>' +
      '<div>' + E.state.members.map(function (m) {
        return '<div class="member-row"><span class="avatar">' + E.esc(m.name.slice(0, 1)) + '</span><div class="grow"><div class="mn">' + E.esc(m.name) + (m.role === "owner" ? ' <span class="badge">你</span>' : "") + '</div><div class="me">' + E.esc(m.account) + " · " + (MEMBER_ROLE_LABEL[m.role] || m.role) + "</div></div>" +
          '<span class="badge">' + E.esc(MEMBER_ROLE_LABEL[m.role] || m.role) + "</span></div>";
      }).join("") + "</div>" +
      '<div class="note" style="padding:14px 18px">' + E.icon("user") + "<span>成员列表是演示数据，角色选择已移除，避免看起来能改却没有效果。正式产品：所有者 ADMIN、编辑者 EDITOR、成员 MEMBER（只读）；成员管理仅所有者可执行，且权限由服务端判定。</span></div>" +
      '<div class="panel-pad" style="border-top:1px solid var(--border)"><div class="section-title">本机权限预览</div><div class="tiny muted">只切换当前界面的可执行操作，用来验证只读态；不会修改演示成员，也不代表正式权限已完成。</div>' +
        '<div class="seg" role="group" aria-label="本机权限预览">' + roles.map(function (r) {
          return '<button data-preview-role="' + r + '" aria-pressed="' + (E.currentRole() === r) + '">' + MEMBER_ROLE_LABEL[r] + "</button>";
        }).join("") + "</div></div></div>";
  }

  /* ------------------------------------------------------------ bank modal */
  function questionEditor(qid, draft) {
    const LETTERS = "ABCDEF";
    const isNew = !qid && !draft;
    const source = draft || (qid ? E.qById(qid) : null) || {
      type: "single",
      difficulty: "中等",
      chapterId: null,
      bankId: null,
      stem: "",
      options: [{ key: "A", text: "" }, { key: "B", text: "" }, { key: "C", text: "" }, { key: "D", text: "" }],
      answer: [],
      explanation: "",
      source: "手动录入",
      subtype: null,
      tags: [],
      version: 1
    };
    const versions = qid ? (E.state.versions && E.state.versions[qid]) || [] : [];
    const hasObjectiveAttempts = qid && (E.rec(qid).attempts || []).some(function (a) {
      return a.graded && a.subjective !== true && !E.isSubjectiveType(E.qById(qid) ? E.qById(qid).type : "");
    });
    const chapters = E.state.banks.reduce(function (acc, b) {
      b.chapters.forEach(function (c) { acc.push({ bank: b, chapter: c }); });
      return acc;
    }, []);
    const defaultChapter = source.chapterId || (chapters[0] && chapters[0].chapter.id);
    const rawType = source.type || "single";
    const type = rawType === "subjective" ? "essay" : rawType;
    const typeChoices = ["single", "multiple", "judge", "fill", "essay"];
    function optionRow(o, i, checkedKeys) {
      const checked = (checkedKeys || source.answer || []).indexOf(o.key) !== -1;
      return '<div class="editor-option" data-option-row="' + i + '" data-key="' + o.key + '">' +
        '<label class="editor-pick"><input type="checkbox" name="correct" value="' + o.key + '"' + (checked ? " checked" : "") + ' aria-label="选项 ' + o.key + ' 为正确答案"><span class="key">' + o.key + "</span></label>" +
        '<input class="input" name="opt-' + o.key + '" value="' + E.esc(o.text) + '" placeholder="选项 ' + o.key + ' 内容" aria-label="选项 ' + o.key + ' 内容">' +
        "</div>";
    }
    const body =
      '<div class="editor-grid">' +
        '<div class="field"><label class="field-label" for="edType">题型</label><select class="select" id="edType" name="edType">' +
          typeChoices.map(function (t) { return '<option value="' + t + '"' + (type === t ? " selected" : "") + ">" + E.TYPE_LABEL[t] + "</option>"; }).join("") + "</select></div>" +
        '<div class="field"><label class="field-label" for="edDiff">难度</label><select class="select" id="edDiff" name="edDiff">' +
          ["未标注", "简单", "中等", "较难"].map(function (d) { return '<option value="' + d + '"' + ((source.difficulty || "未标注") === d ? " selected" : "") + ">" + d + "</option>"; }).join("") + "</select></div>" +
        '<div class="field wide"><label class="field-label" for="edTags">标签</label><input class="input" id="edTags" name="edTags" value="' + E.esc((source.tags || []).join("，")) + '" placeholder="用逗号分隔，例如：安全带，坠落防护"><span class="hint">标签是正式题库能力；保存后可在题库筛选中使用</span></div>' +
        '<div class="field wide"><label class="field-label" for="edChapter">所属章节</label><select class="select" id="edChapter" name="edChapter">' +
          chapters.map(function (item) { return '<option value="' + item.chapter.id + '" data-bank="' + item.bank.id + '"' + (defaultChapter === item.chapter.id ? " selected" : "") + ">" + E.esc(item.bank.short) + " · " + E.esc(item.chapter.name) + "</option>"; }).join("") + "</select></div>" +
        '<div class="field wide"><label class="field-label" for="edStem">题干</label><textarea class="input" id="edStem" name="edStem" rows="3" placeholder="输入完整题干，可含括号与长材料">' + E.esc(source.stem) + "</textarea></div>" +
      "</div>" +
      '<div class="field" id="edOptionsField"' + (E.isSubjectiveType(type) ? " hidden" : "") + '><div class="row" style="justify-content:space-between"><span class="field-label">选项与正确答案</span><span class="tiny muted">勾选所有正确项；多选须全部选对才得分</span></div>' +
        '<div class="editor-options" id="editorOptions">' + source.options.map(function (o, i) { return optionRow(o, i); }).join("") + "</div>" +
        '<button class="link-btn" id="edAddOption" type="button" style="margin-top:8px">' + E.icon("plus", "icon-sm") + " 添加选项（最多 6 个）</button>" +
        '<div class="note" id="edTypeNote" style="margin-top:8px">' + E.icon("alert") + "<span>切换为判断题会把选项替换为“正确 / 错误”并清空已勾选答案；切换为其他题型会恢复四个空选项。</span></div>" +
      "</div>" +
      '<div class="field"><label class="field-label" for="edExplain">' + (E.isSubjectiveType(type) ? "参考答案" : "解析") + '</label><textarea class="input" id="edExplain" name="edExplain" rows="3" placeholder="' + (E.isSubjectiveType(type) ? "填空题 / 简答题需要参考答案与评分要点；原型不自动判分" : "写明依据；缺失会被质量检查标记为缺解析") + '">' + E.esc(source.explanation || "") + "</textarea></div>" +
      '<div class="editor-note">' + E.icon("shield") + "<span>保存只影响之后的练习；已经开始或交卷的记录仍按当时的题目判分。</span></div>" +
      (versions.length ? '<details class="version-box"><summary>版本历史 · ' + versions.length + " 个旧版本</summary>" +
        versions.slice().reverse().map(function (v) {
          return '<div class="version-row"><div class="grow"><div class="t">第 ' + v.version + " 版 · " + E.cnDate(v.date) + " · " + E.esc(E.TYPE_LABEL[v.type] || v.type || "") + '</div><div class="s">' + E.esc(v.note || "历史版本") + '</div><div class="tiny muted" style="margin-top:4px">答案 ' + (v.answer || []).join("") + " · " + E.esc((v.stem || "").slice(0, 42)) + "…" + ((v.tags || []).length ? " · 标签 " + E.esc(v.tags.join("、")) : "") + "</div></div>" +
            '<button class="btn btn-ghost btn-sm" data-act="restore-version" data-id="' + qid + '" data-version="' + v.version + '">恢复此版本</button></div>';
        }).join("") + "</details>" : "");
    const regradeBlock = (qid && hasObjectiveAttempts)
      ? '<div class="editor-regrade"><div class="tiny muted">这道题已有历史作答。改题干、选项或答案后，可以决定是否按新答案更新当前学习状态：</div>' +
        '<label class="check-line"><input type="checkbox" id="edRegrade"> 按新答案更新当前学习状态（默认不勾选）</label>' +
        '<label class="check-line"><input type="checkbox" id="edRegradeFsrs"> 同时重新计算 FSRS 复习安排（需要每条历史作答的完整快照与真实时间）</label>' +
        '<div class="tiny muted">历史成绩与原判定不会改变；只根据新答案更新当前错题和复习状态。</div></div>'
      : "";
    E.showModalContent({
      title: isNew ? "新建题目" : draft ? "继续编辑草稿" : "编辑题目",
      sub: isNew ? "手动录入一道题；保存后进入题库并可参与组卷。" : "修改会生成新版本，旧版本保留可恢复。",
      size: "wide",
      body: body,
      footer: '<div class="grow"><span class="tiny muted">第 ' + (source.version || 1) + " 版 · " + E.esc(source.source || "手动录入") + "</span></div>" + regradeBlock +
        (isNew || draft ? '<button class="btn btn-secondary" data-act="save-draft">保存草稿</button>' : "") +
        '<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" data-act="save-question" data-id="' + (qid || "") + '" data-draft="' + (draft ? draft.id : "") + '">保存题目</button>',
      onMount: function (node) {
        const typeSel = node.querySelector("#edType");
        const optionsWrap = node.querySelector("#editorOptions");
        const optionsField = node.querySelector("#edOptionsField");
        const explainLabel = node.querySelector('label[for="edExplain"]');
        const readRows = function () {
          return Array.prototype.map.call(node.querySelectorAll("[data-option-row]"), function (row, i) {
            const input = row.querySelector("input[name^=opt-]");
            return { key: row.dataset.key || LETTERS[i], text: input ? input.value : "" };
          });
        };
        const checkedKeys = function () {
          return Array.prototype.filter.call(node.querySelectorAll('input[name="correct"]:checked'), function (el) { return el.value; }).map(function (el) { return el.value; });
        };
        const paint = function (list, checked) {
          optionsWrap.innerHTML = list.map(function (o, i) { return optionRow(o, i, checked); }).join("");
        };
        typeSel.addEventListener("change", function () {
          const current = readRows();
          const checked = checkedKeys();
          if (typeSel.value === "judge") {
            paint([{ key: "A", text: "正确" }, { key: "B", text: "错误" }], []);
          } else if (current.length === 2 && current[0].text === "正确" && current[1].text === "错误") {
            paint([{ key: "A", text: "" }, { key: "B", text: "" }, { key: "C", text: "" }, { key: "D", text: "" }], checked);
          } else {
            const next = current.slice();
            while (next.length < 4) next.push({ key: LETTERS[next.length], text: "" });
            paint(next, checked);
          }
          optionsField.hidden = E.isSubjectiveType(typeSel.value);
          explainLabel.textContent = E.isSubjectiveType(typeSel.value) ? "参考答案" : "解析";
        });
        node.querySelector("#edAddOption").addEventListener("click", function () {
          const current = readRows();
          if (current.length >= LETTERS.length) { E.showToast("最多支持 6 个选项"); return; }
          const checked = checkedKeys();
          current.push({ key: LETTERS[current.length], text: "" });
          paint(current, checked);
        });
      }
    });
  }

  function collectEditor(modal, qid, draftId) {
    const LETTERS = "ABCDEF";
    const type = modal.querySelector("#edType").value;
    const subjective = E.isSubjectiveType(type);
    const diff = modal.querySelector("#edDiff").value;
    const chapterSel = modal.querySelector("#edChapter");
    const chapterId = chapterSel.value;
    const bankId = chapterSel.options[chapterSel.selectedIndex].dataset.bank;
    const stem = modal.querySelector("#edStem").value.trim();
    const explanation = modal.querySelector("#edExplain").value.trim();
    const tagsInput = modal.querySelector("#edTags");
    const tags = (tagsInput ? tagsInput.value : "").split(/[,，、\s]+/).map(function (t) { return t.trim(); }).filter(Boolean);
    const rawOptions = Array.prototype.map.call(modal.querySelectorAll("[data-option-row]"), function (row, i) {
      const input = row.querySelector("input[name^=opt-]");
      return { key: row.dataset.key || LETTERS[i], text: input ? input.value.trim() : "" };
    });
    const keyMap = {};
    const options = subjective ? [] : rawOptions.filter(function (o) { return o.text; }).map(function (o, i) {
      const nextKey = LETTERS[i];
      keyMap[o.key] = nextKey;
      return { key: nextKey, text: o.text };
    });
    const checkedRaw = subjective ? [] : Array.prototype.filter.call(modal.querySelectorAll('input[name="correct"]:checked'), function (el) { return el.value; }).map(function (el) { return el.value; });
    const answers = checkedRaw.map(function (k) { return keyMap[k]; }).filter(Boolean);
    const errors = [];
    if (!stem) errors.push("题干不能为空");
    if (subjective) {
      if (!explanation) errors.push("填空题 / 简答题需要参考答案，否则无法自评");
    } else {
      if (options.length < 2) errors.push("至少需要两个有内容的选项");
      if (!checkedRaw.length) errors.push("至少选择一个正确答案");
      if (checkedRaw.length !== answers.length) errors.push("勾选的正确答案不能是空选项");
      if (new Set(answers).size !== answers.length) errors.push("答案重复：同一选项不能重复计分");
      if (type === "single" && answers.length !== 1) errors.push("单选题只能有一个正确答案");
      if (type === "judge" && (options.length !== 2 || options[0].text !== "正确" || options[1].text !== "错误")) errors.push("判断题必须为“正确 / 错误”两个选项");
      if (type === "judge" && answers.length !== 1) errors.push("判断题只能有一个正确答案");
    }
    return { type, subjective, diff, chapterId, bankId, stem, explanation, options, answers, tags, errors };
  }

  function saveQuestion(modal, qid, draftId) {
    const data = collectEditor(modal, qid, draftId);
    if (data.errors.length) {
      E.showToast(data.errors[0]);
      return;
    }
    const regradeEl = modal.querySelector("#edRegrade");
    const regradeFsrsEl = modal.querySelector("#edRegradeFsrs");
    const doRegrade = Boolean(regradeEl && regradeEl.checked);
    const doFsrs = Boolean(regradeFsrsEl && regradeFsrsEl.checked);
    if (qid) {
      const q = E.qById(qid);
      E.state.versions = E.state.versions || {};
      if (!E.state.versions[qid]) E.state.versions[qid] = [];
      const beforeOptions = JSON.stringify((q.options || []).map(function (o) { return { key: o.key, text: o.text }; }));
      const afterOptions = JSON.stringify(data.options);
      const contentChanged = q.type !== data.type || q.subjective !== data.subjective ||
        q.stem !== data.stem || beforeOptions !== afterOptions ||
        q.answer.join("") !== data.answers.join("") || (q.explanation || "") !== data.explanation;
      // 题干 / 选项 / 答案 / 解析变化才产生新版本；只改章节、难度、标签不升版本。
      if (contentChanged) E.state.versions[qid].push(E.versionSnapshot(q));
      q.type = data.type; q.subtype = data.subjective ? (data.type === "fill" ? "fill" : "essay") : null;
      q.difficulty = data.diff; q.chapterId = data.chapterId; q.bankId = data.bankId;
      q.stem = data.stem; q.options = data.options; q.answer = data.answers; q.explanation = data.explanation;
      q.tags = data.tags; q.subjective = data.subjective;
      if (contentChanged) q.version += 1;
      let regraded = null;
      if (doRegrade) regraded = E.regradeQuestion(qid, { applyReview: doFsrs });
      const fromRunner = E.ui._editFromRunner === qid;
      E.ui._editFromRunner = null;
      E.saveNow(); E.closeModal(); renderBank();
      const regradeText = regraded
        ? "；已按新答案更新当前学习状态 " + regraded.evaluated + " 条，改变 " + regraded.changed + " 条" +
          (doFsrs && !regraded.fsrsReplayed ? "；因历史复习快照或作答时间不完整，未重新计算 FSRS" : "")
        : "；历史记录未改";
      if (fromRunner) {
        E.showToast("已保存题目；本轮仍按开题时的版本显示，下一轮生效" + regradeText);
        E.renderRunner();
      } else E.showToast((contentChanged ? "已保存为第 " + q.version + " 版，旧版本可在详情中恢复" : "已保存章节 / 难度 / 标签；内容未变不升版本") + regradeText);
    } else {
      const id = E.nextId("q");
      const q = {
        id: id, order: E.nextOrder(), bankId: data.bankId, chapterId: data.chapterId, type: data.type,
        subtype: data.subjective ? (data.type === "fill" ? "fill" : "essay") : null,
        difficulty: data.diff,
        stem: data.stem, options: data.options, answer: data.answers, explanation: data.explanation,
        subjective: data.subjective, tags: data.tags, images: [], material: "",
        source: draftId ? "草稿提交" : "手动录入", version: 1
      };
      E.state.questions.push(q);
      if (draftId) E.state.drafts = E.state.drafts.filter(function (d) { return d.id !== draftId; });
      E.ui.bankId = data.bankId; E.ui.bankChapter = "all"; E.ui.bankSelected = id; E.ui.bankTab = "questions";
      E.saveNow(); E.closeModal(); renderBank(); E.showToast("已加入题库 · " + E.state.questions.length + " 题" + (data.explanation ? "" : " · 缺解析已标记"));
    }
  }

  function saveDraft(modal, qid, draftId) {
    const data = collectEditor(modal, qid, draftId);
    if (!data.stem) { E.showToast("草稿至少需要题干"); return; }
    if (draftId) {
      const d = E.state.drafts.find(function (x) { return x.id === draftId; });
      if (d) { d.stem = data.stem; d.options = data.options; d.answer = data.answers; d.explanation = data.explanation; d.type = data.type; d.subtype = data.subjective ? (data.type === "fill" ? "fill" : "essay") : null; d.chapterId = data.chapterId; d.bankId = data.bankId; d.difficulty = data.diff; d.tags = data.tags; }
    } else {
      E.state.drafts.unshift({ id: "d" + Date.now(), stem: data.stem, options: data.options, answer: data.answers, explanation: data.explanation, type: data.type, subtype: data.subjective ? (data.type === "fill" ? "fill" : "essay") : null, chapterId: data.chapterId, bankId: data.bankId, difficulty: data.diff, tags: data.tags });
    }
    E.ui.bankTab = "drafts";
    E.saveNow(); E.closeModal(); renderBank(); E.showToast("草稿已保存，不计入题库");
  }

  /* ------------------------------------------------------------ import modal */
  const SAMPLE_IMPORT = "高处作业前，应检查作业平台的（　）。\nA. 护栏与脚手板\nB. 装饰颜色\nC. 广告标语\nD. 座椅数量\n答案: A\n解析: 作业平台应检查护栏、脚手板、连墙件等防护与结构状态。\n\n安全带应低挂高用。\nA. 正确\nB. 错误\n答案: B\n解析: 安全带应高挂低用，低挂高用会增大坠落距离与冲击。\n\n电气火灾应先切断电源，再使用干粉或二氧化碳灭火器。\nA. 正确\nB. 错误\n答案: A";

  function parseBlock(raw, index, bankId) {
    const lines = raw.split(/\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    const optionRe = /^([A-F])[\.、．:：]\s*(.*)$/;
    const answerIdx = lines.findIndex(function (l) { return /^(答案|正确答案)\s*[:：]/i.test(l); });
    const explainIdx = lines.findIndex(function (l) { return /^(解析|说明|参考答案)\s*[:：]/.test(l); });
    const chapterIdx = lines.findIndex(function (l) { return /^(章节|所属章节|知识点)\s*[:：]/.test(l); });
    const firstOpt = lines.findIndex(function (l) { return optionRe.test(l); });
    let stemEnd = lines.length;
    if (firstOpt !== -1) stemEnd = firstOpt;
    if (answerIdx !== -1 && answerIdx < stemEnd) stemEnd = answerIdx;
    if (explainIdx !== -1 && explainIdx < stemEnd) stemEnd = explainIdx;
    const stemLines = lines.slice(0, stemEnd).filter(function (l) {
      return !/^\s*难度\s*[:：]/.test(l) && !/^(章节|所属章节|知识点)\s*[:：]/.test(l);
    });
    const stem = stemLines.join(" ").trim();
    const diffMatch = raw.match(/(?:^|\n)\s*难度\s*[:：]\s*(简单|中等|较难)/);
    const difficulty = diffMatch ? diffMatch[1] : "";
    const chapterName = chapterIdx !== -1 ? lines[chapterIdx].replace(/^(章节|所属章节|知识点)\s*[:：]\s*/, "").trim() : "";
    const options = [];
    if (firstOpt !== -1) {
      for (let i = firstOpt; i < lines.length; i += 1) {
        if (i === answerIdx || i === explainIdx) break;
        const m = lines[i].match(optionRe);
        if (m) options.push({ key: m[1], text: m[2].trim() });
        else if (options.length) options[options.length - 1].text += (options[options.length - 1].text ? " " : "") + lines[i];
      }
    }
    const answerLine = answerIdx !== -1 ? lines[answerIdx] : "";
    const answerText = answerLine.replace(/^(答案|正确答案)\s*[:：]\s*/i, "");
    let answers = (answerText.toUpperCase().match(/[A-F]/g) || []);
    const judgeMap = { "对": "A", "正确": "A", "√": "A", "是": "A", "错": "B", "错误": "B", "×": "B", "否": "B" };
    if (!answers.length && judgeMap[answerText.trim()]) {
      if (!options.length) {
        options.push({ key: "A", text: "正确" });
        options.push({ key: "B", text: "错误" });
      }
      if (options.length === 2 && options[0].text === "正确" && options[1].text === "错误") {
        answers = [judgeMap[answerText.trim()]];
      }
    }
    let explanation = "";
    if (explainIdx !== -1) {
      explanation = lines.slice(explainIdx).join("\n").replace(/^(解析|说明|参考答案)\s*[:：]\s*/, "").trim();
    }
    const optionKeys = options.map(function (o) { return o.key; });
    const errors = [];
    const isSubjective = !answerLine && !options.length && Boolean(stem);
    if (!stem) errors.push("缺少题干");
    if (!isSubjective) {
      if (options.length < 2) errors.push("选项少于 2 个");
      if (!answerLine) errors.push("缺少答案行（示例：答案: B）");
      if (answerLine && !answers.length) errors.push("答案里没有 A–F 选项");
      if (optionKeys.length !== new Set(optionKeys).size) {
        const seen = {};
        const dup = optionKeys.find(function (k) { if (seen[k]) return true; seen[k] = true; return false; });
        errors.push("选项重复：" + dup);
      }
      if (new Set(answers).size !== answers.length) errors.push("答案重复");
      answers.forEach(function (a) { if (optionKeys.indexOf(a) === -1) errors.push("答案 " + a + " 不在选项中"); });
      if (options.some(function (o) { return !o.text; })) errors.push("有选项内容为空");
      const uniqueTexts = new Set(options.map(function (o) { return o.text; }));
      if (options.length && uniqueTexts.size !== options.length) errors.push("选项内容重复");
    } else if (!explanation) {
      errors.push("主观题需要参考答案");
    }
    let type = "single";
    if (isSubjective) type = "subjective";
    else if (options.length === 2 && options[0].text === "正确" && options[1].text === "错误" && answers.length === 1) type = "judge";
    else if (answers.length > 1) type = "multiple";
    return {
      index: index + 1,
      raw: raw,
      stem: stem,
      options: options,
      answers: answers,
      explanation: explanation,
      type: type,
      difficulty: difficulty,
      chapterName: chapterName,
      chapterId: null,
      chapterSource: chapterName ? "parsed" : null,
      chapterError: "",
      errors: errors,
      missingExplanation: !explanation,
      duplicate: false,
      sameStem: false,
      force: false,
      valid: errors.length === 0
    };
  }

  function parseImport(text, bankId) {
    const blocks = text.split(/\n\s*\n/).map(function (b) { return b.trim(); }).filter(Boolean);
    return blocks.map(function (raw, index) { return parseBlock(raw, index, bankId); });
  }

  function openImport(opts) {
    opts = opts || {};
    const saved = E.state.importDraft;
    const bankId = opts.bankId || (saved && saved.bankId) || E.ui.bankId || E.state.banks[0].id;
    if (!opts.text && saved && (saved.text || (saved.parsed && saved.parsed.length))) {
      E.ui.importState = {
        text: saved.text || "",
        bankId: saved.bankId || bankId,
        difficulty: saved.difficulty || "中等",
        defaultChapterId: saved.defaultChapterId || null,
        parsed: saved.parsed || null,
        filter: saved.filter || "all",
        result: null,
        restored: true
      };
    } else {
      E.ui.importState = {
        text: opts.text || "",
        bankId: bankId,
        difficulty: (saved && saved.difficulty) || "中等",
        defaultChapterId: (saved && saved.defaultChapterId) || null,
        parsed: null,
        filter: "all",
        result: null
      };
    }
    E.ui.bankId = bankId;
    E.navigate("import");
  }

  function importState() {
    if (!E.ui.importState) {
      const saved = E.state.importDraft;
      E.ui.importState = saved
        ? { text: saved.text || "", bankId: saved.bankId, difficulty: saved.difficulty || "中等", defaultChapterId: saved.defaultChapterId || null, parsed: saved.parsed || null, filter: saved.filter || "all", result: null }
        : { text: "", bankId: E.ui.bankId || E.state.banks[0].id, difficulty: "中等", defaultChapterId: null, parsed: null, filter: "all", result: null };
    }
    return E.ui.importState;
  }

  /* P1-5：校对状态写入 state.importDraft，刷新或离开后可以继续。 */
  function persistDraft() {
    const w = E.ui.importState;
    if (!w) return;
    E.state.importDraft = {
      text: w.text || "",
      bankId: w.bankId,
      difficulty: w.difficulty,
      defaultChapterId: w.defaultChapterId || null,
      parsed: w.parsed || null,
      filter: w.filter || "all",
      savedAt: new Date().toISOString()
    };
    E.save();
  }

  function defaultChapterOf(bankId) {
    const w = importState();
    if (w.defaultChapterId) {
      const bank = E.bankById(w.bankId);
      if (bank && bank.chapters.some(function (c) { return c.id === w.defaultChapterId; })) return w.defaultChapterId;
    }
    return null;
  }

  /* P0-4：重复判定用“规范化题干 + 选项 + 答案 + 题库”，同题干不同题单独提示。 */
  function markImportDuplicates(parsed) {
    const w = importState();
    const bank = E.bankById(w.bankId);
    const existing = E.state.questions.filter(function (q) { return q.bankId === w.bankId; });
    const identityMap = {};
    const stemMap = {};
    existing.forEach(function (q) {
      identityMap[E.questionIdentity(q)] = q;
      const key = E.normalizeStem(q.stem);
      if (key) stemMap[key] = q;
    });
    const seenInBatch = {};
    const fallbackChapter = defaultChapterOf(w.bankId);
    parsed.forEach(function (p) {
      p.bankId = w.bankId;
      p.chapterError = "";
      if (p.chapterName) {
        const match = bank && bank.chapters.find(function (c) {
          return E.normalizeStem(c.name) === E.normalizeStem(p.chapterName) || c.name.indexOf(p.chapterName) !== -1 || p.chapterName.indexOf(c.name) !== -1;
        });
        if (match) {
          p.chapterId = match.id;
          if (p.chapterSource !== "user" && p.chapterSource !== "batch") p.chapterSource = "parsed";
        } else if (p.chapterSource !== "user" && p.chapterSource !== "batch") {
          p.chapterId = null;
          p.chapterSource = "unresolved";
          p.chapterError = "未识别的章节「" + p.chapterName + "」";
        }
      } else if (!p.chapterId) {
        p.chapterId = fallbackChapter;
        p.chapterSource = fallbackChapter ? "default" : null;
      }
      const probe = {
        stem: p.stem,
        options: p.options,
        answer: p.answers,
        bankId: w.bankId
      };
      const identity = E.questionIdentity(probe);
      const stemKey = E.normalizeStem(p.stem);
      p.duplicate = Boolean(identityMap[identity] || seenInBatch[identity]);
      p.sameStem = !p.duplicate && Boolean(stemKey && (stemMap[stemKey] || seenInBatch["stem:" + stemKey]));
      p.sameStemName = p.sameStem ? ((identityMap[identity] || {}).stem || "") : "";
      seenInBatch[identity] = true;
      if (stemKey) seenInBatch["stem:" + stemKey] = true;
      p.valid = p.errors.length === 0 && !p.chapterError && Boolean(p.chapterId);
      if (!p.chapterId && !p.chapterError) p.chapterError = "还没有选择章节";
    });
    return parsed;
  }

  function chapterSelectHtml(p, i) {
    const w = importState();
    const bank = E.bankById(w.bankId);
    const chapters = bank ? bank.chapters : [];
    return '<select class="select proof-chapter" data-import-chapter="' + i + '" aria-label="第 ' + (i + 1) + " 题的章节\">" +
      '<option value="">选择章节…</option>' +
      chapters.map(function (c) {
        return '<option value="' + c.id + '"' + (p.chapterId === c.id ? " selected" : "") + ">" + E.esc(c.name) + "</option>";
      }).join("") + "</select>";
  }

  function importRowNew(p, i) {
    const bank = E.bankById(importState().bankId);
    const status = p.duplicate
      ? '<span class="badge badge-warn">同题重复</span>'
      : p.sameStem
        ? '<span class="badge badge-warn">同题干 · 不同题</span>'
        : p.valid ? '<span class="badge badge-ok">可导入</span>' : '<span class="badge badge-bad">待修正</span>';
    const sourceLabel = { parsed: "原文标注", default: "默认章节", batch: "批量设置", user: "手动修正", unresolved: "未识别" }[p.chapterSource] || "未设置";
    const structured =
      '<div class="proof-structured">' +
        '<div class="proof-line"><span class="k">题干</span><span class="v">' + (p.stem ? E.esc(p.stem) : '<span class="warn">—</span>') + "</span></div>" +
        '<div class="proof-line"><span class="k">选项</span><span class="v">' + (p.options.length ? p.options.map(function (o) { return E.esc(o.key + ". " + o.text); }).join("<br>") : '<span class="muted">主观题 · 无选项</span>') + "</span></div>" +
        '<div class="proof-line"><span class="k">答案</span><span class="v">' + (p.type === "subjective" ? '<span class="muted">主观题 · 参考答案见解析</span>' : p.answers.length ? E.esc(p.answers.join("")) : '<span class="warn">—</span>') + " · " + E.esc(E.TYPE_LABEL[p.type] || p.type) + " · " + E.esc(p.difficulty || ("难度未标注 · 按默认「" + (importState().difficulty || "中等") + "」")) + "</span></div>" +
        '<div class="proof-line"><span class="k">章节</span><span class="v">' + chapterSelectHtml(p, i) + ' <span class="tiny muted">' + E.esc(sourceLabel) + (p.chapterName ? " · 原文：" + E.esc(p.chapterName) : "") + "</span></span></div>" +
        '<div class="proof-line"><span class="k">解析</span><span class="v">' + (p.explanation ? E.esc(p.explanation) : '<span class="warn">缺解析</span>') + "</span></div>" +
        (p.chapterError ? '<div class="proof-errors"><span class="bad">' + E.esc(p.chapterError) + "</span></div>" : "") +
        (p.duplicate ? '<div class="proof-errors"><span class="bad">题库里已有同题干、同选项、同答案的题。默认不重复导入。</span></div>' : "") +
        (p.sameStem ? '<div class="proof-errors"><span class="warn">题干相同，但选项或答案不同；这是另一道题，确认后会照常导入。</span></div>' : "") +
        (p.errors.length ? '<div class="proof-errors">' + p.errors.map(function (e) { return '<span class="bad">' + E.esc(e) + "</span>"; }).join("") + "</div>" : "") +
      "</div>";
    return '<article class="proof-row' + (p.valid ? "" : " is-bad") + '" id="imp-row-' + i + '">' +
      '<div class="proof-head"><span class="idx">' + E.pad(p.index) + "</span>" + status +
        (p.missingExplanation && p.type !== "subjective" ? '<span class="badge">缺解析</span>' : "") +
        '<span class="grow"></span>' +
        (p.duplicate ? '<label class="tiny muted row" style="gap:6px"><input type="checkbox" data-import-force="' + i + '"' + (p.force ? " checked" : "") + ">仍然导入</label>" : "") +
        '<span class="tiny muted">' + E.esc(bank ? bank.short : "") + "</span></div>" +
      '<div class="proof-grid">' +
        '<div class="proof-raw"><div class="proof-label">原文</div><pre>' + E.esc(p.raw) + "</pre></div>" +
        '<div class="proof-label-wrap"><div class="proof-label">解析结果</div>' + structured + "</div>" +
      "</div>" +
      (!p.valid ? '<div class="proof-fix"><textarea class="input mono" rows="4" data-fix-text="' + i + '">' + E.esc(p.raw) + "</textarea>" +
        '<button class="btn btn-secondary btn-sm" data-act="import-fix-parse" data-index="' + i + '">重新解析这一题</button></div>' : "") +
    "</article>";
  }

  function renderImportWorkspace() {
    const w = importState();
    if (w.result) { renderImportResult(w); persistDraft(); return; }
    const parsed = w.parsed || [];
    const visible = w.filter === "bad" ? parsed.filter(function (p) { return !p.valid; })
      : w.filter === "duplicate" ? parsed.filter(function (p) { return p.duplicate; })
      : parsed;
    const usable = parsed.filter(function (p) { return p.valid && (!p.duplicate || p.force); });
    const dup = parsed.filter(function (p) { return p.duplicate; });
    const bad = parsed.filter(function (p) { return !p.valid; });
    const sameStem = parsed.filter(function (p) { return p.sameStem; });
    const missing = usable.filter(function (p) { return p.missingExplanation && p.type !== "subjective"; });
    const bank = E.bankById(w.bankId);
    const defaultChapterId = w.defaultChapterId || "";
    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">题库 · 导入</div><h1 class="serif">导入与校对</h1>' +
        '<p>原文和解析结果并排核对；确认前不会写入题库。章节按题目逐条识别，识别不了的必须手动指定，不会默认塞进第一章。</p></div>' +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="nav" data-id="bank">返回题库</button>' +
        '<button class="btn btn-primary" data-act="import-confirm"' + (usable.length ? "" : " disabled") + '>导入可用的 ' + usable.length + " 题</button></div></div>" +
      (w.restored ? '<div class="inline-note">' + E.icon("clock") + "<span>已恢复上次未完成的导入校对；原文、解析结果和章节修正都还在。</span></div>" : "") +
      '<div class="import-workspace">' +
        '<section class="import-source panel panel-pad">' +
          '<div class="section-head"><div><div class="section-title">原文</div><div class="section-note">空行分隔每道题。可写“章节：临边与洞口防护”“难度：较难”；未标注章节的题使用下方默认章节。</div></div></div>' +
          '<div class="seg" role="group" aria-label="导入格式"><button aria-pressed="true">粘贴文本</button><button disabled title="暂不支持">Excel</button><button disabled title="暂不支持">PDF</button><button disabled title="暂不支持">图片</button></div>' +
          '<div class="tiny muted" style="margin-top:8px">Excel、PDF 和图片暂不能直接读取；请先转成文字再粘贴。</div>' +
          '<textarea class="input mono" id="importText" rows="12" placeholder="题干\n章节: 临边与洞口防护\nA. 选项\nB. 选项\n答案: B\n解析: …\n\n（空行分隔下一题）">' + E.esc(w.text) + "</textarea>" +
          '<div class="row wrap" style="gap:12px;margin-top:10px">' +
            '<label class="field" style="margin:0"><span class="field-label">导入到题库</span><select class="select" id="importBank">' +
              E.state.banks.map(function (b) { return '<option value="' + b.id + '"' + (w.bankId === b.id ? " selected" : "") + ">" + E.esc(b.name) + "</option>"; }).join("") + "</select></label>" +
            '<label class="field" style="margin:0"><span class="field-label">默认难度</span><select class="select" id="importDifficulty">' +
              ["未标注", "简单", "中等", "较难"].map(function (d) { return '<option value="' + d + '"' + (w.difficulty === d ? " selected" : "") + ">" + d + "</option>"; }).join("") + "</select></label>" +
            '<label class="field" style="margin:0"><span class="field-label">默认章节</span><select class="select" id="importDefaultChapter">' +
              '<option value="">未设置（必须逐题指定）</option>' +
              (bank ? bank.chapters : []).map(function (c) { return '<option value="' + c.id + '"' + (defaultChapterId === c.id ? " selected" : "") + ">" + E.esc(c.name) + "</option>"; }).join("") + "</select></label>" +
          "</div>" +
          '<div class="row" style="margin-top:12px"><button class="btn btn-primary" data-act="import-parse">解析并预览 ' + E.icon("arrow-right", "icon-sm") + "</button>" +
            '<button class="link-btn" data-act="import-sample">填入示例</button></div>' +
        "</section>" +
        '<section class="import-proof panel">' +
          '<div class="section-head" style="padding:16px 18px 0"><div><div class="section-title">解析与校对</div><div class="section-note">' +
            (parsed.length ? "解析出 " + parsed.length + " 题 · 可导入 " + usable.length + " · 待修正 " + bad.length + " · 重复 " + dup.length + (sameStem.length ? " · 同题干不同题 " + sameStem.length : "") + (missing.length ? " · 缺解析 " + missing.length : "") : "粘贴原文后点“解析并预览”。") +
          "</div></div>" +
          (parsed.length ? '<div class="seg" role="group" aria-label="筛选">' +
            '<button data-act="import-filter" data-filter="all" aria-pressed="' + (w.filter === "all") + '">全部 ' + parsed.length + '</button>' +
            '<button data-act="import-filter" data-filter="bad" aria-pressed="' + (w.filter === "bad") + '">待修正 ' + bad.length + '</button>' +
            '<button data-act="import-filter" data-filter="duplicate" aria-pressed="' + (w.filter === "duplicate") + '">重复 ' + dup.length + "</button></div>" : "") +
          "</div>" +
          (parsed.length ? '<div class="import-batch"><span class="tiny muted">批量设置</span>' +
            '<select class="select" id="importBatchDiff"><option value="">难度</option>' + ["中等", "简单", "较难", "未标注"].map(function (d) { return "<option>" + d + "</option>"; }).join("") + "</select>" +
            '<button class="btn btn-ghost btn-sm" data-act="import-batch-diff">应用到未标注题</button>' +
            '<select class="select" id="importBatchChapter"><option value="">章节</option>' + (bank ? bank.chapters : []).map(function (c) { return '<option value="' + c.id + '">' + E.esc(c.name) + "</option>"; }).join("") + "</select>" +
            '<button class="btn btn-ghost btn-sm" data-act="import-batch-chapter">整批归到该章节</button>' +
            '<span class="grow"></span><span class="tiny muted">重复题默认不导入，可逐题勾选</span></div>' : "") +
          (parsed.length ? '<div class="proof-list">' + (visible.length ? visible.map(function (p) { return importRowNew(p, parsed.indexOf(p)); }).join("") : '<div class="bank-empty">当前筛选下没有题目。</div>') + "</div>" :
            '<div class="import-empty">' + E.icon("upload", "icon-lg") + '<div class="empty-title">还没有解析结果</div><p>在左侧粘贴题目后解析；每道题都会保留原文，方便逐项核对。</p></div>') +
          '<div class="import-foot-bar">' +
            '<span class="tiny muted">可导入 <b>' + usable.length + "</b> · 待修正 <b>" + bad.length + "</b> · 重复 <b>" + dup.length + "</b></span>" +
            '<span class="grow"></span>' +
            (parsed.length && bad.length ? '<button class="link-btn" data-act="import-filter" data-filter="bad">先看待修正</button>' : "") +
            '<button class="btn btn-primary" data-act="import-confirm"' + (usable.length ? "" : " disabled") + ">确认导入</button>" +
          "</div>" +
        "</section>" +
      "</div>";

    const textarea = $("#importText");
    if (textarea) textarea.addEventListener("input", function () {
      w.text = this.value;
      if (w.parsed) { w.parsed = null; }
      w.result = null;
      persistDraft();
    });
    const bankSel = $("#importBank");
    if (bankSel) bankSel.addEventListener("change", function () {
      w.bankId = this.value; w.parsed = null; w.result = null; w.defaultChapterId = null;
      E.ui.bankId = w.bankId;
      persistDraft();
      E.renderImportWorkspace();
    });
    const diffSel = $("#importDifficulty");
    if (diffSel) diffSel.addEventListener("change", function () {
      w.difficulty = this.value;
      persistDraft();
      if (w.parsed) E.renderImportWorkspace();
    });
    const defChapter = $("#importDefaultChapter");
    if (defChapter) defChapter.addEventListener("change", function () {
      w.defaultChapterId = this.value || null;
      if (w.parsed) markImportDuplicates(w.parsed);
      persistDraft();
      E.renderImportWorkspace();
    });
    $$("[data-import-chapter]").forEach(function (sel) {
      sel.addEventListener("change", function () {
        const index = Number(sel.dataset.importChapter);
        const p = w.parsed[index];
        if (!p) return;
        p.chapterId = sel.value || null;
        p.chapterSource = sel.value ? "user" : null;
        p.chapterError = sel.value ? "" : "还没有选择章节";
        p.valid = p.errors.length === 0 && Boolean(p.chapterId);
        persistDraft();
        E.renderImportWorkspace();
      });
    });
    $$("[data-import-force]").forEach(function (box) {
      box.addEventListener("change", function () {
        const index = Number(box.dataset.importForce);
        const p = w.parsed[index];
        if (!p) return;
        p.force = box.checked;
        persistDraft();
        E.renderImportWorkspace();
      });
    });
    persistDraft();
  }

  function renderImportResult(w) {
    const r = w.result;
    const bank = E.bankById(w.bankId);
    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">题库 · 导入完成</div><h1 class="serif">已导入 ' + r.count + " 题</h1>" +
        '<p>已按第 1 版存入「' + E.esc(bank ? bank.short : "") + "」，可以马上练这批题，或回到题库继续校对。</p></div>" +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="nav" data-id="bank">返回题库</button>' +
          (r.qids.length ? '<button class="btn btn-primary" data-act="import-practice">练这批题 · ' + r.qids.length + "</button>" : "") + "</div></div>" +
      '<section class="panel import-result">' +
        '<div class="segmented-summary"><div class="summary-cell"><b>' + r.count + "</b><span>已导入</span></div>" +
          '<div class="summary-cell"><b>' + r.failed + "</b><span>待修正</span></div>" +
          '<div class="summary-cell"><b>' + r.duplicates + "</b><span>重复跳过</span></div>" +
          '<div class="summary-cell"><b>' + r.missing + "</b><span>缺解析</span></div></div>" +
        (r.failed ? '<div class="inline-warn">' + E.icon("alert") + "<span>还有 " + r.failed + " 题没导入。原文和章节选择已保留，可以继续修正后再导入。</span></div>" +
          '<button class="btn btn-secondary" data-act="import-continue-failed">继续处理待修正</button>' : "") +
        '<div class="row wrap" style="margin-top:16px"><button class="btn btn-secondary" data-act="import-new">再导入一批</button>' +
          '<button class="btn btn-ghost" data-act="nav" data-id="bank">查看题库</button></div>' +
      "</section>";
  }

  function parseImportWorkspace() {
    const w = importState();
    const text = w.text.trim();
    if (!text) { E.showToast("先粘贴题目文本"); return; }
    w.parsed = markImportDuplicates(E.parseImport(text, w.bankId));
    w.result = null;
    persistDraft();
    E.renderImportWorkspace();
    E.showToast("解析出 " + w.parsed.length + " 题，确认前不会入库");
  }

  function confirmImport() {
    const w = importState();
    if (!w.parsed) { E.showToast("请先解析并预览"); return; }
    const usable = w.parsed.filter(function (p) { return p.valid && (!p.duplicate || p.force); });
    const missing = usable.filter(function (p) { return p.missingExplanation && p.type !== "subjective"; });
    const failedItems = w.parsed.filter(function (p) { return !p.valid; });
    const duplicates = w.parsed.filter(function (p) { return p.duplicate && !p.force; });
    const bank = E.bankById(w.bankId);
    const qids = [];
    usable.forEach(function (p) {
      const id = E.nextId("q");
      E.state.questions.push({
        id: id, order: E.nextOrder(), bankId: w.bankId, chapterId: p.chapterId, type: p.type,
        difficulty: p.difficulty || w.difficulty || "中等",
        stem: p.stem, options: p.options, answer: p.answers, explanation: p.explanation,
        subjective: p.type === "subjective", images: [], material: "",
        source: "文本导入 · " + E.TODAY, version: 1
      });
      qids.push(id);
    });
    const failedRaw = failedItems.map(function (p) { return p.raw; });
    E.state.importHistory.unshift({
      id: "imp-" + Date.now(), title: "文本导入 · " + (bank ? bank.short : w.bankId),
      count: usable.length, date: E.TODAY, status: usable.length ? "已导入" : "未导入", bankId: w.bankId,
      note: missing.length ? missing.length + " 题缺解析" : failedItems.length ? failedItems.length + " 题待修正" : "全部完整",
      failedRaw: failedRaw
    });
    E.ui.bankId = w.bankId; E.ui.bankTab = "questions";
    w.result = { count: usable.length, failed: failedItems.length, duplicates: duplicates.length, missing: missing.length, qids: qids, failedRaw: failedRaw };
    /* 未导入的题留在草稿里，刷新后还能继续修正。 */
    w.parsed = failedItems;
    w.text = failedRaw.join("\n\n");
    w.filter = "all";
    E.saveNow();
    persistDraft();
    E.renderImportWorkspace();
    E.showToast("已导入 " + usable.length + " 题" + (duplicates.length ? " · 跳过重复 " + duplicates.length + " 题" : "") + (failedItems.length ? " · " + failedItems.length + " 题待修正" : ""));
  }

  function qualityCheck() {
    const missing = E.state.questions.filter(function (q) {
      return !q.explanation && !q.subjective;
    });
    const missingRef = E.state.questions.filter(function (q) { return q.subjective && !q.explanation; });
    const badAnswer = E.state.questions.filter(function (q) {
      return q.answer.some(function (a) { return !q.options.some(function (o) { return o.key === a; }); });
    });
    const dupAnswers = E.state.questions.filter(function (q) { return new Set(q.answer).size !== q.answer.length; });
    const identitySeen = {};
    const dups = [];
    const sameStem = [];
    const stemSeen = {};
    E.state.questions.forEach(function (q) {
      const id = E.questionIdentity(q);
      const stem = E.normalizeStem(q.stem);
      if (identitySeen[id]) dups.push(q); else identitySeen[id] = q;
      if (stem) {
        if (stemSeen[stem] && E.questionIdentity(stemSeen[stem]) !== id) sameStem.push(q);
        else if (!stemSeen[stem]) stemSeen[stem] = q;
      }
    });
    const twoOptionJudge = E.state.questions.filter(function (q) {
      return q.type === "judge" && !(q.options.length === 2 && q.options[0].text === "正确" && q.options[1].text === "错误");
    });
    const issues = [
      { label: "缺解析", items: missing, desc: "缺少解析的客观题会标记为不完整。" },
      { label: "主观题缺参考答案", items: missingRef, desc: "主观题需要参考答案，才能由学习者对照自评；原型不提供人工评判。" },
      { label: "答案选项不存在", items: badAnswer, desc: "标准答案指向了不存在的选项。" },
      { label: "答案重复", items: dupAnswers, desc: "同一个选项在标准答案里出现了多次。" },
      { label: "同题重复", items: dups, desc: "题干、选项、答案和题库都相同的题。" },
      { label: "同题干不同题", items: sameStem, desc: "题干相同但选项或答案不同；需要人工确认是否保留。" },
      { label: "判断题格式异常", items: twoOptionJudge, desc: "判断题应为“正确 / 错误”两个选项。" }
    ];
    E.showModalContent({
      title: "题库质量检查",
      sub: "检查当前 " + E.state.questions.length + " 道题；问题只做标记，不会自动删除。",
      size: "wide",
      body: '<div class="quality-list">' + issues.map(function (issue) {
        return '<div class="quality-row"><div class="grow"><div class="t">' + issue.label + ' <span class="mono tiny">' + issue.items.length + '</span></div><div class="s">' + issue.desc + "</div>" +
          (issue.items.length ? '<div class="tiny muted" style="margin-top:4px">' + issue.items.slice(0, 3).map(function (q) { return E.esc(q.stem.slice(0, 34)) + "…"; }).join(" · ") + "</div>" : "") + "</div>" +
          (issue.items.length ? '<button class="btn btn-secondary btn-sm" data-act="quality-locate" data-id="' + issue.items[0].id + '">定位</button>' : '<span class="badge badge-ok">通过</span>') + "</div>";
      }).join("") + "</div>",
      footer: '<div class="grow tiny muted">改完题目后重新检查即可。</div><button class="btn btn-primary" data-close>完成</button>'
    });
  }

  E.renderHome = renderHome;
  E.renderReview = renderReview;
  E.renderBank = renderBank;
  E.questionEditor = questionEditor;
  E.collectEditor = collectEditor;
  E.saveQuestion = saveQuestion;
  E.saveDraft = saveDraft;
  E.openImport = openImport;
  E.parseImport = parseImport;
  E.markImportDuplicates = markImportDuplicates;
  E.parseImportWorkspace = parseImportWorkspace;
  E.renderImportWorkspace = renderImportWorkspace;
  E.confirmImport = confirmImport;
  E.sampleImport = SAMPLE_IMPORT;
  E.qualityCheck = qualityCheck;
  E.openBankQuestion = function (q) {
    E.ui.bankSelected = q.id; E.ui.bankMobileDetail = true; E.navigate("bank");
  };
})();
