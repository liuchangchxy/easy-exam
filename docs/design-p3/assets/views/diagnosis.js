/* 学习档案：先回答「是否在进步」「哪里在拖」，完整分析折叠。
   历史表现、当前可练覆盖率、当前薄弱程度分别计算；未纳入记录的考试不进入学习统计。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;
var showAllPractice = false, showAllExam = false;

function gradable(h, qid) {
  if (h.correctness === 'UNGRADED' || h.correctness === 'BLANK') return false;
  var q = EE.q(qid);
  return !q || q.type !== 'ESSAY';
}

V.diagnosis = {
  render: function () {
    var s = EE.summary();
    var chapters = EE.chapterStats();
    var hs = EE.historyStats();
    var series = [], recent = { n: 0, ok: 0 }, prior = { n: 0, ok: 0 };
    for (var i = 6; i >= 0; i--) {
      var d = new Date(Date.now() - i * EE.DAY);
      d.setHours(0, 0, 0, 0);
      var from = d.getTime(), to = from + EE.DAY;
      var n = 0, ok = 0;
      Object.keys(S.state).forEach(function (id) {
        S.state[id].history.forEach(function (h) {
          if (h.at >= from && h.at < to && gradable(h, id)) { n += 1; if (h.correct) ok += 1; }
        });
      });
      recent.n += n; recent.ok += ok;
      series.push({ label: (d.getMonth() + 1) + '/' + d.getDate(), value: n ? Math.round(ok / n * 100) : 0, empty: n === 0, n: n });
    }
    var priorFrom = Date.now() - 14 * EE.DAY, priorTo = Date.now() - 7 * EE.DAY;
    Object.keys(S.state).forEach(function (id) {
      S.state[id].history.forEach(function (h) {
        if (h.at >= priorFrom && h.at < priorTo && gradable(h, id)) { prior.n += 1; if (h.correct) prior.ok += 1; }
      });
    });
    var hasTrend = series.some(function (p) { return !p.empty; });
    var examAll = S.examHistory.length;
    var examRecorded = S.examHistory.filter(function (r) { return r.record !== false; }).length;

    var totalMinutes = 0, totalAnswered = 0;
    S.practiceHistory.forEach(function (r) { totalMinutes += r.minutes || 0; totalAnswered += (r.answered || 0); });
    S.examHistory.forEach(function (r) { totalMinutes += r.mins || 0; });
    var avgMin = totalAnswered ? (totalMinutes / totalAnswered) : null;

    var dueDone = 0;
    Object.keys(S.state).forEach(function (id) {
      S.state[id].history.forEach(function (h) { if (EE.dayKey(h.at) === EE.dayKey() && h.wasDue) dueDone += 1; });
    });
    var dueLeft = s.due;
    var dueRate = (dueDone + dueLeft) ? Math.round(dueDone / (dueDone + dueLeft) * 100) : null;

    var recentRate = recent.n ? Math.round(recent.ok / recent.n * 100) : null;
    var priorRate = prior.n ? Math.round(prior.ok / prior.n * 100) : null;
    var delta = recentRate != null && priorRate != null ? recentRate - priorRate : null;

    var tags = tagStats();

    return '<header class="page-head"><div><p class="page-eyebrow">复习 / 学习档案</p><h1 class="page-title">学习档案</h1>' +
      '<p class="page-sub">先看两件事：最近有没有在进步，哪里在拖。完整分析在下面，需要时再展开。</p></div>' +
      '<div class="page-actions"><a class="btn" href="#/review?tab=due">回到复习</a></div></header>' +

      '<section style="margin-top:24px"><div class="section-head"><h2 class="section-title">最近在进步吗</h2>' +
        '<span class="section-note">近 7 天 · 只有实际作答的客观题计入</span></div>' +
        (hasTrend ? C.chart(series, { label: '近 7 天作答正确率' }) +
          '<div class="chart-legend"><span><b>' + recent.n + '</b> 次客观作答</span>' +
          '<span>近 7 天正确率 <b>' + (recentRate == null ? '—' : recentRate + '%') + '</b></span>' +
          '<span>前 7 天 <b>' + (priorRate == null ? '—' : priorRate + '%') + '</b>' +
          (delta == null ? '' : '（' + (delta >= 0 ? '+' : '') + delta + ' 个百分点）') + '</span></div>' +
          '<p class="hint">这是按「已作答的客观题」算的正确率，不是考试得分率。主观题与未判分不计入分母；没有作答的日子留空，线会断开。</p>'
          : C.empty('还没有足够的数据', '做过几题之后，这里会出现按天变化的正确率。', '<a class="btn btn-primary" href="#/today">开始今天的学习</a>')) +
      '</section>' +

      '<section style="margin-top:36px"><div class="section-head"><h2 class="section-title">哪里在拖</h2>' +
        '<span class="section-note">按当前未清除错题与薄弱排序</span></div>' +
        (chapters.length ? '<div class="list" style="margin-top:8px">' + chapters.slice(0, 6).map(function (c) {
          var pct = Math.min(100, Math.round(c.attention / Math.max(1, c.total) * 100));
          return '<div class="list-row static"><div class="list-main">' +
            '<span class="list-title">' + EE.esc(c.name) + '</span>' +
            '<span class="list-meta">' + EE.esc(c.bankName) + ' · ' + c.wrong + ' 道未清除错题 · ' + c.weak + ' 道薄弱 · 共 ' + c.total + ' 题 · 作答 ' + c.attempts + ' 次</span>' +
            '<div class="progress" style="margin-top:6px"><span class="progress-fill" style="width:' + pct + '%"></span></div></div>' +
            '<div class="list-side"><button class="btn btn-sm" type="button" data-chapter="' + EE.esc(c.name) + '" data-bank="' + EE.esc(c.bank) + '">练这一章</button></div></div>';
        }).join('') + '</div>'
          : C.empty('还没有明显的薄弱章节', '继续做题，这里会按章节列出当前错得最多、标了薄弱的部分。', '')) +
        '<p class="hint" style="margin-top:8px">同名章节在不同题库里分开统计；百分比是「有错题或薄弱的题 ÷ 该章题目数」。</p>' +
      '</section>' +

      '<section style="margin-top:36px"><button class="link-btn" type="button" id="dg-more">展开完整分析</button>' +
        '<div id="dg-full" hidden style="margin-top:20px">' +
          '<div class="stat-row">' + C.stat(s.attempts, '累计作答次数') + C.stat(s.coverage == null ? '—' : s.coverage + '%', '当前可练覆盖率') +
            C.stat(hs.accuracy == null ? '—' : hs.accuracy + '%', '历史客观正确率') + C.stat(dueRate == null ? '—' : dueRate + '%', '今日到期完成率') +
            C.stat(dueLeft, '当前到期') + C.stat(s.mistakes, '未清除错题') + C.stat(s.mistakeEvents, '累计答错次数') + C.stat(s.weak, '薄弱') + '</div>' +
          '<p class="hint" style="margin-top:10px">覆盖率 = 做过的题 ÷ 当前可练的题。历史客观正确率只含可判分客观题，主观未判分单独统计；排除、归档、改题或权限变化不会改写既有历史。' +
            '今日到期完成率 = 今天完成的到期复习 ÷（今天完成 + 仍未完成），没有到期记录时显示「—」。</p>' +
          '<div class="stat-row" style="margin-top:20px">' + C.stat(totalMinutes + ' 分钟', '累计学习时长（练习 + 模考）') +
            C.stat(avgMin == null ? '—' : avgMin.toFixed(1) + ' 分钟', '平均每题用时') +
            C.stat(s.ungradedAttempts, '主观未判分作答') + '</div>' +

          '<div class="section-head" style="margin-top:28px"><h2 class="section-title" style="font-size:var(--fs-lg)">知识点标签</h2>' +
            '<span class="section-note">按真实标签聚合</span></div>' +
          (tags.length ? '<div class="dtable-wrap" style="margin-top:8px"><table class="dtable"><thead><tr><th>标签</th><th class="num">题目</th><th class="num">当前问题题</th><th class="num">作答</th><th class="num">客观正确率</th></tr></thead><tbody>' +
            tags.slice(0, 12).map(function (t) {
              return '<tr><td>' + EE.esc(t.name) + '</td><td class="num">' + t.total + '</td><td class="num">' + t.attention + '</td><td class="num">' + t.attempts + '</td><td class="num">' + (t.rate == null ? '—' : t.rate + '%') + '</td></tr>';
            }).join('') + '</tbody></table></div>' : '<p class="hint" style="margin-top:8px">还没有可聚合的标签。</p>') +

          '<div class="section-head" style="margin-top:28px"><h2 class="section-title" style="font-size:var(--fs-lg)">练习记录</h2>' +
            '<span class="section-note">共 ' + S.practiceHistory.length + ' 条' + (S.practiceHistory.length > 8 ? ' · ' + (showAllPractice ? '显示全部' : '显示最近 8 条') : '') + '</span></div>' +
          (S.practiceHistory.length ? '<div class="dtable-wrap" style="margin-top:8px"><table class="dtable"><thead><tr><th>时间</th><th>练习</th><th class="num">已答</th><th class="num">答对</th><th class="num">未判分</th><th class="num">正确率</th><th class="num">用时</th></tr></thead><tbody>' +
            (showAllPractice ? S.practiceHistory : S.practiceHistory.slice(0, 8)).map(function (r) {
              var answered = r.answered || 0;
              return '<tr><td>' + EE.esc(EE.fmtAt(r.at)) + '</td><td>' + EE.esc(r.title) + (r.abandoned ? ' <span class="tag plain">已放弃</span>' : '') + '</td>' +
                '<td class="num">' + answered + '</td><td class="num">' + r.correct + '</td><td class="num">' + (r.ungraded || 0) + '</td>' +
                '<td class="num">' + (answered ? Math.round(r.correct / answered * 100) + '%' : '—') + '</td><td class="num">' + r.minutes + ' 分</td></tr>';
            }).join('') + '</tbody></table></div>' +
            (S.practiceHistory.length > 8 ? '<button class="link-btn" type="button" id="dg-more-practice" style="margin-top:8px">' + (showAllPractice ? '收起' : '查看更多练习') + '</button>' : '') +
            '<p class="hint" style="margin-top:6px">正确率 = 答对客观题 ÷ 已答客观题；未判分主观题单独列出，不进入分母。</p>'
            : '<p class="hint" style="margin-top:8px">还没有已完成的练习。</p>') +

          '<div class="section-head" style="margin-top:28px"><h2 class="section-title" style="font-size:var(--fs-lg)">模考记录</h2>' +
            '<span class="section-note">共 ' + examAll + ' 场，其中 ' + examRecorded + ' 场纳入学习记录' + (examAll > 8 ? ' · ' + (showAllExam ? '显示全部' : '显示最近 8 条') : '') + '</span></div>' +
          '<div class="dtable-wrap" style="margin-top:8px"><table class="dtable"><thead><tr><th>时间</th><th>考试</th><th class="num">已答/共</th><th class="num">得分</th><th class="num">得分率</th><th>记录</th><th>报告</th></tr></thead><tbody>' +
            (showAllExam ? S.examHistory : S.examHistory.slice(0, 8)).map(function (r) {
              return '<tr><td>' + EE.esc(EE.fmtAt(r.at)) + '</td><td>' + EE.esc(r.name) + '</td><td class="num">' + (r.answeredAll != null ? r.answeredAll : r.answered) + ' / ' + r.items + '</td><td class="num">' + r.score + ' / ' + r.full + '</td><td class="num">' + (EE.examRate(r) == null ? '—' : EE.examRate(r) + '%') + '</td>' +
                '<td>' + (r.record === false ? '<span class="tag plain">未纳入</span>' : '<span class="tag ok">纳入</span>') + '</td>' +
                '<td><button class="link-btn" type="button" data-report="' + r.id + '">回看</button></td></tr>';
            }).join('') + '</tbody></table></div>' +
          (examAll > 8 ? '<button class="link-btn" type="button" id="dg-more-exam" style="margin-top:8px">' + (showAllExam ? '收起' : '查看更多模考') + '</button>' : '') +
          '<p class="hint" style="margin-top:8px">未纳入学习记录的模考仍保留成绩与报告，但不进入上面的正确率、错题与复习计划。</p>' +
        '</div>' +
      '</section>';
  },
  mount: function (root) {
    var more = root.querySelector('#dg-more');
    if (more) more.onclick = function () {
      var full = root.querySelector('#dg-full');
      full.hidden = !full.hidden;
      more.textContent = full.hidden ? '展开完整分析' : '收起完整分析';
    };
    var mp = root.querySelector('#dg-more-practice');
    if (mp) mp.onclick = function () { showAllPractice = !showAllPractice; EE.render(); };
    var me = root.querySelector('#dg-more-exam');
    if (me) me.onclick = function () { showAllExam = !showAllExam; EE.render(); };
    root.querySelectorAll('[data-chapter]').forEach(function (b) { b.onclick = function () {
      var name = b.dataset.chapter, bankId = b.dataset.bank;
      var qs = S.questions.filter(EE.practiceable).filter(function (q) { return EE.chapterMatch(bankId, q.chapter, name) && q.bank === bankId; });
      if (!qs.length) { EE.toast('这一章当前没有可练的题'); return; }
      C.startSession({ qids: qs.map(function (q) { return q.id; }), mode: 'PRACTICE', title: '专项 · ' + name });
    }; });
    root.querySelectorAll('[data-report]').forEach(function (b) { b.onclick = function () { EE.nav('#/exam/' + b.dataset.report + '?report=1'); }; });
  },
  reset: function () { showAllPractice = false; showAllExam = false; }
};

function tagStats() {
  var map = {};
  S.questions.filter(function (x) { return !x.archived && EE.bankReachable(x.bank); }).forEach(function (x) {
    (x.tags || []).forEach(function (t) {
      map[t] = map[t] || { name: t, total: 0, attention: 0, attempts: 0, graded: 0, correct: 0 };
      map[t].total += 1;
      var s = EE.stateFor(x.id);
      if ((s.mistakes > 0 && !s.cleared) || s.weak) map[t].attention += 1;
      s.history.forEach(function (h) {
        map[t].attempts += 1;
        if (h.correctness !== 'UNGRADED' && h.correctness !== 'BLANK' && x.type !== 'ESSAY') {
          map[t].graded += 1; if (h.correct) map[t].correct += 1;
        }
      });
    });
  });
  return Object.keys(map).map(function (k) {
    var t = map[k];
    t.rate = t.graded ? Math.round(t.correct / t.graded * 100) : null;
    return t;
  }).sort(function (a, b) { if (b.attention !== a.attention) return b.attention - a.attention; return b.total - a.total; });
}
})(window);
