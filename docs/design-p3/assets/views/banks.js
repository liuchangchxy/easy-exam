/* 题库列表：我的 / 共享给我，批量操作只在选中后出现。
   导出对有访问权的成员开放；归档、恢复、删除是所有者级操作。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;
var sel = {};
var seg = 'mine';
var showArchived = false;
var q = '';

function roleLabel(b) {
  var r = EE.roleOf(b);
  return r === 'OWNER' ? '所有者' : r === 'EDITOR' ? '编辑者' : r === 'MEMBER' ? '只读成员' : '无权限';
}

V.banks = {
  render: function () {
    var list = S.banks.filter(function (b) {
      if (!EE.canAccess(b)) return false;
      if (!showArchived && b.archived) return false;
      var role = EE.roleOf(b);
      if (seg === 'mine' && role !== 'OWNER') return false;
      if (seg === 'shared' && role === 'OWNER') return false;
      if (q && b.name.toLowerCase().indexOf(q.toLowerCase()) < 0) return false;
      return true;
    });
    var mineCount = S.banks.filter(function (b) { return EE.canAccess(b) && EE.roleOf(b) === 'OWNER' && !b.archived; }).length;
    var sharedCount = S.banks.filter(function (b) { return EE.canAccess(b) && EE.roleOf(b) !== 'OWNER' && !b.archived; }).length;
    var visibleIds = list.map(function (b) { return b.id; });
    var selectedIds = Object.keys(sel).filter(function (k) { return sel[k] && visibleIds.indexOf(k) >= 0; });
    var hiddenSelected = Object.keys(sel).filter(function (k) { return sel[k] && visibleIds.indexOf(k) < 0; }).length;
    var selectedOwned = selectedIds.filter(function (id) { return EE.isOwner(EE.bank(id)); });

    return '<header class="page-head"><div>' +
      '<p class="page-eyebrow">题库</p><h1 class="page-title">题库</h1>' +
      '<p class="page-sub">你在读和可访问的题库。共 ' + S.banks.filter(function (b) { return EE.canAccess(b) && !b.archived; }).length + ' 个在用，' + S.banks.filter(function (b) { return EE.canAccess(b) && b.archived; }).length + ' 个已归档。</p></div>' +
      '<div class="page-actions"><button class="btn" type="button" id="bk-import">导入</button>' +
      '<button class="btn btn-primary btn-hero" type="button" id="bk-new">新建题库</button></div></header>' +
      '<div class="od-row" style="margin-top:16px;gap:12px;flex-wrap:wrap">' +
        '<div class="search-box" style="flex:1;min-width:200px">' + EE.icon('search') +
          '<input class="input" id="bk-q" placeholder="搜索题库名称" value="' + EE.esc(q) + '"></div>' +
        '<div class="segmented" role="radiogroup" aria-label="范围">' +
          '<button class="segment" type="button" role="radio" aria-checked="' + (seg === 'mine') + '" data-seg="mine">我拥有的 ' + mineCount + '</button>' +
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
                '<span class="list-title">' + EE.esc(b.name) + (EE.isShared(b) ? ' <span class="tag plain">共享</span>' : '') + (b.archived ? ' <span class="tag plain">已归档</span>' : '') + ' <span class="tag plain">' + roleLabel(b) + '</span></span>' +
                '<span class="list-meta">' + EE.esc(b.subject) + ' · 共 ' + c.count + ' 题 · 我可练 ' + c.mine + ' 题 · 学过 ' + c.learned + ' 题</span>' +
                (c.mine ? '<div class="progress" style="margin-top:6px;max-width:280px"><span class="progress-fill" style="width:' + Math.round(c.learned / Math.max(1, c.count) * 100) + '%"></span></div>' : '') +
                (c.mine === 0 ? '<span class="list-meta" style="margin-top:6px">这个库还没有可练的题。' + (EE.canEdit(b) ? '导入题目即可开始。' : '等所有者导入题目。') + '</span>' : '') +
              '</div>' +
              '<div class="list-side">' +
                (dis || b.archived ? '<button class="btn btn-sm" type="button" disabled>开始练习</button>' : '<button class="btn btn-sm" type="button" data-start-bank="' + b.id + '">开始练习</button>') +
                '<button class="btn btn-sm" type="button" data-open-bank="' + b.id + '">打开</button>' +
                '<button class="icon-btn sm" type="button" data-bank-menu="' + b.id + '" aria-label="更多操作">' + EE.icon('more') + '</button>' +
              '</div>' +
            '</div>';
          }).join('') + '</div>'
        : C.empty(seg === 'shared' ? '还没有共享给你的题库' : '没有找到题库',
            seg === 'shared' ? '别人把题库共享给你之后，会出现在这里。' : '换个关键词试试，或新建一个题库。',
            seg === 'shared' ? '' : '<button class="btn btn-primary" type="button" id="bk-new2">新建题库</button>')) +
      (selectedIds.length ? '<div class="bulkbar" id="bulkbar"><span>已选 ' + selectedIds.length + ' 个 · 当前列表范围</span>' +
        (hiddenSelected ? '<span class="hint">另有 ' + hiddenSelected + ' 个选中项在当前筛选外，不参与操作</span>' : '') +
        '<div class="od-spacer"></div>' +
        '<button class="btn btn-sm" type="button" data-bulk="export">导出</button>' +
        '<button class="btn btn-sm" type="button" data-bulk="archive"' + (selectedOwned.length ? '' : ' disabled') + '>归档</button>' +
        '<button class="btn btn-sm" type="button" data-bulk="restore"' + (selectedOwned.length ? '' : ' disabled') + '>恢复</button>' +
        '<button class="btn btn-sm" type="button" data-bulk="delete"' + (selectedOwned.length ? '' : ' disabled') + '>删除</button>' +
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
      qEl.addEventListener('compositionend', function () { q = qEl.value; EE.render(); });
    }
    root.querySelectorAll('[data-seg]').forEach(function (b) { b.onclick = function () { seg = b.dataset.seg; sel = {}; EE.render(); }; });
    var ar = root.querySelector('#bk-archived'); if (ar) ar.onchange = function () { showArchived = ar.checked; EE.render(); };
    root.querySelectorAll('[data-start-bank]').forEach(function (b) { b.onclick = function () { C.openStartPanel(b.dataset.startBank); }; });
    root.querySelectorAll('[data-open-bank]').forEach(function (b) { b.onclick = function () { EE.nav('#/banks/' + b.dataset.openBank); }; });
    root.querySelectorAll('[data-pick]').forEach(function (b) { b.onchange = function () { sel[b.dataset.pick] = b.checked; EE.render(); }; });
    var clr = root.querySelector('#bulk-clear'); if (clr) clr.onclick = function () { sel = {}; EE.render(); };
    root.querySelectorAll('[data-bulk]').forEach(function (b) { b.onclick = function () { bulkAction(b.dataset.bulk); }; });
    root.querySelectorAll('[data-bank-menu]').forEach(function (b) {
      b.onclick = function () {
        var id = b.dataset.bankMenu, bk = EE.bank(id);
        var items = [{ label: '打开题库', icon: 'folder', onClick: function () { EE.nav('#/banks/' + id); } }];
        items.push({ label: '导出题目', icon: 'export', onClick: function () { C.openExportPanel({ banks: [id] }); } });
        if (EE.isOwner(bk)) items.push({ label: '重命名', icon: 'edit', onClick: function () { renameBank(id); } });
        if (EE.isOwner(bk)) {
          items.push({ sep: true });
          items.push({ label: bk.archived ? '恢复题库' : '归档题库', icon: 'archive', onClick: function () { toggleArchive(bk); } });
          items.push({ label: '删除题库', icon: 'trash', danger: true, onClick: function () { deleteBank(id); } });
        }
        EE.openMenu(b, items);
      };
    });
    var ni = root.querySelector('#bk-new'); if (ni) ni.onclick = newBank;
    var ni2 = root.querySelector('#bk-new2'); if (ni2) ni2.onclick = newBank;
    var im = root.querySelector('#bk-import'); if (im) im.onclick = function () {
      var targets = S.banks.filter(function (b) { return !b.archived && EE.canAccess(b) && EE.canEdit(b); });
      if (!targets.length) { EE.toast('没有你可以导入的题库'); return; }
      EE.openDialog({ title: '导入到哪个题库？', eyebrow: '先选目标，再选文件', narrow: true,
        body: '<div class="field"><label class="label" for="imp-target">目标题库</label><select class="select" id="imp-target">' +
          targets.map(function (b) { return '<option value="' + b.id + '">' + EE.esc(b.name) + '（可练 ' + EE.bankCounts(b).mine + ' 题）</option>'; }).join('') +
          '</select><span class="hint">只列出你有编辑权限的题库。</span></div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="imp-target-go">去导入</button>',
        onMount: function (d) { d.querySelector('#imp-target-go').onclick = function () {
          var id = d.querySelector('#imp-target').value;
          EE.closeDialog(); EE.nav('#/banks/' + id + '?tab=import');
        }; } });
    };

    function visibleIds() {
      return S.banks.filter(function (b) {
        if (!EE.canAccess(b)) return false;
        if (!showArchived && b.archived) return false;
        var role = EE.roleOf(b);
        if (seg === 'mine' && role !== 'OWNER') return false;
        if (seg === 'shared' && role === 'OWNER') return false;
        if (q && b.name.toLowerCase().indexOf(q.toLowerCase()) < 0) return false;
        return true;
      }).map(function (b) { return b.id; });
    }
    function pickedIds() {
      var v = visibleIds();
      return Object.keys(sel).filter(function (k) { return sel[k] && v.indexOf(k) >= 0; });
    }

    function bulkAction(kind) {
      var ids = pickedIds();
      if (!ids.length) return;
      var owned = ids.filter(function (id) { return EE.isOwner(EE.bank(id)); });
      var locked = ids.filter(function (id) { return !EE.isOwner(EE.bank(id)); });
      if (kind === 'export') {
        var exportable = ids.filter(function (id) { return EE.canAccess(EE.bank(id)); });
        if (!exportable.length) { EE.toast('所选题库都不可访问'); return; }
        C.openExportPanel({ banks: exportable });
        return;
      }
      if (!owned.length) {
        EE.openDialog({ title: '没有可执行的对象', eyebrow: '权限', narrow: true,
          body: '<p style="margin:0;font-size:var(--fs-sm);color:var(--ink-2)">归档、恢复与删除是所有者级操作；你在所选题库里只是编辑者或只读成员。</p>',
          foot: '<button class="btn" type="button" data-close>知道了</button>' });
        return;
      }
      if (kind === 'delete') {
        var nonEmpty = owned.filter(function (id) { return EE.bankCounts(EE.bank(id)).all > 0; });
        if (nonEmpty.length || locked.length) {
          EE.openDialog({ title: '整批未执行', eyebrow: '零写入', wide: true,
            body: '<div class="notice bad">' + EE.icon('alert-triangle') + '<div class="notice-body">' +
              '<span class="notice-title">有题库不能删除</span>' +
              (nonEmpty.length ? '<span>' + nonEmpty.length + ' 个题库里还有题（含归档题共 ' + nonEmpty.reduce(function (a, id) { return a + EE.bankCounts(EE.bank(id)).all; }, 0) + ' 道）。只有空库可以删除；可以先归档或把题移走。</span>' : '') +
              (locked.length ? '<span>' + locked.length + ' 个你不是所有者，不能删除。</span>' : '') +
              '</div></div>',
            foot: '<button class="btn" type="button" data-close>知道了</button>' });
          return;
        }
        EE.confirmDialog({ title: '删除 ' + owned.length + ' 个空题库？', body: '题库会被永久移除。你在这些库里的学习记录保留在个人统计里。', confirm: '删除', danger: true,
          onConfirm: function () {
            owned.forEach(function (id) { S.banks = S.banks.filter(function (b) { return b.id !== id; }); });
            sel = {}; EE.toast('已删除 ' + owned.length + ' 个空题库'); EE.render();
          } });
        return;
      }
      var want = kind === 'archive';
      var will = 0, noop = 0;
      owned.forEach(function (id) {
        var b = EE.bank(id);
        if (!!b.archived === want) noop += 1; else will += 1;
      });
      if (!will) {
        EE.openDialog({ title: '整批无须变更', eyebrow: '零写入', narrow: true, body: '<p style="margin:0">所选题库都已经处于目标状态。</p>', foot: '<button class="btn" type="button" data-close>知道了</button>' });
        return;
      }
      var run = function () {
        owned.forEach(function (id) {
          var b = EE.bank(id);
          if (!!b.archived === want) return;
          b.archived = want;
          EE.logBank(b, want ? '归档题库' : '恢复题库', want ? '题库暂停练习与推荐' : '题库恢复参与练习');
        });
        sel = {};
        EE.toast('成功 ' + will + ' · 无须变更 ' + noop + (locked.length ? ' · 非所有者未处理 ' + locked.length : ''));
        EE.render();
      };
      var tail = locked.length ? '另有 ' + locked.length + ' 个你不是所有者，不会处理。' : '';
      if (want) EE.confirmDialog({ title: '归档 ' + will + ' 个题库？', body: '归档后不参与练习与推荐，可随时恢复。' + (noop ? '另有 ' + noop + ' 个已处于归档状态。' : '') + (tail ? '\n' + tail : ''), confirm: '归档', onConfirm: run });
      else run();
    }

    function newBank() {
      EE.openDialog({ title: '新建题库', eyebrow: '一个题库就是一套题的家',
        body: '<div class="od-stack" style="--gap:16px">' +
          '<div class="field"><label class="label" for="nb-name">名称<span class="req">*</span></label><input class="input" id="nb-name" placeholder="例如 软考 · 中级 2026"><span class="field-err" id="nb-err" hidden>请输入名称</span></div>' +
          '<div class="field"><label class="label" for="nb-subject">科目</label><input class="input" id="nb-subject" placeholder="例如 软考 / 英语"></div>' +
          '<div class="field"><label class="label" for="nb-cat">分类</label><select class="select" id="nb-cat"><option>未分类</option><option>软考</option><option>英语</option></select></div>' +
          '<p class="hint">新建的个人题库只有你自己是所有者，不会自动拉进其他人。</p>' +
        '</div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="nb-go">创建</button>',
        onMount: function (d) {
          d.querySelector('#nb-go').onclick = function () {
            var name = d.querySelector('#nb-name').value.trim();
            if (!name) { d.querySelector('#nb-err').hidden = false; return; }
            var me = EE.currentUser().id;
            var nb = { id: 'b' + Date.now(), name: name, subject: d.querySelector('#nb-subject').value || '未分类', archived: false, category: d.querySelector('#nb-cat').value, updated: '今天', ownerId: me, roles: {}, description: '' };
            nb.roles[me] = 'OWNER'; EE.syncShared(nb);
            S.banks.unshift(nb);
            EE.logBank(nb, '创建题库', name);
            EE.closeDialog(); EE.toast('已创建「' + name + '」'); EE.render();
          };
        } });
    }
    function renameBank(id) {
      var b = EE.bank(id);
      EE.openDialog({ title: '重命名题库', body: '<div class="field"><label class="label" for="rn">名称</label><input class="input" id="rn" value="' + EE.esc(b.name) + '"></div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="rn-go">保存</button>',
        onMount: function (d) { d.querySelector('#rn-go').onclick = function () {
          if (!EE.isOwner(b)) { EE.closeDialog(); EE.toast('只有所有者可以重命名题库'); return; }
          var v = d.querySelector('#rn').value.trim(); if (!v) return;
          var old = b.name; b.name = v; EE.logBank(b, '重命名题库', old + ' → ' + v);
          EE.closeDialog(); EE.toast('已保存'); EE.render();
        }; } });
    }
    function toggleArchive(b) {
      if (b.archived) { b.archived = false; EE.logBank(b, '恢复题库', '题库恢复参与练习'); EE.toast('已恢复'); EE.render(); return; }
      EE.confirmDialog({ title: '归档「' + b.name + '」？', body: '归档后不参与练习与推荐，题目与学习记录都保留。', confirm: '归档',
        onConfirm: function () { b.archived = true; EE.logBank(b, '归档题库', '题库暂停练习与推荐'); EE.toast('已归档'); EE.render(); } });
    }
    function deleteBank(id) {
      var b = EE.bank(id), c = EE.bankCounts(b);
      if (!EE.isOwner(b)) { EE.toast('只有所有者可以删除题库'); return; }
      if (c.all > 0) {
        EE.openDialog({ title: '这个题库不是空库', narrow: true,
          body: '<div class="notice info">' + EE.icon('info') + '<div class="notice-body">只有空库可以删除。这个库有 ' + c.all + ' 道题' + (c.archived ? '（含 ' + c.archived + ' 道归档题）' : '') + '，可以先归档或把题移走。</div></div>',
          foot: '<button class="btn" type="button" data-close>知道了</button>' });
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
  },
  reset: function () { sel = {}; seg = 'mine'; showArchived = false; q = ''; }
};
})(window);
