/* 资料：主从结构，默认选中第一条；资料与题目可互相到达。
   上传必须选中真实文件；预览与下载基于浏览器里的 File 对象，删除后选中不残留。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;
var current = null, typeFilter = '全部', q = '';
/* 上传文件的二进制只存在内存里，用于同一次会话内的预览与下载 */
var blobs = {};

V.notes = {
  render: function (ctx) {
    if (ctx.segs[1]) current = ctx.segs[1];
    var list = S.notes.filter(function (n) {
      if (typeFilter !== '全部' && n.type !== typeFilter) return false;
      if (q && (n.title + n.body).toLowerCase().indexOf(q.toLowerCase()) < 0) return false;
      return true;
    });
    /* 筛选把当前选中项滤掉时，只显示结果里的第一条，不展示列表外的内容 */
    var active = list.find(function (n) { return n.id === current; });
    if (!active && list.length) { active = list[0]; current = active.id; }
    if (!active) active = null;

    var types = ['全部'].concat(Array.from(new Set(S.notes.map(function (n) { return n.type; }))));
    var linked = active && active.qid ? EE.q(active.qid) : null;
    var canLink = linked && EE.bankReachable(linked.bank);

    return '<header class="page-head"><div><p class="page-eyebrow">资料</p><h1 class="page-title">资料</h1>' +
      '<p class="page-sub">笔记、错题小结、知识口诀与上传文件。资料可以关联到题目，做题时按关键词找回来。资料属于你个人，不随题库删除而丢失。</p></div>' +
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
        }).join('') : C.empty(q || typeFilter !== '全部' ? '没有匹配的资料' : '没有资料', '新建一条笔记，或在题目页把笔记关联到题目。', '')) + '</div>' +
        '<div>' + (active
          ? '<article style="border-top:1px solid var(--line);padding-top:16px">' +
              '<div class="od-row" style="gap:8px;flex-wrap:wrap"><span class="tag plain">' + EE.esc(active.type) + '</span><span class="hint">' + EE.esc(active.date) + '</span>' +
                '<div class="od-spacer"></div>' +
                (active.type === '上传文件' ? '<button class="btn btn-sm" type="button" id="nt-download">下载</button>' : '') +
                '<button class="icon-btn sm" type="button" id="nt-edit" aria-label="编辑">' + EE.icon('edit') + '</button>' +
                '<button class="icon-btn sm" type="button" id="nt-del" aria-label="删除">' + EE.icon('trash') + '</button></div>' +
              '<h2 class="page-title" style="font-size:var(--fs-2xl);margin-top:10px">' + EE.esc(active.title) + '</h2>' +
              (active.type === '上传文件'
                ? previewBlock(active)
                : '<p style="font-family:var(--font-serif);font-size:var(--fs-md);line-height:var(--lh-read);color:var(--ink-2);margin-top:14px;max-width:62ch;white-space:pre-wrap">' + EE.esc(active.body) + '</p>') +
              (active.qid ? (canLink
                ? '<div class="notice info" style="margin-top:20px">' + EE.icon('link') +
                  '<div class="notice-body"><span class="notice-title">关联题目</span><span>' + EE.esc(linked.stem) + '</span>' +
                  '<a href="#/banks/' + linked.bank + '/q/' + linked.id + '" style="align-self:flex-start;margin-top:4px;font-size:var(--fs-sm)">打开这道题</a></div></div>'
                : '<div class="notice warn" style="margin-top:20px">' + EE.icon('lock') + '<div class="notice-body"><span class="notice-title">关联题目不可访问</span><span>它所在的题库已归档、已删除，或你没有权限。资料本身仍然保留。</span></div></div>')
                : '<p class="hint" style="margin-top:20px">这条资料还没有关联题目。</p>') +
              (active.bank && EE.bank(active.bank) ? '<p class="hint" style="margin-top:8px">所属题库：' + EE.esc(EE.bank(active.bank).name) + '</p>' : '') +
            '</article>'
          : C.empty(list.length ? '从左边选一条资料' : '没有可显示的正文', list.length ? '正文会在这里打开。' : '换个关键词或类型再试。', '') + '</div>') +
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
      qEl.addEventListener('compositionend', function () { q = qEl.value; clearTimeout(timer); EE.render(); });
    }
    root.querySelectorAll('[data-type]').forEach(function (b) { b.onclick = function () { typeFilter = b.dataset.type; EE.render(); }; });
    root.querySelectorAll('[data-note]').forEach(function (b) { b.onclick = function () { current = b.dataset.note; EE.nav('#/notes/' + current); }; });
    root.querySelector('#nt-new').onclick = function () { editNote(null); };
    var up = root.querySelector('#nt-upload'); if (up) up.onclick = function () {
      EE.openDialog({ title: '上传文件', eyebrow: '选择文件后登记到资料', wide: true,
        body: '<p style="margin:0 0 12px;font-size:var(--fs-sm);color:var(--ink-2)">文件只存在当前浏览器会话里，用于预览与下载；刷新后会回到种子状态。没有选择文件时不会生成任何记录。</p>' +
          '<div class="field"><label class="label" for="uf">选择文件</label><input class="input" id="uf" type="file"><span class="field-err" id="uf-err" hidden>先选择一个文件</span></div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="uf-go">上传</button>',
        onMount: function (d) { d.querySelector('#uf-go').onclick = function () {
          var f = d.querySelector('#uf').files[0];
          if (!f) { d.querySelector('#uf-err').hidden = false; return; }
          var nid = 'n' + Date.now();
          var type = fileKind(f.name);
          var body = '文件「' + f.name + '」已登记到资料库。' + (type === '图片' ? '下方显示预览。' : type === '纯文本' ? '下方显示文本内容。' : '这种格式不能在页面里预览，但可以下载。');
          S.notes.unshift({ id: nid, type: '上传文件', title: f.name, body: body, bank: '', qid: null, date: '今天', starred: false, file: { name: f.name, size: f.size, kind: type } });
          blobs[nid] = f;
          current = nid;
          EE.closeDialog();
          EE.toast('已上传「' + f.name + '」，可以预览或下载');
          /* 文本文件读出来，供预览使用 */
          if (type === '纯文本') {
            var reader = new FileReader();
            reader.onload = function () { S.notes.find(function (n) { return n.id === nid; }).text = String(reader.result).slice(0, 4000); if (current === nid) EE.render(); };
            reader.readAsText(f);
          }
          EE.render();
        }; } });
    };
    var ed = root.querySelector('#nt-edit'); if (ed) ed.onclick = function () { editNote(S.notes.find(function (n) { return n.id === current; })); };
    var dl = root.querySelector('#nt-download'); if (dl) dl.onclick = function () {
      var n = S.notes.find(function (x) { return x.id === current; });
      var f = n && blobs[n.id];
      if (!f) { EE.toast('这个文件只在当前会话里；刷新后需要重新选择才能下载'); return; }
      var a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
      document.body.appendChild(a); a.click(); a.remove(); EE.toast('已开始下载');
    };
    var del = root.querySelector('#nt-del'); if (del) del.onclick = function () {
      var n = S.notes.find(function (x) { return x.id === current; });
      EE.confirmDialog({ title: '删除这条资料？', body: '删除后不可恢复。关联的题目与自己上传的文件记录都不再出现在列表里。', confirm: '删除', danger: true,
        onConfirm: function () {
          S.notes = S.notes.filter(function (x) { return x.id !== current; });
          delete blobs[current];
          current = null;
          EE.toast('已删除'); EE.render();
        } });
    };
  }
};

function fileKind(name) {
  var ext = String(name).split('.').pop().toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].indexOf(ext) >= 0) return '图片';
  if (['txt', 'md', 'csv', 'json'].indexOf(ext) >= 0) return '纯文本';
  return '其他';
}

function previewBlock(n) {
  var f = blobs[n.id];
  var kind = n.file ? n.file.kind : '其他';
  var size = n.file ? Math.max(1, Math.round(n.file.size / 1024)) + ' KB' : '';
  var head = '<p style="margin-top:14px;font-size:var(--fs-sm);color:var(--ink-2)">' + EE.esc(n.body) + '</p>' +
    (size ? '<div class="od-cluster" style="margin-top:8px"><span class="tag plain">' + EE.esc(kind) + '</span><span class="hint">' + size + '</span></div>' : '');
  if (!f) {
    return head + '<p class="hint" style="margin-top:8px">文件内容只在当前会话里保存；刷新后需要重新选择同一文件才能再次预览或下载。</p>';
  }
  if (kind === '图片') {
    return head + '<div style="margin-top:12px;border:1px solid var(--line);padding:8px">' +
      '<img src="' + URL.createObjectURL(f) + '" alt="' + EE.esc(n.title) + '" style="max-width:100%;max-height:360px;display:block;margin:0 auto"></div>';
  }
  if (kind === '纯文本') {
    return head + (n.text ? '<pre style="margin-top:12px;padding:14px;background:var(--surface-2);border:1px solid var(--line);border-radius:6px;font-size:13px;line-height:1.6;white-space:pre-wrap;word-break:break-word;max-height:320px;overflow:auto">' + EE.esc(n.text) + '</pre>'
      : '<p class="hint" style="margin-top:8px">正在读取文本内容…</p>');
  }
  return head + '<p class="hint" style="margin-top:8px">这种格式不能在页面里预览，可以点右上角「下载」保存。</p>';
}

/* 新建/编辑笔记：可关联题目；写正文用普通文本（换行在显示时保留） */
function editNote(n) {
  var isNew = !n;
  EE.openDialog({ title: isNew ? '新建笔记' : '编辑笔记', wide: true,
    body: '<div class="od-stack" style="--gap:16px">' +
      '<div class="field"><label class="label" for="ne-t">标题</label><input class="input" id="ne-t" value="' + EE.esc(n ? n.title : '') + '"></div>' +
      '<div class="field"><label class="label" for="ne-type">类型</label><select class="select" id="ne-type">' +
        ['笔记', '错题小结', '知识口诀'].map(function (t) { return '<option' + (n && n.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label class="label" for="ne-b">正文</label><textarea class="textarea" id="ne-b" style="min-height:140px">' + EE.esc(n ? n.body : '') + '</textarea><span class="hint">换行会保留。</span></div>' +
      '<div class="field"><label class="label" for="ne-q">关联题目（可选）</label><select class="select" id="ne-q"><option value="">不关联</option>' +
        S.questions.filter(EE.practiceable).slice(0, 80).map(function (q) {
          return '<option value="' + q.id + '"' + (n && n.qid === q.id ? ' selected' : '') + '>' + EE.esc(q.stem.slice(0, 40)) + '…</option>';
        }).join('') + '</select></div></div>',
    foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="ne-go">保存</button>',
    onMount: function (d) { d.querySelector('#ne-go').onclick = function () {
      var t = d.querySelector('#ne-t').value.trim(); if (!t) { EE.toast('写个标题'); return; }
      var qid = d.querySelector('#ne-q').value || null;
      var linkedQ = qid ? EE.q(qid) : null;
      if (isNew) S.notes.unshift({ id: 'n' + Date.now(), type: d.querySelector('#ne-type').value, title: t, body: d.querySelector('#ne-b').value, bank: linkedQ ? linkedQ.bank : '', qid: qid, date: '今天', starred: false });
      else { n.title = t; n.type = d.querySelector('#ne-type').value; n.body = d.querySelector('#ne-b').value; n.qid = qid; n.bank = linkedQ ? linkedQ.bank : n.bank; }
      current = n ? n.id : S.notes[0].id;
      EE.closeDialog(); EE.toast('已保存'); EE.render();
    }; } });
}
})(window);
