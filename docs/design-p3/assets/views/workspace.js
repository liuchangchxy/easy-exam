/* 题库工作区：以「题目」为主视图；其余能力保留为一条轻量二级导航，筛选收进一个按钮。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

var filters = { type: '', level: '', chapter: '', archived: false, tag: '' };
var search = '';
var picked = {};

var SUBS = [
  { key: 'questions', label: '题目' },
  { key: 'structure', label: '结构' },
  { key: 'members', label: '成员' },
  { key: 'import', label: '导入' },
  { key: 'history', label: '导入历史' },
  { key: 'settings', label: '设置' }
];

V.workspace = {
  render: function (ctx) {
    var id = ctx.segs[1];
    var b = EE.bank(id);
    if (!b) {
      return '<div class="empty">' + EE.icon('alert-triangle') + '<h3 class="empty-title">这个题库不存在</h3>' +
        '<p class="empty-desc">可能已被删除，或链接已经过期。你在其中的学习记录仍保留在个人统计里。</p>' +
        '<div class="empty-actions"><button class="btn btn-primary" type="button" data-go="#/banks">回到题库列表</button></div></div>';
    }
    if (b.archived) {
      return '<div class="notice warn" style="margin-bottom:16px">' + EE.icon('archive') +
        '<div class="notice-body"><span class="notice-title">这个题库已归档</span><span>归档不参与练习与推荐，题目与学习记录都保留。</span>' +
        '<button class="btn btn-sm" type="button" style="align-self:flex-start;margin-top:6px" id="ws-restore">恢复题库</button></div></div>' +
        pageHead(b) + subNav(ctx, b) + questionsView(b);
    }
    return pageHead(b) + subNav(ctx, b) + content(ctx, b);
  },
  mount: function (root, ctx) {
    var id = ctx.segs[1], b = EE.bank(id);
    if (!b) { bindGo(root); return; }
    var re = root.querySelector('#ws-restore'); if (re) re.onclick = function () { b.archived = false; EE.toast('已恢复'); EE.render(); };
    root.querySelectorAll('[data-sub]').forEach(function (a) {
      a.onclick = function () {
        var sub = a.dataset.sub;
        EE.nav('#/banks/' + id + (sub === 'questions' ? '' : '?tab=' + sub));
      };
    });
    bindGo(root);
    var tab = ctx.query.tab || 'questions';
    if (b.archived) tab = 'questions';
    if (tab === 'questions') bindQuestions(root, b);
    else if (tab === 'structure') bindStructure(root, b);
    else if (tab === 'members') bindMembers(root, b);
    else if (tab === 'import') bindImport(root, b);
    else if (tab === 'history') bindHistory(root, b);
    else if (tab === 'settings') bindSettings(root, b);
    root.querySelectorAll('[data-start-bank]').forEach(function (btn) { btn.onclick = function () { C.openStartPanel(b.id); }; });
    root.querySelectorAll('[data-open-q]').forEach(function (btn) { btn.onclick = function () { EE.nav('#/banks/' + b.id + '/q/' + btn.dataset.openQ); }; });
  }
};

function pageHead(b) {
  var c = EE.bankCounts(b);
  return '<header class="page-head"><div>' +
    '<p class="page-eyebrow">题库工作区</p>' +
    '<h1 class="page-title">' + EE.esc(b.name) + '</h1>' +
    '<p class="page-sub">共 ' + c.count + ' 题 · 我可练 ' + c.mine + ' 题 · 学过 ' + c.learned + ' 题' + (b.shared ? ' · 共享题库（' + (b.role === 'MEMBER' ? '只读' : '可编辑') + '）' : '') + '</p></div>' +
    '<div class="page-actions">' +
      '<button class="btn btn-primary btn-hero" type="button" data-start-bank="' + b.id + '">开始练习</button>' +
      '<button class="icon-btn" type="button" id="ws-more" aria-label="题库管理">' + EE.icon('more') + '</button>' +
    '</div></header>';
}

function subNav(ctx, b) {
  var tab = ctx.query.tab || 'questions';
  return '<nav class="od-row" style="gap:20px;border-bottom:1px solid var(--line);padding-bottom:10px;overflow-x:auto" aria-label="题库分区">' +
    SUBS.map(function (s) {
      var on = s.key === tab;
      return '<button class="link-btn" style="text-decoration:none;' + (on ? 'color:var(--ink);font-weight:500;border-bottom:2px solid var(--brand);padding-bottom:10px;margin-bottom:-10px' : 'color:var(--ink-3)') + '" type="button" data-sub="' + s.key + '">' + s.label + '</button>';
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
  return S.questions.filter(function (q) {
    if (q.bank !== b.id) return false;
    if (!filters.archived && q.archived) return false;
    if (search && q.stem.toLowerCase().indexOf(search.toLowerCase()) < 0) return false;
    if (filters.type && q.type !== filters.type) return false;
    if (filters.level && q.level !== filters.level) return false;
    if (filters.chapter && q.chapter !== filters.chapter) return false;
    return true;
  });
}
function activeFilterCount() {
  var n = 0;
  if (filters.type) n++; if (filters.level) n++; if (filters.chapter) n++; if (filters.archived) n++;
  return n;
}

function questionsView(b) {
  var list = filtered(b);
  var af = activeFilterCount();
  var pickedIds = Object.keys(picked).filter(function (k) { return picked[k] && list.some(function (q) { return q.id === k; }); });
  var readOnly = b.role === 'MEMBER';
  return '<div class="od-row" style="margin-top:16px;gap:10px;flex-wrap:wrap">' +
    '<div class="search-box" style="flex:1;min-width:220px">' + EE.icon('search') +
      '<input class="input" id="ws-q" placeholder="搜索题干、题号或标签" value="' + EE.esc(search) + '"></div>' +
    '<button class="btn" type="button" id="ws-filter">' + EE.icon('filter') + '筛选' + (af ? ' <span class="tag brand">' + af + '</span>' : '') + '</button>' +
    '<button class="btn" type="button" id="ws-new"' + (readOnly ? ' disabled aria-disabled="true" title="你在本库是成员，可以浏览与练习，不能编辑题目"' : '') + '>' + EE.icon('plus') + '新建题目</button>' +
    '<button class="btn" type="button" id="ws-import"' + (readOnly ? ' disabled aria-disabled="true"' : '') + '>' + EE.icon('import') + '导入</button>' +
  '</div>' +
  (readOnly ? '<p class="hint" style="margin-top:8px">你在本库是成员，可以浏览与练习，不能编辑题目或导入。</p>' : '') +
  '<div class="od-row" style="margin-top:12px"><span class="hint">' + list.length + ' 题' + (af ? '（已筛选）' : '') + '</span><div class="od-spacer"></div>' +
    '<label class="check"><input type="checkbox" id="ws-all"' + (pickedIds.length === list.length && list.length ? ' checked' : '') + '> 全选当前结果</label></div>' +
  (list.length ? '<div class="list" style="margin-top:4px">' + list.map(function (q) {
    var s = S.state[q.id];
    return '<div class="list-row static">' +
      '<label class="check" style="flex:none"><input type="checkbox" data-pick="' + q.id + '"' + (picked[q.id] ? ' checked' : '') + '><span class="vh">选择</span></label>' +
      '<div class="list-main" style="cursor:pointer" data-open-q="' + q.id + '">' +
        '<span class="list-title" style="font-weight:400;line-height:1.5">' + EE.esc(q.stem) + '</span>' +
        '<span class="list-meta">' + C.typeLabel(q.type) + ' · ' + EE.esc(q.chapter) + ' · ' + EE.esc(q.level) + ' · ' + q.tags.map(function (t) { return '#' + t; }).join(' ') + C.stateTags(q) + '</span>' +
      '</div>' +
      '<div class="list-side">' +
        (readOnly ? '' : '<button class="btn btn-sm" type="button" data-edit="' + q.id + '">编辑</button>') +
        '<button class="icon-btn sm" type="button" data-row-menu="' + q.id + '" aria-label="更多">' + EE.icon('more') + '</button>' +
      '</div>' +
    '</div>';
  }).join('') + '</div>'
    : C.empty('没有符合条件的题', '清空筛选，或换一个关键词。', '<button class="btn" type="button" id="ws-clear">清空筛选</button>')) +
  (pickedIds.length ? '<div class="bulkbar"><span>已选 ' + pickedIds.length + ' 题</span><div class="od-spacer"></div>' +
    '<button class="btn btn-sm" type="button" data-bulk="chapter">改章节</button>' +
    '<button class="btn btn-sm" type="button" data-bulk="tag">加标签</button>' +
    '<button class="btn btn-sm" type="button" data-bulk="archive">归档</button>' +
    '<button class="btn btn-sm" type="button" data-bulk="exclude">不再练习</button>' +
    '<button class="btn btn-sm" type="button" id="ws-unpick">取消</button></div>' : '');
}

function structureView(b) {
  var chs = S.chapters.filter(function (c) { return c.bank === b.id; });
  var untagged = S.questions.filter(function (q) { return q.bank === b.id && !q.tags.length; }).length;
  return '<div class="od-grid" style="--od-cols:2;--od-gap:32px;margin-top:24px">' +
    '<section><div class="section-head"><h2 class="section-title">章节 <span class="section-count">' + chs.length + '</span></h2>' +
      '<button class="btn btn-sm" type="button" id="ch-add">新建章节</button></div>' +
      (chs.length ? '<div class="list">' + chs.map(function (c, i) {
        return '<div class="list-row static"><span class="mono" style="width:20px;color:var(--ink-3);font-size:var(--fs-xs)">' + (i + 1) + '</span>' +
          '<div class="list-main"><span class="list-title">' + EE.esc(c.name) + '</span><span class="list-meta">' + c.count + ' 题</span></div>' +
          '<div class="list-side"><button class="icon-btn sm" type="button" data-ch-up="' + c.id + '" aria-label="上移">' + EE.icon('chevron-up') + '</button>' +
          '<button class="icon-btn sm" type="button" data-ch-down="' + c.id + '" aria-label="下移">' + EE.icon('chevron-down') + '</button>' +
          '<button class="icon-btn sm" type="button" data-ch-rename="' + c.id + '" aria-label="重命名">' + EE.icon('edit') + '</button></div></div>';
      }).join('') + '</div>'
        : C.empty('还没有章节', '章节用来把大题库分区，导入时可以按章节归档。', '<button class="btn btn-primary" type="button" id="ch-add2">新建章节</button>')) +
    '</section>' +
    '<section><div class="section-head"><h2 class="section-title">知识点标签</h2>' +
      '<button class="btn btn-sm" type="button" id="tag-manage">管理标签</button></div>' +
      '<p class="hint" style="margin-top:10px">标签是可多选的横切维度，筛选与学习档案都按它聚合。当前有 ' + untagged + ' 道题没有标签。</p>' +
      '<div class="od-cluster" style="margin-top:12px">' + tagList(b) + '</div>' +
    '</section>' +
  '</div>';
}

function tagList(b) {
  var tags = {};
  S.questions.filter(function (q) { return q.bank === b.id; }).forEach(function (q) { q.tags.forEach(function (t) { tags[t] = (tags[t] || 0) + 1; }); });
  var keys = Object.keys(tags);
  return keys.length ? keys.map(function (t) {
    return '<span class="chip" style="cursor:default">' + EE.esc(t) + '<span class="count">' + tags[t] + '</span></span>';
  }).join('') : '<span class="hint">还没有标签。</span>';
}

function membersView(b) {
  var isOwner = b.role === 'OWNER';
  /* 成员表来自同一个实例账号列表，不再另造一份假名单 */
  var rows = (b.members || defaultMembers(b)).map(function (mid) {
    var u = S.users.find(function (x) { return x.id === mid; });
    return u ? { id: u.id, name: u.name, role: u.id === (b.ownerId || 'u1') ? '所有者' : '成员', status: u.status, me: mid === (b.ownerId || 'u1') } : null;
  }).filter(Boolean);
  if (!rows.length) {
    rows = S.users.slice(0, 3).map(function (u) { return { id: u.id, name: u.name, role: u.id === 'u1' ? '所有者' : '成员', status: u.status, me: u.id === 'u1' }; });
    b.members = rows.map(function (r) { return r.id; });
  }
  return '<div class="section" style="margin-top:24px">' +
    '<div class="section-head"><h2 class="section-title">成员 <span class="section-count">' + rows.length + '</span></h2>' +
      '<button class="btn btn-sm" type="button" id="mem-add"' + (isOwner ? '' : ' disabled aria-disabled="true"') + '>添加成员</button></div>' +
    (isOwner ? '' : '<p class="hint" style="margin-top:8px">只有所有者可以管理成员。</p>') +
    '<div class="list">' + rows.map(function (m) {
      return '<div class="list-row static"><div class="list-main"><span class="list-title">' + EE.esc(m.name) + (m.me ? ' <span class="tag plain">我</span>' : '') + '</span>' +
        '<span class="list-meta">' + m.role + ' · ' + (m.status === '已禁用' ? '账号已禁用' : '账号正常') + '</span></div>' +
        '<div class="list-side">' + (isOwner && !m.me ? '<button class="btn btn-sm" type="button" data-remove="' + m.id + '">移除</button>' : '') + '</div></div>';
    }).join('') + '</div>' +
    '<div class="notice info" style="margin-top:20px">' + EE.icon('info') + '<div class="notice-body"><span class="notice-title">权限怎么工作</span>' +
      '<span>成员可以浏览与练习，不能改动题目；题目与章节由所有者维护。你自己的学习记录只有你自己能看见，所有者也不例外。</span>' +
      '<span>共享题库的成员身份来自实例账号，不是另建一份名单。</span></div></div>' +
  '</div>';
}

function importView(b, tab) {
  if (tab === 'history') {
    var jobs = S.importJobs.filter(function (j) { return j.bank === b.id; });
    return '<div class="section" style="margin-top:24px"><div class="section-head"><h2 class="section-title">导入历史</h2>' +
      '<button class="btn btn-sm" type="button" id="imp-new">新的导入</button></div>' +
      (jobs.length ? '<div class="dtable-wrap" style="margin-top:12px"><table class="dtable"><thead><tr><th>来源</th><th>时间</th><th class="num">新增</th><th class="num">重复</th><th class="num">失败</th><th>状态</th></tr></thead><tbody>' +
        jobs.map(function (j) { return '<tr><td>' + EE.esc(j.source) + '</td><td>' + j.at + '</td><td class="num">' + j.added + '</td><td class="num">' + j.dup + '</td><td class="num">' + j.failed + '</td><td><span class="tag ' + (j.status === '示例导入' ? 'warn' : 'ok') + '">' + j.status + '</span></td></tr>'; }).join('') +
        '</tbody></table></div>' : C.empty('还没有导入记录', '从 Excel、CSV 或 PDF 导入的每一批都会留在这里。', '')) +
      '</div>';
  }
  return '<div class="section" style="margin-top:24px"><div class="section-head"><h2 class="section-title">导入题目</h2><span class="section-note">8 步太长时只走需要的</span></div>' +
    '<div class="panel-rule" style="margin-top:12px;padding:20px">' +
      '<div class="od-row" style="gap:16px;flex-wrap:wrap">' +
        '<div class="field" style="flex:1;min-width:220px"><label class="label" for="imp-file">来源文件</label>' +
          '<button class="btn btn-block" type="button" id="imp-pick" style="justify-content:flex-start">' + EE.icon('import') + '<span id="imp-name">选择 Excel / CSV / PDF 文件</span></button>' +
          '<span class="hint">支持 .xlsx .csv .pdf .md。PDF 会先做预检并允许逐条校对。</span></div>' +
        '<div class="field" style="flex:1;min-width:220px"><label class="label" for="imp-mode">重复题处理</label>' +
          '<select class="select" id="imp-mode"><option>跳过重复题</option><option>覆盖为本题库新版本</option><option>两条都保留（另存为新题）</option></select>' +
          '<span class="hint">这个策略由正式后端执行；原型只展示状态，未做真实比对。</span></div>' +
      '</div>' +
      '<div style="margin-top:16px"><button class="btn btn-primary" type="button" id="imp-go">开始导入</button></div>' +
    '</div>' +
    '<div id="imp-progress"></div>' +
  '</div>';
}

function settingsView(b) {
  return '<div class="section" style="margin-top:24px;max-width:640px">' +
    '<div class="section-head"><h2 class="section-title">题库设置</h2></div>' +
    '<div class="od-stack" style="--gap:20px;margin-top:16px">' +
      '<div class="field"><label class="label" for="bs-name">名称</label><input class="input" id="bs-name" value="' + EE.esc(b.name) + '"></div>' +
      '<div class="field"><label class="label" for="bs-subject">科目</label><input class="input" id="bs-subject" value="' + EE.esc(b.subject) + '"></div>' +
      '<div class="field"><label class="label" for="bs-cat">分类</label><input class="input" id="bs-cat" value="' + EE.esc(b.category) + '"></div>' +
      '<div class="od-row"><button class="btn btn-primary" type="button" id="bs-save">保存</button>' +
        '<span class="hint">只改元信息，不会生成题目新版本。</span></div>' +
    '</div>' +
    '<div class="section-head" style="margin-top:32px"><h2 class="section-title">危险操作</h2></div>' +
    '<div class="od-stack" style="--gap:12px;margin-top:12px">' +
      '<div class="od-row"><div class="list-main"><span class="list-title">归档题库</span><span class="list-meta">题目与学习记录保留，不参与练习与推荐。</span></div>' +
        '<button class="btn btn-sm" type="button" id="bs-arch">归档</button></div>' +
      (b.role === 'OWNER' ? '<div class="od-row"><div class="list-main"><span class="list-title">转移所有权</span><span class="list-meta">转移后你会降为编辑者，不可撤销。</span></div>' +
        '<button class="btn btn-sm btn-danger" type="button" id="bs-transfer">转移</button></div>' : '') +
    '</div></div>';
}

/* ---------------------------------------------------------------- 绑定 -- */
function defaultMembers(b) {
  return b.id === 'b_net' ? ['u1', 'u2', 'u4'] : ['u1', 'u2', 'u3'];
}

function bindGo(root) { root.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { EE.nav(b.dataset.go); }; }); }

function bindQuestions(root, b) {
  var qEl = root.querySelector('#ws-q');
  if (qEl) {
    var t = null;
    qEl.oninput = function () {
      search = qEl.value;
      clearTimeout(t);
      t = setTimeout(function () { EE.render(); }, 250);
    };
  }
  var af = root.querySelector('#ws-filter');
  if (af) af.onclick = function () { openFilter(root, b); };
  var all = root.querySelector('#ws-all');
  if (all) all.onchange = function () {
    var list = filtered(b);
    picked = {};
    if (all.checked) list.forEach(function (q) { picked[q.id] = true; });
    EE.render();
  };
  root.querySelectorAll('[data-pick]').forEach(function (c) { c.onchange = function () { picked[c.dataset.pick] = c.checked; EE.render(); }; });
  var un = root.querySelector('#ws-unpick'); if (un) un.onclick = function () { picked = {}; EE.render(); };
  var cl = root.querySelector('#ws-clear'); if (cl) cl.onclick = function () { filters = { type: '', level: '', chapter: '', archived: false, tag: '' }; search = ''; EE.render(); };
  root.querySelectorAll('[data-open-q]').forEach(function (el) { el.onclick = function (e) { if (e.target.closest('button,input,label')) return; EE.nav('#/banks/' + b.id + '/q/' + el.dataset.openQ); }; });
  root.querySelectorAll('[data-edit]').forEach(function (el) { el.onclick = function () { editQuestion(b, EE.q(el.dataset.edit)); }; });
  root.querySelectorAll('[data-row-menu]').forEach(function (el) {
    el.onclick = function () {
      var q = EE.q(el.dataset.rowMenu);
      EE.openMenu(el, [
        { label: '打开题目', icon: 'external', onClick: function () { EE.nav('#/banks/' + b.id + '/q/' + q.id); } },
        { label: '编辑', icon: 'edit', onClick: function () { editQuestion(b, q); } },
        { label: S.state[q.id].excluded ? '恢复练习' : '不再练习此题', icon: 'flag', onClick: function () { EE.setExcluded(q.id, !S.state[q.id].excluded); EE.toast(S.state[q.id].excluded ? '已排除' : '已恢复'); EE.render(); } },
        { sep: true },
        { label: q.archived ? '取消归档' : '归档此题', icon: 'archive', onClick: function () { q.archived = !q.archived; EE.toast(q.archived ? '已归档' : '已恢复'); EE.render(); } }
      ]);
    };
  });
  root.querySelectorAll('[data-bulk]').forEach(function (el) {
    el.onclick = function () {
      var ids = Object.keys(picked).filter(function (k) { return picked[k]; });
      bulk(b, el.dataset.bulk, ids);
    };
  });
  var nw = root.querySelector('#ws-new'); if (nw && !nw.disabled) nw.onclick = function () { editQuestion(b, null); };
  var im = root.querySelector('#ws-import'); if (im && !im.disabled) im.onclick = function () { EE.nav('#/banks/' + b.id + '?tab=import'); };
}

function openFilter(root, b) {
  var chapters = {};
  S.questions.filter(function (q) { return q.bank === b.id; }).forEach(function (q) { chapters[q.chapter] = (chapters[q.chapter] || 0) + 1; });
  EE.openDrawer({
    title: '筛选题目',
    body: '<div class="od-stack" style="--gap:20px">' +
      '<div class="field"><span class="label">题型</span><div class="od-cluster">' +
        [{ v: '', t: '全部' }].concat(['SINGLE', 'MULTI', 'JUDGE', 'FILL', 'ESSAY'].map(function (t) { return { v: t, t: C.typeLabel(t) }; })).map(function (o) {
          return '<button class="chip' + (filters.type === o.v ? ' is-on' : '') + '" type="button" data-f="type" data-v="' + o.v + '">' + o.t + '</button>';
        }).join('') + '</div></div>' +
      '<div class="field"><span class="label">难度</span><div class="od-cluster">' +
        [{ v: '', t: '全部' }, { v: '基础', t: '基础' }, { v: '进阶', t: '进阶' }, { v: '困难', t: '困难' }].map(function (o) {
          return '<button class="chip' + (filters.level === o.v ? ' is-on' : '') + '" type="button" data-f="level" data-v="' + o.v + '">' + o.t + '</button>';
        }).join('') + '</div></div>' +
      '<div class="field"><label class="label" for="fl-ch">章节</label><select class="select" id="fl-ch"><option value="">全部章节</option>' +
        Object.keys(chapters).map(function (c) { return '<option value="' + EE.esc(c) + '"' + (filters.chapter === c ? ' selected' : '') + '>' + EE.esc(c) + '（' + chapters[c] + '）</option>'; }).join('') + '</select></div>' +
      '<label class="check"><input type="checkbox" id="fl-arch"' + (filters.archived ? ' checked' : '') + '> 包含已归档题目</label>' +
    '</div>',
    foot: '<button class="btn" type="button" id="fl-clear">清空</button><div class="od-spacer"></div><button class="btn btn-primary" type="button" id="fl-ok">应用</button>',
    onMount: function (dr) {
      dr.querySelectorAll('[data-f]').forEach(function (c) {
        c.onclick = function () {
          filters[c.dataset.f] = c.dataset.v;
          dr.querySelectorAll('[data-f="' + c.dataset.f + '"]').forEach(function (x) { x.classList.remove('is-on'); });
          c.classList.add('is-on');
        };
      });
      dr.querySelector('#fl-clear').onclick = function () { filters = { type: '', level: '', chapter: '', archived: false, tag: '' }; EE.closeDrawer(); EE.render(); };
      dr.querySelector('#fl-ok').onclick = function () {
        filters.chapter = dr.querySelector('#fl-ch').value;
        filters.archived = dr.querySelector('#fl-arch').checked;
        EE.closeDrawer(); EE.render();
      };
    }
  });
}

function bulk(b, kind, ids) {
  if (!ids.length) return;
  if (kind === 'archive') {
    var will = ids.filter(function (id) { return !EE.q(id).archived; }).length;
    var noop = ids.length - will;
    ids.forEach(function (id) { EE.q(id).archived = true; });
    EE.toast('成功 ' + will + ' · 无须变更 ' + noop);
    picked = {}; EE.render(); return;
  }
  if (kind === 'exclude') {
    ids.forEach(function (id) { EE.setExcluded(id, true); });
    EE.toast('已把 ' + ids.length + ' 道题移出练习，可在「复习 · 已排除」恢复');
    picked = {}; EE.render(); return;
  }
  if (kind === 'chapter') {
    EE.openDialog({ title: '改变章节', body: '<div class="field"><label class="label" for="bc">章节</label><input class="input" id="bc" placeholder="章节名"></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="bc-go">应用</button>',
      onMount: function (d) { d.querySelector('#bc-go').onclick = function () {
        var v = d.querySelector('#bc').value.trim(); if (!v) return;
        ids.forEach(function (id) { EE.q(id).chapter = v; });
        EE.closeDialog(); EE.toast('已更新 ' + ids.length + ' 道题的章节'); picked = {}; EE.render();
      }; } });
  }
  if (kind === 'tag') {
    EE.openDialog({ title: '添加标签', body: '<div class="field"><label class="label" for="bt">标签</label><input class="input" id="bt" placeholder="例如 高频"></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="bt-go">应用</button>',
      onMount: function (d) { d.querySelector('#bt-go').onclick = function () {
        var v = d.querySelector('#bt').value.trim(); if (!v) return;
        ids.forEach(function (id) { var q = EE.q(id); if (q.tags.indexOf(v) < 0) q.tags.push(v); });
        EE.closeDialog(); EE.toast('已给 ' + ids.length + ' 道题加标签'); picked = {}; EE.render();
      }; } });
  }
}

/* 题目编辑抽屉：按题型分化表单，未保存时关闭有保护 */
function editQuestion(b, q) {
  var isNew = !q;
  var draft = q ? { stem: q.stem, options: q.options.slice(), answer: q.answer, explanation: q.explanation, chapter: q.chapter, level: q.level, tags: q.tags.join(' '), type: q.type } : { stem: '', options: ['', '', '', ''], answer: '', explanation: '', chapter: '', level: '基础', tags: '', type: 'SINGLE' };
  var dirty = false;
  function body() {
    return '<div class="od-stack" style="--gap:16px">' +
      '<div class="field"><label class="label" for="eq-type">题型</label><select class="select" id="eq-type">' +
        ['SINGLE', 'MULTI', 'JUDGE', 'FILL', 'ESSAY'].map(function (t) { return '<option value="' + t + '"' + (draft.type === t ? ' selected' : '') + '>' + C.typeLabel(t) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label class="label" for="eq-stem">题干<span class="req">*</span></label><textarea class="textarea" id="eq-stem">' + EE.esc(draft.stem) + '</textarea></div>' +
      (draft.type === 'FILL' || draft.type === 'ESSAY'
        ? '<div class="field"><label class="label" for="eq-ans">参考答案</label><textarea class="textarea" id="eq-ans" style="min-height:64px">' + EE.esc(draft.answer == null ? '' : draft.answer) + '</textarea></div>'
        : '<div class="field"><label class="label">选项（填满即为有效选项）</label>' + draft.options.map(function (o, i) {
            return '<div class="od-row"><span class="mono" style="width:20px">' + String.fromCharCode(65 + i) + '</span><input class="input" data-opt-i="' + i + '" value="' + EE.esc(o) + '"></div>';
          }).join('') + '</div>' +
          '<div class="field"><label class="label" for="eq-ans">' + (draft.type === 'MULTI' ? '正确答案（多选，如 ABD）' : '正确答案') + '</label><input class="input" id="eq-ans" value="' + EE.esc(draft.answer == null ? '' : draft.answer) + '"></div>') +
      '<div class="field"><label class="label" for="eq-expl">官方解析</label><textarea class="textarea" id="eq-expl">' + EE.esc(draft.explanation) + '</textarea></div>' +
      '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
        '<div class="field"><label class="label" for="eq-ch">章节</label><input class="input" id="eq-ch" value="' + EE.esc(draft.chapter) + '"></div>' +
        '<div class="field"><label class="label" for="eq-level">难度</label><select class="select" id="eq-level">' + ['基础', '进阶', '困难'].map(function (l) { return '<option' + (draft.level === l ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select></div>' +
      '</div>' +
      '<div class="field"><label class="label" for="eq-tags">标签</label><input class="input" id="eq-tags" value="' + EE.esc(draft.tags) + '" placeholder="用空格分隔"><span class="hint">改标签不会生成题目新版本。</span></div>' +
    '</div>';
  }
  EE.openDrawer({
    title: isNew ? '新建题目' : '编辑题目',
    body: body(),
    foot: '<button class="btn" type="button" id="eq-cancel">取消</button><div class="od-spacer"></div><button class="btn btn-primary" type="button" id="eq-save">' + (isNew ? '创建' : '保存') + '</button>',
    onMount: function (dr) {
      function collect() {
        draft.stem = dr.querySelector('#eq-stem').value;
        draft.explanation = dr.querySelector('#eq-expl').value;
        draft.chapter = dr.querySelector('#eq-ch').value;
        draft.level = dr.querySelector('#eq-level').value;
        draft.tags = dr.querySelector('#eq-tags').value;
        var ans = dr.querySelector('#eq-ans'); if (ans) draft.answer = ans.value;
        dr.querySelectorAll('[data-opt-i]').forEach(function (inp) { draft.options[+inp.dataset.optI] = inp.value; });
      }
      dr.querySelectorAll('input,textarea,select').forEach(function (el) { el.oninput = function () { dirty = true; }; el.onchange = function () { dirty = true; if (el.id === 'eq-type') { collect(); draft.type = el.value; dr.querySelector('.drawer-body').innerHTML = body(); rebind(); } }; });
      function rebind() { dr.querySelectorAll('input,textarea,select').forEach(function (el) { el.oninput = function () { dirty = true; }; el.onchange = function () { dirty = true; if (el.id === 'eq-type') { collect(); draft.type = el.value; dr.querySelector('.drawer-body').innerHTML = body(); rebind(); } }; }); }
      dr.querySelector('#eq-cancel').onclick = function () { if (dirty) { EE.confirmDialog({ title: '放弃未保存的修改？', body: '关闭后这些改动不会保留。', confirm: '放弃', danger: true, onConfirm: EE.closeDrawer }); } else EE.closeDrawer(); };
      dr.querySelector('#eq-save').onclick = function () {
        collect();
        if (!draft.stem.trim()) { EE.toast('题干不能为空'); return; }
        if (isNew) {
          var nid = 'q' + Date.now();
          S.questions.push({ id: nid, bank: b.id, chapter: draft.chapter || '未分类', type: draft.type, stem: draft.stem, options: draft.options.filter(Boolean), answer: draft.answer, explanation: draft.explanation, tags: draft.tags.split(/\s+/).filter(Boolean), difficulty: 1, level: draft.level, version: 1, archived: false, order: S.questions.length });
          S.state[nid] = { attempts: 0, lastAnswer: null, lastCorrect: null, mistakes: 0, consecutive: 0, cleared: true, weak: false, card: null, lastAt: null, excluded: false, cause: null, history: [] };
        } else {
          var contentChanged = q.stem !== draft.stem || q.explanation !== draft.explanation || q.answer !== draft.answer || JSON.stringify(q.options) !== JSON.stringify(draft.options);
          q.stem = draft.stem; q.explanation = draft.explanation; q.chapter = draft.chapter; q.level = draft.level;
          q.tags = draft.tags.split(/\s+/).filter(Boolean); q.answer = draft.answer; q.options = draft.options.filter(Boolean); q.type = draft.type;
          if (contentChanged) q.version += 1;
        }
        EE.closeDrawer(); EE.toast(isNew ? '已创建题目' : '已保存' + (contentChanged ? '（新版本 v' + q.version + '）' : '')); EE.render();
      };
    }
  });
}

function bindStructure(root, b) {
  function addChapter() {
    EE.openDialog({ title: '新建章节', body: '<div class="field"><label class="label" for="nch">章节名</label><input class="input" id="nch"></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="nch-go">创建</button>',
      onMount: function (d) { d.querySelector('#nch-go').onclick = function () { var v = d.querySelector('#nch').value.trim(); if (!v) return; S.chapters.push({ id: 'ch' + Date.now(), bank: b.id, name: v, count: 0 }); EE.closeDialog(); EE.toast('已创建章节'); EE.render(); }; } });
  }
  ['ch-add', 'ch-add2'].forEach(function (id) { var x = root.querySelector('#' + id); if (x) x.onclick = addChapter; });
  root.querySelectorAll('[data-ch-rename]').forEach(function (el) { el.onclick = function () {
    var c = S.chapters.find(function (x) { return x.id === el.dataset.chRename; });
    EE.openDialog({ title: '重命名章节', body: '<div class="field"><label class="label" for="rc">名称</label><input class="input" id="rc" value="' + EE.esc(c.name) + '"></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="rc-go">保存</button>',
      onMount: function (d) { d.querySelector('#rc-go').onclick = function () { var v = d.querySelector('#rc').value.trim(); if (!v) return;
        S.questions.forEach(function (q) { if (q.bank === b.id && q.chapter === c.name) q.chapter = v; }); c.name = v; EE.closeDialog(); EE.toast('已重命名'); EE.render(); }; } });
  }; });
  root.querySelectorAll('[data-ch-up]').forEach(function (el) { el.onclick = function () { moveCh(b, el.dataset.chUp, -1); }; });
  root.querySelectorAll('[data-ch-down]').forEach(function (el) { el.onclick = function () { moveCh(b, el.dataset.chDown, 1); }; });
  var tm = root.querySelector('#tag-manage'); if (tm) tm.onclick = function () {
    EE.openDialog({ title: '管理标签', body: '<p class="hint" style="margin:0">重命名会把所有用到该标签的题一起更新；合并会把两个标签的题合到一处。</p>' +
      '<div class="od-stack" style="--gap:12px;margin-top:12px">' +
      '<div class="field"><label class="label" for="tg-from">原标签</label><input class="input" id="tg-from" placeholder="例如 高频"></div>' +
      '<div class="field"><label class="label" for="tg-to">改为 / 合并到</label><input class="input" id="tg-to" placeholder="例如 重点"></div></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="tg-go">应用</button>',
      onMount: function (d) { d.querySelector('#tg-go').onclick = function () {
        var from = d.querySelector('#tg-from').value.trim(), to = d.querySelector('#tg-to').value.trim();
        if (!from || !to) return;
        S.questions.forEach(function (q) { var i = q.tags.indexOf(from); if (i >= 0) { q.tags.splice(i, 1); if (q.tags.indexOf(to) < 0) q.tags.push(to); } });
        EE.closeDialog(); EE.toast('已把「' + from + '」合并到「' + to + '」'); EE.render();
      }; } });
  };
}
function moveCh(b, id, dir) {
  var list = S.chapters.filter(function (c) { return c.bank === b.id; });
  var i = list.findIndex(function (c) { return c.id === id; });
  var j = i + dir;
  if (j < 0 || j >= list.length) return;
  var all = S.chapters;
  var ai = all.indexOf(list[i]), aj = all.indexOf(list[j]);
  var t = all[ai]; all[ai] = all[aj]; all[aj] = t;
  EE.render();
}

function bindMembers(root, b) {
  var add = root.querySelector('#mem-add');
  if (add && !add.disabled) add.onclick = function () {
    var candidates = S.users.filter(function (u) {
      return u.status === '正常' && !(b.members || []).some(function (mid) { return mid === u.id; });
    });
    if (!candidates.length) { EE.toast('实例里没有可添加的账号'); return; }
    EE.openDialog({ title: '添加成员', eyebrow: '从实例账号里选',
      body: '<div class="field"><label class="label" for="mm">账号</label><select class="select" id="mm">' +
        candidates.map(function (u) { return '<option value="' + u.id + '">' + EE.esc(u.name) + '</option>'; }).join('') +
        '</select><span class="hint">只有本实例里状态正常的账号可以被加进来。</span></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="mm-go">添加</button>',
      onMount: function (d) { d.querySelector('#mm-go').onclick = function () {
        var id = d.querySelector('#mm').value;
        b.members = (b.members || []).concat([id]);
        EE.closeDialog(); EE.toast('已添加为成员'); EE.render();
      }; } });
  };
  root.querySelectorAll('[data-remove]').forEach(function (el) { el.onclick = function () {
    var id = el.dataset.remove;
    var u = S.users.find(function (x) { return x.id === id; });
    EE.confirmDialog({ title: '移除「' + (u ? u.name : id) + '」？', body: '对方将失去对本题库的访问。他自己的学习记录、笔记与错题都保留。', confirm: '移除', danger: true,
      onConfirm: function () {
        b.members = (b.members || []).filter(function (mid) { return mid !== id; });
        EE.toast('已移除'); EE.render();
      } });
  }; });
}

function bindImport(root, b) {
  var pick = root.querySelector('#imp-pick');
  if (pick) pick.onclick = function () {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.xlsx,.csv,.pdf,.md,.txt';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      root.querySelector('#imp-name').textContent = f.name;
      root.querySelector('#imp-go').dataset.file = f.name;
    };
    inp.click();
  };
  var go = root.querySelector('#imp-go');
  if (go) go.onclick = function () {
    var file = go.dataset.file;
    if (!file) { EE.toast('先选一个文件'); return; }
    runImport(root, b, file, root.querySelector('#imp-mode').value);
  };
  var nw = root.querySelector('#imp-new'); if (nw) nw.onclick = function () { EE.nav('#/banks/' + b.id + '?tab=import'); };
}

function runImport(root, b, file, mode) {
  var prog = root.querySelector('#imp-progress');
  /* 原型没有文件解析器。这里不假装解析成功，也不跑假进度条：
     要么取消（零写入），要么明确写入示例题，写完能真的在题目列表里看到。 */
  EE.openDialog({
    title: '文件内容不会被解析', eyebrow: '原型限制', narrow: true,
    body: '<p style="margin:0 0 10px;font-size:var(--fs-sm);color:var(--ink-2)">原型没有接入 Excel / CSV / PDF 解析，因此不能读出「' + EE.esc(file) + '」里的题目。正式版本会在这里预检、比对重复题，再逐条校对。</p>' +
      '<p style="margin:0;font-size:var(--fs-sm);color:var(--ink-2)">为了能走完后面的状态，可以选择写入 12 道标为「示例」的题：它们会真的出现在题库里，来源也会记为示例导入，不会被当成你的真实题目。</p>',
    foot: '<button class="btn" type="button" data-close>取消，不写入</button>' +
      '<button class="btn btn-primary" type="button" id="imp-sample">写入 12 道示例题</button>',
    onMount: function (d) {
      d.querySelector('#imp-sample').onclick = function () {
        EE.closeDialog();
        var added = writeSampleQuestions(b, file);
        var c = EE.bankCounts(b);
        var sub = root.querySelector('.page-sub');
        if (sub) sub.textContent = '共 ' + c.count + ' 题 · 我可练 ' + c.mine + ' 题 · 学过 ' + c.learned + ' 题';
        prog.innerHTML = '<div class="notice ok" style="margin-top:16px">' + EE.icon('check') +
          '<div class="notice-body"><span class="notice-title">已写入 ' + added + ' 道示例题</span>' +
          '<span>来源记为「' + EE.esc(file) + '（示例）」。「' + EE.esc(mode) + '」这个重复题策略没有被执行——原型没有做比对。</span>' +
          '<span class="od-cluster" style="margin-top:6px"><a class="btn btn-sm" href="#/banks/' + b.id + '">去题目列表看</a>' +
          '<a class="btn btn-sm" href="#/banks/' + b.id + '?tab=history">看导入历史</a></span></div></div>';
        EE.toast('已写入 ' + added + ' 道示例题');
      };
    }
  });
}

function writeSampleQuestions(b, file) {
  var samples = [
    ['挣值分析中，CPI 小于 1 说明（ ）。', ['成本节约', '成本超支', '进度提前', '进度落后'], 'B', 'CPI = EV/AC。小于 1 表示实际成本高于挣值，即成本超支。', '成本管理'],
    ['以下属于质量保证活动的是（ ）。', ['检查可交付成果', '审计过程是否被遵循', '记录缺陷', '返工'], 'B', '质量保证面向过程，质量控制面向成果。', '质量管理'],
    ['项目风险登记册在（ ）过程创建。', ['识别风险', '实施风险应对', '规划风险管理', '监控风险'], 'A', '识别风险会输出风险登记册，之后在各过程更新。', '风险管理'],
    ['沟通管理计划中应包含（ ）。', ['干系人的信息需求与沟通频率', '项目预算明细', 'WBS 词典', '采购合同条款'], 'A', '沟通管理计划描述信息如何、何时、以何种形式传递给谁。', '沟通管理'],
    ['关键路径上的活动总浮动时间为（ ）。', ['正数', '零或负', '等于自由浮动时间', '不确定'], 'B', '关键路径上总浮动时间最小，通常为零。', '进度管理'],
    ['RACI 矩阵中，R 表示（ ）。', ['最终问责', '负责执行', '需要咨询', '需要知会'], 'B', 'R = Responsible，负责执行具体工作。', '资源管理'],
    ['范围蔓延的主要原因是（ ）。', ['缺少变更控制', '缺少质量审计', '缺少风险登记', '缺少团队沟通'], 'A', '没有变更控制时，范围会在执行中被不断追加。', '范围管理'],
    ['项目章程的主要作用是（ ）。', ['明确验收标准', '正式授权项目并任命项目经理', '列出全部活动', '制定预算基线'], 'B', '章程正式批准项目存在，并授权项目经理动用资源。', '整合管理'],
    ['固定总价合同把超支风险主要转移给（ ）。', ['买方', '卖方', '双方', '分包商'], 'B', '总价固定，成本超支由卖方承担。', '采购管理'],
    ['控制图用于判断（ ）。', ['过程是否稳定', '缺陷的分布', '原因的主次', '变量间的相关'], 'A', '控制图监控过程是否在控制界限内。', '质量管理'],
    ['干系人参与水平评价矩阵记录（ ）。', ['干系人的联系方式', '当前与期望的参与程度', '干系人的合同金额', '干系人的技术能力'], 'B', '该矩阵记录每个干系人当前与期望的参与水平（C/D/I/U）。', '干系人管理'],
    ['配置项变更后，首先应（ ）。', ['通知团队', '评估变更影响', '直接实施', '更新合同'], 'B', '变更需先评估影响，再提交 CCB 决策。', '配置与变更']
  ];
  var now = Date.now(), added = 0;
  samples.forEach(function (s, i) {
    var id = 'qs' + (now + i);
    S.questions.push({
      id: id, bank: b.id, chapter: s[4], type: 'SINGLE', stem: s[0], options: s[1], answer: s[2],
      explanation: s[3], tags: ['示例'], difficulty: 1, level: '基础', version: 1, archived: false, order: S.questions.length, sample: true
    });
    S.state[id] = { attempts: 0, lastAnswer: null, lastCorrect: null, mistakes: 0, consecutive: 0, cleared: true, weak: false, card: null, lastAt: null, excluded: false, cause: null, history: [] };
    added += 1;
  });
  S.importJobs.unshift({ id: 'j' + now, bank: b.id, source: file + '（示例）', at: new Date().toLocaleString('zh-CN'), total: added, added: added, dup: 0, failed: 0, status: '示例导入' });
  return added;
}

function bindHistory(root, b) { var nw = root.querySelector('#imp-new'); if (nw) nw.onclick = function () { EE.nav('#/banks/' + b.id + '?tab=import'); }; }

function bindSettings(root, b) {
  var sv = root.querySelector('#bs-save');
  if (sv) sv.onclick = function () {
    b.name = root.querySelector('#bs-name').value.trim() || b.name;
    b.subject = root.querySelector('#bs-subject').value;
    b.category = root.querySelector('#bs-cat').value;
    EE.toast('已保存'); EE.render();
  };
  var ar = root.querySelector('#bs-arch');
  if (ar) ar.onclick = function () { EE.confirmDialog({ title: '归档这个题库？', body: '归档后不参与练习与推荐，题目与学习记录都保留，可随时恢复。', confirm: '归档', onConfirm: function () { b.archived = true; EE.toast('已归档'); EE.render(); } }); };
  var tr = root.querySelector('#bs-transfer');
  if (tr) tr.onclick = function () {
    var others = (b.members || defaultMembers(b)).filter(function (mid) { return mid !== (b.ownerId || 'u1'); });
    if (!others.length) { EE.toast('这个题库还没有其他成员可以接手'); return; }
    EE.confirmDialog({ title: '转移所有权？', eyebrow: '不可撤销', body: '转移后你会变成成员，不能编辑题目，也不能管理成员或归档题库。你自己的学习记录不受影响。', confirm: '选择新所有者', danger: true,
      onConfirm: function () {
        EE.openDialog({ title: '选择新所有者', body: '<div class="field"><label class="label" for="nt">成员</label><select class="select" id="nt">' +
          others.map(function (mid) { var u = S.users.find(function (x) { return x.id === mid; }); return '<option value="' + mid + '">' + EE.esc(u ? u.name : mid) + '</option>'; }).join('') +
          '</select><span class="hint">对方的账号需要处于正常状态。</span></div>',
          foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-danger-solid" type="button" id="nt-go">确认转移</button>',
          onMount: function (d) { d.querySelector('#nt-go').onclick = function () {
            b.ownerId = d.querySelector('#nt').value;
            b.role = 'MEMBER';
            EE.closeDialog(); EE.toast('所有权已转移，你现在的角色是成员'); EE.render();
          }; } });
      } });
  };
}
})(window);
