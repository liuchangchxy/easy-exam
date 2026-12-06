(function () {
  "use strict";
  const E = window.EE;
  const stage = document.getElementById("view");

  function $ (selector, scope) { return (scope || stage).querySelector(selector); }
  function $$ (selector, scope) { return Array.prototype.slice.call((scope || stage).querySelectorAll(selector)); }
  function on (selector, event, fn) { $$(selector).forEach(function (el) { el.addEventListener(event, fn); }); }
  function emptyState(iconName, title, desc, action) {
    return '<div class="empty">' + E.icon(iconName, "icon-lg") + '<div class="empty-title">' + E.esc(title) + "</div><p>" + E.esc(desc) + "</p>" + (action || "") + "</div>";
  }
  function currentScope() {
    return E.goalActive() ? E.goalScope() : { bankIds: [], chapterIds: [], qids: null };
  }
  function scopeLabelOf(scope) {
    if (!scope || !scope.bankIds || !scope.bankIds.length) return "全部题库";
    return scope.bankIds.map(function (id) { const b = E.bankById(id); return b ? b.short : id; }).join(" + ");
  }
  function mockInScope(m, scope) {
    return E.mockComparable(m, scope);
  }
  function measuredStats(kind, scopeArg) {
    const scope = scopeArg || currentScope();
    const trend = E.state.mockHistory.filter(function (m) {
      if (m.countsForTrend === false) return false;
      if (!mockInScope(m, scope)) return false;
      if (kind && m.kind !== kind) return false;
      return true;
    });
    const scores = trend.map(function (m) { return m.score; });
    const avg = scores.length ? Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length) : null;
    const spread = scores.length > 1 ? Math.max.apply(null, scores) - Math.min.apply(null, scores) : 0;
    return { count: scores.length, avg: avg, best: scores.length ? Math.max.apply(null, scores) : null, spread: spread, latest: trend[0] || null };
  }

  /* ------------------------------------------------------------------ mock */
  function renderMock() {
    const active = E.activeMock();
    const scope = currentScope();
    const goal = E.state.goal;
    const activeGoal = E.goalActive();
    const fullStats = measuredStats("fixed", scope);
    const quickLatest = E.state.mockHistory.find(function (m) { return m.kind === "quick" && mockInScope(m, scope); }) || null;
    const latest = fullStats.latest;
    const bankCount = E.scopeQuestions(scope).length;
    const wrongCount = E.reviewSets().wrong.filter(function (q) { return E.inScope(q, scope); }).length;
    const remainingByActive = active ? Math.max(0, Math.round((active.deadline - Date.now()) / 1000)) : 0;
    const scopeText = scopeLabelOf(scope);

    /* §15E：五类模考各自说明数据要求；蓝图组卷与固定试卷没有真实数据时明确不可用。 */
    const papers = [
      { key: "fixed", title: "基础模拟", kind: "20 题 · 20 分钟", count: 20, minutes: 20, desc: "按章节比例随机抽题，独立限时作答", disabled: bankCount < 20, reason: "当前范围可用 " + bankCount + " 题，至少需要 20 题" },
      { key: "quick", title: "快速测评", kind: "10 题 · 10 分钟", count: 10, minutes: 10, desc: "时间紧时快速测一次当前水平", disabled: bankCount < 10, reason: "当前范围可用 " + bankCount + " 题，至少需要 10 题" },
      { key: "custom", title: "自定义试卷", kind: "自定题量 · 自定时间", count: 20, minutes: 20, desc: "自己定题量和时长，仍按限时规则作答", disabled: bankCount < 5, reason: "当前范围可用 " + bankCount + " 题，至少需要 5 题" },
      { key: "retry", title: "错题再练", kind: "只练错题", count: Math.min(wrongCount, 20), minutes: Math.min(wrongCount, 20), desc: wrongCount ? "只抽当前范围的错题" : "当前范围没有错题", disabled: wrongCount === 0, reason: "当前范围没有错题" },
      { key: "blueprint", title: "蓝图组卷", kind: "按考试蓝图", count: 0, minutes: 0, desc: "按章节比例、题型分值与难度分布组卷", disabled: true, reason: "需要正式考试蓝图数据，当前演示数据没有" },
      { key: "past", title: "固定试卷 / 历年真题", kind: "成套试卷", count: 0, minutes: 0, desc: "导入并冻结版本的真实成套试卷", disabled: true, reason: "需要导入成套试卷，当前没有可用数据" }
    ];

    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">模考</div><h1 class="serif">模考中心</h1>' +
        '<p>开考后题目和标准答案按当时版本保存；限时按真实时间计算，退出不暂停。成绩、日常学习记录和计划任务三件事互相独立。</p></div>' +
        '<div class="head-actions">' + (active
          ? '<button class="btn btn-primary" data-act="resume-mock">' + E.icon("play") + "继续模考</button>"
          : '<button class="btn btn-primary" data-act="mock-start" data-paper="fixed">' + E.icon("target") + "开始基础模拟</button>") + "</div></div>" +
      (active ? '<div class="attempt-banner"><div class="grow"><div class="t">' + E.esc(active.title) + " 进行中</div><div class=\"s\">" +
        (remainingByActive <= 0 ? '<span class="warn">已到截止时间，重新进入会收卷</span>' : "剩余 " + E.minutesLabel(remainingByActive) + " · 截止后不能继续作答") +
        " · 已答 " + active.items.filter(function (i) { return (i.subjective || E.isSubjectiveType(i.type)) ? (i.answerText || "").trim() : i.chosen && i.chosen.length; }).length + " / " + active.items.length + "</div></div>" +
        '<button class="btn btn-secondary btn-sm" data-act="resume-mock">继续</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="abandon-mock">放弃本次</button></div>' : "") +
      '<section class="stat-strip" style="margin-top:18px">' +
        '<div class="stat"><span class="stat-label">最近基础模拟</span><span class="stat-value">' + (latest ? latest.score : "—") + (latest ? '<span class="unit"> / 100</span>' : "") + '</span><span class="tiny muted">' + (latest ? E.cnDate(latest.date) + " · " + E.minutesText(latest.durationSec) : "还没有完整基础模拟") + "</span></div>" +
        '<div class="stat"><span class="stat-label">基础模拟趋势平均</span><span class="stat-value">' + (fullStats.avg == null ? "—" : fullStats.avg) + '</span><span class="tiny muted">' + (fullStats.count ? fullStats.count + " 次 · 波动 " + fullStats.spread + " 分 · 不含快速测评和重考" : "至少完成 1 次基础模拟") + "</span></div>" +
        '<div class="stat"><span class="stat-label">快速测评</span><span class="stat-value">' + (quickLatest ? quickLatest.score : "—") + (quickLatest ? '<span class="unit"> / 100</span>' : "") + '</span><span class="tiny muted">' + (quickLatest ? E.cnDate(quickLatest.date) + " · 单独记录，不并入趋势" : "10 题抽样，只作近况参考") + "</span></div>" +
        '<div class="stat"><span class="stat-label">' + (activeGoal ? "及格 / 目标" : "考试目标") + '</span><span class="stat-value">' + (activeGoal ? goal.pass + '<span class="unit"> / ' + goal.target + "</span>" : "未设置") + '</span><span class="tiny muted">' + (activeGoal ? E.esc(goal.rules || "") + " · " : "模考不需要目标也可以进行 · ") + "范围 " + E.esc(scopeText) + " · 可用 " + bankCount + " 题</span></div>" +
      "</section>" +
      '<div class="mock-grid">' + papers.map(function (p) {
        return '<button class="paper" data-act="mock-start" data-paper="' + p.key + '"' + (p.disabled ? " disabled" : "") + '>' +
          '<span class="paper-top"><span class="paper-kind">' + p.kind + "</span>" +
            (p.disabled ? '<span class="badge badge-warn">暂不可用</span>'
              : p.key === "fixed" ? '<span class="badge badge-ok">计入趋势</span>'
              : p.key === "custom" ? '<span class="badge">自定义</span>'
              : '<span class="badge">' + p.count + " 题</span>") + "</span>" +
          "<h3>" + p.title + "</h3><span class=\"paper-meta\">" + p.desc + "</span>" +
          '<span class="paper-meta mono">' + (p.disabled ? "需要更多数据" : p.key === "custom" ? "题量与时长自定 · 独立作答" : p.count + " 题 · " + p.minutes + " 分钟 · 独立作答") + "</span>" +
          '<span class="paper-foot"><span class="tiny muted">' + (p.disabled ? p.reason : p.key === "fixed" ? "按章节比例从 " + bankCount + " 题中抽 20 题，计入趋势" : p.key === "quick" ? "10 题抽样，单独记录，不并入趋势" : p.key === "custom" ? "成绩单独记录，不计入趋势" : "不计入模考趋势") + '</span><span class="arrow">' + E.icon("arrow-right") + "</span></span></button>";
      }).join("") + "</div>" +
      '<div class="mock-lower"><section class="panel"><div class="section-head"><div><div class="section-title">历史成绩</div><div class="section-note">每次报告都按交卷时的题目保存，不受后来改题影响。</div></div><span class="tiny muted">' + E.state.mockHistory.length + " 次</span></div>" +
        (E.state.mockHistory.length ? '<div class="history-table">' + E.state.mockHistory.map(function (m) {
          return '<div class="history-row"><button class="h-t" data-act="report" data-id="' + m.id + '" style="text-align:left"><span class="t" style="display:block">' + E.esc(m.title) + '</span><span class="d" style="display:block">' + E.cnDate(m.date) + " · 作答 " + (m.answeredCount || 0) + "/" + ((m.items || []).length) + " · " + E.minutesText(m.durationSec) + (m.countsForTrend === false ? " · 不计入趋势" : "") + (m.planTaskId ? " · 关联计划任务" : "") + '</span></button>' +
            '<span class="h-score">' + m.score + '<span> / ' + m.total + "</span></span>" +
            '<span class="h-ok"><span class="badge ' + (activeGoal ? (m.score >= m.pass ? "badge-ok" : "badge-bad") : "badge") + '">' + (activeGoal ? (m.score >= m.pass ? "已达线" : "未达线") : "未设目标") + "</span></span>" +
            '<span class="h-date">' + (m.kindLabel || "模考") + "</span></div>";
        }).join("") + "</div>" : '<div class="bank-empty">还没有模考成绩。练习正确率不能代替一次完整模考。</div>') +
      "</section>" +
      '<aside class="panel panel-pad"><div class="section-title">评分与规则</div>' +
        '<div class="rule-list">' +
          '<div class="rule-row"><span class="badge">单选</span><span>1 分，错选不得分</span></div>' +
          '<div class="rule-row"><span class="badge">多选</span><span>与标准答案不完全一致不得分</span></div>' +
          '<div class="rule-row"><span class="badge">判断</span><span>1 分，答案唯一</span></div>' +
          '<div class="rule-row"><span class="badge">主观</span><span>已答未判分，不计客观得分与正确率</span></div>' +
          '<div class="rule-row"><span class="badge">未答</span><span>0 分，报告里单独列出</span></div>' +
        "</div>" +
        '<div class="note">' + E.icon("clock") + "<span>倒计时按真实时间走：离开页面、刷新或切到后台都不会暂停。再打开时如果已过期，会自动交卷。</span></div>" +
        '<div class="note">' + E.icon("alert") + "<span>交卷只保存成绩；是否写入日常学习记录由开考前的开关决定。计划任务是否完成，只按实际作答抵扣，和这个开关无关。</span></div>" +
      "</aside></div>";

    on("[data-paper]", "click", function () {
      if (this.disabled) return;
      E.openMockConfig(this.dataset.paper);
    });
  }

  /* ---------------------------------------------------------------- report */
  function renderReport() {
    const record = E.state.mockHistory.find(function (m) { return m.id === E.ui.reportId; }) || E.state.mockHistory[0];
    if (!record) {
      stage.innerHTML = '<div class="view-head"><div class="head-copy"><div class="eyebrow">模考 · 成绩报告</div><h1 class="serif">还没有可复盘的报告</h1><p>完成一次模考后，这里会显示分数、分章节失分和逐题复盘。</p></div></div>' +
        emptyState("target", "尚无模考记录", "练习正确率不能替代独立模考。先完成一次 10 或 20 题测评。", '<button class="btn btn-primary" data-act="nav" data-id="mock">去模考中心</button>');
      return;
    }
    const items = record.items;
    const activeGoal = E.goalActive();
    const measured = measuredStats("fixed", record.bankIds && record.bankIds.length ? { bankIds: record.bankIds } : currentScope());
    const reached = record.score >= record.pass;
    const objectiveItems = items.filter(function (i) { return !i.subjective; });
    const subjectiveItems = items.filter(function (i) { return i.subjective; });
    const answeredOf = function (i) { return i.answered !== undefined ? i.answered : Boolean(i.chosen && i.chosen.length); };
    const lost = objectiveItems.filter(function (i) { return !i.correct; });
    const wrongOnly = lost.filter(function (i) { return answeredOf(i); });
    const unanswered = objectiveItems.filter(function (i) { return !answeredOf(i); });
    const ungradedAnswered = subjectiveItems.filter(answeredOf);
    const unansweredSubjective = subjectiveItems.filter(function (i) { return !answeredOf(i); });
    const objectiveScore = record.objectiveScore !== undefined ? record.objectiveScore : objectiveItems.filter(function (i) { return i.correct; }).length;
    const objectiveTotal = record.objectiveTotal !== undefined ? record.objectiveTotal : objectiveItems.length;
    const sectionsSorted = record.sections.slice().sort(function (a, b) { return (a.correct / Math.max(1, a.objective || a.count)) - (b.correct / Math.max(1, b.objective || b.count)); });
    const weakest = sectionsSorted[0];
    const gapToTarget = Math.max(0, record.target - record.score);
    const conclusion = !activeGoal
      ? "这次 " + record.score + " 分。当前没有设置考试目标，因此不判断达线；可以按失分范围短练，或设置目标后跟踪趋势。"
      : record.score >= record.target
        ? "这次 " + record.score + " 分，已达到目标 " + record.target + " 分。下一步看波动和到期复习，不必整套重考。"
        : record.score >= record.pass
          ? "这次 " + record.score + " 分，过了及格线，距目标还差 " + gapToTarget + " 分。先补最弱章节，再做下一次完整模考。"
          : "这次 " + record.score + " 分，未过及格线，距目标 " + gapToTarget + " 分。先按失分范围短练，优先处理未答和错答。";
    const trend = record.countsForTrend !== false;
    const quickOnly = record.kind === "quick";
    const readiness = quickOnly
      ? "这是 10 题快速测评，单独记录，不并入基础模拟趋势。它适合看近况，不能代替一次完整模考。"
      : !trend
      ? "这次是" + (record.kindLabel || "重考") + "，只适合和原成绩对照，不作为新的水平判断。"
      : !activeGoal
        ? "当前没有考试目标，因此不判断准备程度；可以看趋势是否稳定。"
        : record.score >= record.target
          ? (measured.count >= 2 && measured.avg >= record.target ? "已有多次基础模拟成绩接近或达到目标；接下来保持节奏，重点看波动。" : "这次达到目标线，但模考次数还少，不能说明已经稳定。")
          : record.score >= record.pass
            ? "这次过了及格线，还没到目标分。先补最弱章节，比整套重考更省时间。"
            : "这次没过及格线。先按失分范围做短练，再安排下一次完整模考。";
    const credit = record.planCredit;
    let creditNote = "";
    if (record.planTaskId) {
      if (!credit) creditNote = "关联计划任务未抵扣：没有可用的抵扣结果。";
      else if (credit.status === "done") creditNote = "本卷按实际作答完成关联计划任务（" + credit.completed + " / " + credit.requested + " 题）。";
      else if (credit.status === "partial") creditNote = "本卷给关联计划任务记了部分进度（" + credit.completed + " / " + credit.requested + " 题），还差 " + (credit.requested - credit.completed) + " 题。";
      else if (credit.reason === "not-recorded") creditNote = "本卷未写入学习记录，因此没有抵扣计划任务。";
      else if (credit.reason === "missing-task") creditNote = "关联的计划任务已不存在，本卷没有抵扣任何任务。";
      else if (credit.reason === "archived-plan") creditNote = "关联任务属于已归档的旧计划；本卷成绩保留，但不抵扣当前计划。";
      else creditNote = "关联计划任务未抵扣：" + (credit.reason || "没有匹配的作答") + "。";
    }

    const rows = items.map(function (item, i) {
      const open = E.ui.reportOpen && E.ui.reportOpen.has(item.qid + "-" + i);
      const isSubjective = Boolean(item.subjective);
      const answered = answeredOf(item);
      const verdict = isSubjective ? (answered ? "已答未判" : "未答") : item.correct ? "正确" : answered ? "错误" : "未答";
      const points = isSubjective ? "未判分" : item.correct ? "得 1 分" : "得 0 分";
      return '<div class="q-review-item' + (open ? " is-open" : "") + '"><button class="q-review-row" data-act="report-item" data-key="' + item.qid + "-" + i + '">' +
        '<span class="num">' + E.pad(i + 1) + "</span>" +
        '<span class="body"><span class="s">' + E.esc(item.stem) + '</span><span class="ans">' +
          '<span>你的答案 <b>' + (isSubjective ? E.esc(item.answerText || "未答") : item.chosen && item.chosen.length ? item.chosen.join("") : "未答") + "</b></span>" +
          '<span>正确答案 <b>' + (isSubjective ? "主观题不自动判分" : item.answer.join("")) + "</b></span>" +
          '<span class="' + (isSubjective ? "" : item.correct ? "ok" : "bad") + '">' + points + "</span>" +
          '<span>' + E.esc(item.chapter) + "</span></span></span>" +
        '<span class="badge ' + (isSubjective ? (answered ? "badge-warn" : "") : item.correct ? "badge-ok" : "badge-bad") + '">' + verdict + "</span></button>" +
        '<div class="q-review-detail">' +
          (item.material ? '<div class="material-body">' + E.esc(item.material) + "</div>" : "") +
          (item.images && item.images.length ? E.figureMarkup(item.images) : "") +
          (isSubjective
            ? '<div class="explain"><b>你的作答</b><br>' + (item.answerText ? E.esc(item.answerText) : '<span class="warn">未作答</span>') + "</div>"
            : '<div class="options">' + item.options.map(function (o) {
              return '<div class="opt' + (item.answer.indexOf(o.key) !== -1 ? " is-correct" : "") + (item.chosen && item.chosen.indexOf(o.key) !== -1 && item.answer.indexOf(o.key) === -1 ? " is-picked-bad" : "") + '"><b>' + o.key + ".</b> " + E.esc(o.text) +
                (item.answer.indexOf(o.key) !== -1 ? " · 正确" : item.chosen && item.chosen.indexOf(o.key) !== -1 ? " · 你选了" : "") + "</div>";
            }).join("") + "</div>") +
          '<div class="explain">' + (item.explanation ? E.esc(item.explanation) : '<span class="warn">这道题当时没有解析。</span>') + "</div>" +
          '<div class="tiny muted" style="margin-top:8px">' + E.esc(item.bank) + " · " + E.esc(item.chapter) + " · " + (item.version ? "第 " + item.version + " 版" : "当时版本") + " · " + E.cnDate(record.date) + "</div></div></div>";
    }).join("");

    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">模考 · 成绩报告</div><h1 class="serif">' + E.esc(record.title) + '</h1><p>' + E.cnDate(record.date) + " · " + E.esc(record.finishMode) + " · 共 " + items.length + " 题" + (trend ? "" : " · 不计入趋势") + "</p></div>" +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="nav" data-id="mock">模考中心</button>' +
        '<button class="btn btn-primary" data-act="report-fix" data-id="' + record.id + '">练习失分题 · ' + lost.length + " 题</button></div></div>" +
      '<section class="panel report-conclusion"><div class="grow"><div class="section-title">这次说明什么，下一步做什么</div><p>' + conclusion + '</p>' +
        '<div class="row wrap" style="gap:8px;margin-top:8px">' +
          '<span class="badge">错答 ' + wrongOnly.length + '</span><span class="badge">未答客观 ' + unanswered.length + '</span>' +
          (ungradedAnswered.length ? '<span class="badge">主观已答未判 ' + ungradedAnswered.length + '</span>' : "") +
          (unansweredSubjective.length ? '<span class="badge">主观未答 ' + unansweredSubjective.length + '</span>' : "") +
          '<span class="badge">最弱章节 · ' + E.esc(weakest ? weakest.name : "无") + '</span>' +
          (activeGoal ? '<span class="badge ' + (record.score >= record.target ? "badge-ok" : "badge-warn") + '">' + (gapToTarget ? "距目标 " + gapToTarget + " 分" : "已达目标") + "</span>" : '<span class="badge">未设考试目标</span>') +
          '<span class="badge">' + (record.recorded ? "已写入学习记录" : "未改动学习记录") + "</span>" +
          (record.planTaskId ? '<span class="badge">' + (credit && credit.status === "done" ? "计划任务已完成" : credit && credit.status === "partial" ? "计划任务部分完成" : "关联计划任务") + "</span>" : "") +
        "</div></div>" +
        '<div class="row wrap" style="gap:8px">' +
          (unanswered.length ? '<button class="btn btn-secondary" data-act="report-fix-unanswered" data-id="' + record.id + '">先练未答 · ' + unanswered.length + "</button>" : "") +
          '<button class="btn btn-primary" data-act="report-fix" data-id="' + record.id + '">补失分题</button></div></section>' +
      '<section class="panel report-hero"><div class="rh-left">' +
        '<div class="row wrap">' + (activeGoal ? '<span class="badge ' + (reached ? "badge-ok" : "badge-bad") + '">' + (reached ? "已达到及格线" : "未达到及格线") + '</span><span class="badge">' + (record.score >= record.target ? "达到目标线" : "目标 " + record.target + " 分") + "</span>" : '<span class="badge">未设置考试目标 · 不判断达线</span>') +
          '<span class="badge">' + E.esc(record.kindLabel || "模考") + "</span>" + (trend ? "" : '<span class="badge badge-warn">不计入趋势</span>') + "</div>" +
        '<div class="report-score">' + record.score + "<span> / " + record.total + "</span></div>" +
        '<div class="sub"><span>客观得分 ' + objectiveScore + " / " + objectiveTotal + '</span><span>·</span><span>总题数 ' + items.length + '</span><span>·</span><span>主观已答未判 ' + ungradedAnswered.length + '</span><span>·</span><span>客观未答 ' + unanswered.length + "</span></div>" +
        '<div class="tiny muted">分数按客观题满分折算；主观题不计入客观得分与正确率，报告中单列「已答未判分」。</div>' +
        '<div class="tiny muted">及格 ' + record.pass + " · 目标 " + record.target + " · 记录 " + (record.recorded ? "已写入学习记录" : "未改动学习记录") + "</div>" +
      "</div><div class=\"rh-right\">" + E.ring(record.score, 92, 5) +
        '<div class="meta-line">用时 ' + E.minutesText(record.durationSec) + '</div><div class="meta-line">' + (record.recorded ? "已写入日常学习记录" : "未改动日常学习记录") + "</div>" +
        (record.planTaskId ? '<div class="meta-line">' + (credit && credit.status === "done" ? "计划任务已完成" : credit && credit.status === "partial" ? "计划任务已记部分进度" : "关联计划任务未抵扣") + "</div>" : "") +
      "</div></section>" +
      '<div class="report-grid"><section class="panel"><div class="section-head"><div><div class="section-title">章节失分</div><div class="section-note">按交卷时的题目统计。</div></div></div>' +
        '<div class="section-score-list">' + record.sections.map(function (sec) {
          const objective = sec.objective !== undefined ? sec.objective : sec.count;
          const p = E.pct(sec.correct, objective);
          return '<div class="section-score"><div class="top"><span>' + E.esc(sec.name) + '</span><span class="n">' + sec.correct + " / " + objective + " 客观 · " + p + '%' + (sec.ungraded ? " · 未判 " + sec.ungraded : "") + '</span></div><div class="bar"><i style="width:' + p + '%"></i><i class="lost" style="width:' + (100 - p) + '%"></i></div></div>';
        }).join("") + "</div></section>" +
        '<aside class="panel"><div class="section-head"><div><div class="section-title">准备程度</div><div class="section-note">基础模拟与快速测评分开统计；重考和错题再练不并入趋势。</div></div></div><div class="report-notes">' +
          '<div class="report-note">' + E.icon("chart") + "<span>" + E.esc(readiness) + "</span></div>" +
          '<div class="report-note">' + E.icon("target") + "<span>最弱章节：" + E.esc(weakest ? weakest.name : "无") + "（" + (weakest ? E.pct(weakest.correct, weakest.objective !== undefined ? weakest.objective : weakest.count) : 0) + "%）。下一轮先练这一范围，不必整套重考。</span></div>" +
          '<div class="report-note">' + E.icon("clock") + "<span>用时 " + E.minutesText(record.durationSec) + "，限时 " + Math.round((record.limitSec || record.durationSec) / 60) + " 分钟；" + (record.durationSec > (record.limitSec || 1200) ? "本次超时。" : "时间在限时内。") + "</span></div>" +
          '<div class="report-note">' + E.icon("alert") + "<span>同范围基础模拟共 " + measured.count + " 次，平均 " + (measured.avg == null ? "—" : measured.avg) + " 分，波动 " + measured.spread + " 分；快速测评不计入这里。</span></div>" +
          (record.planTaskId ? '<div class="report-note">' + E.icon("calendar") + "<span>" + E.esc(creditNote) + "</span></div>" : "") +
        "</div></aside></div>" +
      '<div class="report-actions"><button class="btn btn-primary" data-act="report-fix" data-id="' + record.id + '">练习全部失分题 · ' + lost.length + "</button>" +
        (wrongOnly.length ? '<button class="btn btn-secondary" data-act="report-fix-wrong" data-id="' + record.id + '">只练错答 · ' + wrongOnly.length + "</button>" : "") +
        (unanswered.length ? '<button class="btn btn-secondary" data-act="report-fix-unanswered" data-id="' + record.id + '">只练未答 · ' + unanswered.length + "</button>" : "") +
        '<button class="btn btn-ghost" data-act="report-retry-same" data-id="' + record.id + '">原卷重考</button>' +
        '<span class="grow"></span><span class="tiny muted">重考只用于对照，不计入趋势。</span></div>' +
      '<section class="q-review"><div class="section-head" style="padding:16px 18px 4px"><div><div class="section-title">逐题复盘</div><div class="section-note">展开查看当时选项、你的答案、标准答案与解析。</div></div><button class="link-btn" data-act="report-expand-all">' + (E.ui.reportOpen && E.ui.reportOpen.size ? "全部收起" : "全部展开") + "</button></div>" +
        rows + "</section>";
  }

  /* --------------------------------------------------------------- profile */
  function renderProfile() {
    const activeGoal = E.goalActive();
    const goal = E.state.goal;
    const scope = currentScope();
    const scopeText = scopeLabelOf(scope);
    const stats = E.overallStats(scope);
    const sets = E.reviewSets();
    const scopedDue = sets.due.filter(function (q) { return E.inScope(q, scope); });
    const scopedWeak = sets.weak.filter(function (q) { return E.inScope(q, scope); });
    const daily = E.dailyStats(14, scope);
    const maxCount = Math.max.apply(null, daily.map(function (d) { return d.count; }).concat([1]));
    const chapters = E.chapterStats(scope);
    const practice = E.practiceStats(scope);
    const measured = measuredStats("fixed", scope);
    const bankMocks = E.state.mockHistory.filter(function (m) { return mockInScope(m, scope); });
    const weakChapters = chapters.filter(function (c) { return c.attempts >= 3; }).sort(function (a, b) { return a.accuracy - b.accuracy; });
    const weakest = weakChapters[0];
    const uncovered = E.nextUncovered(999, scope);
    const activeWeak = scopedWeak.length;

    const diag = [];
    if (scopedDue.length) diag.push({ kind: "due", title: "先清到期复习", desc: "当前范围有 " + scopedDue.length + " 道到期题，拖着会越积越多。", value: scopedDue.length, unit: "道到期", act: "profile-due" });
    if (weakest) diag.push({ kind: "chapter", title: "最弱章节：" + weakest.name, desc: weakest.attempts + " 次作答正确率 " + weakest.accuracy + "%，覆盖 " + weakest.coverage + "%。按这一章节范围短练。", value: weakest.accuracy, unit: "% 正确率", act: "profile-chapter", bank: weakest.bankId, chapter: weakest.chapterId });
    if (uncovered.length) diag.push({ kind: "coverage", title: "还有 " + uncovered.length + " 道题没做过", desc: "没做过的题，考试时就是第一次见。按顺序做完最省心。", value: uncovered.length, unit: "道新题", act: "profile-uncovered" });
    if (activeWeak) diag.push({ kind: "weak", title: "主动标记的薄弱题 " + activeWeak + " 道", desc: "这些题和章节正确率无关，建议逐题重做后再决定是否取消标记。", value: activeWeak, unit: "道薄弱", act: "profile-weak" });
    if (!diag.length) diag.push({ kind: "clean", title: "当前没有明显失分口", desc: "到期、错题与薄弱都已清空，可以做一次模考看看稳定性。", value: 0, unit: "项", act: "profile-mock" });

    const chapterRows = chapters.map(function (c) {
      const prefix = (scope.bankIds || []).length === 1 ? "" : c.bankName + " · ";
      return '<div class="ch-row"><div class="top"><span>' + E.esc(prefix + c.name) + '</span><span class="n">' + (c.attempts ? c.accuracy + "% · " + c.attempts + " 次" : "未作答") + '</span></div><div class="bar"><i style="width:' + c.coverage + '%"></i></div><div class="pct">' + c.covered + "/" + c.total + "</div></div>";
    }).join("");

    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">档案</div><h1 class="serif">你的备考情况</h1><p>' + (activeGoal
        ? "只统计当前目标范围「" + E.esc(scopeText) + "」。先看下一步做什么，再看数字。"
        : "未设置考试目标，这里统计全部题库。设置目标后可以只看目标范围。") + "</p></div>" +
        '<div class="head-actions">' + (activeGoal
          ? '<button class="btn btn-secondary" data-act="edit-goal">调整目标</button>'
          : '<button class="btn btn-secondary" data-act="edit-goal">设置考试目标</button>') +
        '<button class="btn btn-secondary" data-act="nav" data-id="plan">学习计划</button><button class="btn btn-primary" data-act="open-mock" data-paper="fixed">开始模考</button></div></div>' +
      '<div class="profile-grid"><div>' +
        '<section class="panel" style="margin-bottom:20px"><div class="section-head" style="padding:18px 18px 0"><div><div class="section-title">现在最值得做的三件事</div><div class="section-note">按到期、正确率、覆盖和主动标记排序，每项都能直接去练。</div></div></div>' +
          '<div class="diagnosis">' + diag.slice(0, 3).map(function (d, i) {
            return '<div class="diag-row"><span class="rank">' + (i + 1) + '</span><div class="copy"><div class="t">' + E.esc(d.title) +
              (d.kind === "chapter" ? '<span class="badge badge-warn">按正确率</span>' : d.kind === "weak" ? '<span class="badge">你标记的</span>' : "") + '</div><div class="s">' + E.esc(d.desc) + "</div></div>" +
              '<div class="diag-stat"><div style="text-align:right"><div class="v">' + d.value + '</div><div class="l">' + d.unit + '</div></div>' +
              '<button class="btn btn-secondary btn-sm" data-act="' + d.act + '"' + (d.bank ? ' data-bank="' + d.bank + '" data-chapter="' + d.chapter + '"' : "") + ">去练</button></div></div>";
          }).join("") + "</div></section>" +
        '<section class="stat-strip" style="margin-bottom:20px">' +
          '<div class="stat"><span class="stat-label">独立作答</span><span class="stat-value">' + practice.attempts + '<span class="unit"> 次</span></span><span class="tiny muted">不含背题；主观题单独计为已答未判</span></div>' +
          '<div class="stat"><span class="stat-label">' + (activeGoal ? "目标范围正确率" : "全部题库正确率") + '</span><span class="stat-value">' + E.pct(practice.correct, practice.graded) + '<span class="unit">%</span></span><span class="tiny muted">' + practice.correct + " / " + practice.graded + " 次已判" + (practice.attempts - practice.graded ? " · 待判 " + (practice.attempts - practice.graded) : "") + "</span></div>" +
          '<div class="stat"><span class="stat-label">' + (activeGoal ? "目标范围覆盖" : "题库覆盖") + '</span><span class="stat-value">' + stats.covered + '<span class="unit"> / ' + stats.total + '</span></span><span class="tiny muted">' + stats.coverage + "% 已作答 · 排除 " + (E.state.questions.filter(function (q) { return E.inScope(q, scope); }).length - stats.total) + " 题</span></div>" +
          '<div class="stat"><span class="stat-label">真实用时</span><span class="stat-value">' + Math.round(practice.seconds / 60) + '<span class="unit"> 分</span></span><span class="tiny muted">按每题实际用时累计</span></div>' +
        "</section>" +
        '<section class="panel chart-panel"><div class="section-head"><div><div class="section-title">近 14 天作答</div><div class="section-note">柱高表示当天作答次数，柱顶数字是当天正确率。</div></div><span class="tiny muted">' + E.esc(scopeText) + "</span></div>" +
          '<div class="trend-bars">' + daily.map(function (d) {
            const h = d.count ? Math.max(8, Math.round((d.count / maxCount) * 100)) : 2;
            return '<div class="trend-col" title="' + d.date + " · " + d.count + " 次 · 正确率 " + d.accuracy + '%"><div class="trend-bar' + (d.count ? "" : " is-empty") + '" style="height:' + h + '%"><span>' + (d.count ? d.accuracy : "") + "</span></div><div class=\"trend-x\">" + E.cnDate(d.date).replace("月", "/").replace("日", "") + "</div></div>";
          }).join("") + "</div>" +
          '<div class="chart-legend"><span class="key"><i></i>当天作答次数</span><span class="key">柱顶数字：正确率 %</span><span class="grow"></span><span class="tiny muted">没有作答的日期留空</span></div></section>' +
        '<div class="history-block"><div class="section-head"><div><div class="section-title">练习历史</div><div class="section-note">包含实际用时；每次普通练习都会写入学习记录。</div></div></div>' +
          '<div class="simple-history">' + (E.state.practiceHistory.length ? E.state.practiceHistory.slice(0, 8).map(function (s) {
            return '<button class="simple-line" data-act="practice-history" data-id="' + s.id + '"><span class="t">' + E.esc(s.title) + (s.status === "incomplete" ? ' <span class="badge badge-warn">未完成</span>' : "") + '</span><span class="d">' + E.cnDate(s.date) + '</span><span class="r">' + s.correct + "/" + (s.graded || s.total) + " · " + E.minutesText(s.durationSec) + "</span></button>";
          }).join("") : '<div class="bank-empty">还没有已完成的练习。</div>') + "</div></div>" +
      "</div>" +
      '<aside class="home-side">' +
        '<section class="panel weak-list"><div class="section-head"><div><div class="section-title">章节正确率</div><div class="section-note">正确率和覆盖分开看；正确率低不等于你标记过薄弱。</div></div></div>' +
          '<div class="chapter-bars">' + chapterRows + "</div></section>" +
        '<section class="panel recent-mock"><div class="section-head"><div><div class="section-title">模考趋势</div><div class="section-note">' + (measured.count ? "基础模拟 " + measured.count + " 次 · 平均 " + measured.avg + " 分 · 快速测评单列" : "还没有基础模拟成绩") + " · 只比较完全相同的题库范围</div></div></div>" +
          (bankMocks.length ? bankMocks.slice(0, 5).map(function (m) {
            return '<button class="recent-line" data-act="report" data-id="' + m.id + '"><span class="l"><span class="t" style="display:block">' + E.cnDate(m.date) + " · " + E.esc(m.title) + '</span><span class="d" style="display:block">' + (activeGoal ? (m.score >= m.pass ? "达线" : "未达线") : "未设目标") + " · " + E.minutesText(m.durationSec) + (m.countsForTrend === false ? " · 不计入趋势" : m.kind === "quick" ? " · 快速测评单列" : "") + '</span></span><span class="score">' + m.score + "<span> / " + m.total + "</span></span></button>";
          }).join("") : '<div class="tiny muted">完成模考后显示趋势。</div>') +
        "</section>" +
        '<section class="panel panel-pad"><div class="section-title">背题阅读</div>' +
          '<div class="tiny muted">只记录读到哪，不作为作答成绩。</div>' +
          '<div class="row" style="justify-content:space-between"><span class="tiny muted">已读题目</span><span class="mono">' + E.state.questions.filter(function (q) { return E.inScope(q, scope) && E.rec(q.id).read && E.rec(q.id).read.count; }).length + " 题</span></div>" +
        "</section>" +
      "</aside></div>";
  }

  /* ------------------------------------------------------------------ plan */
  function renderPlan() {
    const activeGoal = E.goalActive();
    if (!activeGoal) {
      stage.innerHTML =
        '<div class="view-head"><div class="head-copy"><div class="eyebrow">学习计划</div><h1 class="serif">先设置考试目标，再排计划</h1><p>计划按考试日期和每天可用时间安排任务；没有目标就没有“离考试还有几天”，无法分阶段。</p></div></div>' +
        '<section class="panel plan-empty">' +
          '<div class="plan-empty-copy"><div class="section-title">当前未设置考试目标</div>' +
          '<p class="muted">不建计划也能刷题、复习和模考。设置目标后，可以按日期自动排出每天的任务。</p>' +
          '<div class="row" style="margin-top:16px"><button class="btn btn-primary" data-act="edit-goal">设置考试目标</button><button class="btn btn-secondary" data-act="nav" data-id="home">回到今日推荐</button></div></div>' +
          '<div class="plan-empty-side"><div class="tiny muted">设置目标后可以：</div><div class="check-line">' + E.icon("check") + "按真实日期推进</div><div class=\"check-line\">" + E.icon("check") + "改每日时间后重排</div><div class=\"check-line\">" + E.icon("check") + "从任意练习自动抵扣</div><div class=\"check-line\">" + E.icon("check") + "暂停、跳过、补做</div></div>" +
        "</section>";
      return;
    }
    const plan = E.activePlan();
    const goal = E.state.goal;
    const daysLeft = E.dayDiff(goal.date);
    const longTerm = daysLeft > 14;
    const scope = E.goalScope();
    if (!plan) {
      const horizonText = daysLeft > 14
        ? "未来 28 天分阶段安排，之后随日期继续更新"
        : "从今天排到考前";
      const stats = E.overallStats(scope);
      stage.innerHTML =
        '<div class="view-head"><div class="head-copy"><div class="eyebrow">学习计划</div><h1 class="serif">按考试日期安排每天的任务</h1><p>不建计划也能刷题、复习和模考；生成计划后，每天先做什么会直接列出来。</p></div></div>' +
        '<section class="panel plan-empty">' +
          '<div class="plan-empty-copy"><div class="section-title">目标考试：' + E.cnDate(goal.date) + ' · ' + horizonText + '</div>' +
          '<p class="muted">按到期、错题、薄弱和没做过的题安排；越接近考试，越偏向错题和完整模考。每天的任务量不超过你选的可用时间。</p>' +
          '<div class="budget-choice" role="group" aria-label="每天可用时间">' + [30, 45, 60, 90].map(function (m) { return '<button class="chip" data-plan-budget="' + m + '" aria-pressed="' + (m === (E.ui.planBudget || 60)) + '">' + m + " 分钟</button>"; }).join("") + "</div>" +
          '<div class="row" style="margin-top:16px"><button class="btn btn-primary" data-act="plan-create">生成学习计划</button><span class="tiny muted">新题约 ' + Math.max(1, Math.ceil((stats.total - stats.covered) / 8)) + " 天可做完</span></div></div>" +
          '<div class="plan-empty-side"><div class="tiny muted">生成后可以：</div><div class="check-line">' + E.icon("check") + "按真实日期推进</div><div class=\"check-line\">" + E.icon("check") + "改每日时间后重排</div><div class=\"check-line\">" + E.icon("check") + "从任意练习自动抵扣</div><div class=\"check-line\">" + E.icon("check") + "暂停、跳过、补做</div></div>" +
        "</section>";
      on("[data-plan-budget]", "click", function () {
        E.ui.planBudget = Number(this.dataset.planBudget);
        $$("[data-plan-budget]").forEach(function (el) { el.setAttribute("aria-pressed", String(Number(el.dataset.planBudget) === E.ui.planBudget)); });
      });
      return;
    }
    let selected = plan.days[E.ui.planDay] || plan.days[0];
    if (selected && selected.date < E.TODAY) {
      const todayIndex = plan.days.findIndex(function (d) { return d.date === E.TODAY; });
      if (todayIndex >= 0) { E.ui.planDay = todayIndex; selected = plan.days[todayIndex]; }
    }
    if (!selected) { E.ui.planDay = 0; selected = plan.days[0]; }
    const tasks = selected ? selected.tasks : [];
    const doneCount = tasks.filter(function (t) { return t.status === "done"; }).length;
    const allDone = E.allTasks().filter(function (t) { return t.status === "done"; }).length;
    const allCount = E.allTasks().length;
    const todayTasks = E.taskForDate(E.TODAY);
    const todayDone = todayTasks.filter(function (t) { return t.status === "done"; }).length;
    const nextTask = todayTasks.find(function (t) {
      return (t.status === "todo" || t.status === "partial" || t.status === "skipped") && !E.taskInvalid(t);
    });
    const actualSeconds = E.planActualSeconds();
    const planHistory = E.state.planHistory || [];
    const activeDays = plan.days.filter(function (d) { return d.date >= E.TODAY; });
    const lastDate = plan.days.length ? plan.days[plan.days.length - 1].date : E.TODAY;

    const dayCells = plan.days.map(function (d, i) {
      const done = d.tasks.filter(function (t) { return t.status === "done"; }).length;
      const skipped = d.tasks.filter(function (t) { return t.status === "skipped"; }).length;
      return '<button class="day-cell' + (d.date === E.TODAY ? " today" : "") + (d.date < E.TODAY ? " is-past" : "") + '" data-plan-day="' + i + '" aria-pressed="' + (E.ui.planDay === i) + '">' +
        '<span class="dw">' + (d.date === E.TODAY ? "今天" : E.weekday(d.date)) + '</span><span class="dd">' + Number(d.date.slice(8)) + '</span>' +
        '<span class="dm">' + (d.tasks.length ? done + "/" + d.tasks.length + " 项" + (skipped ? " · 跳 " + skipped : "") : "无任务") + "</span></button>";
    }).join("");

    const taskRows = tasks.map(function (t) {
      const isPast = selected.date < E.TODAY;
      const invalid = E.taskInvalid(t);
      const unavailable = E.taskUnavailable(t);
      const canStart = t.status !== "done" && !plan.paused && !invalid;
      const progress = t.progress || { count: 0, seconds: 0 };
      const remaining = E.taskEffectiveRemaining(t);
      const progressText = progress.count
        ? "已做 " + progress.count + " / " + t.requestedCount + " 题" + (progress.seconds ? " · " + E.minutesText(progress.seconds) : "")
        : "预计 " + t.minutes + " 分钟 · " + t.requestedCount + " 题";
      return '<div class="task-row' + (t.status === "done" ? " is-done" : "") + (t.status === "skipped" ? " is-skipped" : "") + (t.status === "partial" ? " is-partial" : "") + '">' +
        '<button class="task-check" data-act="task-toggle" data-id="' + t.id + '" aria-checked="' + (t.status === "done") + '" aria-label="' + (t.status === "done" ? "撤销完成" : "标记完成") + '">' + (t.status === "done" ? E.icon("check") : "") + "</button>" +
        '<div class="body"><div class="t">' + E.esc(t.title) + (t.overBudget ? ' <span class="badge badge-warn">超出预算</span>' : "") + (t.manual ? ' <span class="badge">手动完成</span>' : "") + "</div><div class=\"s\"><span class=\"badge\">" + E.esc(t.type) + "</span><span>" + E.esc(t.desc) + "</span></div>" +
          '<div class="s"><span' + (t.status === "partial" ? ' class="warn"' : "") + ">" + progressText + "</span>" +
          (t.status === "partial" ? '<span class="warn">还差 ' + remaining + " 题，可继续" : "") +
          (t.status === "skipped" ? '<span class="warn">已跳过，可恢复</span>' : "") + (isPast && t.status === "todo" ? '<span class="warn">还没做 · 可以补做</span>' : "") +
          (unavailable.length ? '<span class="warn">' + unavailable.length + " 道计划题已被删除或排除，不会替换成别的题</span>" : "") +
          (invalid ? '<span class="warn">冻结题目当前都不可用；请重新安排计划</span>' : "") +
          (t.overBudget ? '<span class="warn">单项任务已超过当天可用时间，已明确标出</span>' : "") + "</div></div>" +
        '<div class="side"><span class="time">' + (t.status === "done" ? t.requestedCount : remaining) + " / " + t.requestedCount + " 题</span>" +
          (canStart ? '<button class="btn btn-primary btn-sm" data-act="task-start" data-id="' + t.id + '" data-preset="' + t.preset + '">' + (t.status === "partial" ? "继续 · 剩 " + remaining : isPast ? "补做" : t.status === "skipped" ? "恢复并做" : "开始") + "</button>" : t.status === "done" ? '<span class="badge badge-ok">已完成</span>' : invalid ? '<span class="badge badge-warn">暂不可用</span>' : '<span class="badge">已暂停</span>') +
          '<button class="link-btn" data-act="' + (t.status === "done" ? "task-toggle" : "task-skip") + '" data-id="' + t.id + '">' + (t.status === "done" ? "撤销完成" : t.status === "skipped" ? "恢复" : "跳过") + "</button>" +
        "</div></div>";
    }).join("");

    const phase = selected ? selected.phase || "" : "";
    const budgetTotal = tasks.reduce(function (s, t) { return s + t.minutes; }, 0);
    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">学习计划</div><h1 class="serif">' + (longTerm ? "未来 28 天安排" : activeDays.length + " 天安排") + '</h1><p><span class="nowrap">' + E.cnDate(E.TODAY) + " 至 " + E.cnDate(lastDate) + "</span> · 每天 " + plan.budget + " 分钟 · <span class='nowrap'>考试 " + E.cnDate(goal.date) + "（" + E.countdown(goal.date) + "）</span></p></div>" +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="plan-toggle">' + (plan.paused ? "恢复计划" : "暂停计划") + "</button>" +
        '<button class="btn btn-secondary" data-act="plan-reset">重新安排</button>' +
        (nextTask ? '<button class="btn btn-primary" data-act="task-start" data-id="' + nextTask.id + '" data-preset="' + nextTask.preset + '">' + (nextTask.status === "skipped" ? "恢复并做今日任务" : "开始今日任务") + "</button>" : '<button class="btn btn-secondary" data-act="nav" data-nav="home">今日任务已完成 · 返回推荐</button>') + "</div></div>" +
      (plan.paused ? '<div class="inline-warn">' + E.icon("alert") + "<span>计划已暂停。刷题、复习和模考仍可正常使用；恢复后只追加之后的日期，已排好的任务和完成记录都保留。</span></div>" : "") +
      '<section class="panel plan-head-card"><div class="ph-left"><div class="row wrap"><span class="badge">' + (plan.paused ? "已暂停" : "进行中") + "</span>" + (phase ? '<span class="badge">' + E.esc(phase) + "阶段</span>" : "") + '<span class="badge">' + allCount + " 项任务</span><span class=\"badge\">" + allDone + " 已完成</span></div>" +
        '<div class="section-title">今天还有 ' + Math.max(0, todayTasks.length - todayDone) + " 项 · 约 " + todayTasks.filter(function (t) { return t.status !== "done"; }).reduce(function (s, t) { return s + t.minutes; }, 0) + " 分钟</div>" +
        '<div class="budget"><span>每天 <b>' + plan.budget + "</b> 分</span><span>计划内实际 <b>" + Math.round(actualSeconds / 60) + "</b> 分</span><span>总进度 <b>" + E.pct(allDone, allCount) + "%</b></span></div></div>" +
        '<div class="ph-right">' + E.ring(E.pct(allDone, allCount), 64, 4) + "</div></section>" +
      (longTerm ? '<div class="plan-phase-note tiny muted">' + E.icon("calendar") + "<span>长期备考按「基础 → 强化 → 冲刺 → 考前」分阶段；这份安排覆盖未来 28 天，之后会随日期自动接上，不重写已排好的任务。</span></div>" : "") +
      '<div class="day-rail">' + dayCells + "</div>" +
      '<div class="plan-layout"><section><div class="section-head"><div><div class="section-title">' + (selected && selected.date === E.TODAY ? "今天" : selected ? E.cnDate(selected.date) : "") + " · " + (selected ? E.weekday(selected.date) : "") + '</div><div class="section-note">' + tasks.length + " 项 · 预计 " + budgetTotal + " 分钟" + (budgetTotal > plan.budget ? " · 超出每日预算 " + (budgetTotal - plan.budget) + " 分钟" : "") + "</div></div>" +
        '<span class="tiny muted">' + doneCount + " / " + tasks.length + " 完成</span></div>" +
        '<div class="task-list">' + (taskRows || '<div class="bank-empty">这一天没有安排任务。</div>') + "</section>" +
      '<aside class="plan-side"><section class="panel panel-pad"><div class="section-title">每天可用时间</div><div class="tiny muted">改完后，今天和之后的任务会重新安排；已完成的记录不会丢。</div>' +
        '<div class="seg" role="group" aria-label="每天可用时间">' + [30, 45, 60, 90].map(function (m) {
          return '<button data-plan-budget="' + m + '" aria-pressed="' + (plan.budget === m) + '">' + m + " 分</button>";
        }).join("") + "</div>" +
        '<div class="tiny muted">今天共 ' + todayTasks.length + " 项，预计 " + todayTasks.reduce(function (s, t) { return s + t.minutes; }, 0) + " 分钟。</div>" +
        '<div class="note">' + E.icon("alert") + "<span>预算按核心任务优先级分配；不可拆分的整卷如果超过预算，会单独标出「超出预算」，不会悄悄塞进其他任务。</span></div></section>" +
        '<section class="panel panel-pad"><div class="section-title">' + (daysLeft <= 14 ? "临近考试" : "考试目标") + '</div><div class="row" style="justify-content:space-between"><span class="muted tiny">考试日期</span><span class="mono">' + E.cnDate(goal.date) + "</span></div>" +
          '<div class="row" style="justify-content:space-between"><span class="muted tiny">及格 / 目标</span><span class="mono">' + goal.pass + " / " + goal.target + "</span></div>" +
          '<div class="row" style="justify-content:space-between"><span class="muted tiny">最近模考</span><span class="mono">' + (measuredRecent(scope) ? measuredRecent(scope).score + " / 100" : "还没有") + "</span></div>" +
          '<div class="note">' + E.icon("alert") + "<span>一次高分不会自动降低后面的任务量；等多次成绩稳定后，再减少投入。</span></div>" +
        "</section>" +
        (planHistory.length ? '<section class="panel panel-pad"><div class="section-title">历史计划</div><div class="tiny muted">切换目标或关闭目标时，旧计划原样归档；旧计划的题目与用时不会算进当前计划。</div>' +
          planHistory.slice(0, 3).map(function (h) {
            return '<div class="row" style="justify-content:space-between;gap:8px"><span class="tiny muted">' + E.cnDate((h.archivedAt || "").slice(0, 10) || h.start) + " · " + (h.archiveReason === "goal-changed" ? "目标变更" : h.archiveReason === "goal-disabled" ? "关闭目标" : "已归档") + '</span><span class="mono tiny">' + ((h.days || []).reduce(function (n, d) { return n + d.tasks.length; }, 0)) + " 项 · " + Math.round((h.actualSeconds || 0) / 60) + " 分</span></div>";
          }).join("") + "</section>" : "") +
        "</aside></div>";

    on("[data-plan-day]", "click", function () { E.ui.planDay = Number(this.dataset.planDay); renderPlan(); });
    on("[data-plan-budget]", "click", function () {
      const value = Number(this.dataset.planBudget);
      if (value === plan.budget) return;
      E.state.plan.budget = value;
      E.resetPlanFuture();
      E.ui.planDay = 0;
      renderPlan();
      E.showToast("已按每天 " + value + " 分钟重新安排，已完成记录保留");
    });
  }

  function measuredRecent(scopeArg) {
    return E.state.mockHistory.find(function (m) {
      return m.countsForTrend !== false && m.kind === "fixed" && mockInScope(m, scopeArg || currentScope());
    }) || null;
  }

  E.renderMock = renderMock;
  E.renderReport = renderReport;
  E.renderProfile = renderProfile;
  E.renderPlan = renderPlan;
})();
