/* 题库工作区：以「题目」为主视图；其余能力保留为一条轻量二级导航。
   权限统一由 EE.canEdit / EE.isOwner 决定；批量操作区分个人学习状态与共享内容。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

var filters = { type: '', level: '', chapter: '', archived: false, tag: '' };
var search = '';
var picked = {};
var pageByBank = {};
var PAGE_SIZE = 50;
var importState = null;

var SUBS = [
  { key: 'questions', label: '题目' },
  { key: 'structure', label: '结构' },
  { key: 'members', label: '成员' },
  { key: 'import', label: '导入' },
  { key: 'history', label: '导入历史' },
  { key: 'settings', label: '设置' }
];

function roleLabel(r) {
  return r === 'OWNER' ? '所有者' : r === 'EDITOR' ? '编辑者' : r === 'MEMBER' ? '只读成员' : '无权限';
}
function myRole(b) { return EE.roleOf(b); }

V.workspace = {
  render: function (ctx) {
    var id = ctx.segs[1];
    var b = EE.bank(id);
    if (!b) {
      return '<div class="empty">' + EE.icon('alert-triangle') + '<h3 class="empty-title">这个题库不存在</h3>' +
        '<p class="empty-desc">可能已被删除，或链接已经过期。你在其中的学习记录仍保留在个人统计里。</p>' +
        '<div class="empty-actions"><button class="btn btn-primary" type="button" data-go="#/banks">回到题库列表</button></div></div>';
    }
    if (!EE.canAccess(b)) {
      return '<div class="empty">' + EE.icon('lock') + '<h3 class="empty-title">你没有访问这个题库的权限</h3>' +
        '<p class="empty-desc">它可能已被所有者移除你的成员身份。你的个人学习记录不受影响。</p>' +
        '<div class="empty-actions"><button class="btn btn-primary" type="button" data-go="#/banks">回到题库列表</button></div></div>';
    }
    var tab = ctx.query.tab || 'questions';
    if (!SUBS.some(function (s) { return s.key === tab; })) tab = 'questions';
    if (b.archived) tab = 'questions';
    if (b.archived) {
      return '<div class="notice warn" style="margin-bottom:16px">' + EE.icon('archive') +
        '<div class="notice-body"><span class="notice-title">这个题库已归档</span><span>归档不参与练习与推荐，题目与学习记录都保留。编辑与导入需要先恢复。</span>' +
        (EE.isOwner(b) ? '<button class="btn btn-sm" type="button" style="align-self:flex-start;margin-top:6px" id="ws-restore">恢复题库</button>' : '') +
        '</div></div>' +
        pageHead(b) + subNav(ctx, b) + questionsView(b);
    }
    return pageHead(b) + subNav(ctx, b) + content(ctx, b);
  },
  mount: function (root, ctx) {
    var id = ctx.segs[1], b = EE.bank(id);
    if (!b) { bindGo(root); return; }
    var re = root.querySelector('#ws-restore');
    if (re) re.onclick = function () { b.archived = false; EE.logBank(b, '恢复题库', '题库恢复参与练习'); EE.toast('已恢复'); EE.render(); };
    root.querySelectorAll('[data-sub]').forEach(function (a) {
      a.onclick = function () {
        var sub = a.dataset.sub;
        EE.nav('#/banks/' + id + (sub === 'questions' ? '' : '?tab=' + sub));
      };
    });
    bindGo(root);
    var tab = b.archived ? 'questions' : (ctx.query.tab || 'questions');
    if (tab === 'questions') bindQuestions(root, b);
    else if (tab === 'structure') bindStructure(root, b);
    else if (tab === 'members') bindMembers(root, b);
    else if (tab === 'import') bindImport(root, b);
    else if (tab === 'history') bindHistory(root, b);
    else if (tab === 'settings') bindSettings(root, b);
    root.querySelectorAll('[data-start-bank]').forEach(function (btn) { btn.onclick = function () { C.openStartPanel(b.id); }; });
    var more = root.querySelector('#ws-more');
    if (more) more.onclick = function () { bankMenu(more, b); };
  },
  reset: function () { filters = { type: '', level: '', chapter: '', archived: false, tag: '' }; search = ''; picked = {}; pageByBank = {}; importState = null; }
};

function pageHead(b) {
  var c = EE.bankCounts(b);
  var role = myRole(b);
  return '<header class="page-head"><div>' +
    '<p class="page-eyebrow">题库工作区</p>' +
    '<h1 class="page-title">' + EE.esc(b.name) + '</h1>' +
    '<p class="page-sub">共 ' + c.count + ' 题 · 我可练 ' + c.mine + ' 题 · 学过 ' + c.learned + ' 题' +
      (EE.isShared(b) ? ' · 共享题库（' + roleLabel(role) + '）' : ' · 个人题库') + '</p></div>' +
    '<div class="page-actions">' +
      (c.mine && !b.archived ? '<button class="btn btn-primary btn-hero" type="button" data-start-bank="' + b.id + '">开始练习</button>' : '<button class="btn btn-primary btn-hero" type="button" disabled>没有可练的题</button>') +
      '<button class="icon-btn" type="button" id="ws-more" aria-label="题库管理">' + EE.icon('more') + '</button>' +
    '</div></header>';
}

function bankMenu(anchor, b) {
  var items = [];
  if (!b.archived) items.push({ label: '开始练习', icon: 'play', onClick: function () { C.openStartPanel(b.id); } });
  items.push({ label: '导出题目', icon: 'export', onClick: function () { C.openExportPanel({ banks: [b.id] }); } });
  if (EE.isOwner(b)) items.push({ label: '重命名题库', icon: 'edit', onClick: function () { rename(b); } });
  if (EE.isOwner(b)) {
    items.push({ sep: true });
    items.push({ label: b.archived ? '恢复题库' : '归档题库', icon: 'archive', onClick: function () { toggleArchive(b); } });
    items.push({ label: '删除题库', icon: 'trash', danger: true, onClick: function () { deleteBank(b); } });
  }
  EE.openMenu(anchor, items);
}

function rename(b) {
  EE.openDialog({ title: '重命名题库', body: '<div class="field"><label class="label" for="ws-rn">名称</label><input class="input" id="ws-rn" value="' + EE.esc(b.name) + '"></div>',
    foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="ws-rn-go">保存</button>',
    onMount: function (d) { d.querySelector('#ws-rn-go').onclick = function () {
      var v = d.querySelector('#ws-rn').value.trim();
      if (!v) { EE.toast('名称不能为空'); return; }
      var old = b.name; b.name = v; EE.logBank(b, '重命名题库', old + ' → ' + v);
      EE.closeDialog(); EE.toast('已保存'); EE.render();
    }; } });
}

function toggleArchive(b) {
  if (b.archived) {
    b.archived = false; EE.logBank(b, '恢复题库', '题库恢复参与练习'); EE.toast('已恢复'); EE.render(); return;
  }
  EE.confirmDialog({ title: '归档这个题库？', body: '归档后不参与练习与推荐，题目与学习记录都保留，可随时恢复。', confirm: '归档',
    onConfirm: function () { b.archived = true; EE.logBank(b, '归档题库', '题库暂停练习与推荐'); EE.toast('已归档'); EE.render(); } });
}

function deleteBank(b) {
  var c = EE.bankCounts(b);
  if (c.all > 0) {
    EE.openDialog({ title: '这个题库不是空库', narrow: true,
      body: '<div class="notice info">' + EE.icon('info') + '<div class="notice-body">只有空库可以删除。这个库有 ' + c.all + ' 道题' +
        (c.archived ? '（含 ' + c.archived + ' 道归档题）' : '') + '，可以先归档或把题移走。</div></div>',
      foot: '<button class="btn" type="button" data-close>知道了</button>' });
    return;
  }
  EE.confirmDialog({ title: '删除这个空题库？', eyebrow: '不可撤销',
    body: '题库「' + b.name + '」会被永久移除。学习记录保留在个人统计里，不会转给其他成员。', confirm: '删除', danger: true,
    onConfirm: function () { S.banks = S.banks.filter(function (x) { return x.id !== b.id; }); EE.toast('已删除'); EE.nav('#/banks'); } });
}

function subNav(ctx, b) {
  var tab = ctx.query.tab || 'questions';
  var canEdit = EE.canEdit(b);
  return '<nav class="od-row" style="gap:20px;border-bottom:1px solid var(--line);padding-bottom:10px;overflow-x:auto" aria-label="题库分区">' +
    SUBS.map(function (s) {
      var on = s.key === tab;
      var lock = (s.key === 'import' || s.key === 'settings') && !canEdit;
      return '<button class="link-btn" style="text-decoration:none;' + (on ? 'color:var(--ink);font-weight:500;border-bottom:2px solid var(--brand);padding-bottom:10px;margin-bottom:-10px' : 'color:var(--ink-3)') + '" type="button" data-sub="' + s.key + '"' + (lock ? ' title="只读成员只能查看"' : '') + '>' + s.label + (lock ? ' · 只读' : '') + '</button>';
    }).join('') +
    '<div class="od-spacer"></div>' +
    (b.archived ? '<span class="tag plain">已归档</span>' : '') +
  '</nav>';
}

function content(ctx, b) {
  var tab = ctx.query.tab || 'questions';
  if (tab === 'structure') return structureView(b);
  if (tab === 'members') return membersView(b);
  if (tab === 'import' || tab === 'history') return importView(b, tab);
  if (tab === 'settings') return settingsView(b);
  return questionsView(b);
}

function filtered(b) {
  return S.questions.filter(function (x) {
    if (x.bank !== b.id) return false;
    if (!filters.archived && x.archived) return false;
    if (search) {
      var k = search.toLowerCase();
      var hay = (x.stem + ' ' + x.id + ' ' + x.tags.join(' ') + ' ' + x.chapter).toLowerCase();
      if (hay.indexOf(k) < 0) return false;
    }
    if (filters.type && x.type !== filters.type) return false;
    if (filters.level && x.level !== filters.level) return false;
    if (filters.chapter && !EE.chapterMatch(b.id, x.chapter, filters.chapter)) return false;
    if (filters.tag && x.tags.indexOf(filters.tag) < 0) return false;
    return x.order == null ? true : true;
  }).sort(function (a, b2) { return (a.order || 0) - (b2.order || 0); });
}
function activeFilterCount() {
  var n = 0;
  if (filters.type) n++; if (filters.level) n++; if (filters.chapter) n++; if (filters.archived) n++; if (filters.tag) n++;
  return n;
}

function questionsView(b) {
  var list = filtered(b);
  var af = activeFilterCount();
  var canEdit = EE.canEdit(b);
  var visibleIds = list.map(function (x) { return x.id; });
  var pickedIds = Object.keys(picked).filter(function (k) { return picked[k] && visibleIds.indexOf(k) >= 0; });
  var hiddenPicked = Object.keys(picked).filter(function (k) { return picked[k] && visibleIds.indexOf(k) < 0; }).length;
  var page = Math.max(1, pageByBank[b.id] || 1);
  var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (page > pages) page = pages;
  pageByBank[b.id] = page;
  var shown = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  var mine = myRole(b);
  return '<div class="od-row" style="margin-top:16px;gap:10px;flex-wrap:wrap">' +
    '<div class="search-box" style="flex:1;min-width:220px">' + EE.icon('search') +
      '<input class="input" id="ws-q" placeholder="搜索题干、题号或标签" value="' + EE.esc(search) + '"></div>' +
    '<button class="btn" type="button" id="ws-filter">' + EE.icon('filter') + '筛选' + (af ? ' <span class="tag brand">' + af + '</span>' : '') + '</button>' +
    '<button class="btn" type="button" id="ws-new"' + (canEdit ? '' : ' disabled aria-disabled="true" title="只读成员可以浏览与练习，不能编辑题目"') + '>' + EE.icon('plus') + '新建题目</button>' +
    '<button class="btn" type="button" id="ws-import"' + (canEdit ? '' : ' disabled aria-disabled="true"') + '>' + EE.icon('import') + '导入</button>' +
  '</div>' +
  (mine === 'MEMBER' ? '<p class="hint" style="margin-top:8px">你在本库是只读成员：可以浏览、练习、导出，批量排除/恢复自己的题目；不能修改共享内容。</p>' : '') +
  '<div class="od-row" style="margin-top:12px;gap:12px;flex-wrap:wrap"><span class="hint">' + list.length + ' 题' + (af ? '（已筛选）' : '') + (list.length > PAGE_SIZE ? ' · 第 ' + page + ' / ' + pages + ' 页' : '') + '</span><div class="od-spacer"></div>' +
    '<label class="check"><input type="checkbox" id="ws-all"' + (pickedIds.length === list.length && list.length ? ' checked' : '') + '> 全选筛选结果（' + list.length + '）</label></div>' +
  (shown.length ? '<div class="list" style="margin-top:4px">' + shown.map(function (q) {
    return '<div class="list-row static">' +
      '<label class="check" style="flex:none"><input type="checkbox" data-pick="' + q.id + '"' + (picked[q.id] ? ' checked' : '') + '><span class="vh">选择</span></label>' +
      '<div class="list-main" style="cursor:pointer" data-open-q="' + q.id + '">' +
        '<span class="list-title" style="font-weight:400;line-height:1.5">' + EE.esc(q.stem) + (q.archived ? ' <span class="tag plain">已归档</span>' : '') + '</span>' +
        '<span class="list-meta">#' + EE.esc(q.id) + ' · ' + C.typeLabel(q.type) + ' · ' + EE.esc(q.chapter) + ' · ' + EE.esc(q.level) + ' · ' + q.tags.map(function (t) { return '#' + EE.esc(t); }).join(' ') + ' ' + C.stateTags(q) + '</span>' +
      '</div>' +
      '<div class="list-side">' +
        (canEdit ? '<button class="btn btn-sm" type="button" data-edit="' + q.id + '">编辑</button>' : '') +
        '<button class="icon-btn sm" type="button" data-row-menu="' + q.id + '" aria-label="更多">' + EE.icon('more') + '</button>' +
      '</div>' +
    '</div>';
  }).join('') + '</div>'
    : C.empty('没有符合条件的题', '清空筛选，或换一个关键词。', '<button class="btn" type="button" id="ws-clear">清空筛选</button>')) +
  (pages > 1 ? '<div class="od-row" style="margin-top:12px;justify-content:center"><button class="btn btn-sm" type="button" data-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
    '<span class="mono" style="font-size:var(--fs-sm)">' + page + ' / ' + pages + '</span>' +
    '<button class="btn btn-sm" type="button" data-page="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + '>下一页</button></div>' : '') +
  (pickedIds.length ? '<div class="bulkbar"><span>已选 ' + pickedIds.length + ' 题 · 当前筛选结果</span>' +
    (hiddenPicked ? '<span class="hint">另有 ' + hiddenPicked + ' 个选中项被筛选隐藏，不参与操作</span>' : '') + '<div class="od-spacer"></div>' +
    (canEdit ? '<button class="btn btn-sm" type="button" data-bulk="chapter">改章节</button>' +
      '<button class="btn btn-sm" type="button" data-bulk="tag-add">加标签</button>' +
      '<button class="btn btn-sm" type="button" data-bulk="tag-remove">移除标签</button>' +
      '<button class="btn btn-sm" type="button" data-bulk="move">移动到</button>' +
      '<button class="btn btn-sm" type="button" data-bulk="copy">复制到</button>' +
      '<button class="btn btn-sm" type="button" data-bulk="archive">归档</button>' +
      '<button class="btn btn-sm" type="button" data-bulk="restore">恢复</button>' : '') +
    '<button class="btn btn-sm" type="button" data-bulk="exclude">不再练习</button>' +
    '<button class="btn btn-sm" type="button" data-bulk="include">恢复练习</button>' +
    '<button class="btn btn-sm" type="button" data-bulk="export">导出</button>' +
    '<button class="btn btn-sm" type="button" id="ws-unpick">取消</button></div>' : '');
}

/* ------------------------------------------------------------ 结构视图 --- */
function structureView(b) {
  var chs = EE.chapterRows(b);
  var canEdit = EE.canEdit(b);
  var untagged = S.questions.filter(function (x) { return x.bank === b.id && !x.archived && !x.tags.length; }).length;
  var byId = {};
  chs.forEach(function (c) { byId[c.id] = c; });
  function depthOf(c, guard) {
    var d = 0, p = c.parentId, g = 0;
    while (p && byId[p] && g++ < 10) { d += 1; p = byId[p].parentId; }
    return d;
  }
  return '<div class="od-grid" style="--od-cols:2;--od-gap:32px;margin-top:24px">' +
    '<section><div class="section-head"><h2 class="section-title">章节 <span class="section-count">' + chs.length + '</span></h2>' +
      (canEdit ? '<button class="btn btn-sm" type="button" id="ch-add">新建章节</button>' : '') + '</div>' +
      '<p class="hint" style="margin-top:6px">支持父子章节与同级排序；筛选与组卷默认包含子章节。</p>' +
      (chs.length ? '<div class="list">' + chs.map(function (c, i) {
        var depth = c.implicit ? 0 : depthOf(c);
        return '<div class="list-row static"><span class="mono" style="width:20px;color:var(--ink-3);font-size:var(--fs-xs)">' + (i + 1) + '</span>' +
          '<div class="list-main" style="padding-left:' + (depth * 18) + 'px"><span class="list-title">' + (depth ? '↳ ' : '') + EE.esc(c.name) + (c.implicit ? ' <span class="tag plain">来自题目</span>' : '') + '</span>' +
          '<span class="list-meta">' + c.count + ' 题' + (c.parentId && byId[c.parentId] ? ' · 上级 ' + EE.esc(byId[c.parentId].name) : '') + '</span></div>' +
          (canEdit ? '<div class="list-side">' + (c.implicit ? '<button class="btn btn-sm" type="button" data-ch-adopt="' + EE.esc(c.name) + '">转为可管理</button>' : '') +
            '<button class="icon-btn sm" type="button" data-ch-up="' + c.id + '" aria-label="上移">' + EE.icon('chevron-up') + '</button>' +
            '<button class="icon-btn sm" type="button" data-ch-down="' + c.id + '" aria-label="下移">' + EE.icon('chevron-down') + '</button>' +
            '<button class="icon-btn sm" type="button" data-ch-child="' + c.id + '" aria-label="新建子章节">' + EE.icon('plus') + '</button>' +
            '<button class="icon-btn sm" type="button" data-ch-rename="' + c.id + '" aria-label="重命名">' + EE.icon('edit') + '</button>' +
            '<button class="icon-btn sm" type="button" data-ch-del="' + c.id + '" aria-label="删除">' + EE.icon('trash') + '</button></div>' : '') + '</div>';
      }).join('') + '</div>'
        : C.empty('还没有章节', '章节用来把大题库分区。题目里出现的章节名也会自动列在这里。', canEdit ? '<button class="btn btn-primary" type="button" id="ch-add2">新建章节</button>' : '')) +
    '</section>' +
    '<section><div class="section-head"><h2 class="section-title">知识点标签</h2>' +
      (canEdit ? '<button class="btn btn-sm" type="button" id="tag-manage">管理标签</button>' : '') + '</div>' +
      '<p class="hint" style="margin-top:10px">标签是横切维度，筛选与学习档案都按它聚合。当前有 ' + untagged + ' 道题没有标签。</p>' +
      '<div class="od-cluster" style="margin-top:12px">' + tagList(b) + '</div>' +
    '</section>' +
  '</div>';
}

function tagCounts(b) {
  var tags = {};
  S.questions.filter(function (x) { return x.bank === b.id; }).forEach(function (x) { x.tags.forEach(function (t) { tags[t] = (tags[t] || 0) + 1; }); });
  return tags;
}
function tagList(b) {
  var tags = tagCounts(b);
  var keys = Object.keys(tags);
  return keys.length ? keys.map(function (t) {
    return '<span class="chip" style="cursor:default">' + EE.esc(t) + '<span class="count">' + tags[t] + '</span></span>';
  }).join('') : '<span class="hint">还没有标签。</span>';
}

/* ------------------------------------------------------------ 成员视图 --- */
function membersView(b) {
  var owner = EE.isOwner(b);
  var me = EE.currentUser();
  var ids = EE.memberIds(b);
  var rows = ids.map(function (mid) {
    var u = S.users.find(function (x) { return x.id === mid; });
    if (!u) return null;
    var role = EE.roleOf(b, mid);
    return { id: u.id, name: u.name, role: role, status: u.status, me: me && u.id === me.id };
  }).filter(Boolean);
  var candidates = S.users.filter(function (u) { return u.status === '正常' && ids.indexOf(u.id) < 0; });
  return '<div class="section" style="margin-top:24px">' +
    '<div class="section-head"><h2 class="section-title">成员 <span class="section-count">' + rows.length + '</span></h2>' +
      '<button class="btn btn-sm" type="button" id="mem-add"' + (owner && candidates.length ? '' : ' disabled aria-disabled="true"') + '>添加成员</button></div>' +
    (owner ? '' : '<p class="hint" style="margin-top:8px">只有所有者可以管理成员与角色；你的个人学习记录只有你自己能看见。</p>') +
    '<div class="list">' + rows.map(function (m) {
      return '<div class="list-row static"><div class="list-main"><span class="list-title">' + EE.esc(m.name) + (m.me ? ' <span class="tag plain">我</span>' : '') + '</span>' +
        '<span class="list-meta">' + roleLabel(m.role) + ' · ' + (m.status === '已禁用' ? '账号已禁用（不可访问）' : '账号正常') + '</span></div>' +
        '<div class="list-side">' +
          (owner && !m.me ? '<select class="select" style="width:auto" data-member-role="' + m.id + '">' +
            [['EDITOR', '编辑者'], ['MEMBER', '只读成员']].map(function (r) { return '<option value="' + r[0] + '"' + (m.role === r[0] ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') +
            '</select><button class="btn btn-sm" type="button" data-remove="' + m.id + '">移除</button>' : '') +
        '</div></div>';
    }).join('') + '</div>' +
    '<div class="notice info" style="margin-top:20px">' + EE.icon('info') + '<div class="notice-body"><span class="notice-title">权限怎么工作</span>' +
      '<span>每个成员的角色独立设置：只读成员可以浏览、练习、导出，并管理自己的错题/薄弱/排除；编辑者还能改题目、章节、标签与导入；所有者另外负责成员、所有权、题库元信息、归档与删除。</span>' +
      '<span>你自己的学习记录只有你自己能看见，所有者也不例外。</span></div></div>' +
  '</div>';
}

function bindMembers(root, b) {
  var add = root.querySelector('#mem-add');
  if (add && !add.disabled) add.onclick = function () {
    var ids = EE.memberIds(b);
    var candidates = S.users.filter(function (u) { return u.status === '正常' && ids.indexOf(u.id) < 0; });
    if (!candidates.length) { EE.toast('实例里没有可添加的账号'); return; }
    EE.openDialog({ title: '添加成员', eyebrow: '从实例账号里选',
      body: '<div class="field"><label class="label" for="mm">账号</label><select class="select" id="mm">' +
        candidates.map(function (u) { return '<option value="' + u.id + '">' + EE.esc(u.name) + '</option>'; }).join('') +
        '</select></div><div class="field"><label class="label" for="mm-role">角色</label><select class="select" id="mm-role"><option value="MEMBER">只读成员</option><option value="EDITOR">编辑者</option></select>' +
        '<span class="hint">只有本实例里状态正常的账号可以被加进来。</span></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="mm-go">添加</button>',
      onMount: function (d) { d.querySelector('#mm-go').onclick = function () {
        var id = d.querySelector('#mm').value, role = d.querySelector('#mm-role').value;
        EE.rolesOf(b)[id] = role; EE.syncShared(b);
        var u = S.users.find(function (x) { return x.id === id; });
        EE.logBank(b, '添加成员', (u ? u.name : id) + ' 加入为' + roleLabel(role));
        EE.closeDialog(); EE.toast('已添加为' + roleLabel(role)); EE.render();
      }; } });
  };
  root.querySelectorAll('[data-member-role]').forEach(function (sel) {
    sel.onchange = function () {
      var id = sel.dataset.memberRole;
      if (id === b.ownerId) { EE.toast('所有者角色需要通过转移所有权变更'); EE.render(); return; }
      EE.rolesOf(b)[id] = sel.value;
      var u = S.users.find(function (x) { return x.id === id; });
      EE.logBank(b, '调整成员角色', (u ? u.name : id) + ' → ' + roleLabel(sel.value));
      EE.toast('已改为' + roleLabel(sel.value)); EE.render();
    };
  });
  root.querySelectorAll('[data-remove]').forEach(function (el) {
    el.onclick = function () {
      var id = el.dataset.remove;
      var u = S.users.find(function (x) { return x.id === id; });
      if (id === b.ownerId) { EE.toast('所有者要先转移所有权，才能被移除'); return; }
      EE.confirmDialog({ title: '移除「' + (u ? u.name : id) + '」？', body: '对方将失去对本题库的访问。他自己的学习记录、笔记与错题都保留。', confirm: '移除', danger: true,
        onConfirm: function () {
          delete EE.rolesOf(b)[id]; EE.syncShared(b);
          EE.logBank(b, '移除成员', u ? u.name : id);
          EE.toast('已移除'); EE.render();
        } });
    };
  });
}

/* ------------------------------------------------------- 导入与导入历史 --- */
function importView(b, tab) {
  var canEdit = EE.canEdit(b);
  if (tab === 'history') {
    var jobs = S.importJobs.filter(function (j) { return j.bank === b.id; });
    return '<div class="section" style="margin-top:24px"><div class="section-head"><h2 class="section-title">导入历史</h2>' +
      (canEdit ? '<button class="btn btn-sm" type="button" id="imp-new">新的导入</button>' : '') + '</div>' +
      (jobs.length ? '<div class="dtable-wrap" style="margin-top:12px"><table class="dtable"><thead><tr><th>来源</th><th>时间</th><th class="num">新增</th><th class="num">覆盖</th><th class="num">跳过</th><th class="num">失败</th><th>状态</th></tr></thead><tbody>' +
        jobs.map(function (j) {
          return '<tr><td>' + EE.esc(j.source) + '</td><td>' + EE.esc(EE.fmtAt(j.at)) + '</td><td class="num">' + j.added + '</td><td class="num">' + (j.overwritten || 0) + '</td><td class="num">' + (j.skipped || 0) + '</td><td class="num">' + j.failed + '</td><td><span class="tag ' + (j.status === '完成' ? 'ok' : j.status.indexOf('取消') >= 0 ? 'warn' : 'plain') + '">' + EE.esc(j.status) + '</span></td></tr>';
        }).join('') + '</tbody></table></div>' : C.empty('还没有导入记录', '每一批导入的预检、写入与取消结果都会留在这里。', '')) + '</div>';
  }
  if (!canEdit) {
    return '<div class="notice info" style="margin-top:24px">' + EE.icon('lock') +
      '<div class="notice-body"><span class="notice-title">你在本库是只读成员</span><span>导入需要编辑权限。可以联系所有者，或自己新建一个题库来导入。</span></div></div>';
  }
  if (importState && importState.bank === b.id) return importReview(b);
  return '<div class="section" style="margin-top:24px"><div class="section-head"><h2 class="section-title">导入题目</h2><span class="section-note">目标题库：' + EE.esc(b.name) + '</span></div>' +
    '<div class="panel-rule" style="margin-top:12px;padding:20px">' +
      '<div class="od-row" style="gap:16px;flex-wrap:wrap">' +
        '<div class="field" style="flex:1;min-width:220px"><label class="label">来源文件</label>' +
          '<button class="btn btn-block" type="button" id="imp-pick" style="justify-content:flex-start">' + EE.icon('import') + '<span id="imp-name">选择 Excel / CSV / PDF 文件</span></button>' +
          '<span class="hint">原型不解析文件内容；下一步用固定示例预检结果演示映射、校对与重复处理。</span></div>' +
        '<div class="field" style="flex:1;min-width:220px"><label class="label" for="imp-mode">默认重复题策略</label>' +
          '<select class="select" id="imp-mode"><option value="skip">跳过重复题</option><option value="overwrite">覆盖为本题库新版本</option><option value="keep">两条都保留（另存为新题）</option></select>' +
          '<span class="hint">每一行还可以单独改策略；执行结果会统计新增、覆盖、跳过、失败。</span></div>' +
      '</div>' +
      '<div style="margin-top:16px" class="od-cluster"><button class="btn btn-primary" type="button" id="imp-go">预检示例数据</button>' +
        '<button class="btn btn-quiet" type="button" id="imp-sample">直接用示例体验</button></div>' +
    '</div>' +
    '<div id="imp-progress"></div>' +
  '</div>';
}

function sampleImportRows(b) {
  var dupStem = '关键路径法是（ ）的工具。';
  return [
    { stem: '挣值分析中，CPI 小于 1 说明（ ）。', type: 'SINGLE', options: ['成本节约', '成本超支', '进度提前', '进度落后'], answer: 'B', chapter: '成本管理', level: '基础', tags: ['挣值', '示例'], action: 'add' },
    { stem: dupStem, type: 'SINGLE', options: ['估算成本', '制定进度计划', '控制质量', '识别风险'], answer: 'B', chapter: '进度管理', level: '基础', tags: ['关键路径'], action: 'skip', duplicateOf: 'q_m2' },
    { stem: '以下属于质量保证活动的是（ ）。', type: 'SINGLE', options: ['检查可交付成果', '审计过程是否被遵循', '记录缺陷', '返工'], answer: 'B', chapter: '质量管理', level: '进阶', tags: ['质量'], action: 'add' },
    { stem: '关于风险应对，下列说法正确的有（ ）。', type: 'MULTI', options: ['规避', '转移', '接受', '忽略'], answer: 'ABC', chapter: '风险管理', level: '进阶', tags: ['风险', '多选'], action: 'add' },
    { stem: '项目章程由发起人批准。', type: 'JUDGE', options: ['正确', '错误'], answer: 'A', chapter: '整合管理', level: '基础', tags: ['章程'], action: 'add' },
    { stem: '配置项变更后，首先应（ ）。', type: 'SINGLE', options: ['通知团队', '评估变更影响', '直接实施', '更新合同'], answer: 'B', chapter: '配置与变更', level: '进阶', tags: ['变更'], action: 'add' },
    { stem: '（缺题干示例）', type: 'SINGLE', options: ['A 项', 'B 项'], answer: 'A', chapter: '未分类', level: '基础', tags: ['待校对'], action: 'add', invalid: '题干为空' },
    { stem: '控制图用于判断（ ）。', type: 'SINGLE', options: ['过程是否稳定', '缺陷分布', '原因主次', '变量相关'], answer: 'A', chapter: '质量管理', level: '基础', tags: ['质量工具'], action: 'add' },
    { stem: 'RACI 中 A 表示最终问责。', type: 'JUDGE', options: ['正确', '错误'], answer: 'A', chapter: '资源管理', level: '基础', tags: ['RACI'], action: 'add' },
    { stem: '范围基准一经确定即不可变更。', type: 'JUDGE', options: ['正确', '错误'], answer: 'B', chapter: '范围管理', level: '基础', tags: ['范围基准', '示例'], action: 'add' }
  ];
}

function startImportDraft(b, file) {
  importState = {
    bank: b.id, file: file || '示例题（内置样例）', mode: 'skip', stage: 'review',
    rows: sampleImportRows(b), jobId: 'j' + Date.now(), started: false, committed: 0,
    result: null, progress: 0
  };
  EE.render();
}

function importReview(b) {
  var st = importState;
  var dups = st.rows.filter(function (r) { return r.duplicateOf; }).length;
  var invalids = st.rows.filter(function (r) { return rowInvalid(r); }).length;
  return '<div class="section" style="margin-top:24px"><div class="section-head"><h2 class="section-title">预检与校对</h2>' +
    '<span class="section-note">' + EE.esc(st.file) + ' · 示例预检，不解析真实文件</span></div>' +
    '<div class="notice info" style="margin-top:12px">' + EE.icon('info') + '<div class="notice-body">' +
      '<span class="notice-title">这是固定示例的预检结果</span><span>原型不读取所选文件。下面 ' + st.rows.length + ' 行用于演示字段映射、逐条校对、重复题处理与分批提交；其中 ' + dups + ' 行与题库已有题重复，' + invalids + ' 行有明显错误。</span></div></div>' +
    '<div class="od-row" style="margin-top:12px;gap:12px;flex-wrap:wrap"><label class="check">默认重复策略 <select class="select" id="imp-default" style="width:auto">' +
      [['skip', '跳过'], ['overwrite', '覆盖为新版本'], ['keep', '保留两条']].map(function (m) { return '<option value="' + m[0] + '"' + (st.mode === m[0] ? ' selected' : '') + '>' + m[1] + '</option>'; }).join('') + '</select></label>' +
      '<span class="hint">逐行策略优先于默认策略。</span><div class="od-spacer"></div>' +
      '<button class="btn" type="button" id="imp-cancel">取消导入</button>' +
      '<button class="btn btn-primary" type="button" id="imp-commit">开始导入 · ' + st.rows.length + ' 行</button></div>' +
    '<div class="list" style="margin-top:12px">' + st.rows.map(function (r, i) {
      var bad = rowInvalid(r);
      return '<div class="list-row static"><span class="mono" style="width:24px;color:var(--ink-3);font-size:var(--fs-xs)">' + (i + 1) + '</span>' +
        '<div class="list-main"><span class="list-title" style="font-weight:400">' + EE.esc(r.stem) + '</span>' +
          '<span class="list-meta">' + C.typeLabel(r.type) + ' · ' + EE.esc(r.chapter) + ' · 答案 ' + EE.esc(r.answer) + (r.duplicateOf ? ' · <span class="tag warn">重复题</span>' : '') + (bad ? ' · <span class="tag bad">' + EE.esc(bad) + '</span>' : '') + '</span></div>' +
        '<div class="list-side"><select class="select" style="width:auto" data-row-act="' + i + '">' +
          [['add', '新增'], ['skip', '跳过'], ['overwrite', '覆盖'], ['keep', '保留两条']].map(function (a) { return '<option value="' + a[0] + '"' + (r.action === a[0] ? ' selected' : '') + '>' + a[1] + '</option>'; }).join('') +
          '</select><button class="btn btn-sm" type="button" data-row-edit="' + i + '">校对</button></div></div>';
    }).join('') + '</div>' +
    '<div id="imp-progress" style="margin-top:16px"></div></div>';
}

function rowInvalid(r) {
  if (!String(r.stem || '').trim() || /缺题干/.test(r.stem)) return '题干为空';
  if ((r.type === 'SINGLE' || r.type === 'MULTI') && (r.options || []).filter(function (o) { return String(o).trim(); }).length < 2) return '有效选项不足';
  if (!String(r.answer == null ? '' : r.answer).trim()) return '答案为空';
  if (r.type === 'JUDGE' && ['A', 'B'].indexOf(String(r.answer)) < 0) return '判断题答案非法';
  if (r.type === 'MULTI') {
    var want = String(r.answer).split('');
    if (want.length < 2) return '多选题答案不足两项';
  }
  return '';
}

function bindImport(root, b) {
  var pick = root.querySelector('#imp-pick');
  if (pick) pick.onclick = function () {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.xlsx,.csv,.pdf,.md,.txt';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var nm = root.querySelector('#imp-name'); if (nm) nm.textContent = f.name;
      pick.dataset.file = f.name;
    };
    inp.click();
  };
  var go = root.querySelector('#imp-go');
  if (go) go.onclick = function () {
    var file = pick ? pick.dataset.file : '';
    if (!file) { EE.toast('先选一个文件，或点「直接用示例体验」'); return; }
    startImportDraft(b, file);
  };
  var sample = root.querySelector('#imp-sample');
  if (sample) sample.onclick = function () { startImportDraft(b, '示例题（内置样例）'); };
  var nw = root.querySelector('#imp-new'); if (nw) nw.onclick = function () { EE.nav('#/banks/' + b.id + '?tab=import'); };

  if (!importState || importState.bank !== b.id) return;
  var st = importState;
  var def = root.querySelector('#imp-default');
  if (def) def.onchange = function () { st.mode = def.value; };
  root.querySelectorAll('[data-row-act]').forEach(function (sel) {
    sel.onchange = function () { st.rows[+sel.dataset.rowAct].action = sel.value; };
  });
  root.querySelectorAll('[data-row-edit]').forEach(function (btn) {
    btn.onclick = function () { editImportRow(st.rows[+btn.dataset.rowEdit], function () { EE.render(); }); };
  });
  var cancel = root.querySelector('#imp-cancel');
  if (cancel) cancel.onclick = function () { importState = null; EE.toast('已取消，未写入任何题目'); EE.render(); };
  var commit = root.querySelector('#imp-commit');
  if (commit) commit.onclick = function () { runImport(b); };
}

function editImportRow(r, after) {
  EE.openDialog({ title: '校对第 ' + (importState.rows.indexOf(r) + 1) + ' 行', wide: true,
    body: '<div class="od-stack" style="--gap:14px">' +
      '<div class="field"><label class="label" for="ir-stem">题干</label><textarea class="textarea" id="ir-stem">' + EE.esc(r.stem) + '</textarea></div>' +
      '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
        '<div class="field"><label class="label" for="ir-type">题型</label><select class="select" id="ir-type">' +
          ['SINGLE', 'MULTI', 'JUDGE', 'FILL', 'ESSAY'].map(function (t) { return '<option value="' + t + '"' + (r.type === t ? ' selected' : '') + '>' + C.typeLabel(t) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label class="label" for="ir-ans">答案</label><input class="input" id="ir-ans" value="' + EE.esc(r.answer == null ? '' : r.answer) + '"></div></div>' +
      '<div class="field"><label class="label" for="ir-opts">选项（每行一个）</label><textarea class="textarea" id="ir-opts">' + EE.esc((r.options || []).join('\n')) + '</textarea></div>' +
      '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
        '<div class="field"><label class="label" for="ir-ch">章节</label><input class="input" id="ir-ch" value="' + EE.esc(r.chapter) + '"></div>' +
        '<div class="field"><label class="label" for="ir-lv">难度</label><select class="select" id="ir-lv">' + ['基础', '进阶', '困难'].map(function (l) { return '<option' + (r.level === l ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="field"><label class="label" for="ir-tags">标签（空格分隔）</label><input class="input" id="ir-tags" value="' + EE.esc((r.tags || []).join(' ')) + '"></div></div>',
    foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="ir-go">保存校对</button>',
    onMount: function (d) { d.querySelector('#ir-go').onclick = function () {
      r.stem = d.querySelector('#ir-stem').value.trim();
      r.type = d.querySelector('#ir-type').value;
      r.answer = d.querySelector('#ir-ans').value.trim();
      r.options = d.querySelector('#ir-opts').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
      r.chapter = d.querySelector('#ir-ch').value.trim() || '未分类';
      r.level = d.querySelector('#ir-lv').value;
      r.tags = d.querySelector('#ir-tags').value.split(/\s+/).filter(Boolean);
      EE.closeDialog(); if (after) after();
    }; } });
}

function runImport(b) {
  var st = importState;
  if (!st) return;
  var progress = document.getElementById('imp-progress');
  var usable = st.rows.filter(function (r) { return !rowInvalid(r) && r.action !== 'skip'; });
  var invalidRows = st.rows.filter(function (r) { return rowInvalid(r); });
  if (!usable.length) { EE.toast('没有可写入的行；先校对错误行或调整策略'); return; }
  st.started = true;
  var batches = [];
  for (var i = 0; i < usable.length; i += 3) batches.push(usable.slice(i, i + 3));
  var bi = 0, added = 0, overwritten = 0, skipped = st.rows.length - usable.length - invalidRows.length, failed = invalidRows.length;
  var cancelled = false;
  function paintProgress() {
    if (!progress) return;
    progress.innerHTML = '<div class="panel-rule" style="padding:16px"><div class="od-row"><span class="list-title">正在写入</span><div class="od-spacer"></div><span class="mono">' + Math.min(bi, batches.length) + ' / ' + batches.length + ' 批</span></div>' +
      '<div class="progress" style="margin-top:10px"><span class="progress-fill" style="width:' + Math.round(bi / Math.max(1, batches.length) * 100) + '%"></span></div>' +
      '<p class="hint" style="margin-top:8px">已提交 ' + (added + overwritten) + ' 题；取消会保留已经写入的批次。</p>' +
      (bi < batches.length ? '<button class="btn btn-sm" style="margin-top:8px" type="button" id="imp-cancel-run">取消后续批次</button>' : '') + '</div>';
    var cr = progress.querySelector('#imp-cancel-run');
    if (cr) cr.onclick = function () { cancelled = true; };
  }
  function runBatch() {
    if (cancelled || bi >= batches.length) { finishRun(); return; }
    batches[bi].forEach(function (r) {
      var res = writeImportRow(b, r, st.mode);
      if (res === 'overwrite') overwritten += 1; else added += 1;
    });
    bi += 1;
    paintProgress();
    setTimeout(runBatch, 450);
  }
  function finishRun() {
    var status = cancelled ? '已取消（保留已提交）' : '完成';
    var job = {
      id: st.jobId, bank: b.id, source: st.file + '（示例预检）', at: EE.isoLocal(Date.now()),
      total: st.rows.length, added: added, overwritten: overwritten, skipped: skipped, failed: failed,
      dup: st.rows.filter(function (r) { return r.duplicateOf; }).length, status: status
    };
    S.importJobs.unshift(job);
    EE.logBank(b, '导入题目', st.file + '：新增 ' + added + '、覆盖 ' + overwritten + '、跳过 ' + skipped + '、失败 ' + failed + '（' + status + '）');
    importState = null;
    EE.render();
    setTimeout(function () {
      var main = document.getElementById('main-content');
      if (!main) return;
      var box = main.querySelector('#imp-progress') || main;
      var notice = document.createElement('div');
      notice.className = 'notice ' + (failed ? 'warn' : 'ok');
      notice.style.marginTop = '16px';
      notice.innerHTML = '<div class="notice-body"><span class="notice-title">' + status + '</span>' +
        '<span>新增 ' + added + ' 题，覆盖 ' + overwritten + ' 题，跳过 ' + skipped + ' 行，失败 ' + failed + ' 行。' +
        (cancelled ? '已提交的批次保留；未开始的批次没有写入。' : '') + '</span>' +
        (failed ? '<span class="hint">失败行可在导入历史中查看原因，回到导入页可重新校对。</span>' : '') +
        '<span class="od-cluster" style="margin-top:6px"><a class="btn btn-sm" href="#/banks/' + b.id + '">看题目列表</a><a class="btn btn-sm" href="#/banks/' + b.id + '?tab=history">看导入历史</a></span></div>';
      box.parentNode.insertBefore(notice, box.nextSibling);
    }, 0);
  }
  paintProgress();
  runBatch();
}

function writeImportRow(b, r, defaultMode) {
  var mode = r.action === 'add' ? (r.duplicateOf ? (defaultMode === 'overwrite' ? 'overwrite' : defaultMode === 'keep' ? 'keep' : 'add') : 'add') : r.action;
  if (r.duplicateOf && (mode === 'skip')) return 'skip';
  if (r.duplicateOf && mode === 'overwrite') {
    var old = EE.q(r.duplicateOf);
    if (old) {
      EE.recordVersion(old);
      old.stem = r.stem; old.type = r.type; old.options = r.options.slice(); old.answer = r.answer;
      old.chapter = r.chapter; old.level = r.level; old.tags = r.tags.slice(); old.version += 1;
      return 'overwrite';
    }
  }
  EE.addQuestion({
    bank: b.id, chapter: r.chapter || '未分类', type: r.type, stem: r.stem,
    options: r.options.slice(), answer: r.answer, explanation: '（示例导入）' + r.stem,
    tags: r.tags.slice(), difficulty: 1, level: r.level, version: 1, archived: false, sample: true
  });
  return 'add';
}

function bindHistory(root, b) {
  var nw = root.querySelector('#imp-new'); if (nw) nw.onclick = function () { EE.nav('#/banks/' + b.id + '?tab=import'); };
}

/* ------------------------------------------------------------ 题库设置 --- */
function settingsView(b) {
  var owner = EE.isOwner(b);
  var logs = EE.bankLogsOf(b);
  return '<div class="section" style="margin-top:24px;max-width:720px">' +
    '<div class="section-head"><h2 class="section-title">题库信息</h2>' +
      '<span class="section-note">' + (owner ? '所有者可编辑' : '仅所有者可修改元信息') + '</span></div>' +
    '<div class="od-stack" style="--gap:20px;margin-top:16px">' +
      '<div class="field"><label class="label" for="bs-name">名称</label><input class="input" id="bs-name" value="' + EE.esc(b.name) + '"' + (owner ? '' : ' disabled') + '></div>' +
      '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
        '<div class="field"><label class="label" for="bs-subject">科目</label><input class="input" id="bs-subject" value="' + EE.esc(b.subject) + '"' + (owner ? '' : ' disabled') + '></div>' +
        '<div class="field"><label class="label" for="bs-cat">分类</label><input class="input" id="bs-cat" value="' + EE.esc(b.category) + '"' + (owner ? '' : ' disabled') + '></div>' +
      '</div>' +
      '<div class="field"><label class="label" for="bs-desc">题库说明</label><textarea class="textarea" id="bs-desc" placeholder="这套题的来源、适用范围或使用说明"' + (owner ? '' : ' disabled') + '>' + EE.esc(b.description || '') + '</textarea></div>' +
      (owner ? '<div class="od-row"><button class="btn btn-primary" type="button" id="bs-save">保存</button><span class="hint">只改元信息，不会生成题目新版本。</span></div>' : '') +
    '</div>' +
    '<div class="section-head" style="margin-top:32px"><h2 class="section-title">危险操作</h2></div>' +
    '<div class="od-stack" style="--gap:12px;margin-top:12px">' +
      '<div class="od-row"><div class="list-main"><span class="list-title">' + (b.archived ? '恢复题库' : '归档题库') + '</span><span class="list-meta">' + (b.archived ? '恢复后重新参与练习与推荐。' : '题目与学习记录保留，不参与练习与推荐。') + '</span></div>' +
        '<button class="btn btn-sm" type="button" id="bs-arch"' + (owner ? '' : ' disabled') + '>' + (b.archived ? '恢复' : '归档') + '</button></div>' +
      (owner ? '<div class="od-row"><div class="list-main"><span class="list-title">转移所有权</span><span class="list-meta">转移后你成为编辑者，对方成为所有者；其他成员角色保持不变。</span></div>' +
        '<button class="btn btn-sm btn-danger" type="button" id="bs-transfer">转移</button></div>' : '') +
      (owner ? '<div class="od-row"><div class="list-main"><span class="list-title">删除题库</span><span class="list-meta">只有空库可以删除（含归档题也必须为空）；共享库与其他入口使用同一规则。</span></div>' +
        '<button class="btn btn-sm btn-danger" type="button" id="bs-delete">删除</button></div>' : '') +
    '</div>' +
    '<div class="section-head" style="margin-top:32px"><h2 class="section-title">管理日志 <span class="section-count">' + logs.length + '</span></h2></div>' +
    (logs.length ? '<div class="list" style="margin-top:8px">' + logs.map(function (l) {
      return '<div class="list-row static"><div class="list-main"><span class="list-title" style="font-weight:400">' + EE.esc(l.action) + '</span>' +
        '<span class="list-meta">' + EE.esc(l.detail) + '</span></div><span class="hint">' + EE.esc(EE.fmtAt(l.at)) + ' · ' + EE.esc(String(l.user).replace(/^accept_/, '')) + '</span></div>';
    }).join('') + '</div>' : '<p class="hint" style="margin-top:8px">本次会话里对题库的真实操作会记录在这里；没有静态假日志。</p>') +
  '</div>';
}

function bindSettings(root, b) {
  var sv = root.querySelector('#bs-save');
  if (sv) sv.onclick = function () {
    if (!EE.isOwner(b)) { EE.toast('只有所有者可以修改题库元信息'); return; }
    var old = b.name;
    b.name = root.querySelector('#bs-name').value.trim() || b.name;
    b.subject = root.querySelector('#bs-subject').value;
    b.category = root.querySelector('#bs-cat').value;
    b.description = root.querySelector('#bs-desc').value;
    EE.logBank(b, '更新题库信息', (old !== b.name ? old + ' → ' + b.name : '名称未变') + '；科目 ' + b.subject);
    EE.toast('已保存'); EE.render();
  };
  var ar = root.querySelector('#bs-arch');
  if (ar) ar.onclick = function () { toggleArchive(b); };
  var tr = root.querySelector('#bs-transfer');
  if (tr) tr.onclick = function () {
    var others = EE.memberIds(b).filter(function (mid) { return mid !== b.ownerId; });
    var normal = others.filter(function (mid) { var u = S.users.find(function (x) { return x.id === mid; }); return u && u.status === '正常'; });
    if (!normal.length) { EE.toast('这个题库还没有其他正常状态成员可以接手'); return; }
    EE.openDialog({ title: '转移所有权', eyebrow: '不可撤销',
      body: '<div class="field"><label class="label" for="nt">新所有者</label><select class="select" id="nt">' +
        normal.map(function (mid) { var u = S.users.find(function (x) { return x.id === mid; }); return '<option value="' + mid + '">' + EE.esc(u.name) + '（' + roleLabel(EE.roleOf(b, mid)) + '）</option>'; }).join('') +
        '</select><span class="hint">你将成为编辑者；其他成员角色不受影响。目标账号必须处于正常状态。</span></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-danger-solid" type="button" id="nt-go">确认转移</button>',
      onMount: function (d) { d.querySelector('#nt-go').onclick = function () {
        var uid = d.querySelector('#nt').value;
        var u = S.users.find(function (x) { return x.id === uid; });
        if (!u || u.status === '已禁用') { EE.toast('目标账号不可用'); return; }
        var oldOwner = b.ownerId;
        b.roles = EE.rolesOf(b);
        b.roles[oldOwner] = 'EDITOR';
        b.roles[uid] = 'OWNER';
        b.ownerId = uid;
        if (oldOwner === S.currentUserId && b.roles[oldOwner] === 'OWNER') b.roles[oldOwner] = 'EDITOR';
        EE.logBank(b, '转移所有权', (S.users.find(function (x) { return x.id === oldOwner; }) || {}).name + ' → ' + u.name);
        EE.closeDialog(); EE.toast('所有权已转移，你现在的角色是编辑者'); EE.render();
      }; } });
  };
  var del = root.querySelector('#bs-delete');
  if (del) del.onclick = function () { deleteBank(b); };
}

/* ---------------------------------------------------------------- 绑定 -- */
function bindGo(root) { root.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { EE.nav(b.dataset.go); }; }); }

function bindQuestions(root, b) {
  var qEl = root.querySelector('#ws-q');
  if (qEl) {
    var t = null;
    qEl.oninput = function () {
      search = qEl.value; pageByBank[b.id] = 1;
      clearTimeout(t);
      t = setTimeout(function () { EE.render(); }, 250);
    };
    qEl.addEventListener('compositionend', function () { search = qEl.value; pageByBank[b.id] = 1; clearTimeout(t); EE.render(); });
  }
  var af = root.querySelector('#ws-filter');
  if (af) af.onclick = function () { openFilter(root, b); };
  var all = root.querySelector('#ws-all');
  if (all) all.onchange = function () {
    var list = filtered(b);
    if (all.checked) list.forEach(function (q) { picked[q.id] = true; });
    else picked = {};
    EE.render();
  };
  root.querySelectorAll('[data-pick]').forEach(function (c) { c.onchange = function () { picked[c.dataset.pick] = c.checked; EE.render(); }; });
  var un = root.querySelector('#ws-unpick'); if (un) un.onclick = function () { picked = {}; EE.render(); };
  var cl = root.querySelector('#ws-clear'); if (cl) cl.onclick = function () { filters = { type: '', level: '', chapter: '', archived: false, tag: '' }; search = ''; picked = {}; EE.render(); };
  root.querySelectorAll('[data-page]').forEach(function (pg) { pg.onclick = function () { pageByBank[b.id] = +pg.dataset.page; EE.render(); }; });
  root.querySelectorAll('[data-open-q]').forEach(function (el) { el.onclick = function (e) { if (e.target.closest('button,input,label')) return; EE.nav('#/banks/' + b.id + '/q/' + el.dataset.openQ); }; });
  root.querySelectorAll('[data-edit]').forEach(function (el) {
    el.onclick = function () {
      var q = EE.q(el.dataset.edit);
      if (!q) return;
      if (q.archived) { EE.toast('归档题目需要先恢复再编辑'); return; }
      if (EE.openQuestionEditorFor) EE.openQuestionEditorFor(b, q, function () { EE.render(); });
      else EE.nav('#/banks/' + b.id + '/q/' + q.id + '?edit=1');
    };
  });
  root.querySelectorAll('[data-row-menu]').forEach(function (el) {
    el.onclick = function () {
      var q = EE.q(el.dataset.rowMenu);
      var items = [
        { label: '打开题目', icon: 'external', onClick: function () { EE.nav('#/banks/' + b.id + '/q/' + q.id); } },
        { label: '版本历史', icon: 'history', onClick: function () { C.openVersions(b, q, function () { EE.render(); }); } },
        { label: S.state[q.id].excluded ? '恢复练习' : '不再练习此题', icon: 'flag', onClick: function () { EE.setExcluded(q.id, !S.state[q.id].excluded); EE.toast(S.state[q.id].excluded ? '已排除' : '已恢复'); EE.render(); } }
      ];
      if (EE.canEdit(b)) {
        items.splice(1, 0, { label: '编辑题目', icon: 'edit', onClick: function () {
          if (q.archived) { EE.toast('归档题目需要先恢复再编辑'); return; }
          if (EE.openQuestionEditorFor) EE.openQuestionEditorFor(b, q, function () { EE.render(); });
        } });
        items.push({ label: q.archived ? '取消归档' : '归档此题', icon: 'archive', onClick: function () { q.archived = !q.archived; EE.toast(q.archived ? '已归档' : '已恢复'); EE.render(); } });
      }
      EE.openMenu(el, items);
    };
  });
  root.querySelectorAll('[data-bulk]').forEach(function (el) {
    el.onclick = function () {
      var visible = filtered(b).map(function (q) { return q.id; });
      var ids = Object.keys(picked).filter(function (k) { return picked[k] && visible.indexOf(k) >= 0; });
      bulk(b, el.dataset.bulk, ids);
    };
  });
  var nw = root.querySelector('#ws-new');
  if (nw && !nw.disabled) nw.onclick = function () {
    if (EE.openQuestionEditor) EE.openQuestionEditor(b, function () { EE.render(); });
  };
  var im = root.querySelector('#ws-import'); if (im && !im.disabled) im.onclick = function () { EE.nav('#/banks/' + b.id + '?tab=import'); };
}

function openFilter(root, b) {
  var chapters = {};
  var tagCount = {};
  S.questions.filter(function (q) { return q.bank === b.id; }).forEach(function (q) {
    chapters[q.chapter] = (chapters[q.chapter] || 0) + 1;
    q.tags.forEach(function (t) { tagCount[t] = (tagCount[t] || 0) + 1; });
  });
  var draft = { type: filters.type, level: filters.level, chapter: filters.chapter, archived: filters.archived, tag: filters.tag };
  EE.openDrawer({
    title: '筛选题目',
    body: '<div class="od-stack" style="--gap:20px">' +
      '<div class="field"><span class="label">题型</span><div class="od-cluster">' +
        [{ v: '', t: '全部' }].concat(['SINGLE', 'MULTI', 'JUDGE', 'FILL', 'ESSAY'].map(function (t) { return { v: t, t: C.typeLabel(t) }; })).map(function (o) {
          return '<button class="chip' + (draft.type === o.v ? ' is-on' : '') + '" type="button" data-f="type" data-v="' + o.v + '">' + o.t + '</button>';
        }).join('') + '</div></div>' +
      '<div class="field"><span class="label">难度</span><div class="od-cluster">' +
        [{ v: '', t: '全部' }, { v: '基础', t: '基础' }, { v: '进阶', t: '进阶' }, { v: '困难', t: '困难' }].map(function (o) {
          return '<button class="chip' + (draft.level === o.v ? ' is-on' : '') + '" type="button" data-f="level" data-v="' + o.v + '">' + o.t + '</button>';
        }).join('') + '</div></div>' +
      '<div class="field"><label class="label" for="fl-ch">章节（含子章节）</label><select class="select" id="fl-ch"><option value="">全部章节</option>' +
        Object.keys(chapters).map(function (c) { return '<option value="' + EE.esc(c) + '"' + (draft.chapter === c ? ' selected' : '') + '>' + EE.esc(c) + '（' + chapters[c] + '）</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label class="label" for="fl-tag">标签</label><select class="select" id="fl-tag"><option value="">全部标签</option>' +
        Object.keys(tagCount).map(function (t) { return '<option value="' + EE.esc(t) + '"' + (draft.tag === t ? ' selected' : '') + '>#' + EE.esc(t) + '（' + tagCount[t] + '）</option>'; }).join('') + '</select></div>' +
      '<label class="check"><input type="checkbox" id="fl-arch"' + (draft.archived ? ' checked' : '') + '> 包含已归档题目</label>' +
    '</div>',
    foot: '<button class="btn" type="button" id="fl-clear">清空</button><div class="od-spacer"></div><button class="btn btn-primary" type="button" id="fl-ok">应用</button>',
    onMount: function (dr) {
      dr.querySelectorAll('[data-f]').forEach(function (c) {
        c.onclick = function () {
          draft[c.dataset.f] = c.dataset.v;
          dr.querySelectorAll('[data-f="' + c.dataset.f + '"]').forEach(function (x) { x.classList.remove('is-on'); });
          c.classList.add('is-on');
        };
      });
      dr.querySelector('#fl-clear').onclick = function () { filters = { type: '', level: '', chapter: '', archived: false, tag: '' }; picked = {}; EE.closeDrawer(true); EE.render(); };
      dr.querySelector('#fl-ok').onclick = function () {
        draft.chapter = dr.querySelector('#fl-ch').value;
        draft.tag = dr.querySelector('#fl-tag').value;
        draft.archived = dr.querySelector('#fl-arch').checked;
        filters = draft; pageByBank[b.id] = 1;
        EE.closeDrawer(true); EE.render();
      };
    }
  });
}

function bulk(b, kind, ids) {
  if (!ids.length) return;
  var personal = kind === 'exclude' || kind === 'include' || kind === 'export';
  if (!personal && !EE.canEdit(b)) { EE.toast('你在本库是只读成员，不能批量修改共享内容'); return; }
  if (kind === 'archive' || kind === 'restore') {
    var want = kind === 'archive';
    var will = ids.filter(function (id) { return !!EE.q(id).archived !== want; }).length;
    if (!will) { EE.toast('所选题都已处于目标状态'); return; }
    ids.forEach(function (id) { EE.q(id).archived = want; });
    EE.logBank(b, want ? '批量归档题目' : '批量恢复题目', '共 ' + will + ' 题');
    EE.toast('成功' + (want ? '归档 ' : '恢复 ') + will + ' 题 · 无须变更 ' + (ids.length - will));
    picked = {}; EE.render(); return;
  }
  if (kind === 'exclude' || kind === 'include') {
    var wantEx = kind === 'exclude';
    ids.forEach(function (id) { EE.setExcluded(id, wantEx); });
    EE.toast('已把 ' + ids.length + ' 道题' + (wantEx ? '移出练习，可在「复习 · 已排除」恢复' : '恢复练习'));
    picked = {}; EE.render(); return;
  }
  if (kind === 'export') {
    C.openExportPanel({ banks: [b.id], qids: ids });
    return;
  }
  if (kind === 'chapter') {
    var chs = EE.chapterRows(b);
    EE.openDialog({ title: '把 ' + ids.length + ' 道题改到章节', body: '<div class="field"><label class="label" for="bc">章节</label><select class="select" id="bc">' +
      chs.map(function (c) { return '<option value="' + EE.esc(c.name) + '">' + EE.esc(c.name) + '</option>'; }).join('') +
      '<option value="__none">未分类</option><option value="__new">新建章节…</option></select></div><div class="field" id="bc-new" hidden><label class="label" for="bc-new-name">新章节名</label><input class="input" id="bc-new-name"></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="bc-go">应用</button>',
      onMount: function (d) {
        d.querySelector('#bc').onchange = function () { d.querySelector('#bc-new').hidden = this.value !== '__new'; };
        d.querySelector('#bc-go').onclick = function () {
          var v = d.querySelector('#bc').value;
          if (v === '__none') v = '未分类';
          if (v === '__new') v = d.querySelector('#bc-new-name').value.trim();
          if (!v) { EE.toast('写一个章节名'); return; }
          ids.forEach(function (id) { EE.q(id).chapter = v; });
          if (v !== '未分类' && !S.chapters.some(function (c) { return c.bank === b.id && c.name === v; })) S.chapters.push({ id: 'ch' + Date.now(), bank: b.id, name: v, parentId: null, order: S.chapters.filter(function (c) { return c.bank === b.id; }).length });
          EE.logBank(b, '批量改章节', '共 ' + ids.length + ' 题 → ' + v);
          EE.closeDialog(); EE.toast('已更新 ' + ids.length + ' 道题的章节'); picked = {}; EE.render();
        };
      } });
    return;
  }
  if (kind === 'tag-add' || kind === 'tag-remove') {
    EE.openDialog({ title: (kind === 'tag-add' ? '给 ' : '从 ') + ids.length + ' 道题' + (kind === 'tag-add' ? '加标签' : '移除标签'), body: '<div class="field"><label class="label" for="bt">标签</label><input class="input" id="bt" placeholder="例如 高频"></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="bt-go">应用</button>',
      onMount: function (d) { d.querySelector('#bt-go').onclick = function () {
        var v = d.querySelector('#bt').value.trim(); if (!v) return;
        ids.forEach(function (id) {
          var q = EE.q(id), i = q.tags.indexOf(v);
          if (kind === 'tag-add') { if (i < 0) q.tags.push(v); }
          else if (i >= 0) q.tags.splice(i, 1);
        });
        EE.logBank(b, kind === 'tag-add' ? '批量加标签' : '批量移除标签', v + ' · ' + ids.length + ' 题');
        EE.closeDialog(); EE.toast('已处理 ' + ids.length + ' 道题的标签「' + v + '」'); picked = {}; EE.render();
      }; } });
    return;
  }
  if (kind === 'move' || kind === 'copy') {
    var targets = S.banks.filter(function (x) { return x.id !== b.id && !x.archived && EE.canEdit(x); });
    if (!targets.length) { EE.toast('没有你有编辑权限的其他题库'); return; }
    EE.openDialog({ title: (kind === 'move' ? '移动' : '复制') + ' ' + ids.length + ' 道题', eyebrow: '目标必须可编辑',
      body: '<div class="field"><label class="label" for="mv-t">目标题库</label><select class="select" id="mv-t">' +
        targets.map(function (x) { return '<option value="' + x.id + '">' + EE.esc(x.name) + '</option>'; }).join('') + '</select>' +
        '<span class="hint">' + (kind === 'move' ? '移动保留题目身份、版本与个人学习记录的关系。' : '复制会产生新题身份，不合并个人历史。') + '</span></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="mv-go">' + (kind === 'move' ? '移动' : '复制') + '</button>',
      onMount: function (d) { d.querySelector('#mv-go').onclick = function () {
        var tid = d.querySelector('#mv-t').value, tb = EE.bank(tid);
        if (!tb || !EE.canEdit(tb)) { EE.toast('目标题库不可编辑'); return; }
        ids.forEach(function (id) {
          var q = EE.q(id);
          if (kind === 'move') { q.bank = tid; }
          else {
            var nq = JSON.parse(JSON.stringify(q));
            nq.id = 'q' + Date.now() + '_' + Math.floor(Math.random() * 1000);
            nq.bank = tid; nq.version = 1; nq.order = S.questions.length;
            EE.addQuestion(nq);
          }
        });
        EE.logBank(b, kind === 'move' ? '批量移动题目' : '批量复制题目', ids.length + ' 题 → ' + tb.name);
        if (kind === 'move') EE.logBank(tb, '接收移动题目', ids.length + ' 题来自 ' + b.name);
        EE.closeDialog(); EE.toast('已' + (kind === 'move' ? '移动 ' : '复制 ') + ids.length + ' 题到「' + tb.name + '」'); picked = {}; EE.render();
      }; } });
  }
}

/* ------------------------------------------------------------ 结构绑定 --- */
function bindStructure(root, b) {
  var canEdit = EE.canEdit(b);
  if (!canEdit) return;
  function addChapter(parentId) {
    var parents = EE.chapterRows(b).filter(function (c) { return !c.implicit; });
    EE.openDialog({ title: '新建章节', body: '<div class="field"><label class="label" for="nch">章节名</label><input class="input" id="nch"><span class="hint">同一题库里不允许重名。</span></div>' +
      '<div class="field"><label class="label" for="nch-p">上级章节</label><select class="select" id="nch-p"><option value="">无（顶级）</option>' +
        parents.map(function (c) { return '<option value="' + c.id + '"' + (parentId === c.id ? ' selected' : '') + '>' + EE.esc(c.name) + '</option>'; }).join('') + '</select></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="nch-go">创建</button>',
      onMount: function (d) { d.querySelector('#nch-go').onclick = function () {
        var v = d.querySelector('#nch').value.trim(); if (!v) return;
        if (S.chapters.some(function (c) { return c.bank === b.id && c.name === v; })) { EE.toast('这个章节已经存在'); return; }
        var pid = d.querySelector('#nch-p').value || null;
        S.chapters.push({ id: 'ch' + Date.now(), bank: b.id, name: v, parentId: pid, order: S.chapters.filter(function (c) { return c.bank === b.id; }).length });
        EE.logBank(b, '新建章节', v);
        EE.closeDialog(); EE.toast('已创建章节'); EE.render();
      }; } });
  }
  ['ch-add', 'ch-add2'].forEach(function (id) { var x = root.querySelector('#' + id); if (x) x.onclick = function () { addChapter(null); }; });
  root.querySelectorAll('[data-ch-child]').forEach(function (el) { el.onclick = function () { addChapter(el.dataset.chChild); }; });
  root.querySelectorAll('[data-ch-adopt]').forEach(function (el) { el.onclick = function () {
    var name = el.dataset.chAdopt;
    if (S.chapters.some(function (c) { return c.bank === b.id && c.name === name; })) return;
    S.chapters.push({ id: 'ch' + Date.now(), bank: b.id, name: name, parentId: null, order: S.chapters.filter(function (c) { return c.bank === b.id; }).length });
    EE.logBank(b, '收编隐式章节', name);
    EE.toast('已转为可管理章节'); EE.render();
  }; });
  root.querySelectorAll('[data-ch-rename]').forEach(function (el) { el.onclick = function () {
    var c = S.chapters.find(function (x) { return x.id === el.dataset.chRename; });
    EE.openDialog({ title: '重命名章节', body: '<div class="field"><label class="label" for="rc">名称</label><input class="input" id="rc" value="' + EE.esc(c.name) + '"></div><span class="hint">重命名会同步更新题目、筛选项与所有考试方案里的章节引用。</span>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="rc-go">保存</button>',
      onMount: function (d) { d.querySelector('#rc-go').onclick = function () {
        var v = d.querySelector('#rc').value.trim(); if (!v) return;
        if (S.chapters.some(function (x) { return x.bank === b.id && x.id !== c.id && x.name === v; })) { EE.toast('同题库里已有同名章节'); return; }
        var old = c.name;
        S.questions.forEach(function (q) { if (q.bank === b.id && q.chapter === old) q.chapter = v; });
        S.chapters.forEach(function (x) { if (x.bank === b.id && x.name === old) x.name = v; });
        Object.keys(S.accounts).forEach(function (uid) {
          var acc = S.accounts[uid];
          (acc.examProfiles || []).forEach(function (p) {
            (p.segments || []).forEach(function (sg) { if (sg.chapter === old) sg.chapter = v; });
          });
        });
        if (filters.chapter === old) filters.chapter = v;
        EE.logBank(b, '重命名章节', old + ' → ' + v);
        EE.closeDialog(); EE.toast('已重命名并同步引用'); EE.render();
      }; } });
  }; });
  root.querySelectorAll('[data-ch-del]').forEach(function (el) { el.onclick = function () { deleteChapter(b, el.dataset.chDel); }; });
  root.querySelectorAll('[data-ch-up]').forEach(function (el) { el.onclick = function () { moveCh(b, el.dataset.chUp, -1); }; });
  root.querySelectorAll('[data-ch-down]').forEach(function (el) { el.onclick = function () { moveCh(b, el.dataset.chDown, 1); }; });
  var tm = root.querySelector('#tag-manage'); if (tm) tm.onclick = function () { manageTags(b); };
}

function deleteChapter(b, id) {
  var c = S.chapters.find(function (x) { return x.id === id; });
  if (!c) return;
  var qs = S.questions.filter(function (q) { return q.bank === b.id && q.chapter === c.name; });
  var children = S.chapters.filter(function (x) { return x.bank === b.id && x.parentId === id; });
  if (!qs.length && !children.length) {
    EE.confirmDialog({ title: '删除章节「' + c.name + '」？', body: '这是空章节，删除不会影响题目。', confirm: '删除', danger: true,
      onConfirm: function () { S.chapters = S.chapters.filter(function (x) { return x.id !== id; }); EE.logBank(b, '删除章节', c.name); EE.toast('已删除'); EE.render(); } });
    return;
  }
  var targets = EE.chapterRows(b).filter(function (x) { return !x.implicit && x.id !== id && x.name !== c.name; });
  EE.openDialog({ title: '章节「' + c.name + '」里还有内容', wide: true,
    body: '<p style="margin:0 0 12px;font-size:var(--fs-sm);color:var(--ink-2);line-height:1.7">这个章节有 ' + qs.length + ' 道题、' + children.length + ' 个子章节。删除前请选择题目去向；子章节会自动上移到「' + c.name + '」原来的上级。</p>' +
      '<div class="field"><label class="label" for="dc-target">题目移到</label><select class="select" id="dc-target"><option value="未分类">未分类</option>' +
        targets.map(function (t) { return '<option value="' + EE.esc(t.name) + '">' + EE.esc(t.name) + '</option>'; }).join('') + '</select></div>',
    foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-danger-solid" type="button" id="dc-go">移动并删除章节</button>',
    onMount: function (d) { d.querySelector('#dc-go').onclick = function () {
      var to = d.querySelector('#dc-target').value;
      qs.forEach(function (q) { q.chapter = to; });
      children.forEach(function (ch) { ch.parentId = c.parentId || null; });
      S.chapters = S.chapters.filter(function (x) { return x.id !== id; });
      EE.logBank(b, '删除章节', c.name + ' · ' + qs.length + ' 题移到 ' + to + '，' + children.length + ' 个子章节上移');
      EE.closeDialog(); EE.toast('已移动 ' + qs.length + ' 题并删除章节'); EE.render();
    }; } });
}

function moveCh(b, id, dir) {
  var c = S.chapters.find(function (x) { return x.id === id; });
  if (!c) return;
  var siblings = S.chapters.filter(function (x) { return x.bank === b.id && (x.parentId || null) === (c.parentId || null); })
    .sort(function (a, b2) { return (a.order || 0) - (b2.order || 0); });
  var i = siblings.indexOf(c), j = i + dir;
  if (j < 0 || j >= siblings.length) return;
  var other = siblings[j];
  var t = c.order; c.order = other.order; other.order = t;
  EE.render();
}

function manageTags(b) {
  var tags = tagCounts(b);
  EE.openDialog({ title: '管理标签', eyebrow: '仅影响本题库',
    body: '<p class="hint" style="margin:0 0 12px">重命名会把所有用到该标签的题一起更新；合并把两个标签合到一处；删除会从本题库所有题目上移除这个标签。</p>' +
      '<div class="od-stack" style="--gap:12px">' +
      '<div class="field"><label class="label" for="tg-from">原标签</label><select class="select" id="tg-from">' + Object.keys(tags).map(function (t) { return '<option value="' + EE.esc(t) + '">' + EE.esc(t) + '（' + tags[t] + '）</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label class="label" for="tg-to">改为 / 合并到</label><input class="input" id="tg-to" placeholder="例如 重点"></div></div>',
    foot: '<button class="btn" type="button" data-close>取消</button>' +
      '<button class="btn btn-danger" type="button" id="tg-del">删除标签</button>' +
      '<button class="btn btn-primary" type="button" id="tg-go">重命名 / 合并</button>',
    onMount: function (d) {
      d.querySelector('#tg-go').onclick = function () {
        var from = d.querySelector('#tg-from').value, to = d.querySelector('#tg-to').value.trim();
        if (!from || !to) { EE.toast('选择原标签并写一个新名称'); return; }
        var n = 0;
        S.questions.forEach(function (q) {
          if (q.bank !== b.id) return;
          var i = q.tags.indexOf(from);
          if (i >= 0) { q.tags.splice(i, 1); if (q.tags.indexOf(to) < 0) q.tags.push(to); n += 1; }
        });
        if (filters.tag === from) filters.tag = to;
        EE.logBank(b, '重命名/合并标签', from + ' → ' + to + ' · ' + n + ' 题');
        EE.closeDialog(); EE.toast('已处理 ' + n + ' 道题'); EE.render();
      };
      d.querySelector('#tg-del').onclick = function () {
        var from = d.querySelector('#tg-from').value;
        if (!from) return;
        var n = 0;
        S.questions.forEach(function (q) {
          if (q.bank !== b.id) return;
          var i = q.tags.indexOf(from);
          if (i >= 0) { q.tags.splice(i, 1); n += 1; }
        });
        if (filters.tag === from) filters.tag = '';
        EE.logBank(b, '删除标签', from + ' · ' + n + ' 题');
        EE.closeDialog(); EE.toast('已从 ' + n + ' 道题移除标签'); EE.render();
      };
    } });
}
})(window);
