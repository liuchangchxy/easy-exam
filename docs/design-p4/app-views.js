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

  /* ------------------------------------------------------------------ home */
  function renderHome() {
    const sets = E.reviewSets();
    const goal = E.state.goal;
    const bank = E.bankById(goal.bankId);
    const scoped = {
      due: sets.due.filter(function (q) { return q.bankId === goal.bankId; }),
      wrong: sets.wrong.filter(function (q) { return q.bankId === goal.bankId; }),
      weak: sets.weak.filter(function (q) { return q.bankId === goal.bankId; }),
      excluded: sets.excluded.filter(function (q) { return q.bankId === goal.bankId; })
    };
    const otherDue = sets.due.length - scoped.due.length;
    const stats = E.overallStats(goal.bankId);
    const act = E.activityToday();
    const days = E.dayDiff(goal.date);
    const budget = E.ui.homeBudget || 45;
    const rec = E.recommendedPlan(budget, goal.bankId);
    const seq = E.seqInfo(goal.bankId);
    const latest = E.state.mockHistory[0];
    const sessions = E.practiceSessions();
    const mock = E.activeMock();
    const plan = E.state.plan;
    const planTasks = plan && !plan.paused ? E.taskForDate(E.TODAY) : [];
    const planDone = planTasks.filter(function (t) { return t.status === "done"; }).length;
    const weak = E.chapterStats(goal.bankId).filter(function (c) { return c.attempts >= 3 && c.accuracy < 70; }).sort(function (a, b) { return a.accuracy - b.accuracy; }).slice(0, 3);

    const recRows = rec.items.slice(0, 5).map(function (item, i) {
      const q = E.qById(item.qid);
      if (!q) return "";
      const chapter = E.chapterOf(q);
      return '<div class="rec-row">' +
        '<span class="rec-idx">' + E.pad(i + 1) + "</span>" +
        '<span class="rec-body"><span class="rec-stem">' + E.esc(q.stem) + "</span>" +
        '<span class="rec-meta">' + E.esc(chapter ? chapter.name : "") + " · " + E.TYPE_LABEL[q.type] + " · " + E.esc(q.difficulty) + "</span></span>" +
        '<span class="reason-chip">' + reasonLabel(item.reason) + "</span></div>";
    }).join("");

    const continueHtml = sessions.length || mock ? '<div class="continue-list">' +
      (mock ? (function () {
        const rem = Math.max(0, Math.round((mock.deadline - Date.now()) / 1000));
        return '<div class="continue-row"><span class="icon-wrap">' + E.icon("target") + "</span>" +
          '<span class="copy"><span class="t">模考进行中 · ' + E.esc(mock.title) + "</span>" +
          '<span class="s">' + (rem <= 0 ? "已到截止时间，等待收卷" : "剩余 " + E.minutesLabel(rem)) + " · 倒计时不会暂停</span></span>" +
          '<button class="btn btn-secondary btn-sm" data-act="resume-mock">继续</button></div>';
      })() : "") +
      sessions.map(function (s) {
        const total = s.items.length;
        const done = s.mode === "recite"
          ? s.items.filter(function (item) { return item.readDone; }).length
          : s.items.filter(function (item) { return item.submitted; }).length;
        return '<div class="continue-row"><span class="icon-wrap">' + E.icon(s.mode === "recite" ? "book" : "play") + "</span>" +
          '<span class="copy"><span class="t">' + E.esc((E.PRESET_LABEL[s.preset] || "练习") + " · " + (s.mode === "recite" ? "背题" : s.feedback === "delayed" ? "延迟反馈" : "即时反馈")) + "</span>" +
          '<span class="s">' + (s.recorded ? "计入学习记录" : "不计入学习记录") + " · " + (s.mode === "recite" ? "已读 " : "已答 ") + done + " / " + total + " 题</span></span>" +
          '<span class="bar"><i style="width:' + E.pct(done, total) + '%"></i></span>' +
          '<button class="btn btn-secondary btn-sm" data-act="resume-session" data-id="' + s.id + '">继续</button>' +
          '<button class="link-btn" data-act="discard-session" data-id="' + s.id + '">放弃</button></div>';
      }).join("") + "</div>" : "";

    stage.innerHTML =
      '<div class="home-grid"><div class="home-main">' +
        '<section class="hero">' +
          '<div class="hero-kicker"><span class="pill">' + (latest ? E.countdown(goal.date) : "尚未测评") + "</span><span class=\"tiny muted\">" + E.esc(bank.short) + " · 目标 " + goal.target + " 分</span></div>" +
          "<h2>" + (latest ? '今天先做这 ' + rec.qids.length + ' 题' : '先测一次，<span class="br-mobile"><br></span>知道从哪开始') + "</h2>" +
          '<p>' + (latest
            ? "预计 " + rec.minutes + " 分钟，按到期、错题、薄弱和新题的顺序安排。"
            : "完成一次 20 题测评，会得到一次完整成绩和分章节失分，再据此安排每天练什么。") + "</p>" +
          '<div class="reason-row">' +
            (rec.counts.due ? '<span class="reason-chip">到期 <b>' + rec.counts.due + "</b></span>" : "") +
            (rec.counts.wrong ? '<span class="reason-chip">错题 <b>' + rec.counts.wrong + "</b></span>" : "") +
            (rec.counts.weak ? '<span class="reason-chip">薄弱 <b>' + rec.counts.weak + "</b></span>" : "") +
            '<span class="reason-chip">新题 <b>' + rec.counts.new + "</b></span>" +
          "</div>" +
          '<div class="hero-actions">' +
            (latest
              ? '<button class="btn btn-primary btn-lg" data-act="start-today">' + E.icon("play") + "开始今日推荐</button>" +
                '<button class="btn btn-secondary" data-act="start-today-setup">调整范围</button>' +
                '<span class="meta">' + rec.qids.length + " 题 · 约 " + rec.minutes + " 分钟 · 随时可暂停</span>"
              : '<button class="btn btn-primary btn-lg" data-act="open-mock" data-paper="fixed">' + E.icon("target") + "开始 20 题测评</button>" +
                '<button class="btn btn-secondary" data-act="open-setup">直接刷题</button>' +
                '<span class="meta">20 题 · 20 分钟 · 交卷后生成报告</span>') +
          "</div>" +
        "</section>" +
        '<div class="quick-grid">' +
          '<button class="quick-card" data-act="quick" data-id="wrong"><span class="q-top"><span class="q-name">错题攻克</span>' + E.icon("arrow-right") + "</span><span class=\"q-desc\">" + scoped.wrong.length + " 道待清空 · 连续答对 2 次移出</span></button>" +
          '<button class="quick-card" data-act="quick" data-id="weak"><span class="q-top"><span class="q-name">薄弱突破</span>' + E.icon("arrow-right") + "</span><span class=\"q-desc\">" + scoped.weak.length + " 道你标记过的题</span></button>" +
          '<button class="quick-card" data-act="quick" data-id="due"><span class="q-top"><span class="q-name">到期复习</span>' + E.icon("arrow-right") + "</span><span class=\"q-desc\">" + scoped.due.length + " 道今天到期</span></button>" +
          '<button class="quick-card" data-act="quick" data-id="recite"><span class="q-top"><span class="q-name">快速背题</span>' + E.icon("arrow-right") + "</span><span class=\"q-desc\">只看题目与答案，记录读到哪</span></button>" +
        "</div>" +
        continueHtml +
        '<section class="stat-strip">' +
          '<div class="stat"><span class="stat-label">今日作答</span><span class="stat-value">' + act.count + "</span><span class=\"tiny muted\">" + (act.count ? "正确率 " + act.accuracy + "%" : "今天还没有作答") + "</span></div>" +
          '<div class="stat"><span class="stat-label">到期复习</span><span class="stat-value">' + scoped.due.length + "</span><span class=\"tiny muted\">" + (scoped.due.length ? E.dueLabel(E.rec(scoped.due[0].id).card.due) : "今天没有到期题") + "</span></div>" +
          '<div class="stat"><span class="stat-label">目标题库覆盖</span><span class="stat-value">' + stats.covered + "<span class=\"unit\"> / " + stats.total + "</span></span><span class=\"tiny muted\">" + stats.coverage + "% 已作答" + (scoped.excluded.length ? " · 排除 " + scoped.excluded.length + " 题" : "") + "</span></div>" +
          '<div class="stat"><span class="stat-label">近 7 天用时</span><span class="stat-value">' + E.dailyStats(7).reduce(function (s, d) { return s + d.minutes; }, 0) + "<span class=\"unit\"> 分</span></span><span class=\"tiny muted\">按每题实际用时累计</span></div>" +
        "</section>" +
        '<section class="panel rec-panel">' +
          '<div class="section-head"><div><div class="section-title">今日推荐</div><div class="section-note">先到期，再错题和薄弱，最后补没做过的题。</div></div>' +
            '<div class="seg" role="group" aria-label="今日预算">' + [30, 45, 60, 90].map(function (m) {
              return '<button data-budget="' + m + '" aria-pressed="' + (budget === m) + '">' + m + " 分</button>";
            }).join("") + "</div></div>" +
          '<div class="rec-summary"><span><b>' + rec.qids.length + "</b> 题 · 约 <b>" + rec.minutes + "</b> 分钟</span>" +
            '<span class="tiny muted">到期 ' + rec.counts.due + " · 错题 " + rec.counts.wrong + " · 薄弱 " + rec.counts.weak + " · 新题 " + rec.counts.new + "</span></div>" +
          (rec.spentToday ? '<div class="tiny muted">今天已学 ' + rec.spentToday + " 分钟，预算还剩 " + rec.remaining + " 分钟。</div>" : "") +
          (rec.hiddenDue ? '<div class="inline-warn">' + E.icon("alert") + "<span>今天还有 " + rec.hiddenDue + " 道到期题没排进这组；提高预算或单独复习都可以。</span></div>" : "") +
          (otherDue ? '<div class="rec-more tiny muted">另有 ' + otherDue + " 道到期题属于其他题库，不计入当前目标。<button class=\"link-btn\" data-act=\"nav\" data-id=\"review\">去复习查看</button></div>" : "") +
          '<div class="rec-list">' + (recRows || '<div class="bank-empty">当前没有可推荐的题。可以调整范围或先导入题目。</div>') + "</div>" +
          (rec.items.length > 5 ? '<div class="rec-more tiny muted">还有 ' + (rec.items.length - 5) + " 题，会按同样顺序出现在本次练习中。</div>" : "") +
          '<div class="rec-foot"><button class="btn btn-primary" data-act="start-today">开始练习 · ' + rec.minutes + " 分钟</button>" +
            '<button class="btn btn-secondary" data-act="start-today-setup">调整范围</button>' +
            '<span class="grow"></span><button class="link-btn" data-act="nav" data-id="review">查看全部复习题 ' + E.icon("arrow-right", "icon-sm") + "</button></div>" +
        "</section>" +
        '<section class="seq-card panel">' +
          '<div class="section-head"><div><div class="section-title">顺序通刷 · ' + E.esc(bank.short) + '</div><div class="section-note">从第一道没做过的题往后推进，退出后进度仍保留。</div></div>' +
            '<span class="tiny muted mono">' + seq.done + " / " + seq.total + "</span></div>" +
          '<div class="q-meter"><i style="width:' + seq.percent + '%"></i></div>' +
          '<div class="seq-foot"><span class="tiny muted">' + (seq.next ? "下一题：第 " + (seq.done + 1) + " 题 · " + E.esc(seq.next.stem.slice(0, 28)) + "…" : "本题库已按顺序做过一轮") + "</span>" +
            '<span class="row"><button class="btn btn-secondary btn-sm" data-act="seq-reset">重新开始</button>' +
            '<button class="btn btn-primary btn-sm" data-act="seq-continue">' + (seq.done ? "继续顺序" : "开始顺序") + "</button></span></div>" +
        "</section>" +
      "</div>" +
      '<aside class="home-side">' +
        (plan ? '<section class="panel plan-mini">' +
          '<div class="plan-mini-top"><div><div class="section-title">今日计划</div><div class="section-note">' + (plan.paused ? "已暂停 · 核心刷题不受影响" : planDone + " / " + planTasks.length + " 项完成") + "</div></div>" +
            E.ring(planTasks.length ? E.pct(planDone, planTasks.length) : 0) + "</div>" +
          (plan.paused ? '<div class="tiny muted">计划已暂停。恢复后会按剩余日期重排，不覆盖已完成记录。</div>' :
            (planTasks.length ? planTasks.slice(0, 4).map(function (t) {
              return '<div class="task' + (t.status === "done" ? " is-done" : "") + '"><span class="tick">' + (t.status === "done" ? E.icon("check") : "") + "</span><span>" + E.esc(t.title) + "</span></div>";
            }).join("") + (planTasks.length > 4 ? '<div class="tiny muted">另有 ' + (planTasks.length - 4) + " 项，可在学习计划中查看。</div>" : "") : '<div class="tiny muted">今天没有安排任务。</div>')) +
          '<div class="row" style="justify-content:space-between"><button class="link-btn" data-act="nav" data-id="plan">打开学习计划 ' + E.icon("arrow-right", "icon-sm") + "</button>" +
            '<button class="link-btn" data-act="plan-toggle">' + (plan.paused ? "恢复" : "暂停") + "</button></div>" +
        "</section>" : '<section class="panel plan-mini">' +
          '<div class="plan-mini-top"><div><div class="section-title">学习计划</div><div class="section-note">可选 · 不建计划也能使用全部功能</div></div></div>' +
          '<div class="tiny muted">按考试日期、每天可用时间和当前进度安排任务。</div>' +
          '<button class="btn btn-secondary btn-sm" data-act="nav" data-id="plan">生成学习计划</button></section>') +
        '<section class="panel goal-card">' +
          '<div class="goal-head"><div><div class="t">' + E.esc(goal.name) + '</div><div class="d">' + E.cnDate(goal.date) + " · " + E.weekday(goal.date) + " · 及格 " + goal.pass + " 分 · 目标 " + goal.target + " 分</div></div>" + E.icon("target") + "</div>" +
          (latest
            ? '<div class="goal-numbers">' +
                '<div><span class="num">' + latest.score + "<span> / 100</span></span><span class=\"lbl\">最近一次模考</span></div>" +
                '<div><span class="num">' + stats.accuracy + "<span>%</span></span><span class=\"lbl\">目标题库正确率</span></div>" +
                '<div><span class="num">' + stats.coverage + "<span>%</span></span><span class=\"lbl\">目标题库覆盖</span></div>" +
              "</div>"
            : '<div class="goal-numbers">' +
                '<div><span class="num">' + stats.coverage + "<span>%</span></span><span class=\"lbl\">目标题库覆盖</span></div>" +
                '<div><span class="num">' + stats.covered + "<span> / " + stats.total + "</span></span><span class=\"lbl\">已作答</span></div>" +
              "</div>") +
          (latest
            ? '<div class="note">' + E.icon("alert") + "<span>最近一次 " + latest.score + " 分。单次成绩还不能说明稳定达标，多看几次。</span></div>"
            : '<div class="note">' + E.icon("alert") + "<span>还没有模考成绩，先测一次再看得分差距。</span></div>") +
          '<div class="row wrap" style="gap:8px"><button class="btn btn-secondary btn-sm" data-act="open-mock" data-paper="fixed">' + (latest ? "再做一次模考" : "开始 20 题测评") + "</button>" +
            '<button class="btn btn-ghost btn-sm" data-act="edit-goal">切换目标</button></div>' +
        "</section>" +
        '<section class="panel recent-mock">' +
          '<div class="section-head"><div class="section-title">最近模考</div><button class="link-btn" data-act="nav" data-id="mock">全部</button></div>' +
          (E.state.mockHistory.length ? E.state.mockHistory.slice(0, 3).map(function (m) {
            return '<button class="recent-line" data-act="report" data-id="' + m.id + '"><span class="l">' +
              '<span class="t" style="display:block">' + E.esc(m.title) + '</span><span class="d" style="display:block">' + E.cnDate(m.date) + " · " + E.minutesText(m.durationSec) + (m.countsForTrend === false ? " · 不计入趋势" : "") + "</span></span>" +
              '<span class="score">' + m.score + "<span> / " + m.total + "</span></span></button>";
          }).join("") : '<div class="tiny muted">还没有模考记录。</div>') +
        "</section>" +
        '<section class="panel weak-list">' +
          '<div class="section-head"><div><div class="section-title">需要补的章节</div><div class="section-note">按实际正确率排序，和主动标记的薄弱题分开算。</div></div></div>' +
          (weak.length ? weak.map(function (c) {
            return '<button class="weak-row" data-act="chapter-practice" data-bank="' + c.bankId + '" data-chapter="' + c.chapterId + '"><span class="top"><b>' + E.esc(c.name) + '</b><span class="pct">' + c.accuracy + "%</span></span>" +
              '<span class="tiny muted">' + c.attempts + " 次作答 · 覆盖 " + c.coverage + "%</span>" +
              '<span class="bar"><i style="width:' + Math.max(4, c.accuracy) + '%"></i></span></button>';
          }).join("") : '<div class="tiny muted">作答还不够形成章节判断，至少 3 次作答后出现。</div>') +
        "</section>" +
      "</aside></div>";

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

  function renderReview() {
    const sets = E.reviewSets();
    const tab = E.ui.reviewTab;
    let list = sets[tab].slice();
    const query = E.ui.reviewQuery.trim();
    const bankFilter = E.ui.reviewBank;
    if (query) list = list.filter(function (q) { return q.stem.indexOf(query) !== -1; });
    if (bankFilter !== "all") list = list.filter(function (q) { return q.bankId === bankFilter; });
    const selected = E.ui.reviewSel;
    if (selected.size) {
      const visible = new Set(list.map(function (q) { return q.id; }));
      Array.from(selected).forEach(function (id) { if (!visible.has(id)) selected.delete(id); });
    }
    const counts = { due: sets.due.length, wrong: sets.wrong.length, weak: sets.weak.length, excluded: sets.excluded.length };
    const meta = TAB_META[tab];

    const rows = list.map(function (q) {
      const st = E.statsOf(q.id);
      const card = E.rec(q.id).card;
      const open = E.ui.reviewOpen.has(q.id);
      const chapter = E.chapterOf(q);
      const checked = selected.has(q.id);
      const due = tab === "due" && card ? E.dueLabel(card.due) : tab === "excluded" ? "排除于 " + E.cnDate(E.rec(q.id).excludedAt || E.TODAY) : "累计 " + st.attempts + " 次 · 正确 " + st.correct + " 次";
      const detail =
        '<div class="options">' + q.options.map(function (o) {
          return '<div class="opt' + (q.answer.indexOf(o.key) !== -1 ? " is-correct" : "") + '"><b>' + o.key + ".</b> " + E.esc(o.text) + "</div>";
        }).join("") + "</div>" +
        '<div class="explain">' + (q.explanation ? E.esc(q.explanation) : '<span class="warn">本题缺解析，题库质量检查中标记为不完整。</span>') + "</div>" +
        '<div class="acts">' +
          '<button class="btn btn-secondary btn-sm" data-act="practice-one" data-id="' + q.id + '">练这一题</button>' +
          '<button class="btn btn-ghost btn-sm" data-act="toggle-weak" data-id="' + q.id + '">' + (E.isWeak(q) ? "取消薄弱" : "标记薄弱") + "</button>" +
          (tab === "excluded"
            ? '<button class="btn btn-ghost btn-sm" data-act="restore" data-id="' + q.id + '">恢复到练习</button>'
            : '<button class="btn btn-ghost btn-sm" data-act="exclude" data-id="' + q.id + '">排除</button>') +
          '<span class="grow"></span><span class="tiny muted">' + (card ? "下次复习 " + E.cnDate(card.due) + " · 间隔约 " + card.stability.toFixed(1) + " 天" : "还没有复习安排") + "</span>" +
        "</div>";
      return '<div class="review-item' + (open ? " is-open" : "") + '" data-qid="' + q.id + '">' +
        '<div class="review-row" data-act="review-toggle" data-id="' + q.id + '" role="button" tabindex="0">' +
          '<span class="check" role="checkbox" aria-checked="' + checked + '" data-check="' + q.id + '" tabindex="0" aria-label="选择题目">' + (checked ? E.icon("check") : "") + "</span>" +
          '<span class="body"><span class="stem">' + E.esc(q.stem) + "</span>" +
            '<span class="meta-line">' + typeBadge(q) + '<span>' + E.esc(chapter ? chapter.name : "") + "</span><span>·</span><span>" + due + "</span>" +
            (st.attempts ? '<span>·</span><span>正确率 ' + st.accuracy + "%</span>" : "") + "</span></span>" +
          '<span class="side">' + statusBadges(q) + E.icon("chevron-down", "toggle-icon icon-sm") + "</span>" +
        "</div>" +
        '<div class="review-detail">' + detail + "</div></div>";
    }).join("");

    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">复习</div><h1 class="serif">' + meta.title + "</h1><p>" + meta.desc.replace(/。$/, "") + "，共 " + list.length + " 题。</p></div>" +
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
        '<span class="tiny muted grow">' + (tab === "excluded" ? "恢复后重新进入练习与统计" : "展开可看答案和解析；勾选后可批量处理") + "</span>" +
      "</div>" +
      (selected.size ? '<div class="batch-bar"><span>已选 <b>' + selected.size + '</b> 题</span><span class="grow"></span>' +
        '<button class="btn btn-sm" data-act="review-selected-practice">练习所选</button>' +
        (tab === "wrong" ? '<button class="btn btn-sm" data-act="review-bulk-clear">清空所选错题</button>' : "") +
        (tab === "excluded" ? "" : '<button class="btn btn-sm" data-act="review-bulk-exclude">排除所选</button>') +
        '<button class="btn btn-sm" data-act="review-clear-selection">取消选择</button></div>' : "") +
      (list.length ? '<div class="review-list">' + rows + "</div>" : emptyState("refresh", "这里现在没有题", tab === "due" ? "今天没有到期题。练习中答错的题会自动进入复习。" : "换个集合，或清除搜索和题库筛选。", '<button class="btn btn-secondary" data-act="nav" data-id="home">回到今日推荐</button>'));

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
    if (bankSel) bankSel.addEventListener("change", function () { E.ui.reviewBank = bankSel.value; renderReview(); });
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
    const tabs = [["questions", "题目"], ["drafts", "草稿"], ["imports", "导入记录"], ["members", "成员"]];
    let body = "";
    if (E.ui.bankTab === "questions") body = bankQuestions();
    else if (E.ui.bankTab === "drafts") body = bankDrafts();
    else if (E.ui.bankTab === "imports") body = bankImports();
    else body = bankMembers();
    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">题库</div><h1 class="serif">题库</h1>' +
        '<p>当前 ' + E.state.questions.length + " 道演示题 · 不是真实考试原题 · 可搜索、编辑和导入。</p></div>" +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="quality-check">' + E.icon("shield") + '质量检查</button>' +
        '<button class="btn btn-secondary" data-act="open-import">' + E.icon("upload") + "导入题目</button>" +
        '<button class="btn btn-primary" data-act="new-question">' + E.icon("plus") + "新建题目</button></div></div>" +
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
    const search = $("#bankSearch");
    if (search) search.addEventListener("input", function () {
      E.ui.bankQuery = search.value; renderBank();
      const next = $("#bankSearch");
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    });
    const typeSel = $("#bankType");
    if (typeSel) typeSel.addEventListener("change", function () { E.ui.bankType = typeSel.value; renderBank(); });
    const mobileBank = $("#bankMobile");
    if (mobileBank) mobileBank.addEventListener("change", function () {
      E.ui.bankId = mobileBank.value; E.ui.bankChapter = "all"; E.ui.bankSelected = E.firstQuestionOfBank(E.ui.bankId); renderBank();
    });
    const diffSel = $("#bankDifficulty");
    if (diffSel) diffSel.addEventListener("change", function () { E.ui.bankDifficulty = diffSel.value; renderBank(); });
    on("[data-bank-back]", "click", function () { E.ui.bankMobileDetail = false; renderBank(); });
    $$("[data-bank-preview-pane] .p-opt").forEach(function () {});
  }

  function bankQuestions() {
    const bank = E.bankById(E.ui.bankId) || E.state.banks[0];
    const bankQuestions = E.state.questions.filter(function (q) { return q.bankId === bank.id; });
    let list = bankQuestions.filter(function (q) {
      if (E.ui.bankChapter !== "all" && q.chapterId !== E.ui.bankChapter) return false;
      if (E.ui.bankType !== "all" && q.type !== E.ui.bankType) return false;
      if (E.ui.bankDifficulty !== "all" && q.difficulty !== E.ui.bankDifficulty) return false;
      if (E.ui.bankQuery && q.stem.indexOf(E.ui.bankQuery) === -1) return false;
      return true;
    });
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
          (E.isWrong(q) ? " · 错题" : "") + (E.isWeak(q) ? " · 薄弱" : "") + (E.isExcluded(q) ? " · 已排除" : "") + "</span></span>" +
        '<span class="tp">' + E.TYPE_LABEL[q.type] + '</span><span class="df">' + (q.explanation ? '<span class="badge badge-ok">完整</span>' : '<span class="badge badge-warn">缺解析</span>') + "</span></button>";
    }).join("");
    const preview = selected ? bankPreview(selected) : '<div class="preview-empty">' + E.icon("file", "icon-lg") + "<span>从左侧选择一道题查看详情</span></div>";
    return '<div class="bank-layout' + (E.ui.bankMobileDetail ? " show-detail" : "") + '">' +
      '<aside class="bank-tree"><div class="tree-head"><span class="t">题库</span><span class="n">' + E.state.questions.length + " 题</span></div>" + bankTree +
        '<div class="tree-foot"><span>数据来源：' + E.esc(E.state.dataNote) + "</span>" +
        '<button class="link-btn" data-act="open-import">导入补充题 ' + E.icon("arrow-right", "icon-sm") + "</button></div></aside>" +
      '<section class="bank-list"><div class="bank-list-head">' +
        '<label class="search-inline grow">' + E.icon("search") + '<input id="bankSearch" type="search" placeholder="搜索题干…" value="' + E.esc(E.ui.bankQuery) + '" aria-label="搜索题目"></label>' +
        '<select class="select mobile-bank" id="bankMobile" aria-label="切换题库">' + E.state.banks.map(function (b) {
          return '<option value="' + b.id + '"' + (b.id === bank.id ? " selected" : "") + ">" + E.esc(b.short) + "</option>";
        }).join("") + "</select>" +
        '<select class="select" id="bankType" aria-label="题型筛选"><option value="all">全部题型</option>' +
          ["single", "multiple", "judge"].map(function (t) { return '<option value="' + t + '"' + (E.ui.bankType === t ? " selected" : "") + ">" + E.TYPE_LABEL[t] + "</option>"; }).join("") + "</select>" +
        '<select class="select" id="bankDifficulty" aria-label="难度筛选"><option value="all">全部难度</option>' +
          ["简单", "中等", "较难"].map(function (d) { return '<option value="' + d + '"' + (E.ui.bankDifficulty === d ? " selected" : "") + ">" + d + "</option>"; }).join("") + "</select>" +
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
      '<div class="p-options">' + q.options.map(function (o) {
        return '<div class="p-opt' + (q.answer.indexOf(o.key) !== -1 ? " is-correct" : "") + '"><b>' + o.key + ".</b> " + E.esc(o.text) + (q.answer.indexOf(o.key) !== -1 ? " ✓" : "") + "</div>";
      }).join("") + "</div>" +
      '<div class="p-explain">' + (q.explanation ? E.esc(q.explanation) : '<span class="warn">缺解析：题库质量检查会标记为不完整。</span>') + "</div>" +
      '<div class="p-src"><span>' + E.esc(q.source) + " · " + E.esc(chapter ? chapter.name : "") + "</span><span>第 " + q.version + " 版</span></div>" +
      '<div class="meta-line tiny muted">累计作答 ' + st.attempts + " 次 · 正确 " + st.correct + " 次" + (st.attempts ? " · 正确率 " + st.accuracy + "%" : "") + "</div>" +
      (E.state.notes[q.id] ? '<div class="note-area tiny">' + E.icon("note") + " " + E.esc(E.state.notes[q.id]) + "</div>" : "") +
      "</div>" +
      '<div class="preview-foot"><button class="btn btn-secondary btn-sm" data-act="edit-question" data-id="' + q.id + '">' + E.icon("edit") + "编辑</button>" +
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

  function bankMembers() {
    return '<div class="panel" style="margin-top:18px"><div class="section-head"><div><div class="section-title">题库成员</div><div class="section-note">成员和角色只保存在本机，不会同步到其他设备。</div></div>' +
      '<button class="btn btn-secondary btn-sm" data-act="invite-info">邀请成员</button></div>' +
      '<div>' + E.state.members.map(function (m) {
        return '<div class="member-row"><span class="avatar">' + E.esc(m.name.slice(0, 1)) + '</span><div class="grow"><div class="mn">' + E.esc(m.name) + (m.role === "owner" ? ' <span class="badge">你</span>' : "") + '</div><div class="me">' + E.esc(m.account) + "</div></div>" +
          '<select class="select role-select" data-role="' + m.id + '" aria-label="成员角色"><option value="owner"' + (m.role === "owner" ? " selected" : "") + '>所有者</option><option value="editor"' + (m.role === "editor" ? " selected" : "") + '>编辑</option><option value="viewer"' + (m.role === "viewer" ? " selected" : "") + ">只读</option></select></div>";
      }).join("") + "</div>" +
      '<div class="note" style="padding:14px 18px">' + E.icon("user") + "<span>邀请暂未开放；可以先调整已有成员的角色。</span></div></div>";
  }

  /* ------------------------------------------------------------ bank modal */
  function questionEditor(qid, draft) {
    const isNew = !qid && !draft;
    const source = draft || (qid ? E.qById(qid) : null);
    if (!source) return;
    const versions = qid ? (E.state.versions && E.state.versions[qid]) || [] : [];
    const chapters = E.state.banks.reduce(function (acc, b) {
      b.chapters.forEach(function (c) { acc.push({ bank: b, chapter: c }); });
      return acc;
    }, []);
    const type = source.type || "single";
    function optionRow(o, i) {
      return '<div class="editor-option" data-option-row="' + i + '">' +
        '<label class="editor-pick"><input type="checkbox" name="correct" value="' + o.key + '"' + (source.answer.indexOf(o.key) !== -1 ? " checked" : "") + ' aria-label="选项 ' + o.key + ' 为正确答案"><span class="key">' + o.key + "</span></label>" +
        '<input class="input" name="opt-' + o.key + '" value="' + E.esc(o.text) + '" placeholder="选项 ' + o.key + ' 内容" aria-label="选项 ' + o.key + ' 内容">' +
        "</div>";
    }
    const body =
      '<div class="editor-grid">' +
        '<div class="field"><label class="field-label" for="edType">题型</label><select class="select" id="edType" name="edType">' +
          ["single", "multiple", "judge"].map(function (t) { return '<option value="' + t + '"' + (type === t ? " selected" : "") + ">" + E.TYPE_LABEL[t] + "</option>"; }).join("") + "</select></div>" +
        '<div class="field"><label class="field-label" for="edDiff">难度</label><select class="select" id="edDiff" name="edDiff">' +
          ["简单", "中等", "较难"].map(function (d) { return '<option value="' + d + '"' + (source.difficulty === d ? " selected" : "") + ">" + d + "</option>"; }).join("") + "</select></div>" +
        '<div class="field wide"><label class="field-label" for="edChapter">所属章节</label><select class="select" id="edChapter" name="edChapter">' +
          chapters.map(function (item) { return '<option value="' + item.chapter.id + '" data-bank="' + item.bank.id + '"' + (source.chapterId === item.chapter.id ? " selected" : "") + ">" + E.esc(item.bank.short) + " · " + E.esc(item.chapter.name) + "</option>"; }).join("") + "</select></div>" +
        '<div class="field wide"><label class="field-label" for="edStem">题干</label><textarea class="input" id="edStem" name="edStem" rows="3" placeholder="输入完整题干，可含括号与长材料">' + E.esc(source.stem) + "</textarea></div>" +
      "</div>" +
      '<div class="field"><div class="row" style="justify-content:space-between"><span class="field-label">选项与正确答案</span><span class="tiny muted">勾选所有正确项；多选须全部选对才得分</span></div>' +
        '<div class="editor-options" id="editorOptions">' + source.options.map(optionRow).join("") + "</div>" +
        (type === "judge" ? '<div class="note" style="margin-top:8px">' + E.icon("alert") + "<span>判断题固定为“正确 / 错误”两个选项，答案唯一。切换题型会重置选项。</span></div>" : "") +
      "</div>" +
      '<div class="field"><label class="field-label" for="edExplain">解析</label><textarea class="input" id="edExplain" name="edExplain" rows="3" placeholder="写明依据；缺失会被质量检查标记为缺解析">' + E.esc(source.explanation || "") + "</textarea></div>" +
      '<div class="editor-note">' + E.icon("shield") + "<span>保存只影响之后的练习；已经开始或交卷的记录仍按当时的题目判分。</span></div>" +
      (versions.length ? '<details class="version-box"><summary>版本历史 · ' + versions.length + " 个旧版本</summary>" +
        versions.slice().reverse().map(function (v) {
          return '<div class="version-row"><div class="grow"><div class="t">第 ' + v.version + " 版 · " + E.cnDate(v.date) + '</div><div class="s">' + E.esc(v.note || "历史版本") + '</div><div class="tiny muted" style="margin-top:4px">答案 ' + v.answer.join("") + " · " + E.esc(v.stem.slice(0, 42)) + "…</div></div>" +
            '<button class="btn btn-ghost btn-sm" data-act="restore-version" data-id="' + qid + '" data-version="' + v.version + '">恢复此版本</button></div>';
        }).join("") + "</details>" : "");
    E.showModalContent({
      title: isNew ? "新建题目" : draft ? "继续编辑草稿" : "编辑题目",
      sub: isNew ? "手动录入一道题；保存后进入题库并可参与组卷。" : "修改会生成新版本，旧版本保留可恢复。",
      size: "wide",
      body: body,
      footer: '<div class="grow"><span class="tiny muted">第 ' + (source.version || 1) + " 版 · " + E.esc(source.source || "手动录入") + "</span></div>" +
        (isNew || draft ? '<button class="btn btn-secondary" data-act="save-draft">保存草稿</button>' : "") +
        '<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" data-act="save-question" data-id="' + (qid || "") + '" data-draft="' + (draft ? draft.id : "") + '">保存题目</button>',
      onMount: function (node) {
        const typeSel = node.querySelector("#edType");
        typeSel.addEventListener("change", function () {
          const optionsWrap = node.querySelector("#editorOptions");
          const current = Array.prototype.map.call(node.querySelectorAll("[name^=opt-]"), function (input, i) {
            return { key: "ABCD"[i], text: input.value };
          });
          let next;
          if (typeSel.value === "judge") next = [{ key: "A", text: "正确" }, { key: "B", text: "错误" }];
          else if (current.length === 2) next = [{ key: "A", text: current[0].text || "" }, { key: "B", text: current[1].text || "" }, { key: "C", text: "" }, { key: "D", text: "" }];
          else next = current.slice(0, 4);
          optionsWrap.innerHTML = next.map(optionRow).join("");
          const hint = node.querySelector(".editor-note");
          if (hint) hint.innerHTML = E.icon("shield") + "<span>保存只影响之后的练习；已经开始或交卷的记录仍按当时的题目判分。</span>";
        });
        node.querySelectorAll("[data-version]").forEach(function () {});
      }
    });
  }

  function collectEditor(modal, qid, draftId) {
    const type = modal.querySelector("#edType").value;
    const diff = modal.querySelector("#edDiff").value;
    const chapterSel = modal.querySelector("#edChapter");
    const chapterId = chapterSel.value;
    const bankId = chapterSel.options[chapterSel.selectedIndex].dataset.bank;
    const stem = modal.querySelector("#edStem").value.trim();
    const explanation = modal.querySelector("#edExplain").value.trim();
    const options = Array.prototype.map.call(modal.querySelectorAll("[data-option-row]"), function (row, i) {
      const input = row.querySelector("input[name^=opt-]");
      return { key: "ABCD"[i], text: input.value.trim() };
    });
    const answers = Array.prototype.filter.call(modal.querySelectorAll('input[name="correct"]:checked'), function (el) { return el.value; }).map(function (el) { return el.value; });
    const errors = [];
    if (!stem) errors.push("题干不能为空");
    if (options.filter(function (o) { return o.text; }).length < 2) errors.push("至少需要两个有内容的选项");
    if (!answers.length) errors.push("至少选择一个正确答案");
    if (new Set(answers).size !== answers.length) errors.push("答案重复：同一选项不能重复计分");
    if (type === "single" && answers.length !== 1) errors.push("单选题只能有一个正确答案");
    if (type === "judge" && (options.length !== 2 || options[0].text !== "正确" || options[1].text !== "错误")) errors.push("判断题必须为“正确 / 错误”两个选项");
    if (type === "judge" && answers.length !== 1) errors.push("判断题只能有一个正确答案");
    return { type, diff, chapterId, bankId, stem, explanation, options, answers, errors };
  }

  function saveQuestion(modal, qid, draftId) {
    const data = collectEditor(modal, qid, draftId);
    if (data.errors.length) {
      E.showToast(data.errors[0]);
      return;
    }
    if (qid) {
      const q = E.qById(qid);
      E.state.versions = E.state.versions || {};
      if (!E.state.versions[qid]) E.state.versions[qid] = [];
      E.state.versions[qid].push({
        version: q.version,
        date: E.TODAY,
        stem: q.stem,
        options: q.options.map(function (o) { return { key: o.key, text: o.text }; }),
        answer: q.answer.slice(),
        explanation: q.explanation,
        type: q.type,
        difficulty: q.difficulty,
        bankId: q.bankId,
        chapterId: q.chapterId,
        note: "编辑前版本"
      });
      q.type = data.type; q.difficulty = data.diff; q.chapterId = data.chapterId; q.bankId = data.bankId;
      q.stem = data.stem; q.options = data.options; q.answer = data.answers; q.explanation = data.explanation;
      q.version += 1;
      E.saveNow(); E.closeModal(); renderBank(); E.showToast("已保存为第 " + q.version + " 版，旧版本可在详情中恢复");
    } else {
      const nextId = "q" + (E.state.questions.length + 1);
      const q = {
        id: nextId, bankId: data.bankId, chapterId: data.chapterId, type: data.type, difficulty: data.diff,
        stem: data.stem, options: data.options, answer: data.answers, explanation: data.explanation,
        source: draftId ? "草稿提交" : "手动录入", version: 1
      };
      E.state.questions.push(q);
      if (draftId) E.state.drafts = E.state.drafts.filter(function (d) { return d.id !== draftId; });
      E.ui.bankId = data.bankId; E.ui.bankChapter = "all"; E.ui.bankSelected = nextId; E.ui.bankTab = "questions";
      E.saveNow(); E.closeModal(); renderBank(); E.showToast("已加入题库 · " + E.state.questions.length + " 题" + (data.explanation ? "" : " · 缺解析已标记"));
    }
  }

  function saveDraft(modal, qid, draftId) {
    const data = collectEditor(modal, qid, draftId);
    if (!data.stem) { E.showToast("草稿至少需要题干"); return; }
    if (draftId) {
      const d = E.state.drafts.find(function (x) { return x.id === draftId; });
      if (d) { d.stem = data.stem; d.options = data.options; d.answer = data.answers; d.explanation = data.explanation; d.type = data.type; d.chapterId = data.chapterId; d.difficulty = data.diff; }
    } else {
      E.state.drafts.unshift({ id: "d" + Date.now(), stem: data.stem, options: data.options, answer: data.answers, explanation: data.explanation, type: data.type, chapterId: data.chapterId, difficulty: data.diff });
    }
    E.state.bankTab = "drafts";
    E.saveNow(); E.closeModal(); renderBank(); E.showToast("草稿已保存，不计入题库");
  }

  /* ------------------------------------------------------------ import modal */
  const SAMPLE_IMPORT = "高处作业前，应检查作业平台的（　）。\nA. 护栏与脚手板\nB. 装饰颜色\nC. 广告标语\nD. 座椅数量\n答案: A\n解析: 作业平台应检查护栏、脚手板、连墙件等防护与结构状态。\n\n安全带应低挂高用。\nA. 正确\nB. 错误\n答案: B\n解析: 安全带应高挂低用，低挂高用会增大坠落距离与冲击。\n\n电气火灾应先切断电源，再使用干粉或二氧化碳灭火器。\nA. 正确\nB. 错误\n答案: A";

  function parseBlock(raw, index, bankId) {
    const lines = raw.split(/\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    const optionRe = /^([A-F])[\.、．:：]\s*(.*)$/;
    const answerIdx = lines.findIndex(function (l) { return /^(答案|正确答案)\s*[:：]/i.test(l); });
    const explainIdx = lines.findIndex(function (l) { return /^(解析|说明)\s*[:：]/.test(l); });
    const firstOpt = lines.findIndex(function (l) { return optionRe.test(l); });
    let stemEnd = lines.length;
    if (firstOpt !== -1) stemEnd = firstOpt;
    if (answerIdx !== -1 && answerIdx < stemEnd) stemEnd = answerIdx;
    if (explainIdx !== -1 && explainIdx < stemEnd) stemEnd = explainIdx;
    const stem = lines.slice(0, stemEnd).join(" ").trim();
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
      explanation = lines.slice(explainIdx).join("\n").replace(/^(解析|说明)\s*[:：]\s*/, "").trim();
    }
    const optionKeys = options.map(function (o) { return o.key; });
    const errors = [];
    if (!stem) errors.push("缺少题干");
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
    let type = "single";
    if (options.length === 2 && options[0].text === "正确" && options[1].text === "错误" && answers.length === 1) type = "judge";
    else if (answers.length > 1) type = "multiple";
    return {
      index: index + 1,
      raw: raw,
      stem: stem,
      options: options,
      answers: answers,
      explanation: explanation,
      type: type,
      errors: errors,
      missingExplanation: !explanation,
      valid: errors.length === 0
    };
  }

  function parseImport(text, bankId) {
    const blocks = text.split(/\n\s*\n/).map(function (b) { return b.trim(); }).filter(Boolean);
    return blocks.map(function (raw, index) { return parseBlock(raw, index, bankId); });
  }

  function openImport(opts) {
    opts = opts || {};
    const bankId = E.ui.bankId || E.state.banks[0].id;
    let parsed = null;
    let format = "text";
    E.showModalContent({
      title: "导入题目",
      sub: "空行分隔每道题，逐题核对原文和解析结果；有问题的题可以改好再导入。",
      size: "wide",
      body:
        '<div class="row wrap" style="gap:8px;margin-bottom:12px"><div class="seg" role="group" aria-label="导入格式">' +
          '<button data-import-format="text" aria-pressed="true">粘贴文本</button><button data-import-format="xlsx" aria-pressed="false">Excel</button><button data-import-format="pdf" aria-pressed="false">PDF</button><button data-import-format="image" aria-pressed="false">图片 OCR</button></div>' +
          '<span class="tiny muted">目前只支持粘贴文本；其他格式请先转成文字。</span></div>' +
        '<div id="formatNote" class="inline-warn" hidden></div>' +
        '<div class="field"><div class="row" style="justify-content:space-between"><label class="field-label" for="importText">题目文本</label><button class="link-btn" id="importSample">填入示例</button></div>' +
          '<textarea class="input mono" id="importText" rows="9" placeholder="题干\nA. 选项\nB. 选项\n答案: B\n解析: …\n\n（空行分隔下一题）">' + E.esc(opts.text || "") + "</textarea></div>" +
        '<div class="row wrap" style="gap:12px;margin-top:10px"><label class="field" style="margin:0"><span class="field-label">导入到题库</span><select class="select" id="importBank">' +
          E.state.banks.map(function (b) { return '<option value="' + b.id + '"' + (bankId === b.id ? " selected" : "") + ">" + E.esc(b.name) + "</option>"; }).join("") + "</select></label>" +
          '<button class="btn btn-secondary" data-act="import-parse" style="align-self:flex-end">解析并预览</button></div>' +
        '<div id="importPreview" class="import-preview"><div class="bank-empty">解析后在这里逐题核对，确认前不会加入题库。</div></div>',
      footer: '<div class="grow"><span class="tiny muted" id="importFootNote">有问题的题会列在预览里，可以逐题修正。</span></div><button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" data-act="import-confirm" disabled>确认导入</button>',
      onMount: function (node) {
        const textarea = node.querySelector("#importText");
        const invalidate = function () {
          if (!E.ui._import || !E.ui._import.parsed) return;
          E.ui._import.parsed = null;
          node.querySelector("#importPreview").innerHTML = '<div class="bank-empty">原文已修改，请重新解析后再确认导入。</div>';
          const confirm = node.querySelector('[data-act="import-confirm"]');
          if (confirm) confirm.disabled = true;
        };
        textarea.addEventListener("input", invalidate);
        node.querySelector("#importSample").addEventListener("click", function () {
          textarea.value = SAMPLE_IMPORT;
          invalidate();
        });
        node.querySelector("#importBank").addEventListener("change", invalidate);
        node.querySelectorAll("[data-import-format]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            format = btn.dataset.importFormat;
            node.querySelectorAll("[data-import-format]").forEach(function (el) { el.setAttribute("aria-pressed", String(el.dataset.importFormat === format)); });
            const warn = node.querySelector("#formatNote");
            if (format === "text") { warn.hidden = true; }
            else {
              warn.hidden = false;
              warn.innerHTML = E.icon("alert") + "<span>" + ({ xlsx: "Excel 文件暂不能直接读取。可以把表格内容复制成文本后粘贴。", pdf: "PDF 暂不能直接读取。请粘贴文字内容。", image: "图片识别暂未接入。请粘贴识别后的文字。" }[format]) + "</span>";
            }
          });
        });
        E.ui._import = { parsed: null, node: node };
      }
    });
  }

  function importRow(p, i) {
    const compare = '<details class="import-compare"><summary>对照原文</summary>' +
      '<div class="compare-grid"><div><div class="tiny muted">原文</div><pre>' + E.esc(p.raw) + "</pre></div>" +
      '<div><div class="tiny muted">解析结果</div><div class="compare-result">' +
        '<div><b>题干</b>' + E.esc(p.stem || "—") + "</div>" +
        '<div><b>选项</b>' + (p.options.length ? p.options.map(function (o) { return E.esc(o.key + ". " + o.text); }).join("<br>") : "—") + "</div>" +
        '<div><b>答案</b>' + E.esc(p.answers.join("") || "—") + " · <b>题型</b>" + E.esc(E.TYPE_LABEL[p.type] || p.type) + "</div>" +
        '<div><b>解析</b>' + E.esc(p.explanation || "—") + "</div>" +
      "</div></div></div></details>";
    const fix = p.valid ? "" :
      '<div class="import-fix"><textarea class="input mono" rows="5" data-fix-text="' + i + '">' + E.esc(p.raw) + "</textarea>" +
      '<button class="btn btn-secondary btn-sm" data-act="import-fix-parse" data-index="' + i + '">重新解析这一题</button></div>';
    return '<div class="import-row' + (p.valid ? "" : " is-bad") + '">' +
      '<div class="idx">' + E.pad(p.index) + "</div>" +
      '<div class="body"><div class="t">' + E.esc(p.stem || "（无法识别题干）") + '</div><div class="s">' +
        (p.valid ? E.TYPE_LABEL[p.type] + " · " + p.options.length + " 个选项 · 答案 " + p.answers.join("") : "原文：" + E.esc(p.raw.slice(0, 60))) + "</div>" +
        (p.missingExplanation && p.valid ? '<div class="tiny warn">缺解析，导入后会标记为不完整</div>' : "") +
        (p.errors.length ? '<div class="tiny bad">' + E.esc(p.errors.join("；")) + "</div>" : "") +
        compare + fix +
      "</div>" +
      '<div>' + (p.valid ? '<span class="badge badge-ok">可导入</span>' : '<span class="badge badge-bad">待修正</span>') + "</div></div>";
  }

  function renderImportPreview(node) {
    const parsed = E.ui._import.parsed || [];
    const valid = parsed.filter(function (p) { return p.valid; });
    const missing = valid.filter(function (p) { return p.missingExplanation; });
    const invalid = parsed.filter(function (p) { return !p.valid; });
    node.querySelector("#importPreview").innerHTML =
      '<div class="import-summary"><span>解析出 <b>' + parsed.length + "</b> 题</span><span class=\"ok\">可导入 <b>" + valid.length + "</b></span>" +
        (missing.length ? '<span class="warn">缺解析 <b>' + missing.length + "</b></span>" : "") +
        (invalid.length ? '<span class="bad">待修正 <b>' + invalid.length + "</b></span>" : "") + "</div>" +
      '<div class="import-table">' + parsed.map(importRow).join("") + "</div>";
    const confirm = node.querySelector('[data-act="import-confirm"]');
    if (confirm) confirm.disabled = valid.length === 0;
    const foot = node.querySelector("#importFootNote");
    if (foot) foot.textContent = invalid.length ? "先修正待修正的题，或只导入可导入的 " + valid.length + " 题。" : "核对无误后导入。导入不会覆盖已有题目。";
  }

  function confirmImport() {
    const parsed = E.ui._import ? E.ui._import.parsed : null;
    if (!parsed) { E.showToast("请先解析并预览"); return; }
    const valid = parsed.filter(function (p) { return p.valid; });
    const missing = valid.filter(function (p) { return p.missingExplanation; });
    const failed = parsed.filter(function (p) { return !p.valid; });
    const bankId = E.ui._import.node.querySelector("#importBank").value;
    const bank = E.bankById(bankId);
    const chapter = bank.chapters[0];
    valid.forEach(function (p) {
      const id = "q" + (E.state.questions.length + 1);
      E.state.questions.push({
        id: id, bankId: bankId, chapterId: chapter.id, type: p.type, difficulty: "中等",
        stem: p.stem, options: p.options, answer: p.answers, explanation: p.explanation,
        source: "文本导入 · " + E.TODAY, version: 1
      });
    });
    E.state.importHistory.unshift({
      id: "imp-" + Date.now(), title: "文本导入 · " + bank.short,
      count: valid.length, date: E.TODAY, status: valid.length ? "已导入" : "未导入",
      note: missing.length ? missing.length + " 题缺解析" : invalidNote(failed),
      failedRaw: failed.map(function (p) { return p.raw; })
    });
    E.ui.bankId = bankId; E.ui.bankTab = "questions";
    E.saveNow(); E.closeModal(); renderBank();
    E.showToast("已导入 " + valid.length + " 题" + (missing.length ? " · " + missing.length + " 题缺解析" : "") + (failed.length ? " · " + failed.length + " 题待修正" : ""));
  }
  function invalidNote(failed) {
    return failed.length ? failed.length + " 题待修正" : "全部完整";
  }

  function qualityCheck() {
    const missing = E.state.questions.filter(function (q) { return !q.explanation; });
    const badAnswer = E.state.questions.filter(function (q) {
      return q.answer.some(function (a) { return !q.options.some(function (o) { return o.key === a; }); });
    });
    const dupAnswers = E.state.questions.filter(function (q) { return new Set(q.answer).size !== q.answer.length; });
    const seen = {};
    const dups = [];
    E.state.questions.forEach(function (q) {
      if (seen[q.stem]) dups.push(q); else seen[q.stem] = q;
    });
    const twoOptionJudge = E.state.questions.filter(function (q) {
      return q.type === "judge" && !(q.options.length === 2 && q.options[0].text === "正确" && q.options[1].text === "错误");
    });
    const issues = [
      { label: "缺解析", items: missing, desc: "缺少解析的题会标记为不完整。" },
      { label: "答案选项不存在", items: badAnswer, desc: "标准答案指向了不存在的选项。" },
      { label: "答案重复", items: dupAnswers, desc: "同一个选项在标准答案里出现了多次。" },
      { label: "题干重复", items: dups, desc: "题干完全相同的疑似重复题。" },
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
  E.renderImportPreview = renderImportPreview;
  E.confirmImport = confirmImport;
  E.qualityCheck = qualityCheck;
  E.openBankQuestion = function (q) {
    E.ui.bankSelected = q.id; E.ui.bankMobileDetail = true; E.navigate("bank");
  };
})();
