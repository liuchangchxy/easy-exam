/* 题目页：题干/选项/答案/解析/标签/关联资料/上次作答/版本历史。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

V.question = {
  render: function (ctx) {
    var b = EE.bank(ctx.segs[1]);
    var q = EE.q(ctx.segs[3]);
    if (!b || !q || q.bank !== b.id) {
      return '<div class="empty">' + EE.icon('alert-triangle') +
        '<h3 class="empty-title">这道题不在这个题库里</h3>' +
        '<p class="empty-desc">链接可能已过期，或题目已被移动到别的题库。</p>' +
        '<div class="empty-actions"><a class="btn btn-primary" href="#/banks/' + (b ? b.id : '') + '">去题目列表</a>' +
        '<a class="btn" href="#/banks">返回题库列表</a></div></div>';
    }
    var s = S.state[q.id];
    var notes = S.notes.filter(function (n) { return n.qid === q.id; });

    return '<header class="page-head"><div>' +
      '<p class="page-eyebrow">' + EE.esc(b.name) + ' / ' + EE.esc(q.chapter) + '</p>' +
      '<h1 class="page-title" style="font-size:var(--fs-xl);line-height:1.6;max-width:46ch">' + EE.esc(q.stem) + '</h1>' +
      '<div class="od-cluster" style="margin-top:10px"><span class="tag plain">' + C.typeLabel(q.type) + '</span>' +
        '<span class="tag plain">难度 ' + EE.esc(q.level) + '</span>' +
        q.tags.map(function (t) { return '<span class="tag plain">#' + EE.esc(t) + '</span>'; }).join('') +
        C.stateTags(q) + '</div></div>' +
      '<div class="page-actions">' +
        '<button class="btn" type="button" id="q-practice">做这道</button>' +
        '<button class="btn btn-primary" type="button" id="q-edit">编辑</button>' +
        '<button class="icon-btn" type="button" id="q-menu" aria-label="更多">' + EE.icon('more') + '</button>' +
      '</div></header>' +

      '<div class="od-grid" style="--od-cols:2;--od-gap:40px;margin-top:24px">' +
        '<div>' +
          (q.options && q.options.length ? C.optionList(q, null, { reveal: true, disabled: true }) : '') +
          '<div style="margin-top:20px">' + C.answerLines(q, s.lastAnswer) + '</div>' +
          '<div style="margin-top:20px">' + C.explanation(q) + '</div>' +
          '<div style="margin-top:20px">' + C.aiBlock(q) + '</div>' +
        '</div>' +
        '<aside class="od-stack" style="--gap:24px">' +
          '<section><h2 class="section-title" style="font-size:var(--fs-lg)">学习状态</h2>' +
            '<div class="od-stack" style="--gap:8px;margin-top:10px;font-size:var(--fs-sm)">' +
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">作答次数</span><span class="mono">' + s.attempts + '</span></div>' +
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">错题</span><span>' + (s.mistakes ? (s.cleared ? '已清除' : '未清除 · 再答对 ' + EE.clearsIn(q.id) + ' 次') : '从未答错') + '</span></div>' +
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">下次复习</span><span>' + (s.card ? EE.rel(s.card.dueAt) : '未进入复习计划') + '</span></div>' +
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">薄弱</span><span>' + (s.weak ? '已标记' : '未标记') + '</span></div>' +
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">状态</span><span>' + (s.excluded ? '已排除' : '正常参与练习') + '</span></div>' +
            '</div>' +
            '<div class="od-cluster" style="margin-top:12px">' +
              '<button class="btn btn-sm" type="button" id="q-weak">' + (s.weak ? '取消薄弱' : '标记薄弱') + '</button>' +
              '<button class="btn btn-sm" type="button" id="q-excl">' + (s.excluded ? '恢复练习' : '不再练此题') + '</button>' +
            '</div></section>' +
          '<section><h2 class="section-title" style="font-size:var(--fs-lg)">版本</h2>' +
            '<p class="hint" style="margin-top:8px">当前是第 ' + q.version + ' 版。' + (s.attempts ? '你的历史作答按当时版本判分，不会随后续修改变化。' : '') + '</p>' +
            '<button class="btn btn-sm" style="margin-top:8px" type="button" id="q-hist">版本历史</button></section>' +
          '<section><h2 class="section-title" style="font-size:var(--fs-lg)">关联资料</h2>' +
            (notes.length ? '<div class="list" style="margin-top:8px">' + notes.map(function (n) {
              return '<a class="list-row" href="#/notes/' + n.id + '"><span class="list-main"><span class="list-title" style="font-weight:400">' + EE.esc(n.title) + '</span><span class="list-meta">' + n.type + '</span></span></a>';
            }).join('') + '</div>' : '<p class="hint" style="margin-top:8px">还没有关联的笔记。</p>') +
            '<button class="btn btn-sm" style="margin-top:8px" type="button" id="q-addnote">写一条笔记</button></section>' +
        '</aside>' +
      '</div>';
  },
  mount: function (root, ctx) {
    var b = EE.bank(ctx.segs[1]), q = EE.q(ctx.segs[3]);
    var s = S.state[q.id];
    var go = function () { EE.nav('#/banks/' + b.id + '/q/' + q.id); };
    root.querySelector('#q-practice').onclick = function () { C.startSession({ qids: [q.id], mode: 'PRACTICE', title: '单题 · ' + b.name }); };
    root.querySelector('#q-edit').onclick = function () { EE.nav('#/banks/' + b.id + '?tab=questions'); EE.toast('在题目列表里点「编辑」可以修改题目'); };
    root.querySelector('#q-weak').onclick = function () { EE.toggleWeak(q.id); go(); };
    root.querySelector('#q-excl').onclick = function () {
      if (s.excluded) { EE.setExcluded(q.id, false); EE.toast('已恢复'); go(); return; }
      EE.confirmDialog({ title: '不再练习这道题？', body: '它会离开推荐与复习队列，学习记录保留。', confirm: '不再练习', danger: true,
        onConfirm: function () { EE.setExcluded(q.id, true); EE.toast('已排除'); go(); } });
    };
    root.querySelector('#q-menu').onclick = function (e) {
      EE.openMenu(e.currentTarget, [
        { label: '复制为新题', icon: 'copy', onClick: function () { EE.toast('已复制为新题（草稿）'); } },
        { label: q.archived ? '取消归档' : '归档此题', icon: 'archive', onClick: function () { q.archived = !q.archived; go(); } },
        { label: '导出为 Markdown', icon: 'export', onClick: function () { EE.toast('已导出'); } }
      ]);
    };
    root.querySelector('#q-hist').onclick = function () {
      EE.openDrawer({ title: '版本历史', body: '<div class="list">' +
        Array.from({ length: q.version }).map(function (_, i) {
          var v = q.version - i;
          return '<div class="list-row static"><div class="list-main"><span class="list-title">第 ' + v + ' 版' + (v === q.version ? ' · 当前' : '') + '</span>' +
            '<span class="list-meta">' + (v === q.version ? '题干、答案与解析的最新内容' : '历史内容快照，判分仍按此版本') + '</span></div>' +
            (v > 1 ? '<button class="btn btn-sm" type="button" data-view="' + v + '">预览</button>' : '') + '</div>';
        }).join('') + '</div>',
        onMount: function (dr) { dr.querySelectorAll('[data-view]').forEach(function (x) { x.onclick = function () { EE.toast('这是第 ' + x.dataset.view + ' 版的内容快照'); }; }); } });
    };
    root.querySelector('#q-addnote').onclick = function () {
      EE.openDialog({ title: '写一条笔记', eyebrow: '关联到这道题',
        body: '<div class="od-stack" style="--gap:14px"><div class="field"><label class="label" for="nn-t">标题</label><input class="input" id="nn-t" placeholder="一句话记住什么"></div>' +
          '<div class="field"><label class="label" for="nn-b">正文</label><textarea class="textarea" id="nn-b" placeholder="写下你的理解"></textarea></div></div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="nn-go">保存</button>',
        onMount: function (d) { d.querySelector('#nn-go').onclick = function () {
          var t = d.querySelector('#nn-t').value.trim(); if (!t) { EE.toast('写个标题'); return; }
          S.notes.unshift({ id: 'n' + Date.now(), type: '笔记', title: t, body: d.querySelector('#nn-b').value, bank: b.id, qid: q.id, date: '今天', starred: false });
          EE.closeDialog(); EE.toast('已保存，并关联到这道题'); go();
        }; } });
    };
  }
};
})(window);
