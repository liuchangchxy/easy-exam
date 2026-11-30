/* 今天页：一张卡回答「今天做什么」；自主练习、专项与模考作为并列入口保留。
   预算按当天已完成量扣减；只恢复练习，进行中的模考在模考中心继续。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

V.today = {
  render: function () {
    var s = EE.summary();
    var tq = EE.todayQueue();
    var active = EE.activePractice();
    var runningExams = EE.activeExams();
    var budget = S.settings.dailyBudget;

    var split = {};
    tq.items.forEach(function (i) { split[i.reason] = (split[i.reason] || 0) + 1; });
    var splitTxt = Object.keys(split).map(function (k) { return k + ' ' + split[k]; }).join(' · ');

    var rowItems = '<div class="list">' + tq.items.map(function (it) {
      return '<div class="list-row static">' +
        '<div class="list-main"><span class="list-title" style="font-weight:400;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden">' + EE.esc(it.q.stem) + '</span>' +
        '<span class="list-meta">' + C.typeLabel(it.q.type) + ' · ' + EE.esc(it.q.chapter) + ' · ' + EE.esc((EE.bank(it.q.bank) || {}).name || '') + '</span></div>' +
        '<div class="list-side">' + C.reasonTag(it.reason) + '</div>' +
      '</div>';
    }).join('') + '</div>';

    var weeks = EE.dueByDay(7);
    var maxW = Math.max.apply(null, weeks.map(function (w) { return w.count; }).concat([1]));
    var exhausted = tq.remaining === 0 && tq.all.length > 0;
    var activeDrafts = active ? EE.answeredCount(active) : 0;

    return '' +
    '<header class="page-head"><div>' +
      '<p class="page-eyebrow">' + new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }) + ' · 第 ' + weekNo() + ' 周</p>' +
      '<h1 class="page-title">今天</h1>' +
      '<p class="page-sub">' + (tq.items.length ? '按到期与错题排好的一份队列。做完这一份，今天的推荐就完成了。' : exhausted ? '今天的推荐量已经做完了。剩余的到期题不会消失，会顺延到明天。' : '今天没有必须完成的题，可以自主练习或开始一次模考。') + '</p>' +
    '</div>' +
    '<div class="page-actions">' +
      '<button class="btn" type="button" id="today-exam">去模考</button>' +
      '<button class="btn btn-primary btn-hero" type="button" id="today-free">自主练习</button>' +
    '</div></header>' +

    (active ? '<div class="notice info" style="margin-bottom:16px">' + EE.icon('clock') +
      '<div class="notice-body"><span class="notice-title">有一份没做完的练习</span>' +
      '<span>' + EE.esc(active.title || '练习') + ' · 已答 ' + activeDrafts + ' / ' + active.qids.length + '。已填未提交的内容也在这里保存着。</span>' +
      '<span class="od-cluster" style="margin-top:6px"><button class="btn btn-sm btn-primary" type="button" id="today-resume">继续上次</button>' +
      '<button class="btn btn-sm" type="button" id="today-abandon">放弃这份</button></span></div></div>' : '') +

    (runningExams.length ? '<div class="notice warn" style="margin-bottom:16px">' + EE.icon('exam') +
      '<div class="notice-body"><span class="notice-title">有考试正在进行</span>' +
      '<span>倒计时不会因为离开页面停止。到期后会按当前答案自动交卷。</span>' +
      '<span class="od-cluster" style="margin-top:6px"><a class="btn btn-sm" href="#/exams">去模考中心继续</a></span></div></div>' : '') +

    '<div class="today-card">' +
      '<div class="od-row" style="align-items:flex-start;gap:24px;flex-wrap:wrap">' +
        '<div style="flex:1;min-width:220px">' +
          '<div class="today-figure"><span class="today-big">' + tq.items.length + '</span><span class="today-unit">题</span>' +
          '<span class="today-unit" style="color:var(--ink-3)">· 约 ' + tq.minutes + ' 分钟</span></div>' +
          '<div class="today-split">' + (exhausted ? '今天的推荐量已做完' : (splitTxt || '今天没有到期的题')) + '</div>' +
          '<p class="hint" style="margin-top:8px">每天 ' + budget + ' 分钟约 ' + Math.max(1, Math.round(budget / tq.perQ)) + ' 题（按近期每题约 ' + tq.perQ.toFixed(1) + ' 分钟估算）。' +
            (tq.doneToday ? '今天已作答 ' + tq.doneAttempts + ' 次、' + tq.doneToday + ' 道题，其中新题 ' + tq.newDone + ' 道；剩余预算按题数扣减。' : '') +
            (tq.total > tq.items.length ? '另有 ' + (tq.total - tq.items.length) + ' 题到期或在错题里，会顺延到之后几天，它们的状态不会因为没做而改变。' : '') + '</p>' +
          '<p class="hint">每日新题上限 ' + tq.newCap + '，今天已用 ' + tq.newDone + '。预算只限制推荐，不会改变到期时间，也不阻止自主练习。</p>' +
        '</div>' +
        '<div style="flex:none;max-width:100%">' +
          (tq.items.length ? '<button class="btn btn-primary btn-hero" type="button" id="today-start">开始今天这 ' + tq.items.length + ' 题</button>' : '') +
          '<button class="btn" type="button" id="today-extra" style="margin-top:8px;max-width:100%;white-space:normal">再加练一些</button>' +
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
            '<span class="plan-main"><span class="plan-title">按题库练</span><span class="plan-meta">' + S.banks.filter(function (b) { return !b.archived && EE.bankCounts(b).mine > 0; }).length + ' 个有可练题的题库</span></span>' + EE.icon('arrow-right') + '</button>' +
          '<button class="plan-row" type="button" data-go="#/diagnosis"><span class="plan-index">03</span>' +
            '<span class="plan-main"><span class="plan-title">学习档案</span><span class="plan-meta">覆盖率 ' + (s.coverage == null ? '—' : s.coverage + '%') + ' · 练习与考试历史</span></span>' + EE.icon('arrow-right') + '</button>' +
        '</div>' +
      '</section>' +
    '</div>';
  },
  mount: function (root) {
    var tq = EE.todayQueue();
    function startToday() {
      if (!tq.items.length) { C.openStartPanel(); return; }
      C.startSession({ qids: tq.items.map(function (i) { return i.q.id; }), mode: 'PRACTICE', title: '今天 · ' + tq.items.length + ' 题' });
    }
    var start = root.querySelector('#today-start'); if (start) start.onclick = startToday;
    var free = root.querySelector('#today-free'); if (free) free.onclick = function () { C.openStartPanel(); };
    var extra = root.querySelector('#today-extra');
    if (extra) extra.onclick = function () {
      var pool = tq.all.length ? tq.all : [];
      if (!pool.length) { C.openStartPanel(); return; }
      var picked = 10;
      EE.openDialog({ title: '再加练一些', eyebrow: '从今天还没做完的积压里追加', narrow: true,
        body: '<p style="margin:0 0 12px;font-size:var(--fs-sm);color:var(--ink-2);line-height:1.7">今天队列之外还有 ' + pool.length + ' 道到期、错题或薄弱题。追加数量不会改变它们的到期时间。</p>' +
          '<div class="field"><span class="label">追加题量</span><div class="od-cluster" id="ex-extra-count">' +
            [5, 10, 20].map(function (n) { return '<button class="chip' + (n === 10 ? ' is-on' : '') + '" type="button" data-xn="' + n + '">' + n + ' 题</button>'; }).join('') +
            '<button class="chip" type="button" data-xn="' + pool.length + '">全部 ' + pool.length + ' 题</button></div></div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="ex-extra-go">开始追加</button>',
        onMount: function (d) {
          d.querySelectorAll('[data-xn]').forEach(function (b) { b.onclick = function () {
            d.querySelectorAll('[data-xn]').forEach(function (x) { x.classList.remove('is-on'); });
            b.classList.add('is-on'); picked = Math.min(pool.length, +b.dataset.xn);
          }; });
          d.querySelector('#ex-extra-go').onclick = function () {
            EE.closeDialog();
            var ids = pool.slice(0, picked).map(function (i) { return i.q.id; });
            C.startSession({ qids: ids, mode: 'PRACTICE', title: '今天 · 自主加练 ' + ids.length + ' 题' });
          };
        } });
    };
    var ex = root.querySelector('#today-exam'); if (ex) ex.onclick = function () { EE.nav('#/exams'); };
    var resume = root.querySelector('#today-resume');
    if (resume) resume.onclick = function () {
      var a = EE.activePractice();
      if (a) EE.nav('#/practice/' + a.id);
    };
    var ab = root.querySelector('#today-abandon');
    if (ab) ab.onclick = function () {
      var a = EE.activePractice();
      if (!a) return;
      var drafts = EE.draftCount(a);
      EE.confirmDialog({ title: '放弃这份练习？', eyebrow: a.qids.length + ' 题',
        body: (drafts ? '还有 ' + drafts + ' 道已填但未提交的题会一并结算。' : '') + '已作答的部分会保留在学习记录里，不会丢失。',
        confirm: '放弃', danger: true,
        onConfirm: function () {
          var r = EE.abandonPractice(a);
          EE.toast('已放弃，' + (r && r.settled ? '结算了 ' + r.settled + ' 道草稿，' : '') + '记录保留');
          EE.render();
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
