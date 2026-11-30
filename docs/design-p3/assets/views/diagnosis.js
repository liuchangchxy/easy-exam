/* 学习档案：默认只回答「是否在进步」「哪里在拖」；完整分析折叠。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

V.diagnosis = {
  render: function () {
    var s = EE.summary();
    var chapters = EE.chapterStats();
    var series = [];
    for (var i = 6; i >= 0; i--) {
      var d = new Date(Date.now() - i * EE.DAY);
      d.setHours(0, 0, 0, 0);
      var from = d.getTime(), to = from + EE.DAY;
      var n = 0, ok = 0;
      Object.keys(S.state).forEach(function (id) {
        S.state[id].history.forEach(function (h) {
          if (h.at >= from && h.at < to) { n += 1; if (h.correct) ok += 1; }
        });
      });
      series.push({ label: (d.getMonth() + 1) + '/' + d.getDate(), value: n ? Math.round(ok / n * 100) : 0, empty: n === 0, n: n });
    }
    var hasTrend = series.some(function (p) { return !p.empty; });

    return '<header class="page-head"><div><p class="page-eyebrow">复习 / 学习档案</p><h1 class="page-title">学习档案</h1>' +
      '<p class="page-sub">先看两件事：最近有没有在进步，哪里在拖。完整分析在下面，需要时再展开。</p></div>' +
      '<div class="page-actions"><a class="btn" href="#/review?tab=due">回到复习</a></div></header>' +

      '<section style="margin-top:24px"><div class="section-head"><h2 class="section-title">最近在进步吗</h2>' +
        '<span class="section-note">近 7 天 · 只有实际作答的日期计入</span></div>' +
        (hasTrend ? C.chart(series, { label: '近 7 天作答正确率' }) +
          '<div class="chart-legend"><span><b>' + series.filter(function (p) { return !p.empty; }).reduce(function (a, p) { return a + p.n; }, 0) + '</b> 次作答</span>' +
          '<span>最高 ' + Math.max.apply(null, series.filter(function (p) { return !p.empty; }).map(function (p) { return p.value; })) + '%</span>' +
          '<span class="muted">纵轴为正确率 0–100%</span></div>' +
          '<p class="hint">这是按「已作答的客观题」算的正确率，不是考试得分率。没有作答的日子留空，线会断开——不会把空日画成 0%，也不会拿昨天的数值顶上去。</p>'
          : C.empty('还没有足够的数据', '做过几题之后，这里会出现按天变化的正确率。', '<a class="btn btn-primary" href="#/today">开始今天的学习</a>')) +
      '</section>' +

      '<section style="margin-top:36px"><div class="section-head"><h2 class="section-title">哪里在拖</h2>' +
        '<span class="section-note">按错题数量排序</span></div>' +
        (chapters.length ? '<div class="list" style="margin-top:8px">' + chapters.slice(0, 6).map(function (c) {
          var pct = Math.min(100, Math.round(c.wrong / Math.max(1, c.total) * 100));
          return '<div class="list-row static"><div class="list-main">' +
            '<span class="list-title">' + EE.esc(c.name) + '</span>' +
            '<span class="list-meta">' + c.wrong + ' 道错题 · 共作答 ' + c.total + ' 次</span>' +
            '<div class="progress" style="margin-top:6px"><span class="progress-fill" style="width:' + pct + '%"></span></div></div>' +
            '<div class="list-side"><button class="btn btn-sm" type="button" data-chapter="' + EE.esc(c.name) + '">练这一章</button></div></div>';
        }).join('') + '</div>'
          : C.empty('还没有明显的薄弱章节', '继续做题，这里会按章节列出错得最多的部分。', '')) +
      '</section>' +

      '<section style="margin-top:36px"><button class="link-btn" type="button" id="dg-more">展开完整分析</button>' +
        '<div id="dg-full" hidden style="margin-top:20px">' +
          '<div class="stat-row">' + C.stat(s.attempts, '累计作答') + C.stat(s.coverage == null ? '—' : s.coverage + '%', '题库覆盖率') +
            C.stat(s.accuracy == null ? '—' : s.accuracy + '%', '累计正确率') + C.stat(s.due, '今日到期') + C.stat(s.mistakes, '未清除错题') + C.stat(s.weak, '薄弱') + '</div>' +
          '<p class="hint" style="margin-top:10px">覆盖率 = 做过的题 ÷ 可练的题。可练的题已排除归档、已排除的题，所以分母是真实可练量。没有数据时显示「—」，不显示 0% 或 100%。</p>' +
          '<div class="section-head" style="margin-top:28px"><h2 class="section-title" style="font-size:var(--fs-lg)">近期学习记录</h2></div>' +
          '<div class="dtable-wrap" style="margin-top:8px"><table class="dtable"><thead><tr><th>时间</th><th>类型</th><th>题库</th><th class="num">已答/共</th><th class="num">得分</th><th class="num">得分率</th><th>报告</th></tr></thead><tbody>' +
            S.examHistory.slice(0, 6).map(function (r) {
              return '<tr><td>' + r.at + '</td><td>模考</td><td>' + EE.esc(r.name) + '</td><td class="num">' + r.answered + ' / ' + r.items + '</td><td class="num">' + r.score + ' / ' + r.full + '</td><td class="num">' + (EE.examRate(r) == null ? '—' : EE.examRate(r) + '%') + '</td>' +
                '<td><button class="link-btn" type="button" data-report="' + r.id + '">回看</button></td></tr>';
            }).join('') +
          '</tbody></table></div>' +
          '<p class="hint" style="margin-top:8px">这里只有考试记录。练习的逐次记录在题目页的「上次作答」里，不在档案里堆成一张大表。</p>' +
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
    root.querySelectorAll('[data-chapter]').forEach(function (b) { b.onclick = function () {
      var name = b.dataset.chapter;
      var qs = S.questions.filter(EE.practiceable).filter(function (q) { return q.chapter === name; });
      if (!qs.length) { EE.toast('这一章没有可练的题'); return; }
      C.startSession({ qids: qs.map(function (q) { return q.id; }), mode: 'PRACTICE', title: '专项 · ' + name });
    }; });
    root.querySelectorAll('[data-report]').forEach(function (b) { b.onclick = function () { EE.nav('#/exam/' + b.dataset.report + '?report=1'); }; });
  }
};
})(window);
