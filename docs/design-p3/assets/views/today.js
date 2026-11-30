/* 今天页：一张卡回答「今天做什么」；自主练习、专项与模考作为并列入口保留。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

V.today = {
  render: function () {
    var s = EE.summary();
    var budget = S.settings.dailyBudget;
    var tq = EE.todayQueue(budget);
    var active = S.sessions.find(function (x) { return !x.done && x.answers && Object.keys(x.answers).length; });

    var split = {};
    tq.items.forEach(function (i) { split[i.reason] = (split[i.reason] || 0) + 1; });
    var splitTxt = Object.keys(split).map(function (k) { return k + ' ' + split[k]; }).join(' · ');

    var rowItems = '<div class="list">' + tq.items.map(function (it) {
      return '<div class="list-row static">' +
        '<div class="list-main"><span class="list-title" style="font-weight:400;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden">' + EE.esc(it.q.stem) + '</span>' +
        '<span class="list-meta">' + C.typeLabel(it.q.type) + ' · ' + EE.esc(it.q.chapter) + ' · ' + EE.esc(EE.bank(it.q.bank).name) + '</span></div>' +
        '<div class="list-side">' + C.reasonTag(it.reason) + '</div>' +
      '</div>';
    }).join('') + '</div>';

    var weeks = EE.dueByDay(7);
    var maxW = Math.max.apply(null, weeks.map(function (w) { return w.count; }).concat([1]));

    return '' +
    '<header class="page-head"><div>' +
      '<p class="page-eyebrow">' + new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }) + ' · 第 ' + weekNo() + ' 周</p>' +
      '<h1 class="page-title">今天</h1>' +
      '<p class="page-sub">' + (tq.items.length ? '按到期与错题排好的一份队列，做完这一份，今天的学习就结束了。' : '今天没有必须完成的题，可以自主练习或开始一次模考。') + '</p>' +
    '</div>' +
    '<div class="page-actions">' +
      '<button class="btn" type="button" id="today-exam">去模考</button>' +
      '<button class="btn btn-primary btn-hero" type="button" id="today-free">自主练习</button>' +
    '</div></header>' +

    (active ? '<div class="notice info" style="margin-bottom:16px">' + EE.icon('clock') +
      '<div class="notice-body"><span class="notice-title">有一份没做完的练习</span>' +
      '<span>' + EE.esc(active.title || '练习') + ' · 已答 ' + Object.keys(active.answers).length + ' / ' + active.qids.length + '</span>' +
      '<span class="od-cluster" style="margin-top:6px"><button class="btn btn-sm btn-primary" type="button" id="today-resume">继续上次</button>' +
      '<button class="btn btn-sm" type="button" id="today-abandon">放弃这份</button></span></div></div>' : '') +

    '<div class="today-card">' +
      '<div class="od-row" style="align-items:flex-start;gap:24px;flex-wrap:wrap">' +
        '<div style="flex:1;min-width:220px">' +
          '<div class="today-figure"><span class="today-big">' + tq.items.length + '</span><span class="today-unit">题</span>' +
          '<span class="today-unit" style="color:var(--ink-3)">· 约 ' + tq.minutes + ' 分钟</span></div>' +
          '<div class="today-split">' + (splitTxt || '今天没有到期的题') + '</div>' +
          (tq.total > tq.items.length ? '<p class="hint" style="margin-top:8px">按你每天 ' + budget + ' 分钟的预算，今天排 ' + tq.items.length + ' 题；另外还有 ' + (tq.total - tq.items.length) + ' 题到期或在错题里，会顺延到之后几天。它们的状态不会因为没做而改变。</p>' : '') +
        '</div>' +
        '<div style="flex:none">' +
          (tq.items.length ? '<button class="btn btn-primary btn-hero" type="button" id="today-start">开始今天这 ' + tq.items.length + ' 题</button>'
                           : '<button class="btn btn-primary btn-hero" type="button" id="today-free2">自主练习</button>') +
        '</div>' +
      '</div>' +
      (tq.items.length ? '<details style="margin-top:16px"><summary class="link-btn" style="cursor:pointer">展开看这 ' + tq.items.length + ' 题</summary>' + rowItems + '</details>' : '') +
    '</div>' +

    '<div class="od-grid" style="--od-cols:2;--od-gap:32px;margin-top:32px">' +
      '<section><div class="section-head"><h2 class="section-title">接下来 7 天</h2><span class="section-note">按真实到期日</span></div>' +
        '<div class="od-stack" style="--gap:6px;margin-top:12px">' + weeks.map(function (w) {
          var dt = w.date;
          var label = dt.toLocaleDateString('zh-CN', { weekday: 'short', month: 'numeric', day: 'numeric' });
          return '<div class="od-row"><span style="width:92px;font-size:var(--fs-sm);color:var(--ink-3)">' + label + '</span>' +
            '<div class="progress" style="flex:1"><span class="progress-fill" style="width:' + Math.round(w.count / maxW * 100) + '%"></span></div>' +
            '<span class="list-end" style="width:44px">' + (w.count || '—') + '</span></div>';
        }).join('') + '</div>' +
        '<p class="hint" style="margin-top:10px">共 ' + weeks.reduce(function (a, b) { return a + b.count; }, 0) + ' 题到期。</p>' +
      '</section>' +
      '<section><div class="section-head"><h2 class="section-title">按你的情况</h2></div>' +
        '<div class="od-stack" style="--gap:0;margin-top:4px">' +
          '<button class="plan-row" type="button" data-go="#/review?tab=due"><span class="plan-index">01</span>' +
            '<span class="plan-main"><span class="plan-title">专项复习</span><span class="plan-meta">待复习 ' + s.due + ' · 错题 ' + s.mistakes + ' · 薄弱 ' + s.weak + '</span></span>' + EE.icon('arrow-right') + '</button>' +
          '<button class="plan-row" type="button" data-go="#/banks"><span class="plan-index">02</span>' +
            '<span class="plan-main"><span class="plan-title">按题库练</span><span class="plan-meta">' + S.banks.filter(function (b) { return !b.archived; }).length + ' 个可访问的题库</span></span>' + EE.icon('arrow-right') + '</button>' +
          '<button class="plan-row" type="button" data-go="#/diagnosis"><span class="plan-index">03</span>' +
            '<span class="plan-main"><span class="plan-title">学习档案</span><span class="plan-meta">覆盖率 ' + (s.coverage == null ? '—' : s.coverage + '%') + ' · 在拖的章节与直接练</span></span>' + EE.icon('arrow-right') + '</button>' +
        '</div>' +
      '</section>' +
    '</div>';
  },
  mount: function (root) {
    var tq = EE.todayQueue(S.settings.dailyBudget);
    function startToday() {
      if (!tq.items.length) return C.openStartPanel();
      C.startSession({ qids: tq.items.map(function (i) { return i.q.id; }), mode: 'PRACTICE', title: '今天 · ' + tq.items.length + ' 题' });
    }
    ['today-start', 'today-free2'].forEach(function (id) { var b = root.querySelector('#' + id); if (b) b.onclick = startToday; });
    var free = root.querySelector('#today-free'); if (free) free.onclick = function () { C.openStartPanel(); };
    var ex = root.querySelector('#today-exam'); if (ex) ex.onclick = function () { EE.nav('#/exams'); };
    var resume = root.querySelector('#today-resume');
    if (resume) resume.onclick = function () {
      var a = S.sessions.find(function (x) { return !x.done && x.answers && Object.keys(x.answers).length; });
      if (a) EE.nav('#/practice/' + a.id);
    };
    var ab = root.querySelector('#today-abandon');
    if (ab) ab.onclick = function () {
      EE.confirmDialog({ title: '放弃这份练习？', body: '已作答的部分会保留在学习记录里，不会丢失。', confirm: '放弃', danger: true,
        onConfirm: function () {
          var a = S.sessions.find(function (x) { return !x.done && x.answers && Object.keys(x.answers).length; });
          if (a) a.done = true;
          EE.toast('已放弃，记录保留'); EE.render ? EE.render() : location.reload();
        }});
    };
    root.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { EE.nav(b.dataset.go); }; });
  }
};
function weekNo() {
  var d = new Date(), t = new Date(d.getFullYear(), 0, 1);
  return Math.ceil(((d - t) / 86400000 + t.getDay() + 1) / 7);
}
})(window);
