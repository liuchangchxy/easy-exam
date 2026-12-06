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
  function measuredStats() {
    const scores = E.state.mockHistory.map(function (m) { return m.score; });
    const avg = scores.length ? Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length) : null;
    const spread = scores.length > 1 ? Math.max.apply(null, scores) - Math.min.apply(null, scores) : 0;
    return { count: scores.length, avg: avg, best: scores.length ? Math.max.apply(null, scores) : null, spread: spread, latest: E.state.mockHistory[0] || null };
  }

  /* ------------------------------------------------------------------ mock */
  function renderMock() {
    const active = E.activeMock();
    const latest = E.state.mockHistory[0];
    const measured = measuredStats();
    const goal = E.state.goal;
    const bank = E.bankById(goal.bankId);
    const bankCount = E.state.questions.filter(function (q) { return q.bankId === bank.id; }).length;
    const wrongCount = E.reviewSets().wrong.length;
    const remainingByActive = active ? Math.max(0, Math.round((active.deadline - Date.now()) / 1000)) : 0;

    const papers = [
      { key: "fixed", title: "模拟卷 A", kind: "全真模拟", count: 20, minutes: 20, desc: "按目标题库组卷 · 开考冻结题目版本 · 绝对截止", disabled: bankCount < 20 },
      { key: "quick", title: "快速测评", kind: "轻量测评", count: 10, minutes: 10, desc: "10 题建立独立成绩，不用完整模考时间", disabled: bankCount < 10 },
      { key: "retry", title: "错题再练", kind: "专项模考", count: Math.min(wrongCount, 20), minutes: Math.min(wrongCount, 20), desc: wrongCount ? "从当前错题抽题，独立作答" : "当前没有错题，先完成练习", disabled: wrongCount === 0 }
    ];

    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">模考 · 独立证据</div><h1 class="serif">模考中心</h1>' +
        '<p>开考即冻结题干、选项、答案与评分规则；限时按绝对截止时间计算，退出不暂停。</p></div>' +
        '<div class="head-actions">' + (active
          ? '<button class="btn btn-primary" data-act="resume-mock">' + E.icon("play") + "继续模考</button>"
          : '<button class="btn btn-primary" data-act="mock-start" data-paper="fixed">' + E.icon("target") + "开始模拟卷 A</button>") + "</div></div>" +
      (active ? '<div class="attempt-banner"><div class="grow"><div class="t">' + E.esc(active.title) + " 进行中</div><div class=\"s\">" +
        (remainingByActive <= 0 ? '<span class="warn">已到截止时间 · 重新打开会按到期收卷</span>' : "剩余 " + E.minutesLabel(remainingByActive) + " · 截止后不能继续作答") +
        " · 已答 " + active.items.filter(function (i) { return i.chosen && i.chosen.length; }).length + " / " + active.items.length + "</div></div>" +
        '<button class="btn btn-secondary btn-sm" data-act="resume-mock">继续</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="abandon-mock">放弃本次</button></div>' : "") +
      '<section class="stat-strip" style="margin-top:18px">' +
        '<div class="stat"><span class="stat-label">最近独立成绩</span><span class="stat-value">' + (latest ? latest.score : "—") + (latest ? '<span class="unit"> / 100</span>' : "") + '</span><span class="tiny muted">' + (latest ? E.cnDate(latest.date) + " · " + E.minutesText(latest.durationSec) : "尚无独立模考") + "</span></div>" +
        '<div class="stat"><span class="stat-label">近 ' + measured.count + ' 次平均</span><span class="stat-value">' + (measured.avg == null ? "—" : measured.avg) + '</span><span class="tiny muted">' + (measured.count ? "波动 " + measured.spread + " 分" : "至少完成 1 次") + "</span></div>" +
        '<div class="stat"><span class="stat-label">及格线</span><span class="stat-value">' + goal.pass + '<span class="unit"> / 100</span></span><span class="tiny muted">目标 ' + goal.target + " 分 · " + E.esc(goal.rules) + "</span></div>" +
        '<div class="stat"><span class="stat-label">可用题目</span><span class="stat-value">' + bankCount + '<span class="unit"> 题</span></span><span class="tiny muted">' + E.esc(bank.short) + " · 组卷不会混入其他题库</span></div>" +
      "</section>" +
      '<div class="mock-grid">' + papers.map(function (p) {
        return '<button class="paper" data-act="mock-start" data-paper="' + p.key + '"' + (p.disabled ? " disabled" : "") + '>' +
          '<span class="paper-top"><span class="paper-kind">' + p.kind + "</span>" + (p.disabled ? '<span class="badge badge-warn">候选不足</span>' : '<span class="badge">' + p.count + " 题</span>") + "</span>" +
          "<h3>" + p.title + "</h3><span class=\"paper-meta\">" + p.desc + "</span>" +
          '<span class="paper-meta mono">' + (p.disabled ? "需至少 1 道可用题" : p.count + " 题 · " + p.minutes + " 分钟 · 独立作答") + "</span>" +
          '<span class="paper-foot"><span class="tiny muted">' + (p.key === "fixed" ? "从当前题库 " + bankCount + " 题中抽 20 题，开考冻结" : p.key === "quick" ? "轻量但仍是独立证据" : "按当前错题组卷") + '</span><span class="arrow">' + E.icon("arrow-right") + "</span></span></button>";
      }).join("") + "</div>" +
      '<div class="mock-lower"><section class="panel"><div class="section-head"><div><div class="section-title">历史成绩</div><div class="section-note">历史报告按开考快照裁定，不随题目编辑改变。</div></div><span class="tiny muted">' + E.state.mockHistory.length + " 次</span></div>" +
        (E.state.mockHistory.length ? '<div class="history-table">' + E.state.mockHistory.map(function (m) {
          return '<div class="history-row"><button class="h-t" data-act="report" data-id="' + m.id + '" style="text-align:left"><span class="t" style="display:block">' + E.esc(m.title) + '</span><span class="d" style="display:block">' + E.cnDate(m.date) + " · 作答 " + m.answeredCount + "/" + m.items.length + " · " + E.minutesText(m.durationSec) + '</span></button>' +
            '<span class="h-score">' + m.score + '<span> / ' + m.total + "</span></span>" +
            '<span class="h-ok"><span class="badge ' + (m.score >= m.pass ? "badge-ok" : "badge-bad") + '">' + (m.score >= m.pass ? "已达线" : "未达线") + "</span></span>" +
            '<span class="h-date">' + (m.snapshotFrozen ? "快照已冻结" : "旧记录") + "</span></div>";
        }).join("") + "</div>" : '<div class="bank-empty">还没有独立模考成绩。单次练习正确率不能替代模考判断。</div>') +
      "</section>" +
      '<aside class="panel panel-pad"><div class="section-title">评分与规则</div>' +
        '<div class="rule-list">' +
          '<div class="rule-row"><span class="badge">单选</span><span>1 分，错选不得分</span></div>' +
          '<div class="rule-row"><span class="badge">多选</span><span>精确集合，少选/多选均不得分</span></div>' +
          '<div class="rule-row"><span class="badge">判断</span><span>1 分，答案唯一</span></div>' +
          '<div class="rule-row"><span class="badge">未答</span><span>0 分，报告单列</span></div>' +
        "</div>" +
        '<div class="note">' + E.icon("clock") + "<span>限时使用绝对截止时间：离开页面、刷新或切后台都不暂停。静态原型重新打开时按到期状态收卷，正式服务端负责权威收卷。</span></div>" +
        '<div class="note">' + E.icon("alert") + "<span>模考默认不计入练习建卡；需要计入时在开考配置中显式开启。</span></div>" +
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
      stage.innerHTML = '<div class="view-head"><div class="head-copy"><div class="eyebrow">模考 · 成绩报告</div><h1 class="serif">还没有可复盘的报告</h1><p>完成一次独立模考后，这里会显示固定快照的逐题裁定、失分范围与准备程度。</p></div></div>' +
        emptyState("target", "尚无模考记录", "练习正确率不能替代独立模考。先完成一次 10 或 20 题测评。", '<button class="btn btn-primary" data-act="nav" data-id="mock">去模考中心</button>');
      return;
    }
    const items = record.items;
    const measured = measuredStats();
    const reached = record.score >= record.pass;
    const lost = items.filter(function (i) { return !i.correct; });
    const wrongOnly = lost.filter(function (i) { return i.chosen && i.chosen.length; });
    const unanswered = items.filter(function (i) { return !i.chosen || !i.chosen.length; });
    const sectionsSorted = record.sections.slice().sort(function (a, b) { return (a.correct / a.count) - (b.correct / b.count); });
    const weakest = sectionsSorted[0];
    const readiness = record.score >= record.target
      ? (measured.count >= 2 && measured.avg >= record.target ? "已有多次成绩接近或达到目标；仍需关注波动。" : "本次达到目标线，但样本仍不足，不能判定稳定达标。")
      : record.score >= record.pass
        ? "本次达到及格线，未达到目标线；优先补最弱章节，而不是重复整套模考。"
        : "本次未达及格线；先按失分范围做短练，再进行下一次完整模考。";

    const rows = items.map(function (item, i) {
      const open = E.ui.reportOpen && E.ui.reportOpen.has(item.qid + "-" + i);
      return '<div class="q-review-item' + (open ? " is-open" : "") + '"><button class="q-review-row" data-act="report-item" data-key="' + item.qid + "-" + i + '">' +
        '<span class="num">' + E.pad(i + 1) + "</span>" +
        '<span class="body"><span class="s">' + E.esc(item.stem) + '</span><span class="ans">' +
          '<span>你的答案 <b>' + (item.chosen && item.chosen.length ? item.chosen.join("") : "未答") + "</b></span>" +
          '<span>正确答案 <b>' + item.answer.join("") + "</b></span>" +
          '<span class="' + (item.correct ? "ok" : "bad") + '">' + (item.correct ? "得 1 分" : "得 0 分") + "</span>" +
          '<span>' + E.esc(item.chapter) + "</span></span></span>" +
        '<span class="badge ' + (item.correct ? "badge-ok" : "badge-bad") + '">' + (item.correct ? "正确" : item.chosen && item.chosen.length ? "错误" : "未答") + "</span></button>" +
        '<div class="q-review-detail"><div class="options">' + item.options.map(function (o) {
          return '<div class="opt' + (item.answer.indexOf(o.key) !== -1 ? " is-correct" : "") + (item.chosen && item.chosen.indexOf(o.key) !== -1 && item.answer.indexOf(o.key) === -1 ? " is-picked-bad" : "") + '"><b>' + o.key + ".</b> " + E.esc(o.text) +
            (item.answer.indexOf(o.key) !== -1 ? " · 正确" : item.chosen && item.chosen.indexOf(o.key) !== -1 ? " · 你选了" : "") + "</div>";
        }).join("") + '</div><div class="explain">' + (item.explanation ? E.esc(item.explanation) : '<span class="warn">该版本缺解析，报告按当时快照标记为不完整。</span>') + "</div>" +
        '<div class="tiny muted" style="margin-top:8px">' + E.esc(item.bank) + " · " + E.esc(item.chapter) + " · " + (item.version ? "v" + item.version : "快照") + " · 快照 " + E.cnDate(record.date) + "</div></div></div>";
    }).join("");

    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">模考 · 成绩报告</div><h1 class="serif">' + E.esc(record.title) + '</h1><p>' + E.cnDate(record.date) + " · " + E.esc(record.finishMode) + " · 开考快照已冻结 · 共 " + items.length + " 题</p></div>" +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="nav" data-id="mock">模考中心</button>' +
        '<button class="btn btn-primary" data-act="report-fix" data-id="' + record.id + '">失分训练 · ' + lost.length + " 题</button></div></div>" +
      '<section class="panel report-hero"><div class="rh-left">' +
        '<div class="row wrap"><span class="badge ' + (reached ? "badge-ok" : "badge-bad") + '">' + (reached ? "已达到及格线" : "未达到及格线") + '</span><span class="badge">' + (record.score >= record.target ? "达到目标线" : "目标 " + record.target + " 分") + "</span>" +
          '<span class="badge">独立作答</span></div>' +
        '<div class="report-score">' + record.score + "<span> / " + record.total + "</span></div>" +
        '<div class="sub"><span>及格 ' + record.pass + "</span><span>·</span><span>目标 " + record.target + "</span><span>·</span><span>正确 " + record.correctCount + " / 已答 " + record.answeredCount + "</span><span>·</span><span>未答 " + record.unanswered + "</span></div>" +
        '<div class="tiny muted">分数按 100 分制折算；逐题得分为原始分。单次成绩不等同稳定达标。</div>' +
      "</div><div class=\"rh-right\">" + E.ring(record.score, 92, 5) +
        '<div class="meta-line">真实用时 ' + E.minutesText(record.durationSec) + '</div><div class="meta-line">' + (record.recorded ? "已计入练习记录" : "未计入练习建卡") + "</div>" +
      "</div></section>" +
      '<div class="report-grid"><section class="panel"><div class="section-head"><div><div class="section-title">章节失分</div><div class="section-note">按开考快照统计，不读取当前题库。</div></div></div>' +
        '<div class="section-score-list">' + record.sections.map(function (sec) {
          const p = E.pct(sec.correct, sec.count);
          return '<div class="section-score"><div class="top"><span>' + E.esc(sec.name) + '</span><span class="n">' + sec.correct + " / " + sec.count + " · " + p + '%</span></div><div class="bar"><i style="width:' + p + '%"></i><i class="lost" style="width:' + (100 - p) + '%"></i></div></div>';
        }).join("") + "</div></section>" +
        '<aside class="panel"><div class="section-head"><div><div class="section-title">准备程度</div><div class="section-note">按成绩与历史样本给出，不计算虚假通过率。</div></div></div><div class="report-notes">' +
          '<div class="report-note">' + E.icon("chart") + "<span>" + E.esc(readiness) + "</span></div>" +
          '<div class="report-note">' + E.icon("target") + "<span>最弱章节：" + E.esc(weakest ? weakest.name : "无") + "（" + (weakest ? E.pct(weakest.correct, weakest.count) : 0) + "%）。下一轮优先练这一范围，不必整套重考。</span></div>" +
          '<div class="report-note">' + E.icon("clock") + "<span>用时 " + E.minutesText(record.durationSec) + "，本卷限时 20 分钟；" + (record.durationSec > 1200 ? "已超出限时。" : "时间分配可用。") + "</span></div>" +
          '<div class="report-note">' + E.icon("alert") + "<span>近 " + measured.count + " 次模考平均 " + (measured.avg == null ? "—" : measured.avg) + " 分，波动 " + measured.spread + " 分。</span></div>" +
        "</div></aside></div>" +
      '<div class="report-actions"><button class="btn btn-primary" data-act="report-fix" data-id="' + record.id + '">练习全部失分题 · ' + lost.length + "</button>" +
        (wrongOnly.length ? '<button class="btn btn-secondary" data-act="report-fix-wrong" data-id="' + record.id + '">只练错答 · ' + wrongOnly.length + "</button>" : "") +
        (unanswered.length ? '<button class="btn btn-secondary" data-act="report-fix-unanswered" data-id="' + record.id + '">只练未答 · ' + unanswered.length + "</button>" : "") +
        '<button class="btn btn-ghost" data-act="report-retry-same" data-id="' + record.id + '">重考原卷</button>' +
        '<span class="grow"></span><span class="tiny muted">按开考快照内容练习，题目后来被编辑不影响本轮。</span></div>' +
      '<section class="q-review"><div class="section-head" style="padding:16px 18px 4px"><div><div class="section-title">逐题复盘</div><div class="section-note">展开查看当时选项、你的答案、标准答案与解析。</div></div><button class="link-btn" data-act="report-expand-all">' + (E.ui.reportOpen && E.ui.reportOpen.size ? "全部收起" : "全部展开") + "</button></div>" +
        rows + "</section>";

    on("[data-act='report-item']", "click", function () {});
  }

  /* --------------------------------------------------------------- profile */
  function renderProfile() {
    const stats = E.overallStats();
    const sets = E.reviewSets();
    const daily = E.dailyStats(14);
    const maxCount = Math.max.apply(null, daily.map(function (d) { return d.count; }).concat([1]));
    const chapters = E.chapterStats();
    const attempts = [];
    E.state.questions.forEach(function (q) {
      E.attemptsOf(q.id).forEach(function (a) {
        if (a.mode !== "recite" && a.mode !== "temp") attempts.push({ qid: q.id, a: a });
      });
    });
    const independent = attempts.length;
    const independentCorrect = attempts.filter(function (x) { return x.a.correct; }).length;
    const realSeconds = attempts.reduce(function (sum, x) { return sum + (x.a.elapsed || 0); }, 0);
    const measured = measuredStats();
    const weakChapters = chapters.filter(function (c) { return c.attempts >= 3; }).sort(function (a, b) { return a.accuracy - b.accuracy; });
    const weakest = weakChapters[0];
    const uncovered = E.nextUncovered(999);
    const activeWeak = sets.weak.length;

    const diag = [];
    if (sets.due.length) diag.push({ kind: "due", title: "到期复习先清空", desc: "到期卡片 " + sets.due.length + " 道，逾期会扩大积压；这是最直接的分值保护。", value: sets.due.length, unit: "道到期", act: "profile-due" });
    if (weakest) diag.push({ kind: "chapter", title: "最弱章节：" + weakest.name, desc: weakest.attempts + " 次作答正确率 " + weakest.accuracy + "%，覆盖 " + weakest.coverage + "%。按该章节范围短练。", value: weakest.accuracy, unit: "% 正确率", act: "profile-chapter", bank: weakest.bankId, chapter: weakest.chapterId });
    if (uncovered.length) diag.push({ kind: "coverage", title: "还有 " + uncovered.length + " 道题未独立作答", desc: "未覆盖意味着可能在考试中第一次遇到。补覆盖按题库顺序取题。", value: uncovered.length, unit: "道未覆盖", act: "profile-uncovered" });
    if (activeWeak) diag.push({ kind: "weak", title: "主动标记的薄弱题 " + activeWeak + " 道", desc: "这些题独立于章节正确率；建议逐题重做并决定是否取消标记。", value: activeWeak, unit: "道薄弱", act: "profile-weak" });
    if (!diag.length) diag.push({ kind: "clean", title: "当前没有明显的失分入口", desc: "到期、错题与薄弱都已清空，可做一次模考检验稳定度。", value: 0, unit: "项", act: "profile-mock" });

    const chapterRows = chapters.map(function (c) {
      return '<div class="ch-row"><div class="top"><span>' + E.esc(c.name) + '</span><span class="n">' + (c.attempts ? c.accuracy + "% · " + c.attempts + " 次" : "未作答") + '</span></div><div class="bar"><i style="width:' + c.coverage + '%"></i></div><div class="pct">' + c.covered + "/" + c.total + "</div></div>";
    }).join("");

    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">档案 · 备考诊断</div><h1 class="serif">你的学习证据</h1><p>先给有范围的行动，再看数据。正确率基于全部独立作答次数，不拿最后一次结果冒充整体。</p></div>' +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="nav" data-id="plan">学习计划</button><button class="btn btn-primary" data-act="open-mock">开始模考</button></div></div>' +
      '<div class="profile-grid"><div>' +
        '<section class="panel" style="margin-bottom:20px"><div class="section-head" style="padding:18px 18px 0"><div><div class="section-title">现在最值得做的三件事</div><div class="section-note">按到期、真实正确率、覆盖与主动标记排序；每个动作都有明确范围。</div></div></div>' +
          '<div class="diagnosis">' + diag.slice(0, 3).map(function (d, i) {
            return '<div class="diag-row"><span class="rank">' + (i + 1) + '</span><div class="copy"><div class="t">' + E.esc(d.title) +
              (d.kind === "chapter" ? '<span class="badge badge-warn">推断</span>' : d.kind === "weak" ? '<span class="badge">主动标记</span>' : "") + '</div><div class="s">' + E.esc(d.desc) + "</div></div>" +
              '<div class="diag-stat"><div style="text-align:right"><div class="v">' + d.value + '</div><div class="l">' + d.unit + '</div></div>' +
              '<button class="btn btn-secondary btn-sm" data-act="' + d.act + '"' + (d.bank ? ' data-bank="' + d.bank + '" data-chapter="' + d.chapter + '"' : "") + ">去练</button></div></div>";
          }).join("") + "</div></section>" +
        '<section class="stat-strip" style="margin-bottom:20px">' +
          '<div class="stat"><span class="stat-label">独立作答</span><span class="stat-value">' + independent + '<span class="unit"> 次</span></span><span class="tiny muted">不含背题与临时测试</span></div>' +
          '<div class="stat"><span class="stat-label">全部作答正确率</span><span class="stat-value">' + E.pct(independentCorrect, independent) + '<span class="unit">%</span></span><span class="tiny muted">' + independentCorrect + " / " + independent + " 次</span></div>" +
          '<div class="stat"><span class="stat-label">可练覆盖</span><span class="stat-value">' + stats.covered + '<span class="unit"> / ' + stats.total + '</span></span><span class="tiny muted">' + stats.coverage + "% 已独立作答 · 排除 " + (E.state.questions.length - stats.total) + " 题</span></div>" +
          '<div class="stat"><span class="stat-label">真实用时</span><span class="stat-value">' + Math.round(realSeconds / 60) + '<span class="unit"> 分</span></span><span class="tiny muted">按每题实际用时累计</span></div>' +
        "</section>" +
        '<section class="panel chart-panel"><div class="section-head"><div><div class="section-title">近 14 天作答</div><div class="section-note">柱高为作答次数，数字为当天正确率；空白表示没有作答。</div></div><span class="tiny muted">真实记录</span></div>' +
          '<div class="trend-bars">' + daily.map(function (d) {
            const h = d.count ? Math.max(8, Math.round((d.count / maxCount) * 100)) : 2;
            return '<div class="trend-col" title="' + d.date + " · " + d.count + " 次 · 正确率 " + d.accuracy + '%"><div class="trend-bar' + (d.count ? "" : " is-empty") + '" style="height:' + h + '%"><span>' + (d.count ? d.accuracy : "") + "</span></div><div class=\"trend-x\">" + E.cnDate(d.date).replace("月", "/").replace("日", "") + "</div></div>";
          }).join("") + "</div>" +
          '<div class="chart-legend"><span class="key"><i></i>作答次数</span><span class="key">每日正确率见柱内数字</span><span class="grow"></span><span class="tiny muted">按真实作答日期归档</span></div></section>' +
        '<div class="history-block"><div class="section-head"><div><div class="section-title">练习历史</div><div class="section-note">包含真实用时与记录状态；临时测试不计入。</div></div></div>' +
          '<div class="simple-history">' + (E.state.practiceHistory.length ? E.state.practiceHistory.slice(0, 8).map(function (s) {
            return '<div class="simple-line"><span class="t">' + E.esc(s.title) + '</span><span class="d">' + E.cnDate(s.date) + '</span><span class="r">' + s.correct + "/" + s.total + " · " + E.minutesText(s.durationSec) + "</span></div>";
          }).join("") : '<div class="bank-empty">还没有已完成的练习会话。</div>') + "</div></div>" +
      "</div>" +
      '<aside class="home-side">' +
        '<section class="panel weak-list"><div class="section-head"><div><div class="section-title">章节证据</div><div class="section-note">正确率与覆盖分开看；低正确率不等于主动薄弱。</div></div></div>' +
          '<div class="chapter-bars">' + chapterRows + "</div></section>" +
        '<section class="panel recent-mock"><div class="section-head"><div><div class="section-title">独立成绩趋势</div><div class="section-note">' + (measured.count ? "近 " + measured.count + " 次 · 平均 " + measured.avg + " 分" : "尚无成绩") + "</div></div></div>" +
          (E.state.mockHistory.length ? E.state.mockHistory.slice(0, 5).map(function (m) {
            return '<button class="recent-line" data-act="report" data-id="' + m.id + '"><span class="l"><span class="t" style="display:block">' + E.cnDate(m.date) + " · " + E.esc(m.title) + '</span><span class="d" style="display:block">' + (m.score >= m.pass ? "达线" : "未达线") + " · 用时 " + E.minutesText(m.durationSec) + '</span></span><span class="score">' + m.score + "<span> / " + m.total + "</span></span></button>";
          }).join("") : '<div class="tiny muted">完成模考后显示趋势。</div>') +
        "</section>" +
        '<section class="panel panel-pad"><div class="section-title">背题阅读</div>' +
          '<div class="tiny muted">快速背题只记录阅读进度，不作为独立作答证据，也不参与正确率。</div>' +
          '<div class="row" style="justify-content:space-between"><span class="tiny muted">已读题目</span><span class="mono">' + E.state.questions.filter(function (q) { return E.rec(q.id).read && E.rec(q.id).read.count; }).length + " 题</span></div>" +
        "</section>" +
      "</aside></div>";
  }

  /* ------------------------------------------------------------------ plan */
  function renderPlan() {
    const plan = E.activePlan();
    const goal = E.state.goal;
    const days = E.dayDiff(goal.date);
    if (!plan) {
      stage.innerHTML =
        '<div class="view-head"><div class="head-copy"><div class="eyebrow">计划 · 可选能力</div><h1 class="serif">把剩余天数变成可执行安排</h1><p>计划只重排学习任务，不锁定核心刷题。没有计划也可以使用今日推荐、复习与模考。</p></div></div>' +
        '<section class="panel plan-empty">' +
          '<div class="plan-empty-copy"><div class="section-title">以 ' + E.cnDate(goal.date) + ' 考试为目标，按每日预算与当前覆盖生成任务（最多 7 天）</div>' +
          '<p class="muted">首日按到期、薄弱与未覆盖排；第 2 / 5 天安排模拟卷；考前一天只看错题与笔记。任务与真实会话关联，完成后自动抵扣。</p>' +
          '<div class="budget-choice" role="group" aria-label="每日预算">' + [30, 45, 60, 90].map(function (m) { return '<button class="chip" data-plan-budget="' + m + '" aria-pressed="' + (m === 60) + '">' + m + " 分钟</button>"; }).join("") + "</div>" +
          '<div class="row" style="margin-top:16px"><button class="btn btn-primary" data-act="plan-create">生成学习计划</button><span class="tiny muted">预计 ' + Math.max(1, Math.ceil((E.overallStats().total - E.overallStats().covered) / 8)) + " 天覆盖剩余题目</span></div></div>" +
          '<div class="plan-empty-side"><div class="tiny muted">生成前可确认</div><div class="check-line">' + E.icon("check") + "按真实日期排任务</div><div class=\"check-line\">" + E.icon("check") + "预算改变会重排剩余任务</div><div class=\"check-line\">" + E.icon("check") + "完成会话自动抵扣任务</div><div class=\"check-line\">" + E.icon("check") + "支持暂停、跳过、补做</div></div>" +
        "</section>";
      on("[data-plan-budget]", "click", function () {
        E.ui.planBudget = Number(this.dataset.planBudget);
        $$("[data-plan-budget]").forEach(function (el) { el.setAttribute("aria-pressed", String(Number(el.dataset.planBudget) === E.ui.planBudget)); });
      });
      return;
    }
    const selected = plan.days[E.ui.planDay] || plan.days[0];
    const tasks = selected.tasks;
    const doneCount = tasks.filter(function (t) { return t.status === "done"; }).length;
    const allDone = E.allTasks().filter(function (t) { return t.status === "done"; }).length;
    const allCount = E.allTasks().length;
    const todayTasks = E.taskForDate(E.TODAY);
    const todayDone = todayTasks.filter(function (t) { return t.status === "done"; }).length;
    const nextTask = todayTasks.find(function (t) { return t.status === "todo" || t.status === "skipped"; });
    const actualSeconds = E.state.practiceHistory.reduce(function (sum, s) { return sum + (s.durationSec || 0); }, 0);

    const dayCells = plan.days.map(function (d, i) {
      const done = d.tasks.filter(function (t) { return t.status === "done"; }).length;
      const skipped = d.tasks.filter(function (t) { return t.status === "skipped"; }).length;
      return '<button class="day-cell' + (d.date === E.TODAY ? " today" : "") + '" data-plan-day="' + i + '" aria-pressed="' + (E.ui.planDay === i) + '">' +
        '<span class="dw">' + (d.date === E.TODAY ? "今天" : E.weekday(d.date)) + '</span><span class="dd">' + Number(d.date.slice(8)) + '</span>' +
        '<span class="dm">' + (d.tasks.length ? done + "/" + d.tasks.length + " 项" + (skipped ? " · 跳 " + skipped : "") : "无任务") + "</span></button>";
    }).join("");

    const taskRows = tasks.map(function (t) {
      const isPast = selected.date < E.TODAY;
      const canStart = t.status !== "done" && !plan.paused;
      const actual = t.sessionId ? (E.state.practiceHistory.find(function (s) { return s.id === t.sessionId; }) || E.state.mockHistory.find(function (m) { return m.id === t.sessionId; })) : null;
      return '<div class="task-row' + (t.status === "done" ? " is-done" : "") + (t.status === "skipped" ? " is-skipped" : "") + '">' +
        '<button class="task-check" data-act="task-toggle" data-id="' + t.id + '" aria-checked="' + (t.status === "done") + '" aria-label="' + (t.status === "done" ? "撤销完成" : "标记完成") + '">' + (t.status === "done" ? E.icon("check") : "") + "</button>" +
        '<div class="body"><div class="t">' + E.esc(t.title) + "</div><div class=\"s\"><span class=\"badge\">" + E.esc(t.type) + "</span><span>" + E.esc(t.desc) + "</span></div>" +
          '<div class="s">' + (actual ? '<span class="ok">实际用时 ' + E.minutesText(actual.durationSec) + "</span>" : '<span>预计 ' + t.minutes + " 分钟</span>") +
          (t.status === "skipped" ? '<span class="warn">已跳过 · 可恢复</span>' : "") + (isPast && t.status === "todo" ? '<span class="warn">待补做</span>' : "") + "</div></div>" +
        '<div class="side"><span class="time">' + t.count + " 题</span>" +
          (canStart ? '<button class="btn btn-primary btn-sm" data-act="task-start" data-id="' + t.id + '" data-preset="' + t.preset + '">' + (isPast ? "补做" : t.status === "skipped" ? "恢复并做" : "开始") + "</button>" : t.status === "done" ? '<span class="badge badge-ok">已完成</span>' : '<span class="badge">已暂停</span>') +
          '<button class="link-btn" data-act="' + (t.status === "done" ? "task-toggle" : "task-skip") + '" data-id="' + t.id + '">' + (t.status === "done" ? "撤销完成" : t.status === "skipped" ? "恢复" : "跳过") + "</button>" +
        "</div></div>";
    }).join("");

    stage.innerHTML =
      '<div class="view-head"><div class="head-copy"><div class="eyebrow">计划 · 真实日期</div><h1 class="serif">' + plan.days.length + ' 天学习安排</h1><p>' + E.cnDate(plan.start) + " 至 " + E.cnDate(plan.days[plan.days.length - 1].date) + " · 每日预算 " + plan.budget + " 分钟 · 考试 " + E.cnDate(goal.date) + "（" + E.countdown(goal.date) + "）</p></div>" +
        '<div class="head-actions"><button class="btn btn-secondary" data-act="plan-toggle">' + (plan.paused ? "恢复计划" : "暂停计划") + "</button>" +
        '<button class="btn btn-secondary" data-act="plan-reset">按当前证据重排</button>' +
        (nextTask ? '<button class="btn btn-primary" data-act="task-start" data-id="' + nextTask.id + '" data-preset="' + nextTask.preset + '">' + (nextTask.status === "skipped" ? "恢复并做今日任务" : "开始今日任务") + "</button>" : '<button class="btn btn-secondary" data-act="nav" data-nav="home">今日任务已完成 · 返回推荐</button>') + "</div></div>" +
      (plan.paused ? '<div class="inline-warn">' + E.icon("alert") + "<span>计划已暂停。核心刷题、复习与模考仍可使用；恢复会按剩余天数重排未完成任务，不覆盖已完成历史。</span></div>" : "") +
      '<section class="panel plan-head-card"><div class="ph-left"><div class="row wrap"><span class="badge">进行中</span><span class="badge">' + allCount + " 项任务</span><span class=\"badge\">" + allDone + " 已完成</span></div>" +
        '<div class="section-title">今天还有 ' + Math.max(0, todayTasks.length - todayDone) + " 项 · 约 " + todayTasks.filter(function (t) { return t.status === "todo"; }).reduce(function (s, t) { return s + t.minutes; }, 0) + " 分钟</div>" +
        '<div class="budget"><span>每日预算 <b>' + plan.budget + "</b> 分</span><span>真实累计 <b>" + Math.round(actualSeconds / 60) + "</b> 分</span><span>总进度 <b>" + E.pct(allDone, allCount) + "%</b></span></div></div>" +
        '<div class="ph-right">' + E.ring(E.pct(allDone, allCount), 64, 4) + "</div></section>" +
      '<div class="day-rail">' + dayCells + "</div>" +
      '<div class="plan-layout"><section><div class="section-head"><div><div class="section-title">' + (selected.date === E.TODAY ? "今天" : E.cnDate(selected.date)) + " · " + E.weekday(selected.date) + '</div><div class="section-note">' + tasks.length + " 项 · " + tasks.reduce(function (s, t) { return s + t.minutes; }, 0) + " 分钟预计</div></div>" +
        '<span class="tiny muted">' + doneCount + " / " + tasks.length + " 完成</span></div>" +
        '<div class="task-list">' + (taskRows || '<div class="bank-empty">这一天没有安排任务。</div>') + "</div></section>" +
      '<aside class="plan-side"><section class="panel panel-pad"><div class="section-title">调整预算</div><div class="tiny muted">改变预算会立即重排今天及之后的未完成任务，已完成与历史不被覆盖。</div>' +
        '<div class="seg" role="group" aria-label="每日预算">' + [30, 45, 60, 90].map(function (m) {
          return '<button data-plan-budget="' + m + '" aria-pressed="' + (plan.budget === m) + '">' + m + " 分</button>";
        }).join("") + "</div>" +
        '<div class="tiny muted">当前预算下今日任务 ' + todayTasks.length + " 项，预计 " + todayTasks.reduce(function (s, t) { return s + t.minutes; }, 0) + " 分钟。</div></section>" +
        '<section class="panel panel-pad"><div class="section-title">' + (days <= 14 ? "临近考试" : "考试目标") + '</div><div class="row" style="justify-content:space-between"><span class="muted tiny">考试日期</span><span class="mono">' + E.cnDate(goal.date) + "</span></div>" +
          '<div class="row" style="justify-content:space-between"><span class="muted tiny">及格 / 目标</span><span class="mono">' + goal.pass + " / " + goal.target + "</span></div>" +
          '<div class="row" style="justify-content:space-between"><span class="muted tiny">最近模考</span><span class="mono">' + (E.state.mockHistory[0] ? E.state.mockHistory[0].score + " / 100" : "尚无") + "</span></div>" +
          '<div class="note">' + E.icon("alert") + "<span>计划不会因为一次高分自动降低强度；稳定度需要多次独立成绩。</span></div>" +
        "</section></aside></div>";

    on("[data-plan-day]", "click", function () { E.ui.planDay = Number(this.dataset.planDay); renderPlan(); });
    on("[data-plan-budget]", "click", function () {
      const value = Number(this.dataset.planBudget);
      E.state.plan.budget = value;
      E.resetPlanFuture();
      E.ui.planDay = 0;
      renderPlan();
      E.showToast("已按每日 " + value + " 分钟重排剩余任务，已完成记录保留");
    });
  }

  E.renderMock = renderMock;
  E.renderReport = renderReport;
  E.renderProfile = renderProfile;
  E.renderPlan = renderPlan;
})();
