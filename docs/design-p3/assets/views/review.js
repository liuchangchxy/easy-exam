/* 复习：四视图作为「积压管理」，不再是每日入口；每题给可预测的清除进度。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

var TABS = [
  { key: 'due', label: '待复习', desc: '现在就能练的到期题，按题库分组。' },
  { key: 'mistakes', label: '错题', desc: '全部未清除错题，不受到期限制。答对 2 次后自动清除。' },
  { key: 'weak', label: '薄弱', desc: '你自己标记的题，包含还没到期的。' },
  { key: 'excluded', label: '已排除', desc: '你选择不再练习的题。随时可以恢复练习。' }
];

V.review = {
  render: function (ctx) {
    var tab = ctx.query.tab || 'due';
    var rows = EE.reviewRows(tab);
    var s = EE.summary();
    var groups = {};
    rows.forEach(function (q) { var b = EE.bank(q.bank); var k = b ? b.id : '?'; (groups[k] = groups[k] || []).push(q); });
    var groupKeys = Object.keys(groups);

    var tabsHtml = TABS.map(function (t) {
      var n = EE.reviewRows(t.key).length;
      return '<button class="tab" role="tab" aria-selected="' + (t.key === tab) + '" data-tab="' + t.key + '">' + t.label + '<span class="count">' + n + '</span></button>';
    }).join('');

    var body;
    if (!rows.length) {
      body = C.empty(
        tab === 'due' ? '今天没有到期的题' : tab === 'mistakes' ? '没有未清除的错题' : tab === 'weak' ? '还没有标记薄弱题' : '还没有排除过题目',
        tab === 'due' ? '到期集合已清空。之后到期的题会自动出现在这里，也会进今天页。'
        : tab === 'mistakes' ? '答错的题会自动进入错题，答对 2 次后清除。'
        : tab === 'weak' ? '在练习时按 F 或点「标记薄弱」即可把题加到这里。'
        : '练习时可以点「不再练此题」，之后的推荐与复习不会再出现它。',
        tab === 'excluded' ? '<a class="btn" href="#/review?tab=due">回到待复习</a>' : '<a class="btn btn-primary" href="#/today">回到今天</a>');
    } else {
      body = groupKeys.map(function (k) {
        var b = EE.bank(k), items = groups[k];
        return '<section style="margin-top:20px">' +
          '<div class="od-row" style="padding-bottom:8px;border-bottom:1px solid var(--line)">' +
            '<span class="list-title" style="font-family:var(--font-serif);font-size:var(--fs-lg)">' + EE.esc(b ? b.name : '未知题库') + '</span>' +
            '<span class="tag plain">' + items.length + ' 题</span>' +
            (b && b.shared ? '<span class="tag plain">只读</span>' : '') +
            '<div class="od-spacer"></div>' +
            (tab === 'excluded' ? '' : '<button class="btn btn-sm" type="button" data-start-group="' + k + '">开始该库专项</button>') +
          '</div>' +
          items.map(function (q) {
            var s2 = S.state[q.id];
            var why = [];
            if (EE.isDue(q.id)) why.push('到期');
            if (s2.mistakes > 0 && !s2.cleared) why.push('错题');
            if (s2.weak) why.push('薄弱');
            return '<div class="list-row static">' +
              '<span class="mono" style="width:20px;flex:none;color:var(--ink-3);font-size:var(--fs-xs)">' + (items.indexOf(q) + 1) + '</span>' +
              '<div class="list-main"><span class="list-title" style="font-weight:400;line-height:1.5">' + EE.esc(q.stem) + '</span>' +
              '<span class="list-meta">' + C.typeLabel(q.type) + ' · ' + EE.esc(q.chapter) +
                (why.length ? ' · ' + why.join(' · ') : '') +
                (s2.mistakes > 0 && !s2.cleared ? ' · 再答对 ' + EE.clearsIn(q.id) + ' 次清除' : '') + '</span></div>' +
              '<div class="list-side">' +
                (tab === 'excluded'
                  ? '<button class="btn btn-sm" type="button" data-restore="' + q.id + '">恢复练习</button>'
                  : '<button class="btn btn-sm" type="button" data-start-one="' + q.id + '">做这道</button>') +
                '<button class="icon-btn sm" type="button" data-open-q="' + q.id + '" aria-label="查看题目">' + EE.icon('arrow-right') + '</button>' +
              '</div>' +
            '</div>';
          }).join('') +
        '</section>';
      }).join('');
    }

    return '<header class="page-head"><div>' +
      '<p class="page-eyebrow">复习</p><h1 class="page-title">复习</h1>' +
      '<p class="page-sub">' + EE.esc(TABS.find(function (t) { return t.key === tab; }).desc) + '</p></div>' +
      '<div class="page-actions">' +
        '<a class="btn" href="#/diagnosis">学习档案</a>' +
        (rows.length && tab !== 'excluded' ? '<button class="btn btn-primary btn-hero" type="button" id="rv-all">开始全部 · ' + rows.length + ' 题</button>' : '') +
      '</div></header>' +
      '<div class="tabbar" role="tablist" aria-label="复习视图">' + tabsHtml + '</div>' +
      (rows.length ? '<div class="od-row" style="margin-top:12px;gap:16px;flex-wrap:wrap"><span class="hint">按题库分组；同一道题只出现一次，标签说明它为什么在这里。</span><div class="od-spacer"></div>' +
        '<span class="hint">共 ' + rows.length + ' 题 · 约 ' + EE.estimateMinutes(rows) + ' 分钟</span></div>' : '') +
      body;
  },
  mount: function (root, ctx) {
    var tab = ctx.query.tab || 'due';
    root.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { EE.nav('#/review?tab=' + b.dataset.tab); }; });
    var rows = EE.reviewRows(tab);
    function sessionFor(list, title) {
      C.startSession({ qids: list.map(function (q) { return q.id; }), mode: tab === 'excluded' ? 'ELIMINATION' : (tab === 'due' ? 'FSRS' : 'PRACTICE'), title: title });
    }
    var all = root.querySelector('#rv-all'); if (all) all.onclick = function () { sessionFor(rows, '复习 · ' + rows.length + ' 题'); };
    root.querySelectorAll('[data-start-group]').forEach(function (b) {
      b.onclick = function () {
        var items = rows.filter(function (q) { return q.bank === b.dataset.startGroup; });
        sessionFor(items, EE.bank(b.dataset.startGroup).name + ' · 专项');
      };
    });
    root.querySelectorAll('[data-start-one]').forEach(function (b) { b.onclick = function () { sessionFor([EE.q(b.dataset.startOne)], '单题练习'); }; });
    root.querySelectorAll('[data-open-q]').forEach(function (b) { b.onclick = function () { var q = EE.q(b.dataset.openQ); EE.nav('#/banks/' + q.bank + '/q/' + q.id); }; });
    root.querySelectorAll('[data-restore]').forEach(function (b) {
      b.onclick = function () { EE.setExcluded(b.dataset.restore, false); EE.toast('已恢复练习'); EE.render(); };
    });
  },
  unmount: function () { document.onkeydown = null; }
};
})(window);
