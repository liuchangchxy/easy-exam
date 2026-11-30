/* 题库列表：我的 / 共享给我，批量操作只在选中后出现。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;
var sel = {};
var seg = 'mine';
var showArchived = false;
var q = '';

V.banks = {
  render: function () {
    var list = S.banks.filter(function (b) {
      if (!showArchived && b.archived) return false;
      if (seg === 'mine' && b.shared) return false;
      if (seg === 'shared' && !b.shared) return false;
      if (q && b.name.toLowerCase().indexOf(q.toLowerCase()) < 0) return false;
      return true;
    });
    var mineCount = S.banks.filter(function (b) { return !b.shared && !b.archived; }).length;
    var sharedCount = S.banks.filter(function (b) { return b.shared && !b.archived; }).length;
    var selectedIds = Object.keys(sel).filter(function (k) { return sel[k]; });

    return '<header class="page-head"><div>' +
      '<p class="page-eyebrow">题库</p><h1 class="page-title">题库</h1>' +
      '<p class="page-sub">你在读和可访问的题库。共 ' + S.banks.filter(function (b) { return !b.archived; }).length + ' 个在用，' + S.banks.filter(function (b) { return b.archived; }).length + ' 个已归档。</p></div>' +
      '<div class="page-actions"><button class="btn" type="button" id="bk-import">导入</button>' +
      '<button class="btn btn-primary btn-hero" type="button" id="bk-new">新建题库</button></div></header>' +
      '<div class="od-row" style="margin-top:16px;gap:12px;flex-wrap:wrap">' +
        '<div class="search-box" style="flex:1;min-width:200px">' + EE.icon('search') +
          '<input class="input" id="bk-q" placeholder="搜索题库名称" value="' + EE.esc(q) + '"></div>' +
        '<div class="segmented" role="radiogroup" aria-label="范围">' +
          '<button class="segment" type="button" role="radio" aria-checked="' + (seg === 'mine') + '" data-seg="mine">我的 ' + mineCount + '</button>' +
          '<button class="segment" type="button" role="radio" aria-checked="' + (seg === 'shared') + '" data-seg="shared">共享给我 ' + sharedCount + '</button>' +
        '</div>' +
        '<label class="check"><input type="checkbox" id="bk-archived"' + (showArchived ? ' checked' : '') + '> 显示已归档</label>' +
      '</div>' +
      (list.length
        ? '<div class="list" style="margin-top:16px">' + list.map(function (b) {
            var c = EE.bankCounts(b);
            var dis = c.mine === 0;
            return '<div class="list-row static">' +
              '<label class="check" style="flex:none"><input type="checkbox" data-pick="' + b.id + '"' + (sel[b.id] ? ' checked' : '') + '><span class="vh">选择 ' + EE.esc(b.name) + '</span></label>' +
              '<div class="list-main">' +
                '<span class="list-title">' + EE.esc(b.name) + (b.shared ? ' <span class="tag plain">共享</span>' : '') + (b.archived ? ' <span class="tag plain">已归档</span>' : '') + '</span>' +
                '<span class="list-meta">' + EE.esc(b.subject) + ' · 共 ' + c.count + ' 题 · 我可练 ' + c.mine + ' 题 · 学过 ' + c.learned + ' 题</span>' +
                (c.mine ? '<div class="progress" style="margin-top:6px;max-width:280px"><span class="progress-fill" style="width:' + Math.round(c.learned / Math.max(1, c.count) * 100) + '%"></span></div>' : '') +
                (c.mine === 0 ? '<span class="list-meta" style="margin-top:6px">这个库还没有可练的题。' + (b.role === 'OWNER' ? '导入题目即可开始。' : '等所有者导入题目。') + '</span>' : '') +
              '</div>' +
              '<div class="list-side">' +
                (dis ? '<button class="btn btn-sm" type="button" disabled>开始练习</button>' : '<button class="btn btn-sm" type="button" data-start-bank="' + b.id + '">开始练习</button>') +
                '<button class="btn btn-sm" type="button" data-open-bank="' + b.id + '">打开</button>' +
                '<button class="icon-btn sm" type="button" data-bank-menu="' + b.id + '" aria-label="更多操作">' + EE.icon('more') + '</button>' +
              '</div>' +
            '</div>';
          }).join('') + '</div>'
        : C.empty(seg === 'shared' ? '还没有共享给你的题库' : '没有找到题库',
            seg === 'shared' ? '别人把题库共享给你之后，会出现在这里。' : '换个关键词试试，或新建一个题库。',
            seg === 'shared' ? '' : '<button class="btn btn-primary" type="button" id="bk-new2">新建题库</button>')) +
      (selectedIds.length ? '<div class="bulkbar" id="bulkbar"><span>已选 ' + selectedIds.length + ' 个</span><div class="od-spacer"></div>' +
        '<button class="btn btn-sm" type="button" data-bulk="export">导出</button>' +
        '<button class="btn btn-sm" type="button" data-bulk="archive">归档</button>' +
        '<button class="btn btn-sm" type="button" data-bulk="restore">恢复</button>' +
        '<button class="btn btn-sm" type="button" data-bulk="delete">删除</button>' +
        '<button class="btn btn-sm" type="button" id="bulk-clear">取消选择</button></div>' : '');
  },
  mount: function (root) {
    var qEl = root.querySelector('#bk-q');
    if (qEl) {
      var t = null;
      qEl.oninput = function () {
        q = qEl.value;
        clearTimeout(t);
        t = setTimeout(function () { EE.render(); }, 250);
      };
      qEl.onkeydown = function (e) { if (e.key === 'Enter') { clearTimeout(t); EE.render(); } };
    }
    root.querySelectorAll('[data-seg]').forEach(function (b) { b.onclick = function () { seg = b.dataset.seg; EE.render(); }; });
    var ar = root.querySelector('#bk-archived'); if (ar) ar.onchange = function () { showArchived = ar.checked; EE.render(); };
    root.querySelectorAll('[data-start-bank]').forEach(function (b) { b.onclick = function () { C.openStartPanel(b.dataset.startBank); }; });
    root.querySelectorAll('[data-open-bank]').forEach(function (b) { b.onclick = function () { EE.nav('#/banks/' + b.dataset.openBank); }; });
    root.querySelectorAll('[data-pick]').forEach(function (b) { b.onchange = function () { sel[b.dataset.pick] = b.checked; EE.render(); }; });
    var clr = root.querySelector('#bulk-clear'); if (clr) clr.onclick = function () { sel = {}; EE.render(); };
    root.querySelectorAll('[data-bulk]').forEach(function (b) { b.onclick = function () { bulkAction(b.dataset.bulk); }; });
    root.querySelectorAll('[data-bank-menu]').forEach(function (b) {
      b.onclick = function () {
        var id = b.dataset.bankMenu, bk = EE.bank(id);
        var items = [
          { label: '打开题库', icon: 'folder', onClick: function () { EE.nav('#/banks/' + id); } },
          { label: '重命名', icon: 'edit', onClick: function () { renameBank(id); } }
        ];
        if (!bk.shared) items.push({ label: '导出为 CSV', icon: 'export', onClick: function () { exportBank(id); } });
        if (bk.role === 'OWNER' || bk.role === 'ADMIN') {
          items.push({ sep: true });
          items.push({ label: bk.archived ? '恢复题库' : '归档题库', icon: 'archive', onClick: function () { EE.bank(id).archived = !bk.archived; EE.toast(bk.archived ? '已归档' : '已恢复'); EE.render(); } });
          items.push({ label: '删除题库', icon: 'trash', danger: true, onClick: function () { deleteBank(id); } });
        }
        EE.openMenu(b, items);
      };
    });
    var ni = root.querySelector('#bk-new'); if (ni) ni.onclick = newBank;
    var ni2 = root.querySelector('#bk-new2'); if (ni2) ni2.onclick = newBank;
    var im = root.querySelector('#bk-import'); if (im) im.onclick = function () { EE.nav('#/banks/' + (S.banks[0].id) + '?tab=import'); };

    function bulkAction(kind) {
      var ids = Object.keys(sel).filter(function (k) { return sel[k]; });
      if (!ids.length) return;
      if (kind === 'export') { ids.forEach(exportBank); EE.toast('已导出 ' + ids.length + ' 个题库'); return; }
      if (kind === 'delete') {
        var nonEmpty = ids.filter(function (id) { return EE.bankCounts(EE.bank(id)).count > 0; });
        if (nonEmpty.length) {
          EE.openDialog({ title: '整批未执行', eyebrow: '零写入', body: '<div class="notice bad">' + EE.icon('alert-triangle') +
            '<div class="notice-body"><span class="notice-title">' + nonEmpty.length + ' 个题库不是空库</span>' +
            '<span>只有空库可以删除。题库里有 ' + nonEmpty.reduce(function (a, id) { return a + EE.bankCounts(EE.bank(id)).count; }, 0) + ' 道题。先归档，或把题移走。</span></div></div>',
            foot: '<button class="btn" type="button" data-close>知道了</button>' });
          return;
        }
        EE.confirmDialog({ title: '删除 ' + ids.length + ' 个空题库？', body: '题库会被永久移除。你在这些库里的学习记录保留在个人统计里。', confirm: '删除', danger: true,
          onConfirm: function () { ids.forEach(function (id) { S.banks = S.banks.filter(function (b) { return b.id !== id; }); }); sel = {}; EE.toast('已删除 ' + ids.length + ' 个空题库'); EE.render(); } });
        return;
      }
      var willDo = 0, noop = 0;
      ids.forEach(function (id) {
        var b = EE.bank(id);
        if (kind === 'archive') { if (b.archived) noop++; else willDo++; }
        if (kind === 'restore') { if (b.archived) willDo++; else noop++; }
      });
      if (!willDo) { EE.openDialog({ title: '整批无须变更', eyebrow: '零写入', body: '<p style="margin:0">所选 ' + ids.length + ' 个题库都已经处于目标状态。</p>', foot: '<button class="btn" type="button" data-close>知道了</button>' }); return; }
      var run = function () {
        ids.forEach(function (id) { var b = EE.bank(id); b.archived = kind === 'archive'; });
        sel = {};
        EE.toast('成功 ' + willDo + ' · 无须变更 ' + noop);
        EE.render();
      };
      if (kind === 'archive') EE.confirmDialog({ title: '归档 ' + willDo + ' 个题库？', body: '归档后不参与练习与推荐，可随时恢复。' + (noop ? '另有 ' + noop + ' 个已处于归档状态。' : ''), confirm: '归档', onConfirm: run });
      else run();
    }

    function newBank() {
      EE.openDialog({ title: '新建题库', eyebrow: '一个题库就是一套题的家', body:
        '<div class="od-stack" style="--gap:16px">' +
          '<div class="field"><label class="label" for="nb-name">名称<span class="req">*</span></label><input class="input" id="nb-name" placeholder="例如 软考 · 中级 2026"><span class="field-err" id="nb-err" hidden>请输入名称</span></div>' +
          '<div class="field"><label class="label" for="nb-subject">科目</label><input class="input" id="nb-subject" placeholder="例如 软考 / 英语"></div>' +
          '<div class="field"><label class="label" for="nb-cat">分类</label><select class="select" id="nb-cat"><option>未分类</option><option>软考</option><option>英语</option></select></div>' +
        '</div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="nb-go">创建</button>',
        onMount: function (d) {
          d.querySelector('#nb-go').onclick = function () {
            var name = d.querySelector('#nb-name').value.trim();
            if (!name) { d.querySelector('#nb-err').hidden = false; return; }
            S.banks.unshift({ id: 'b' + Date.now(), name: name, subject: d.querySelector('#nb-subject').value || '未分类', role: 'OWNER', archived: false, category: d.querySelector('#nb-cat').value, updated: '今天', shared: false });
            EE.closeDialog(); EE.toast('已创建「' + name + '」'); EE.render();
          };
        } });
    }
    function renameBank(id) {
      var b = EE.bank(id);
      EE.openDialog({ title: '重命名题库', body: '<div class="field"><label class="label" for="rn">名称</label><input class="input" id="rn" value="' + EE.esc(b.name) + '"></div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="rn-go">保存</button>',
        onMount: function (d) { d.querySelector('#rn-go').onclick = function () { var v = d.querySelector('#rn').value.trim(); if (v) b.name = v; EE.closeDialog(); EE.toast('已保存'); EE.render(); }; } });
    }
    function deleteBank(id) {
      var b = EE.bank(id), c = EE.bankCounts(b);
      if (c.count > 0) {
        EE.openDialog({ title: '这个题库不是空库', body: '<div class="notice info">' + EE.icon('info') + '<div class="notice-body">只有空库可以删除。这个库有 ' + c.count + ' 道题，可以先归档。</div></div>',
          foot: '<button class="btn" type="button" data-close>知道了</button>', narrow: true });
        return;
      }
      EE.openDialog({ title: '删除空题库', eyebrow: '不可撤销', narrow: true,
        body: '<p style="margin:0 0 12px;color:var(--ink-2);font-size:var(--fs-sm)">这会永久移除「' + EE.esc(b.name) + '」。你在其中的学习记录会保留在个人统计里。</p>' +
          '<div class="field"><label class="label" for="del-name">输入题库名以确认</label><input class="input" id="del-name" placeholder="' + EE.esc(b.name) + '"><span class="field-err" id="del-err" hidden>名称不一致</span></div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-danger-solid" type="button" id="del-go">删除</button>',
        onMount: function (d) { d.querySelector('#del-go').onclick = function () {
          if (d.querySelector('#del-name').value.trim() !== b.name) { d.querySelector('#del-err').hidden = false; return; }
          S.banks = S.banks.filter(function (x) { return x.id !== b.id; }); EE.closeDialog(); EE.toast('已删除'); EE.render();
        }; } });
    }
  }
};

function exportBank(id) {
  var b = EE.bank(id);
  var rows = S.questions.filter(function (x) { return x.bank === id; }).map(function (x) {
    return [x.stem, C.typeLabel(x.type), (x.options || []).join(' | '), x.answer == null ? '' : x.answer, x.explanation, x.chapter, x.tags.join(' '), x.level].map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(',');
  });
  var csv = '﻿题干,题型,选项,答案,解析,章节,标签,难度\n' + rows.join('\n');
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = b.name + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
}
EE.exportBank = exportBank;
})(window);
