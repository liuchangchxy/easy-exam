/* 复习：四视图作为「积压管理」，不再是每日入口；每题给可预测的清除进度。
   已排除的题可以单独练（专项），和「恢复日常练习」是两件事。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

var TABS = [
  { key: 'due', label: '待复习', desc: '有效卡片已经到期的题，按题库分组。薄弱与错题是独立状态，不会因为标记就立即到期。' },
  { key: 'mistakes', label: '错题', desc: '全部未清除错题，不受到期限制。再答对 2 次后自动清除，但卡片继续按到期复习。' },
  { key: 'weak', label: '薄弱', desc: '你自己标记的题，包含还没到期的。取消薄弱不会停掉已经存在的复习卡。' },
  { key: 'excluded', label: '已排除', desc: '你选择不再练习的题。学习记录保留，可以恢复练习，也可以单独做这些题的专项。' }
];
var bankFilter = 'all';
var causeFilter = '';
var search = '';
var selected = {};

V.review = {
  render: function (ctx) {
    var tab = ctx.query.tab || 'due';
    if (!TABS.some(function (t) { return t.key === tab; })) tab = 'due';
    var allRows = EE.reviewRows(tab);
    var rows = allRows.slice();
    if (bankFilter !== 'all') rows = rows.filter(function (x) { return x.bank === bankFilter; });
    if (causeFilter) rows = rows.filter(function (x) { return EE.stateFor(x.id).cause === causeFilter; });
    if (search) {
      var k = search.toLowerCase();
      rows = rows.filter(function (x) { return (x.stem + ' ' + x.id + ' ' + x.chapter + ' ' + x.tags.join(' ')).toLowerCase().indexOf(k) >= 0; });
    }
    var s = EE.summary();
    var groups = {};
    rows.forEach(function (q) { var b = EE.bank(q.bank); var k2 = b ? b.id : '?'; (groups[k2] = groups[k2] || []).push(q); });
    var groupKeys = Object.keys(groups);
    var current = TABS.find(function (t) { return t.key === tab; });

    var tabsHtml = TABS.map(function (t) {
      var n = EE.reviewRows(t.key).length;
      return '<button class="tab" role="tab" aria-selected="' + (t.key === tab) + '" data-tab="' + t.key + '">' + t.label + '<span class="count">' + n + '</span></button>';
    }).join('');

    var bankOptions = S.banks.filter(function (b) { return EE.canAccess(b); }).map(function (b) {
      var n = EE.reviewRows(tab, { bank: b.id }).length;
      return '<option value="' + b.id + '"' + (bankFilter === b.id ? ' selected' : '') + '>' + EE.esc(b.name) + '（' + n + '）</option>';
    }).join('');
    var causeSet = {};
    allRows.forEach(function (x) { var c = EE.stateFor(x.id).cause; if (c) causeSet[c] = 1; });
    var selectedVisible = Object.keys(selected).filter(function (id) { return selected[id] && rows.some(function (x) { return x.id === id; }); });

    var body;
    if (!rows.length) {
      body = C.empty(
        tab === 'due' ? '现在没有到期的题' : tab === 'mistakes' ? '没有未清除的错题' : tab === 'weak' ? '还没有标记薄弱题' : '还没有排除过题目',
        tab === 'due' ? '到期集合已清空。之后到期的题会自动出现在这里，也会进今天页。'
        : tab === 'mistakes' ? '答错的题会自动进入错题，再答对 2 次后清除。'
        : tab === 'weak' ? '在练习时按 F 或点「标记薄弱」即可把题加到这里。'
        : '练习时可以点「不再练此题」，之后的推荐与复习不会再出现它。',
        bankFilter !== 'all' || causeFilter || search ? '<button class="btn" type="button" id="rv-anybank">清除题库/错因/搜索筛选</button>' : '<a class="btn btn-primary" href="#/today">回到今天</a>');
    } else {
      body = groupKeys.map(function (k) {
        var b = EE.bank(k), items = groups[k];
        return '<section style="margin-top:20px">' +
          '<div class="od-row" style="padding-bottom:8px;border-bottom:1px solid var(--line)">' +
            '<span class="list-title" style="font-family:var(--font-serif);font-size:var(--fs-lg)">' + EE.esc(b ? b.name : '未知题库') + '</span>' +
            '<span class="tag plain">' + items.length + ' 题</span>' +
            (b && EE.isShared(b) && !EE.canEdit(b) ? '<span class="tag plain">只读</span>' : '') +
            '<div class="od-spacer"></div>' +
            (tab === 'excluded'
              ? '<button class="btn btn-sm" type="button" data-start-group="' + k + '">专项练这 ' + items.length + ' 题</button>'
              : '<button class="btn btn-sm" type="button" data-start-group="' + k + '">开始该库专项</button>') +
          '</div>' +
          items.map(function (q) {
            var s2 = EE.stateFor(q.id);
            var why = [];
            if (s2.card && s2.card.dueAt <= Date.now()) why.push('到期');
            if (s2.mistakes > 0 && !s2.cleared) why.push('错题');
            if (s2.weak) why.push('薄弱');
            if (s2.cause) why.push('错因 ' + s2.cause);
            return '<div class="list-row static">' +
              (tab === 'excluded' ? '<label class="check" style="flex:none"><input type="checkbox" data-rs="' + q.id + '"' + (selected[q.id] ? ' checked' : '') + '><span class="vh">选择</span></label>' : '') +
              '<span class="mono" style="width:20px;flex:none;color:var(--ink-3);font-size:var(--fs-xs)">' + (items.indexOf(q) + 1) + '</span>' +
              '<div class="list-main"><span class="list-title" style="font-weight:400;line-height:1.5">' + EE.esc(q.stem) + '</span>' +
              '<span class="list-meta">' + C.typeLabel(q.type) + ' · ' + EE.esc(q.chapter) +
                (s2.card && !EE.isDue(q.id) ? ' · 下次 ' + EE.rel(s2.card.dueAt) : '') +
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
      '<p class="page-sub">' + EE.esc(current.desc) + '</p></div>' +
      '<div class="page-actions">' +
        '<a class="btn" href="#/diagnosis">学习档案</a>' +
        (rows.length && tab !== 'excluded' ? '<button class="btn btn-primary btn-hero" type="button" id="rv-all">开始全部 · ' + rows.length + ' 题</button>' : '') +
      '</div></header>' +
      '<div class="tabbar" role="tablist" aria-label="复习视图">' + tabsHtml + '</div>' +
      (allRows.length ? '<div class="od-row" style="margin-top:12px;gap:10px;flex-wrap:wrap">' +
        '<div class="search-box" style="flex:1;min-width:200px">' + EE.icon('search') + '<input class="input" id="rv-q" placeholder="搜索题干、题号或标签" value="' + EE.esc(search) + '"></div>' +
        '<select class="select" id="rv-bank" style="width:auto"><option value="all">全部题库</option>' + bankOptions + '</select>' +
        (tab === 'mistakes' || tab === 'weak' ? '<select class="select" id="rv-cause" style="width:auto"><option value="">全部错因</option>' +
          Object.keys(causeSet).map(function (c) { return '<option value="' + EE.esc(c) + '"' + (causeFilter === c ? ' selected' : '') + '>' + EE.esc(c) + '</option>'; }).join('') + '</select>' : '') +
        '<span class="hint">共 ' + rows.length + ' 题 · 约 ' + EE.estimateMinutes(rows) + ' 分钟</span></div>' : '') +
      (tab === 'excluded' && rows.length ? '<div class="od-row" style="margin-top:10px;gap:12px;flex-wrap:wrap"><label class="check"><input type="checkbox" id="rv-all-sel"' + (selectedVisible.length === rows.length && rows.length ? ' checked' : '') + '> 全选当前结果</label>' +
        '<span class="hint">已选 ' + selectedVisible.length + ' 题</span><div class="od-spacer"></div>' +
        '<button class="btn btn-sm" type="button" id="rv-bulk-restore"' + (selectedVisible.length ? '' : ' disabled') + '>批量恢复练习</button>' +
        '<button class="btn btn-sm" type="button" id="rv-bulk-practice"' + (selectedVisible.length ? '' : ' disabled') + '>专项练所选</button></div>' : '') +
      body;
  },
  mount: function (root, ctx) {
    var tab = ctx.query.tab || 'due';
    if (!TABS.some(function (t) { return t.key === tab; })) tab = 'due';
    root.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { selected = {}; EE.nav('#/review?tab=' + b.dataset.tab); }; });
    var sel = root.querySelector('#rv-bank');
    if (sel) sel.onchange = function () { bankFilter = sel.value; selected = {}; EE.render(); };
    var cs = root.querySelector('#rv-cause');
    if (cs) cs.onchange = function () { causeFilter = cs.value; EE.render(); };
    var sq = root.querySelector('#rv-q');
    if (sq) {
      var timer = null;
      sq.oninput = function () { search = sq.value; clearTimeout(timer); timer = setTimeout(function () { EE.render(); }, 250); };
      sq.addEventListener('compositionend', function () { search = sq.value; clearTimeout(timer); EE.render(); });
    }
    var any = root.querySelector('#rv-anybank'); if (any) any.onclick = function () { bankFilter = 'all'; causeFilter = ''; search = ''; EE.render(); };
    var rows = EE.reviewRows(tab);
    if (bankFilter !== 'all') rows = rows.filter(function (x) { return x.bank === bankFilter; });
    if (causeFilter) rows = rows.filter(function (x) { return EE.stateFor(x.id).cause === causeFilter; });
    if (search) { var k = search.toLowerCase(); rows = rows.filter(function (x) { return (x.stem + ' ' + x.id + ' ' + x.chapter + ' ' + x.tags.join(' ')).toLowerCase().indexOf(k) >= 0; }); }

    function sessionFor(list, title, isExcluded) {
      var mode = isExcluded || tab === 'excluded' ? 'ELIMINATION' : (tab === 'due' ? 'FSRS' : 'PRACTICE');
      if (isExcluded || tab === 'excluded') {
        EE.confirmDialog({ title: '专项练这些已排除的题？',
          body: '这是在「已排除」里单独练，不会把它们自动恢复成日常推荐。\n想恢复日常练习，请点对应题的「恢复练习」。',
          confirm: '开始专项', onConfirm: function () { C.startSession({ qids: list.map(function (q) { return q.id; }), mode: mode, title: title }); } });
        return;
      }
      C.startSession({ qids: list.map(function (q) { return q.id; }), mode: mode, title: title });
    }
    var all = root.querySelector('#rv-all'); if (all) all.onclick = function () { sessionFor(rows, '复习 · ' + rows.length + ' 题'); };
    root.querySelectorAll('[data-start-group]').forEach(function (b) {
      b.onclick = function () {
        var items2 = rows.filter(function (q) { return q.bank === b.dataset.startGroup; });
        var bk = EE.bank(b.dataset.startGroup);
        sessionFor(items2, (bk ? bk.name : '复习') + ' · ' + (tab === 'excluded' ? '已排除专项' : '专项'), tab === 'excluded');
      };
    });
    root.querySelectorAll('[data-start-one]').forEach(function (b) { b.onclick = function () { sessionFor([EE.q(b.dataset.startOne)], '单题练习'); }; });
    root.querySelectorAll('[data-open-q]').forEach(function (b) { b.onclick = function () { var q = EE.q(b.dataset.openQ); EE.nav('#/banks/' + q.bank + '/q/' + q.id); }; });
    root.querySelectorAll('[data-restore]').forEach(function (b) {
      b.onclick = function () { EE.setExcluded(b.dataset.restore, false); delete selected[b.dataset.restore]; EE.toast('已恢复练习'); EE.render(); };
    });
    root.querySelectorAll('[data-rs]').forEach(function (b) { b.onchange = function () { selected[b.dataset.rs] = b.checked; EE.render(); }; });
    var allSel = root.querySelector('#rv-all-sel');
    if (allSel) allSel.onchange = function () { selected = {}; if (allSel.checked) rows.forEach(function (q) { selected[q.id] = true; }); EE.render(); };
    var br = root.querySelector('#rv-bulk-restore');
    if (br) br.onclick = function () {
      var ids = Object.keys(selected).filter(function (id) { return selected[id]; });
      ids.forEach(function (id) { EE.setExcluded(id, false); });
      selected = {}; EE.toast('已恢复 ' + ids.length + ' 道题'); EE.render();
    };
    var bp = root.querySelector('#rv-bulk-practice');
    if (bp) bp.onclick = function () {
      var list = rows.filter(function (q) { return selected[q.id]; });
      if (!list.length) { EE.toast('先选择题目'); return; }
      sessionFor(list, '已排除专项 · ' + list.length + ' 题', true);
    };
  },
  reset: function () { bankFilter = 'all'; causeFilter = ''; search = ''; selected = {}; },
  unmount: function () { document.onkeydown = null; }
};
})(window);
