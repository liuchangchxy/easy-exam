/* ==========================================================================
   EasyExam · 应用外壳 / 路由 / 通用浮层
   单页应用：所有页面共享同一套外壳与同一份领域状态，切换页面不再整页重载，
   因此返回位置、筛选与操作结果都能保留（P2 的多文件原型做不到这一点）。
   ========================================================================== */
(function (global) {
'use strict';

var EE = global.EE;
var V = EE.views = EE.views || {};
var root, shell, viewRoot;

/* --------------------------------------------------------------- 工具 --- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function icon(name, size) {
  return '<svg class="od-icon" aria-hidden="true"' + (size ? ' style="--od-icon-size:' + size + 'px"' : '') + '><use href="#i-' + name + '"/></svg>';
}
function h(strings) {
  var out = strings[0];
  for (var i = 1; i < arguments.length; i++) out += esc(arguments[i]) + strings[i];
  return out;
}
EE.esc = esc; EE.icon = icon; EE.h = h; EE.toast = toast;

function toast(msg) {
  var stack = document.getElementById('toasts');
  if (!stack) { stack = document.createElement('div'); stack.id = 'toasts'; stack.className = 'toast-stack'; stack.setAttribute('aria-live', 'polite'); document.body.appendChild(stack); }
  var el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  stack.appendChild(el);
  setTimeout(function () { el.style.opacity = '0'; el.style.transition = 'opacity 200ms'; setTimeout(function () { el.remove(); }, 220); }, 2400);
}

/* 存储：localStorage 不可用时退回内存，绝不谎称已保存 */
var mem = {};
function read(key, fallback) {
  try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return mem[key] === undefined ? fallback : mem[key]; }
}
function write(key, value) {
  mem[key] = value;
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
}
EE.read = read; EE.write = write;

/* ------------------------------------------------------------ 偏好应用 --- */
function applyPreferences() {
  var s = EE.S.settings;
  var html = document.documentElement;
  var sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  var dark = s.theme === 'dark' || (s.theme === 'system' && sysDark);
  html.dataset.theme = dark ? 'dark' : 'light';
  html.dataset.density = s.density === 'compact' ? 'compact' : 'standard';
  html.dataset.palette = s.palette || 'editorial';
  html.lang = s.lang === 'en' ? 'en' : 'zh-CN';
}
EE.applyPreferences = applyPreferences;

/* 设置持久化：localStorage 不可用时只存在内存，提示语不谎称已保存 */
var SETTINGS_KEY = 'ee.settings.v3';
function saveSettings() {
  var ok = write(SETTINGS_KEY, EE.S.settings);
  if (!ok) toast('这个环境不允许本地存储，设置只在本次会话有效');
  return ok;
}
EE.saveSettings = saveSettings;
function loadSettings() {
  var saved = read(SETTINGS_KEY, null);
  if (saved && typeof saved === 'object') {
    Object.keys(saved).forEach(function (k) { if (k in EE.S.settings) EE.S.settings[k] = saved[k]; });
  }
}

/* ------------------------------------------------------------- 对话框 --- */
function openDialog(opts) {
  var dlg = document.getElementById('ee-dialog');
  dlg.className = 'dlg' + (opts.wide ? ' wide' : '') + (opts.narrow ? ' narrow' : '');
  var titleId = 'dlg-title-' + Math.random().toString(36).slice(2, 8);
  dlg.innerHTML =
    '<div class="dlg-head"><div class="dlg-head-text">' +
      (opts.eyebrow ? '<span class="dlg-eyebrow">' + esc(opts.eyebrow) + '</span>' : '') +
      '<h2 class="dlg-title" id="' + titleId + '">' + esc(opts.title) + '</h2>' +
    '</div><button class="icon-btn" type="button" data-close aria-label="关闭">' + icon('x') + '</button></div>' +
    '<div class="dlg-body">' + (opts.body || '') + '</div>' +
    '<div class="dlg-foot">' + (opts.foot || '<button class="btn" type="button" data-close>取消</button>') + '</div>';
  dlg.setAttribute('aria-labelledby', titleId);
  if (!dlg.open) dlg.showModal();
  dlg.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = function () { closeDialog(); if (opts.onCancel) opts.onCancel(); }; });
  if (opts.onMount) opts.onMount(dlg);
  dlg.oncancel = function () { if (opts.onCancel) opts.onCancel(); };
  var first = dlg.querySelector('.dlg-body input, .dlg-body select, .dlg-body textarea, .dlg-foot .btn-primary, .dlg-foot .btn-danger-solid');
  if (first) setTimeout(function () { first.focus(); }, 30);
}
function closeDialog() { var d = document.getElementById('ee-dialog'); if (d.open) d.close(); }
EE.openDialog = openDialog; EE.closeDialog = closeDialog;

function confirmDialog(opts) {
  openDialog({
    narrow: true,
    eyebrow: opts.eyebrow,
    title: opts.title,
    body: '<p style="margin:0;color:var(--ink-2);font-size:var(--fs-sm);line-height:1.7">' + opts.body + '</p>',
    foot: '<button class="btn" type="button" data-close>取消</button>' +
      '<button class="btn ' + (opts.danger ? 'btn-danger-solid' : 'btn-primary') + '" type="button" id="dlg-confirm">' + esc(opts.confirm || '确定') + '</button>',
    onMount: function (d) {
      d.querySelector('#dlg-confirm').onclick = function () { closeDialog(); opts.onConfirm(); };
    }
  });
}
EE.confirmDialog = confirmDialog;

/* --------------------------------------------------------------- 抽屉 --- */
function openDrawer(opts) {
  var scrim = document.getElementById('ee-scrim');
  var dr = document.getElementById('ee-drawer');
  scrim.hidden = false;
  dr.innerHTML =
    '<div class="drawer-head"><h2 class="dlg-title">' + esc(opts.title) + '</h2>' +
      '<button class="icon-btn" type="button" id="dr-close" aria-label="关闭">' + icon('x') + '</button></div>' +
    '<div class="drawer-body">' + (opts.body || '') + '</div>' +
    (opts.foot ? '<div class="drawer-foot">' + opts.foot + '</div>' : '');
  dr.hidden = false;
  document.getElementById('dr-close').onclick = closeDrawer;
  scrim.onclick = closeDrawer;
  document.addEventListener('keydown', escClose);
  if (opts.onMount) opts.onMount(dr);
}
function closeDrawer() {
  document.getElementById('ee-drawer').hidden = true;
  document.getElementById('ee-scrim').hidden = true;
  document.removeEventListener('keydown', escClose);
}
function escClose(e) { if (e.key === 'Escape') closeDrawer(); }
EE.openDrawer = openDrawer; EE.closeDrawer = closeDrawer;

/* ----------------------------------------------------------------- 菜单 --- */
function openMenu(anchor, items) {
  closeMenu();
  var m = document.createElement('div');
  m.className = 'menu'; m.id = 'ee-menu';
  m.innerHTML = items.map(function (it, i) {
    if (it.sep) return '<div class="menu-sep"></div>';
    return '<button class="menu-item' + (it.danger ? ' danger' : '') + '" type="button" data-i="' + i + '">' +
      (it.icon ? icon(it.icon) : '') + '<span>' + esc(it.label) + '</span></button>';
  }).join('');
  document.body.appendChild(m);
  var r = anchor.getBoundingClientRect();
  var top = r.bottom + 4, left = r.right - m.offsetWidth;
  if (top + m.offsetHeight > innerHeight - 8) top = r.top - m.offsetHeight - 4;
  if (left < 8) left = 8;
  m.style.top = top + 'px'; m.style.left = left + 'px';
  m.querySelectorAll('[data-i]').forEach(function (b) {
    b.onclick = function () { closeMenu(); var it = items[+b.dataset.i]; if (it.onClick) it.onClick(); };
  });
  setTimeout(function () { document.addEventListener('click', outside, { once: true }); }, 0);
  function outside(e) { if (!m.contains(e.target)) closeMenu(); else document.addEventListener('click', outside, { once: true }); }
}
function closeMenu() { var m = document.getElementById('ee-menu'); if (m) m.remove(); }
EE.openMenu = openMenu; EE.closeMenu = closeMenu;

/* ------------------------------------------------------------- 路由解析 --- */
function parseHash() {
  var raw = location.hash.replace(/^#/, '') || '/today';
  var qi = raw.indexOf('?');
  var path = qi >= 0 ? raw.slice(0, qi) : raw;
  var query = {};
  if (qi >= 0) raw.slice(qi + 1).split('&').forEach(function (kv) {
    if (!kv) return;
    var p = kv.split('=');
    query[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
  });
  var segs = path.split('/').filter(Boolean);
  return { path: path, segs: segs, query: query };
}
EE.nav = function (hash) {
  if (location.hash === '#' + hash) { render(); return; }
  location.hash = hash;
};

/* --------------------------------------------------------------- 外壳 --- */
var NAV = [
  { key: 'today', label: '今天', icon: 'home', hash: '#/today' },
  { key: 'banks', label: '题库', icon: 'library', hash: '#/banks', count: 'banks' },
  { key: 'review', label: '复习', icon: 'review', hash: '#/review?tab=due', count: 'review' },
  { key: 'exams', label: '模考', icon: 'exam', hash: '#/exams' },
  { key: 'notes', label: '资料', icon: 'note', hash: '#/notes' }
];

var TITLES = {
  today: ['今天', ''], banks: ['题库', ''], review: ['复习', ''], exams: ['模考', ''],
  notes: ['资料', ''], settings: ['设置', ''], instance: ['实例管理', '设置 / 实例管理'],
  login: ['登录', ''], forbidden: ['无法访问', ''], diagnosis: ['学习档案', '复习 / 学习档案']
};

function sectionCount(kind) {
  var s = EE.summary();
  if (kind === 'banks') return EE.S.banks.filter(function (b) { return !b.archived; }).length;
  if (kind === 'review') return s.due;
  if (kind === 'today') return s.due + s.mistakes;
  return null;
}

function renderShell(activeKey, ctx) {
  var s = EE.summary();
  var counts = { banks: sectionCount('banks'), review: s.due };

  var sideNav = NAV.map(function (n) {
    var c = counts[n.key];
    return '<a class="nav-item' + (n.key === activeKey ? ' is-active' : '') + '" href="' + n.hash + '"' + (n.key === activeKey ? ' aria-current="page"' : '') + '>' +
      icon(n.icon) + '<span class="nav-label">' + n.label + '</span>' +
      (c != null ? '<span class="nav-count">' + c + '</span>' : '') + '</a>';
  }).join('');

  var side =
    '<aside class="sidebar" aria-label="主导航">' +
      '<a class="side-brand" href="#/today" aria-label="易考宝 · 回到今天">' +
        '<span class="brand-mark" aria-hidden="true">易</span>' +
        '<span><span class="brand-name">易考宝</span><span class="brand-sub">私人学习档案</span></span>' +
      '</a>' +
      '<nav class="side-nav" aria-label="产品区域"><span class="side-group-label">学习</span>' + sideNav + '</nav>' +
      '<div class="side-study"><span class="side-study-label">学习状态</span>' +
        '<a class="side-study-row" href="#/review?tab=due"><span>今日待复习</span><b>' + s.due + '</b></a>' +
        '<a class="side-study-row" href="#/review?tab=mistakes"><span>错题</span><b>' + s.mistakes + '</b></a>' +
        '<a class="side-study-row" href="#/today"><span>覆盖率</span><b>' + (s.coverage == null ? '—' : s.coverage + '%') + '</b></a>' +
      '</div>' +
      '<div class="side-foot"><span class="side-demo">示例数据 · 交互原型</span>' +
        '<a class="nav-item' + (activeKey === 'settings' || activeKey === 'instance' ? ' is-active' : '') + '" href="#/settings">' + icon('settings') + '<span class="nav-label">设置</span></a></div>' +
    '</aside>';

  var crumb = ctx.crumb || [{ label: TITLES[activeKey] ? TITLES[activeKey][0] : '今天' }];
  var crumbHtml = crumb.map(function (c, i) {
    var last = i === crumb.length - 1;
    if (last) return '<span class="cur">' + esc(c.label) + '</span>';
    return (c.hash ? '<button type="button" data-go="' + c.hash + '">' + esc(c.label) + '</button>' : '<span>' + esc(c.label) + '</span>') + '<span class="sep">/</span>';
  }).join('');

  var top =
    '<header class="topbar">' +
      '<nav class="crumb" aria-label="位置">' + crumbHtml + '</nav>' +
      '<div class="od-spacer"></div>' +
      '<button class="icon-btn" type="button" id="btn-search" aria-label="快速跳转">' + icon('search') + '</button>' +
      '<button class="icon-btn" type="button" id="btn-theme" aria-label="切换主题">' + icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon') + '</button>' +
      '<button class="icon-btn" type="button" id="btn-account" aria-label="账户菜单"><span class="brand-mark" style="width:26px;height:26px;font-size:14px;border:0;background:var(--brand);color:var(--brand-contrast)">A</span></button>' +
    '</header>';

  var mobileTitle = crumb.length ? crumb[crumb.length - 1].label : '今天';
  var mobileTop =
    '<header class="mobile-top">' +
      '<a href="#/today" class="brand-mark" aria-label="回到今天">易</a>' +
      '<span class="mt-title">' + esc(mobileTitle) + '</span>' +
      '<button class="icon-btn" type="button" id="m-search" aria-label="快速跳转">' + icon('search') + '</button>' +
      '<button class="icon-btn" type="button" id="m-account" aria-label="账户菜单"><span class="brand-mark" style="width:28px;height:28px;font-size:15px">A</span></button>' +
    '</header>';

  var bottom = '<div class="bn-wrap"><nav class="bottomnav" aria-label="底部导航">' + NAV.map(function (n) {
    return '<a class="bn-item' + (n.key === activeKey ? ' is-active' : '') + '" href="' + n.hash + '"' + (n.key === activeKey ? ' aria-current="page"' : '') + '>' +
      icon(n.icon) + '<span>' + n.label + '</span></a>';
  }).join('') + '</nav></div>';

  shell.innerHTML =
    mobileTop + '<div class="app">' + side +
      '<div class="app-main">' + top + '<div class="content-wrap"><main class="content" id="main-content" tabindex="-1"></main></div></div>' +
    '</div>' + bottom;

  var accountItems = [
    { label: '设置', icon: 'settings', onClick: function () { EE.nav('#/settings'); } },
    { label: '学习档案', icon: 'chart', onClick: function () { EE.nav('#/diagnosis'); } },
    { sep: true },
    { label: '退出登录', icon: 'logout', danger: true, onClick: function () { EE.nav('#/login'); } }
  ];
  ['btn-account', 'm-account'].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.onclick = function () { openMenu(b, accountItems); };
  });
  ['btn-search', 'm-search'].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.onclick = function () { openSearch(b); };
  });
  var tb = document.getElementById('btn-theme');
  if (tb) tb.onclick = function () {
    var s = EE.S.settings;
    s.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyPreferences(); toast(s.theme === 'dark' ? '已切换到暗色' : '已切换到亮色'); renderShell(activeKey, ctx);
  };
  shell.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { EE.nav(b.dataset.go); }; });

  viewRoot = document.getElementById('main-content');
}

function openSearch(anchor) {
  openDialog({
    narrow: true, title: '快速跳转', eyebrow: '在所有页面之间跳转',
    body: '<div class="field"><label class="label" for="qs">去处</label><div class="search-box">' + icon('search') +
      '<input class="input" id="qs" placeholder="今天 / 题库 / 复习 / 模考 / 资料 / 设置" autocomplete="off"></div>' +
      '<p class="hint">这里只跳转页面，不搜索题目正文。</p></div>' +
      '<div id="qs-results" style="margin-top:12px"></div>',
    foot: '<button class="btn" type="button" data-close>关闭</button>',
    onMount: function (d) {
      var input = d.querySelector('#qs');
      var out = d.querySelector('#qs-results');
      function paint() {
        var v = input.value.trim();
        var all = [
          { label: '今天', hash: '#/today' }, { label: '题库', hash: '#/banks' },
          { label: '复习 · 待复习', hash: '#/review?tab=due' }, { label: '复习 · 错题', hash: '#/review?tab=mistakes' },
          { label: '复习 · 薄弱', hash: '#/review?tab=weak' }, { label: '复习 · 已排除', hash: '#/review?tab=excluded' },
          { label: '学习档案', hash: '#/diagnosis' }, { label: '模考', hash: '#/exams' },
          { label: '资料', hash: '#/notes' }, { label: '设置', hash: '#/settings' }, { label: '实例管理', hash: '#/instance' }
        ];
        var hits = all.filter(function (x) { return !v || x.label.indexOf(v) >= 0; });
        out.innerHTML = hits.length ? '<div class="list">' + hits.map(function (x) {
          return '<button class="list-row" type="button" data-h="' + x.hash + '"><span class="list-main"><span class="list-title">' + x.label + '</span></span>' + icon('arrow-right') + '</button>';
        }).join('') + '</div>' : '<p class="hint">没有匹配的页面。</p>';
        out.querySelectorAll('[data-h]').forEach(function (b) { b.onclick = function () { closeDialog(); EE.nav(b.dataset.h); }; });
      }
      input.oninput = paint; paint();
      input.onkeydown = function (e) { if (e.key === 'Enter') { var f = out.querySelector('[data-h]'); if (f) f.click(); } };
    }
  });
}

/* ------------------------------------------------------------- 页面渲染 --- */
var mountedView = null;
var lastPath = null;

/* 换页时把浮层关掉：对话框/抽屉属于上一页，不能跟着用户漂到下一页 */
function closeOverlays() {
  closeDialog(); closeDrawer(); closeMenu();
}

/* 全量重绘会换掉 DOM：搜索框每敲一个字就失焦是真实缺陷，不是渲染细节。
   这里在重绘前记住焦点元素（按 id）与光标位置，重绘后原样恢复。 */
function captureFocus() {
  var el = document.activeElement;
  if (!el || el === document.body || !el.id) return null;
  var snap = { id: el.id, start: null, end: null };
  try { if (typeof el.selectionStart === 'number') { snap.start = el.selectionStart; snap.end = el.selectionEnd; } } catch (e) {}
  return snap;
}
function restoreFocus(snap) {
  if (!snap) return;
  var el = document.getElementById(snap.id);
  if (!el) return;
  el.focus();
  if (snap.start != null && typeof el.setSelectionRange === 'function') {
    try { el.setSelectionRange(snap.start, snap.end); } catch (e) {}
  }
}

function render() {
  var ctx = parseHash();
  var segs = ctx.segs;
  var name = 'today', activeKey = 'today', crumb;
  var focusSnap = captureFocus();
  if (lastPath != null && lastPath !== ctx.path) closeOverlays();
  lastPath = ctx.path;

  if (mountedView && mountedView.unmount) { try { mountedView.unmount(); } catch (e) {} }
  mountedView = null;

  if (segs[0] === 'banks') {
    activeKey = 'banks';
    if (segs[2] === 'q') name = 'question';
    else if (segs.length >= 2) name = 'workspace';
    else name = 'banks';
  } else if (segs[0] === 'review') { activeKey = 'review'; name = 'review'; }
  else if (segs[0] === 'diagnosis') { activeKey = 'review'; name = 'diagnosis'; }
  else if (segs[0] === 'practice') { activeKey = 'today'; name = 'practice'; }
  else if (segs[0] === 'exams') { activeKey = 'exams'; name = 'exams'; }
  else if (segs[0] === 'exam') { activeKey = 'exams'; name = 'exam'; }
  else if (segs[0] === 'notes') { activeKey = 'notes'; name = 'notes'; }
  else if (segs[0] === 'settings') { activeKey = 'settings'; name = 'settings'; }
  else if (segs[0] === 'instance') { activeKey = 'instance'; name = 'instance'; }
  else if (segs[0] === 'login') { activeKey = 'login'; name = 'login'; }
  else if (segs[0] === 'forbidden') { activeKey = 'forbidden'; name = 'forbidden'; }

  var b = segs[1] ? EE.bank(segs[1]) : null;
  if (name === 'workspace') crumb = [{ label: '题库', hash: '#/banks' }, { label: b ? b.name : '题库' }];
  else if (name === 'question') crumb = [{ label: '题库', hash: '#/banks' }, { label: b ? b.name : '题库', hash: b ? '#/banks/' + b.id : null }, { label: '题目' }];
  else if (name === 'diagnosis') crumb = [{ label: '复习', hash: '#/review?tab=due' }, { label: '学习档案' }];
  else if (name === 'instance') crumb = [{ label: '设置', hash: '#/settings' }, { label: '实例管理' }];
  else if (name === 'practice') crumb = [{ label: '今天', hash: '#/today' }, { label: '练习' }];
  else if (name === 'exam') crumb = [{ label: '模考', hash: '#/exams' }, { label: '成绩报告' }];

  if (name === 'login') { renderLogin(); return; }
  if (name === 'practice' || (name === 'exam' && !ctx.query.report)) { renderFocus(name, ctx); return; }

  renderShell(activeKey, { crumb: crumb });
  var view = V[name];
  if (!view) { viewRoot.innerHTML = '<p>页面不存在</p>'; return; }
  viewRoot.innerHTML = view.render(ctx);
  mountedView = view;
  if (view.mount) view.mount(viewRoot, ctx);
  restoreFocus(focusSnap);
  document.title = (TITLES[activeKey] ? TITLES[activeKey][0] : '今天') + ' · 易考宝';
  if (!location.hash) location.replace('#/today');
  window.scrollTo(0, 0);
}
EE.render = render;

function renderLogin() {
  shell.innerHTML = '';
  var wrap = document.createElement('div');
  shell.appendChild(wrap);
  var view = V.login;
  wrap.innerHTML = view.render({ segs: ['login'], query: {} });
  mountedView = view;
  if (view.mount) view.mount(wrap, {});
}

/* 答题器与考场：脱离应用外壳，占满整屏 */
function renderFocus(name, ctx) {
  shell.innerHTML = '';
  var wrap = document.createElement('div');
  wrap.className = 'focus-host';
  shell.appendChild(wrap);
  var view = V[name];
  wrap.innerHTML = view.render(ctx);
  mountedView = view;
  if (view.mount) view.mount(wrap, ctx);
  window.scrollTo(0, 0);
}

/* --------------------------------------------------------------- 启动 --- */
function boot() {
  root = document.getElementById('app-root');
  shell = document.createElement('div');
  shell.id = 'shell';
  root.appendChild(shell);
  loadSettings();
  applyPreferences();
  window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { applyPreferences(); render(); });
  window.addEventListener('hashchange', render);
  render();
}
EE.boot = boot;
})(window);
