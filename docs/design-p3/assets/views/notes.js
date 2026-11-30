/* 资料：主从结构，默认选中第一条；资料与题目可互相到达。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;
var current = null, typeFilter = '全部', q = '';

V.notes = {
  render: function (ctx) {
    if (ctx.segs[1]) current = ctx.segs[1];
    var list = S.notes.filter(function (n) {
      if (typeFilter !== '全部' && n.type !== typeFilter) return false;
      if (q && (n.title + n.body).toLowerCase().indexOf(q.toLowerCase()) < 0) return false;
      return true;
    });
    if (!current && list.length) current = list[0].id;
    var active = S.notes.find(function (n) { return n.id === current; });
    if (!active && list.length) { active = list[0]; current = active.id; }

    var types = ['全部'].concat(Array.from(new Set(S.notes.map(function (n) { return n.type; }))));
    var linked = active && active.qid ? EE.q(active.qid) : null;

    return '<header class="page-head"><div><p class="page-eyebrow">资料</p><h1 class="page-title">资料</h1>' +
      '<p class="page-sub">笔记、错题小结、知识口诀与上传文件。资料可以关联到题目，做题时按关键词找回来。</p></div>' +
      '<div class="page-actions"><button class="btn" type="button" id="nt-upload">上传文件</button>' +
      '<button class="btn btn-primary btn-hero" type="button" id="nt-new">新建笔记</button></div></header>' +
      '<div class="od-row" style="margin-top:16px;gap:12px;flex-wrap:wrap">' +
        '<div class="search-box" style="flex:1;min-width:200px">' + EE.icon('search') + '<input class="input" id="nt-q" placeholder="搜索标题与正文" value="' + EE.esc(q) + '"></div>' +
        '<div class="segmented">' + types.map(function (t) { return '<button class="segment" type="button" aria-checked="' + (t === typeFilter) + '" data-type="' + EE.esc(t) + '">' + EE.esc(t) + '</button>'; }).join('') + '</div>' +
      '</div>' +
      '<div class="od-grid notes-grid" style="margin-top:20px;align-items:start">' +
        '<div class="list">' + (list.length ? list.map(function (n) {
          return '<button class="list-row" type="button" data-note="' + n.id + '" style="' + (n.id === current ? 'background:var(--surface-2)' : '') + '">' +
            '<div class="list-main"><span class="list-title" style="font-weight:500;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + EE.esc(n.title) + '</span>' +
            '<span class="list-meta"><span class="tag plain">' + EE.esc(n.type) + '</span> ' + EE.esc(n.date) + '</span></div></button>';
        }).join('') : C.empty('没有资料', '新建一条笔记，或在题目页把笔记关联到题目。', '')) + '</div>' +
        '<div>' + (active
          ? '<article style="border-top:1px solid var(--line);padding-top:16px">' +
              '<div class="od-row" style="gap:8px;flex-wrap:wrap"><span class="tag plain">' + EE.esc(active.type) + '</span><span class="hint">' + EE.esc(active.date) + '</span>' +
                '<div class="od-spacer"></div><button class="icon-btn sm" type="button" id="nt-edit" aria-label="编辑">' + EE.icon('edit') + '</button>' +
                '<button class="icon-btn sm" type="button" id="nt-del" aria-label="删除">' + EE.icon('trash') + '</button></div>' +
              '<h2 class="page-title" style="font-size:var(--fs-2xl);margin-top:10px">' + EE.esc(active.title) + '</h2>' +
              '<p style="font-family:var(--font-serif);font-size:var(--fs-md);line-height:var(--lh-read);color:var(--ink-2);margin-top:14px;max-width:62ch">' + EE.esc(active.body) + '</p>' +
              (linked ? '<div class="notice info" style="margin-top:20px">' + EE.icon('link') +
                '<div class="notice-body"><span class="notice-title">关联题目</span><span>' + EE.esc(linked.stem) + '</span>' +
                '<a href="#/banks/' + linked.bank + '/q/' + linked.id + '" style="align-self:flex-start;margin-top:4px;font-size:var(--fs-sm)">打开这道题</a></div></div>'
                : '<p class="hint" style="margin-top:20px">这条资料还没有关联题目。</p>') +
              (active.bank && EE.bank(active.bank) ? '<p class="hint" style="margin-top:8px">所属题库：' + EE.esc(EE.bank(active.bank).name) + '</p>' : '') +
            '</article>'
          : C.empty('从左边选一条资料', '正文会在这里打开。', '')) + '</div>' +
      '</div>';
  },
  mount: function (root) {
    var qEl = root.querySelector('#nt-q');
    if (qEl) {
      var timer = null;
      qEl.oninput = function () {
        q = qEl.value;
        clearTimeout(timer);
        timer = setTimeout(function () { EE.render(); }, 250);
      };
    }
    root.querySelectorAll('[data-type]').forEach(function (b) { b.onclick = function () { typeFilter = b.dataset.type; EE.render(); }; });
    root.querySelectorAll('[data-note]').forEach(function (b) { b.onclick = function () { current = b.dataset.note; EE.nav('#/notes/' + current); }; });
    root.querySelector('#nt-new').onclick = function () { editNote(null); };
    var up = root.querySelector('#nt-upload'); if (up) up.onclick = function () {
      EE.openDialog({ title: '上传文件', eyebrow: '演示环境', narrow: true,
        body: '<p style="margin:0;font-size:var(--fs-sm);color:var(--ink-2)">原型不会真正上传文件。这里展示上传后的状态：文件会被登记到资料库，可以预览、下载、删除。</p>' +
          '<div class="field" style="margin-top:12px"><label class="label" for="uf">选择文件</label><input class="input" id="uf" type="file"></div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="uf-go">上传</button>',
        onMount: function (d) { d.querySelector('#uf-go').onclick = function () {
          var f = d.querySelector('#uf').files[0];
          S.notes.unshift({ id: 'n' + Date.now(), type: '上传文件', title: f ? f.name : '未命名文件', body: '文件已登记到资料库（演示环境未保存原始内容）。', bank: '', qid: null, date: '今天', starred: false });
          EE.closeDialog(); EE.toast('已上传'); EE.render();
        }; } });
    };
    var ed = root.querySelector('#nt-edit'); if (ed) ed.onclick = function () { editNote(S.notes.find(function (n) { return n.id === current; })); };
    var del = root.querySelector('#nt-del'); if (del) del.onclick = function () {
      EE.confirmDialog({ title: '删除这条资料？', body: '删除后不可恢复。关联的题目不受影响。', confirm: '删除', danger: true,
        onConfirm: function () { S.notes = S.notes.filter(function (n) { return n.id !== current; }); current = null; EE.toast('已删除'); EE.render(); } });
    };
  }
};

function editNote(n) {
  var isNew = !n;
  EE.openDialog({ title: isNew ? '新建笔记' : '编辑笔记', wide: true,
    body: '<div class="od-stack" style="--gap:16px">' +
      '<div class="field"><label class="label" for="ne-t">标题</label><input class="input" id="ne-t" value="' + EE.esc(n ? n.title : '') + '"></div>' +
      '<div class="field"><label class="label" for="ne-type">类型</label><select class="select" id="ne-type">' +
        ['笔记', '错题小结', '知识口诀'].map(function (t) { return '<option' + (n && n.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label class="label" for="ne-b">正文</label><textarea class="textarea" id="ne-b" style="min-height:140px">' + EE.esc(n ? n.body : '') + '</textarea></div></div>',
    foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="ne-go">保存</button>',
    onMount: function (d) { d.querySelector('#ne-go').onclick = function () {
      var t = d.querySelector('#ne-t').value.trim(); if (!t) { EE.toast('写个标题'); return; }
      if (isNew) S.notes.unshift({ id: 'n' + Date.now(), type: d.querySelector('#ne-type').value, title: t, body: d.querySelector('#ne-b').value, bank: '', qid: null, date: '今天', starred: false });
      else { n.title = t; n.type = d.querySelector('#ne-type').value; n.body = d.querySelector('#ne-b').value; }
      EE.closeDialog(); EE.toast('已保存'); EE.render();
    }; } });
}
})(window);
