/* ==========================================================================
   EasyExam · 应用外壳 / 路由 / 通用浮层
   单页应用：所有页面共享同一套外壳与同一份领域状态，切换页面不再整页重载。
   本轮修正：主题切换不再重建空外壳；菜单按视口定位并支持键盘；抽屉与对话框
   分层退出且共享未保存判断；返回列表恢复滚动；搜索支持键盘与输入法组合。
   ========================================================================== */
(function (global) {
'use strict';

var EE = global.EE;
var S = EE.S;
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
  setTimeout(function () { el.style.opacity = '0'; el.style.transition = 'opacity 200ms'; setTimeout(function () { el.remove(); }, 220); }, 2600);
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

/* 设置持久化：外观为设备级；练习与 AI 偏好按账号分开；密钥永不写入 */
var SETTINGS_KEY = 'ee.settings.v4';
var VISUAL_KEYS = ['theme', 'palette', 'density', 'lang'];
var PERSONAL_KEYS = ['dailyBudget', 'newPerDay', 'showTimer', 'keyboard', 'judgeOnSelect',
  'aiConfigured', 'aiState', 'aiModel', 'aiBase', 'aiSearchConfigured', 'aiSearchState', 'aiSearchBase'];
function pick(obj, keys) { var out = {}; keys.forEach(function (k) { if (obj[k] !== undefined) out[k] = obj[k]; }); return out; }
function saveSettings() {
  if (EE.S.settings.aiKey) delete EE.S.settings.aiKey;
  var prev = read(SETTINGS_KEY, {}) || {};
  var byUser = prev.practiceByUser || {};
  if (S.currentUserId) byUser[S.currentUserId] = pick(S.settings, PERSONAL_KEYS);
  var payload = { visual: pick(S.settings, VISUAL_KEYS), practiceByUser: byUser };
  var ok = write(SETTINGS_KEY, payload);
  if (!ok) toast('这个环境不允许本地存储，设置只在本次会话有效');
  return ok;
}
EE.saveSettings = saveSettings;
function loadSettings() {
  var saved = read(SETTINGS_KEY, null);
  if (!saved || typeof saved !== 'object') return;
  if (saved.visual && typeof saved.visual === 'object') {
    VISUAL_KEYS.forEach(function (k) { if (saved.visual[k] !== undefined) S.settings[k] = saved.visual[k]; });
  }
  var byUser = saved.practiceByUser || {};
  if (S.currentUserId && byUser[S.currentUserId]) {
    PERSONAL_KEYS.forEach(function (k) { if (byUser[S.currentUserId][k] !== undefined) S.settings[k] = byUser[S.currentUserId][k]; });
    var acc = S.accounts[S.currentUserId];
    if (acc) acc.prefs = Object.assign(acc.prefs || {}, byUser[S.currentUserId]);
  }
}

/* ------------------------------------------------------------- 对话框 --- */
var dialogOnCancel = null;
function openDialog(opts) {
  var dlg = document.getElementById('ee-dialog');
  if (dlg.open) closeDialog(true);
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
  dialogOnCancel = opts.onCancel || null;
  if (!dlg.open) dlg.showModal();
  dlg.querySelectorAll('[data-close]').forEach(function (b) {
    b.onclick = function () {
      if (opts.guardClose && opts.guardClose() === false) return;
      closeDialog(); if (opts.onCancel) opts.onCancel();
    };
  });
  if (opts.onMount) opts.onMount(dlg);
  dlg.oncancel = function (e) {
    if (opts.guardClose && opts.guardClose() === false) { if (e) e.preventDefault(); return; }
    if (dialogOnCancel) dialogOnCancel();
  };
  var first = dlg.querySelector('.dlg-body input, .dlg-body select, .dlg-body textarea, .dlg-body button, .dlg-foot .btn-primary, .dlg-foot .btn-danger-solid');
  if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 30);
}
function closeDialog(force) {
  var d = document.getElementById('ee-dialog');
  if (d && d.open) d.close();
  dialogOnCancel = null;
}
EE.openDialog = openDialog; EE.closeDialog = closeDialog;

/* 正文按文本渲染：调用方会拼进用户名、题库名等动态内容，不能当 HTML 解释 */
function confirmDialog(opts) {
  openDialog({
    narrow: true,
    eyebrow: opts.eyebrow,
    title: opts.title,
    body: '<p style="margin:0;color:var(--ink-2);font-size:var(--fs-sm);line-height:1.7;white-space:pre-wrap">' + esc(opts.body) + '</p>',
    foot: '<button class="btn" type="button" data-close>取消</button>' +
      '<button class="btn ' + (opts.danger ? 'btn-danger-solid' : 'btn-primary') + '" type="button" id="dlg-confirm">' + esc(opts.confirm || '确定') + '</button>',
    onMount: function (d) {
      d.querySelector('#dlg-confirm').onclick = function () { closeDialog(); opts.onConfirm(); };
    },
    onCancel: opts.onCancel
  });
}
EE.confirmDialog = confirmDialog;

/* --------------------------------------------------------------- 抽屉 --- */
var drawerGuard = null, drawerDirty = null, drawerReturnFocus = null;
function openDrawer(opts) {
  var scrim = document.getElementById('ee-scrim');
  var dr = document.getElementById('ee-drawer');
  if (!dr.hidden) closeDrawer(true);
  drawerGuard = opts.guard || null;
  drawerDirty = opts.isDirty || null;
  drawerReturnFocus = document.activeElement;
  scrim.hidden = false;
  var titleId = 'drawer-title-' + Math.random().toString(36).slice(2, 8);
  dr.innerHTML =
    '<div class="drawer-head"><h2 class="dlg-title" id="' + titleId + '">' + esc(opts.title) + '</h2>' +
      '<button class="icon-btn" type="button" id="dr-close" aria-label="关闭">' + icon('x') + '</button></div>' +
    '<div class="drawer-body">' + (opts.body || '') + '</div>' +
    (opts.foot ? '<div class="drawer-foot">' + opts.foot + '</div>' : '');
  dr.setAttribute('role', 'dialog');
  dr.setAttribute('aria-modal', 'true');
  dr.setAttribute('aria-labelledby', titleId);
  dr.hidden = false;
  document.getElementById('dr-close').onclick = function () { closeDrawer(); };
  scrim.onclick = function () { closeDrawer(); };
  document.addEventListener('keydown', overlayEsc);
  document.addEventListener('keydown', drawerTrap, true);
  if (opts.onMount) opts.onMount(dr);
  setTimeout(function () { focusFirst(dr); }, 20);
}
function focusFirst(container) {
  var f = container.querySelector('input:not([type=hidden]),select,textarea,button,[href],.chip');
  if (f) { try { f.focus(); } catch (e) {} }
}
function drawerTrap(e) {
  if (e.key !== 'Tab') return;
  var dr = document.getElementById('ee-drawer');
  if (!dr || dr.hidden) return;
  var dlg = document.getElementById('ee-dialog');
  if (dlg && dlg.open) return;
  var list = dr.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
  if (!list.length) return;
  var first = list[0], last = list[list.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}
function closeDrawer(force) {
  var dr = document.getElementById('ee-drawer');
  if (!dr || dr.hidden) return;
  if (!force && drawerGuard) {
    var ok = drawerGuard();
    if (ok === false) return;
  }
  dr.hidden = true;
  document.getElementById('ee-scrim').hidden = true;
  dr.innerHTML = '';
  document.removeEventListener('keydown', overlayEsc);
  document.removeEventListener('keydown', drawerTrap, true);
  drawerGuard = null; drawerDirty = null;
  if (drawerReturnFocus && document.body.contains(drawerReturnFocus)) { try { drawerReturnFocus.focus(); } catch (e) {} }
  drawerReturnFocus = null;
}
function overlayEsc(e) {
  if (e.key !== 'Escape') return;
  var dlg = document.getElementById('ee-dialog');
  if (dlg && dlg.open) return;                 /* 对话框自己处理 Esc，只关最上层 */
  if (document.getElementById('ee-menu')) { closeMenu(true); return; }
  var dr = document.getElementById('ee-drawer');
  if (dr && !dr.hidden) { e.preventDefault(); closeDrawer(); }
}
EE.openDrawer = openDrawer; EE.closeDrawer = closeDrawer;
EE.forceCloseDrawer = function () { closeDrawer(true); };
EE.drawerIsDirty = function () { return !!(drawerDirty && drawerDirty()); };
EE.requestDiscard = function (action) {
  confirmDialog({
    title: '放弃未保存的修改？', eyebrow: '还有内容没有保存',
    body: '继续离开会丢掉当前抽屉里的修改。你可以先取消，回到抽屉里保存。',
    confirm: '放弃并离开', danger: true,
    onConfirm: action
  });
};

/* ----------------------------------------------------------------- 菜单 --- */
var menuAnchor = null;
function openMenu(anchor, items) {
  closeMenu(false);
  var m = document.createElement('div');
  m.className = 'menu'; m.id = 'ee-menu'; m.setAttribute('role', 'menu');
  m.innerHTML = items.map(function (it, i) {
    if (it.sep) return '<div class="menu-sep" role="separator"></div>';
    return '<button class="menu-item' + (it.danger ? ' danger' : '') + '" type="button" role="menuitem" data-i="' + i + '">' +
      (it.icon ? icon(it.icon) : '') + '<span>' + esc(it.label) + '</span></button>';
  }).join('');
  document.body.appendChild(m);
  menuAnchor = anchor;
  positionMenu(m, anchor);
  m.querySelectorAll('[data-i]').forEach(function (b) {
    b.onclick = function () { closeMenu(false); var it = items[+b.dataset.i]; if (it.onClick) it.onClick(); };
  });
  m.onkeydown = function (e) {
    var nodes = Array.prototype.slice.call(m.querySelectorAll('.menu-item'));
    var idx = nodes.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); nodes[(idx + 1 + nodes.length) % nodes.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); nodes[(idx - 1 + nodes.length) % nodes.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); nodes[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); nodes[nodes.length - 1].focus(); }
    else if (e.key === 'Tab') { closeMenu(false); }
  };
  setTimeout(function () { var f = m.querySelector('.menu-item'); if (f) f.focus(); }, 20);
  setTimeout(function () {
    document.addEventListener('click', outsideMenu, true);
    window.addEventListener('resize', onMenuViewport, true);
    window.addEventListener('scroll', onMenuViewport, true);
  }, 0);
  function outsideMenu(e) { if (!m.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) closeMenu(false); }
  function onMenuViewport() { if (!document.getElementById('ee-menu')) return; closeMenu(false); }
  m._outside = outsideMenu; m._viewport = onMenuViewport;
}
function positionMenu(m, anchor) {
  var r = anchor.getBoundingClientRect();
  var mw = m.offsetWidth, mh = m.offsetHeight;
  var gap = 4, pad = 8;
  var left = r.right - mw;
  if (left < pad) left = Math.min(r.left, innerWidth - mw - pad);
  if (left + mw > innerWidth - pad) left = innerWidth - mw - pad;
  if (left < pad) left = pad;
  var top = r.bottom + gap;
  if (top + mh > innerHeight - pad) top = r.top - mh - gap;
  if (top < pad) top = Math.min(innerHeight - mh - pad, r.bottom + gap);
  if (top < pad) top = pad;
  m.style.position = 'fixed';
  m.style.top = top + 'px';
  m.style.left = left + 'px';
  m.style.maxHeight = Math.max(120, innerHeight - pad * 2) + 'px';
  m.style.overflowY = 'auto';
}
function closeMenu(restoreFocus) {
  var m = document.getElementById('ee-menu');
  if (!m) return;
  if (m._outside) document.removeEventListener('click', m._outside, true);
  if (m._viewport) { window.removeEventListener('resize', m._viewport, true); window.removeEventListener('scroll', m._viewport, true); }
  m.remove();
  if (restoreFocus && menuAnchor && document.body.contains(menuAnchor)) { try { menuAnchor.focus(); } catch (e) {} }
  menuAnchor = null;
}
EE.openMenu = openMenu; EE.closeMenu = closeMenu;

/* ------------------------------------------------------------- 路由解析 --- */
function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
function parseHash() {
  var raw = location.hash.replace(/^#/, '') || '/today';
  var qi = raw.indexOf('?');
  var path = qi >= 0 ? raw.slice(0, qi) : raw;
  var query = {};
  if (qi >= 0) raw.slice(qi + 1).split('&').forEach(function (kv) {
    if (!kv) return;
    var p = kv.split('=');
    query[safeDecode(p[0])] = safeDecode(p[1] || '');
  });
  var segs = path.split('/').filter(Boolean).map(safeDecode);
  return { path: path, segs: segs, query: query };
}
EE.parseHash = parseHash;
EE.nav = function (hash) {
  if (!hash) return;
  var next = String(hash).replace(/^#+/, '');
  if (!next) next = '/today';
  var cur = location.hash.replace(/^#/, '');
  if (cur === next) { render(); return; }
  navIntent = 'push';
  location.hash = '#' + next;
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
  login: ['登录', ''], forbidden: ['无法访问', ''], diagnosis: ['学习档案', '复习 / 学习档案'],
  question: ['题目', ''], workspace: ['题库工作区', ''], practice: ['练习', ''], exam: ['考场', ''],
  notFound: ['页面不存在', '']
};

/* 界面语言：只翻译产品自己的文案；题干、选项、解析、笔记正文等用户内容不动。
   设置页在拼接时调用 EE.t，其他页面在挂载后按精确文案替换文本节点。 */
var EN = {
  '今天': 'Today', '题库': 'Banks', '复习': 'Review', '模考': 'Exams', '资料': 'Notes', '设置': 'Settings',
  '实例管理': 'Instance', '学习': 'Study', '学习状态': 'Study status', '今日待复习': 'Due today',
  '错题': 'Mistakes', '覆盖率': 'Coverage', '私人学习档案': 'Personal study archive', '易考宝': 'EasyExam',
  '示例数据 · 交互原型': 'Demo data · interactive prototype', '主导航': 'Main navigation',
  '产品区域': 'Product areas', '位置': 'Location', '底部导航': 'Bottom navigation',
  '账户菜单': 'Account menu', '搜索题目、题库、资料': 'Search questions, banks and notes',
  '切换主题': 'Toggle theme', '搜索': 'Search', '回到今天': 'Back to today', '学习档案': 'Study profile',
  '开始练习': 'Start practice', '自主练习': 'Free practice', '去模考': 'Go to exams',
  '再加练一些': 'Practice more', '继续上次': 'Resume', '放弃这份': 'Abandon this session',
  '回到复习': 'Back to review', '关闭': 'Close', '取消': 'Cancel', '保存': 'Save', '删除': 'Delete',
  '编辑': 'Edit', '全部': 'All', '正常': 'Active', '已禁用': 'Disabled', '导出': 'Export', '导入': 'Import',
  '新建': 'New', '保存更改': 'Save changes', '提交': 'Submit', '开始': 'Start', '继续': 'Continue',
  '退出': 'Sign out', '退出登录': 'Sign out', '切换示例账号': 'Switch demo account', '当前': 'Current',
  '我': 'Me', '题目': 'Question', '练习': 'Practice', '考场': 'Exam room', '成绩报告': 'Score report',
  '题库工作区': 'Bank workspace', '页面不存在': 'Page not found', '无法访问': 'No access',
  '登录': 'Sign in', '实例': 'Instance', '外观': 'Appearance', '账户与安全': 'Account & security',
  '关于与数据': 'About & data', 'AI 辅助': 'AI assistance', '主题': 'Theme', '配色': 'Accent',
  '密度': 'Density', '语言': 'Language', '标准': 'Standard', '紧凑': 'Compact', '亮色': 'Light',
  '暗色': 'Dark', '跟随系统': 'System', '墨绿': 'Ink green', '砖红': 'Brick',
  '每日预算': 'Daily budget', '每日新题上限': 'Daily new-question cap', '评级': 'Rating',
  '作答时': 'While answering', '显示计时': 'Show timer', '键盘快捷键': 'Keyboard shortcuts',
  '选择即判定': 'Judge on selection', '模型接入': 'Model access', '独立搜索服务': 'Search service',
  'AI 草稿审核': 'AI draft review', '当前账号': 'Current account', '修改密码': 'Change password',
  '登录设备': 'Signed-in devices', '演示数据': 'Demo data', '关于这个原型': 'About this prototype',
  '导出当前账号数据': "Export this account's data", '已保存 · 未验证': 'Saved · unverified',
  '未配置': 'Not configured', '配置有误': 'Invalid configuration', '测试中': 'Testing',
  '采纳为新题': 'Adopt as question', '忽略': 'Dismiss', '导出 JSON': 'Export JSON',
  '先看看里面有什么': 'Preview contents', '进入实例管理': 'Open instance management',
  '重置演示数据与偏好': 'Reset demo data and preferences', '保存并校验': 'Save and validate',
  '测试连接': 'Test connection', '清除已保存状态': 'Clear saved state',
  '用示例默认值': 'Use example defaults', '保存并测试': 'Save and test', '服务地址': 'Service URL',
  '模型': 'Model', 'API 密钥': 'API key', '搜索服务地址': 'Search service URL',
  '当前密码': 'Current password', '新密码': 'New password', '再输一次': 'Repeat new password',
  '版本': 'Version', '方向': 'Direction', '数据': 'Data', '不包含': 'Not included',
  '主题、配色、密度、语言': 'Theme, accent, density, language',
  '每日预算、新题上限、键盘与计时': 'Budget, new-question cap, keyboard and timer',
  '模型、搜索服务与草稿审核': 'Model, search service and draft review',
  '改密、设备、示例数据': 'Password, devices, demo data',
  '版本、导出、隐私': 'Version, export, privacy',
  '外观偏好保存在这台设备；练习与 AI 偏好属于当前账号。': 'Visual preferences stay on this device; practice and AI preferences belong to the current account.',
  '只改强调色，不改纸与墨': 'Changes the accent only, not paper or ink',
  '影响列表与表单的间距': 'Affects spacing in lists and forms',
  '只限制推荐量，不限制记录': 'Limits recommendations only, never records',
  '只影响新题进入队列的数量。0 表示不主动放入新题；回显保持 0，不会弹回默认值。': 'Only affects how many new questions enter the queue. 0 means no new questions; the field keeps 0 instead of snapping back.',
  '在题目页与答题反馈的「AI 补充」区域出现：补充解析、追问、核查证据、变式题与个人解析。它不改判分、不改评级、不改学习状态。': 'Appears only in the AI block on question and feedback pages: extra explanations, follow-ups, evidence checks, variants and personal notes. It never changes grading, ratings or study state.',
  '示例账号': 'Demo account', '示例数据，会真实保存到本轮会话': 'Demo data, saved for this session',
  '回到设置': 'Back to settings', '回到登录页': 'Back to sign-in',
  '最近在进步吗': 'Improving lately?', '哪里在拖': 'What is holding you back',
  '展开完整分析': 'Show full analysis', '收起完整分析': 'Hide full analysis',
  '知识点标签': 'Knowledge tags', '练习记录': 'Practice history', '模考记录': 'Exam history',
  '再答对 2 次后自动清除，但卡片继续按到期复习。': 'Clears after 2 more correct answers; the card keeps its due schedule.',
  '到期': 'Due', '薄弱': 'Weak', '已排除': 'Excluded', '待复习': 'Due review', '新题': 'New',
  '开始该库专项': 'Practice this bank', '做这道': 'Do this one', '恢复练习': 'Restore practice',
  '专项练这': 'Practice these', '查看题目': 'View question', '当前到期': 'Due now',
  '累计作答次数': 'Total attempts', '历史客观正确率': 'Objective accuracy', '今日到期完成率': 'Due completion today',
  '未清除错题': 'Unresolved mistakes', '累计答错次数': 'Wrong answers (total)', '主观未判分作答': 'Ungraded subjective attempts',
  '累计学习时长（练习 + 模考）': 'Study time (practice + exams)', '平均每题用时': 'Average time per question',
  '全部题库': 'All banks', '全部错因': 'All causes', '批量恢复练习': 'Restore selected',
  '专项练所选': 'Practice selected', '全选当前结果': 'Select all results',
  '自动评级为主': 'Auto rating by default', '今日': 'Today', '近 7 天': 'Last 7 days',
  '前 7 天': 'Previous 7 days', '正确率': 'Accuracy', '得分率': 'Score rate', '用时': 'Time',
  '已答': 'Answered', '答对': 'Correct', '未判分': 'Ungraded', '记录': 'Recorded', '报告': 'Report',
  '纳入': 'Recorded', '未纳入': 'Not recorded', '回看': 'Review', '已放弃': 'Abandoned',
  '没有其他设备。': 'No other devices.', '搜索用户名': 'Search usernames', '开放注册': 'Registration open',
  '关闭注册': 'Registration closed', '账号': 'Accounts', '注册': 'Registration',
  '学习记录彼此隔离，管理员也看不到别人做过什么题。': 'Study records are isolated; even admins cannot see what anyone practiced.',
  '当前账号不是实例管理员，不显示实例管理入口。': 'This account is not an instance admin, so the instance entry is hidden.'
};
var EN_PATTERNS = [
  [/^第 (\d+) 题 · 共 (\d+) 题$/, 'Question $1 of $2'],
  [/^共 (\d+) 题$/, '$1 questions'],
  [/^共 (\d+) 题 · 约 (\d+) 分钟$/, '$1 questions · about $2 min'],
  [/^已选 (\d+) 题$/, '$1 selected'],
  [/^共 (\d+) 条$/, '$1 records'],
  [/^(\d+) 题$/, '$1 questions'],
  [/^(.+) · (\d+) 题$/, '$1 · $2 questions'],
  [/^约 (\d+) 分钟$/, 'about $1 min'],
  [/^近 7 天(.*)$/, 'Last 7 days$1'],
  [/^显示全部$/, 'Show all'],
  [/^显示最近 (\d+) 条$/, 'Showing latest $1']
];
function t(text) {
  if (!text || S.settings.lang !== 'en') return text;
  if (EN[text] != null) return EN[text];
  for (var i = 0; i < EN_PATTERNS.length; i++) {
    if (EN_PATTERNS[i][0].test(text)) return text.replace(EN_PATTERNS[i][0], EN_PATTERNS[i][1]);
  }
  return text;
}
EE.t = t;
var SKIP_I18N = '.q-stem,.opt,.opt-list,.expl-body,.notes-body,.note-body,.markdown,.list-title,.answer-line,.mono,textarea';
function translateTree(node) {
  if (!node || S.settings.lang !== 'en') return;
  var walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, null);
  var pending = [], n;
  while ((n = walker.nextNode())) {
    if (n.parentElement && n.parentElement.closest(SKIP_I18N)) continue;
    var raw = n.nodeValue, key = raw.trim();
    if (!key) continue;
    var val = t(key);
    if (val !== key) pending.push([n, raw, val]);
  }
  pending.forEach(function (p) { p[0].nodeValue = p[1].replace(p[1].trim(), p[2]); });
  node.querySelectorAll('[placeholder],[aria-label],[title],[data-tip]').forEach(function (el) {
    if (el.closest(SKIP_I18N)) return;
    ['placeholder', 'aria-label', 'title', 'data-tip'].forEach(function (a) {
      var v = el.getAttribute(a);
      if (v && EN[v] != null) el.setAttribute(a, EN[v]);
    });
  });
}
EE.translateTree = translateTree;

function sectionCount(kind) {
  var s = EE.summary();
  if (kind === 'banks') return S.banks.filter(function (b) { return !b.archived && EE.canAccess(b); }).length;
  if (kind === 'review') return s.due;
  return null;
}

function renderShell(activeKey, ctx) {
  var s = EE.summary();
  var counts = { banks: sectionCount('banks'), review: s.due };

  var sideNav = NAV.map(function (n) {
    var c = counts[n.key];
    return '<a class="nav-item' + (n.key === activeKey ? ' is-active' : '') + '" href="' + n.hash + '"' + (n.key === activeKey ? ' aria-current="page"' : '') + '>' +
      icon(n.icon) + '<span class="nav-label">' + t(n.label) + '</span>' +
      (c != null ? '<span class="nav-count">' + c + '</span>' : '') + '</a>';
  }).join('');

  var side =
    '<aside class="sidebar" aria-label="主导航">' +
      '<a class="side-brand" href="#/today" aria-label="易考宝 · 回到今天">' +
        '<span class="brand-mark" aria-hidden="true">易</span>' +
        '<span><span class="brand-name">易考宝</span><span class="brand-sub">私人学习档案</span></span>' +
      '</a>' +
      '<nav class="side-nav" aria-label="产品区域"><span class="side-group-label">' + t('学习') + '</span>' + sideNav + '</nav>' +
      '<div class="side-study"><span class="side-study-label">' + t('学习状态') + '</span>' +
        '<a class="side-study-row" href="#/review?tab=due"><span>' + t('今日待复习') + '</span><b>' + s.due + '</b></a>' +
        '<a class="side-study-row" href="#/review?tab=mistakes"><span>' + t('错题') + '</span><b>' + s.mistakes + '</b></a>' +
        '<a class="side-study-row" href="#/today"><span>' + t('覆盖率') + '</span><b>' + (s.coverage == null ? '—' : s.coverage + '%') + '</b></a>' +
      '</div>' +
      '<div class="side-foot"><span class="side-demo">' + t('示例数据 · 交互原型') + '</span>' +
        '<a class="nav-item' + (activeKey === 'settings' || activeKey === 'instance' ? ' is-active' : '') + '" href="#/settings">' + icon('settings') + '<span class="nav-label">' + t('设置') + '</span></a></div>' +
    '</aside>';

  var crumb = ctx.crumb || [{ label: TITLES[activeKey] ? TITLES[activeKey][0] : '今天' }];
  var crumbHtml = crumb.map(function (c, i) {
    var last = i === crumb.length - 1;
    var label = esc(t(c.label));
    if (last) return '<span class="cur">' + label + '</span>';
    return (c.hash ? '<button type="button" data-go="' + c.hash + '">' + label + '</button>' : '<span>' + label + '</span>') + '<span class="sep">/</span>';
  }).join('');

  var u = EE.currentUser ? EE.currentUser() : null;
  var mark = u ? String(u.name).replace(/^accept_/, '').charAt(0).toUpperCase() : '?';
  var top =
    '<header class="topbar">' +
      '<nav class="crumb" aria-label="位置">' + crumbHtml + '</nav>' +
      '<div class="od-spacer"></div>' +
      '<button class="icon-btn" type="button" id="btn-search" aria-label="搜索题目、题库、资料">' + icon('search') + '</button>' +
      '<button class="icon-btn" type="button" id="btn-theme" aria-label="切换主题">' + icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon') + '</button>' +
      '<button class="icon-btn" type="button" id="btn-account" aria-label="账户菜单"><span class="user-avatar" title="' + esc(u ? u.name : '') + '">' + esc(mark) + '</span></button>' +
    '</header>';

  var mobileTitle = crumb.length ? t(crumb[crumb.length - 1].label) : t('今天');
  var mobileTop =
    '<header class="mobile-top">' +
      '<a href="#/today" class="brand-mark" aria-label="' + t('回到今天') + '">易</a>' +
      '<span class="mt-title">' + esc(mobileTitle) + '</span>' +
      '<button class="icon-btn" type="button" id="m-search" aria-label="' + t('搜索') + '">' + icon('search') + '</button>' +
      '<button class="icon-btn" type="button" id="m-account" aria-label="' + t('账户菜单') + '"><span class="user-avatar" title="' + esc(u ? u.name : '') + '">' + esc(mark) + '</span></button>' +
    '</header>';

  var bottom = '<div class="bn-wrap"><nav class="bottomnav" aria-label="' + t('底部导航') + '">' + NAV.map(function (n) {
    return '<a class="bn-item' + (n.key === activeKey ? ' is-active' : '') + '" href="' + n.hash + '"' + (n.key === activeKey ? ' aria-current="page"' : '') + '>' +
      icon(n.icon) + '<span>' + t(n.label) + '</span></a>';
  }).join('') + '</nav></div>';

  shell.innerHTML =
    mobileTop + '<div class="app">' + side +
      '<div class="app-main">' + top + '<div class="content-wrap"><main class="content" id="main-content" tabindex="-1"></main></div></div>' +
    '</div>' + bottom;

  var accountItems = [
    { label: t('切换示例账号'), icon: 'users', onClick: function () { openAccountSwitch(); } },
    { label: t('设置'), icon: 'settings', onClick: function () { EE.nav('#/settings'); } },
    { label: t('学习档案'), icon: 'chart', onClick: function () { EE.nav('#/diagnosis'); } },
    { sep: true },
    { label: t('退出登录'), icon: 'logout', danger: true, onClick: function () { EE.signOut(); } }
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
  if (tb) tb.onclick = toggleTheme;
  shell.querySelectorAll('[data-go]').forEach(function (b) {
    b.onclick = function () { guardNavigate(b.dataset.go); };
  });
  translateTree(shell);

  viewRoot = document.getElementById('main-content');
}

/* 切换账号：清掉上一个账号的页内上下文，再按新账号重新渲染。
   领域数据已经由 switchUser 换过容器；这里只清 UI 状态，避免看到别人的筛选、草稿或滚动位置。 */
function resetForAccount() {
  closeOverlays(true);
  Object.keys(V).forEach(function (k) {
    if (V[k] && typeof V[k].reset === 'function') { try { V[k].reset(); } catch (e) {} }
  });
  Object.keys(scrollPositions).forEach(function (k) { delete scrollPositions[k]; });
  scrollPositions = {};
  lastPath = null;
  lastFocusKey = '';
  navIntent = 'push';
  if (EE.C && typeof EE.C.reset === 'function') { try { EE.C.reset(); } catch (e) {} }
}
EE.resetForAccount = resetForAccount;

function toggleTheme() {
  var s = S.settings;
  s.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyPreferences();
  saveSettings();
  var b = document.getElementById('btn-theme');
  if (b) b.innerHTML = icon(s.theme === 'dark' ? 'sun' : 'moon');
  toast(s.theme === 'dark' ? '已切换到暗色' : '已切换到亮色');
}

function openAccountSwitch() {
  var users = S.users.filter(function (u) { return u.status === '正常'; });
  var cur = EE.currentUser();
  openDialog({
    title: '切换示例账号', eyebrow: '权限与个人数据随之切换', narrow: true,
    body: '<div class="list" style="margin-top:4px">' + users.map(function (u) {
      return '<button class="list-row" type="button" data-user="' + u.id + '"><span class="list-main">' +
        '<span class="list-title" style="font-weight:400">' + esc(String(u.name).replace(/^accept_/, '')) + (cur && cur.id === u.id ? ' <span class="tag plain">当前</span>' : '') + '</span>' +
        '<span class="list-meta">' + esc(u.role) + ' · 正常</span></span>' + icon('arrow-right') + '</button>';
    }).join('') + '</div>',
    foot: '<button class="btn" type="button" data-close>关闭</button>',
    onMount: function (d) {
      d.querySelectorAll('[data-user]').forEach(function (b) {
        b.onclick = function () {
          closeDialog();
          EE.switchUser(b.dataset.user);
          EE.nav('#/today');
        };
      });
    }
  });
}
EE.openAccountSwitch = openAccountSwitch;

function guardNavigate(hash) {
  if (EE.drawerIsDirty()) {
    EE.requestDiscard(function () { EE.forceCloseDrawer(); EE.nav(hash); });
    return;
  }
  EE.nav(hash);
}
EE.guardNavigate = guardNavigate;

/* 全局拦截链接：抽屉有未保存内容时先确认，不让路由直接换页 */
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a[href^="#/"]');
  if (!a || !EE.drawerIsDirty()) return;
  e.preventDefault();
  EE.requestDiscard(function () { EE.forceCloseDrawer(); EE.nav(a.getAttribute('href')); });
}, true);

/* 全局搜索：查有权访问的题目、题库、资料，以及常用命令。
   排除的题仍可搜索；输入法组合期间不跳转；上下键选择、Enter 执行。 */
function openSearch(anchor) {
  var commands = [
    { label: '开始今天的学习', kind: '命令', run: function () { EE.nav('#/today'); } },
    { label: '自主练习', kind: '命令', run: function () { closeDialog(); if (EE.C && EE.C.openStartPanel) EE.C.openStartPanel(); } },
    { label: '复习 · 待复习', kind: '命令', run: function () { EE.nav('#/review?tab=due'); } },
    { label: '复习 · 错题', kind: '命令', run: function () { EE.nav('#/review?tab=mistakes'); } },
    { label: '复习 · 薄弱', kind: '命令', run: function () { EE.nav('#/review?tab=weak'); } },
    { label: '复习 · 已排除', kind: '命令', run: function () { EE.nav('#/review?tab=excluded'); } },
    { label: '学习档案', kind: '命令', run: function () { EE.nav('#/diagnosis'); } },
    { label: '模考中心', kind: '命令', run: function () { EE.nav('#/exams'); } },
    { label: '设置', kind: '命令', run: function () { EE.nav('#/settings'); } }
  ];
  openDialog({
    wide: true, title: '搜索', eyebrow: '题目 · 题库 · 资料 · 命令',
    body: '<div class="field"><label class="label" for="qs">关键词</label><div class="search-box">' + icon('search') +
      '<input class="input" id="qs" placeholder="题干关键字、题库名、资料标题，或输入命令" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="qs-results"></div></div>' +
      '<div id="qs-results" style="margin-top:12px"></div>',
    foot: '<button class="btn" type="button" data-close>关闭</button>',
    onMount: function (d) {
      var input = d.querySelector('#qs'), out = d.querySelector('#qs-results');
      var active = 0, total = 0;
      function hit(label, meta, hash, kind, run, tag) {
        return '<button class="list-row search-hit" type="button" data-h="' + esc(hash || '') + '" data-run="' + (run ? '1' : '') + '"><span class="list-main">' +
          '<span class="list-title" style="font-weight:400">' + esc(label) + '</span>' +
          '<span class="list-meta">' + esc(kind) + (meta ? ' · ' + esc(meta) : '') + (tag ? ' · ' + esc(tag) : '') + '</span></span>' + icon('arrow-right') + '</button>';
      }
      function paint(resetActive) {
        var v = input.value.trim().toLowerCase();
        var groups = [];
        var qHits = S.questions.filter(function (x) {
          var b = EE.bank(x.bank);
          if (!b || !EE.canAccess(b)) return false;
          return !v || x.stem.toLowerCase().indexOf(v) >= 0 || x.tags.join(' ').toLowerCase().indexOf(v) >= 0 || x.chapter.toLowerCase().indexOf(v) >= 0;
        }).slice(0, 8);
        if (qHits.length) groups.push({ title: '题目', rows: qHits.map(function (x) {
          var s = EE.stateFor(x.id);
          var tag = s.excluded ? '已排除' : x.archived ? '已归档' : '';
          return hit(x.stem, x.chapter + ' · ' + (EE.bank(x.bank) || {}).name, '#/banks/' + x.bank + '/q/' + x.id, '题目', null, tag);
        }) });
        var bHits = S.banks.filter(function (b) { return EE.canAccess(b) && (!v || b.name.toLowerCase().indexOf(v) >= 0 || b.subject.toLowerCase().indexOf(v) >= 0); }).slice(0, 5);
        if (bHits.length) groups.push({ title: '题库', rows: bHits.map(function (b) { return hit(b.name, b.subject + ' · ' + EE.bankCounts(b).mine + ' 题可练', '#/banks/' + b.id, '题库', null, b.archived ? '已归档' : ''); }) });
        var nHits = S.notes.filter(function (n) { return !v || (n.title + n.body).toLowerCase().indexOf(v) >= 0; }).slice(0, 5);
        if (nHits.length) groups.push({ title: '资料', rows: nHits.map(function (n) { return hit(n.title, n.type, '#/notes/' + n.id, '资料'); }) });
        var cHits = commands.filter(function (c) { return !v || c.label.toLowerCase().indexOf(v) >= 0; }).slice(0, 6);
        if (cHits.length) groups.push({ title: '命令', rows: cHits.map(function (c) { return hit(c.label, '', '', c.kind, c.run); }) });
        out.innerHTML = groups.length ? groups.map(function (g) {
          return '<div class="section-head" style="margin-top:10px"><span class="expl-label">' + esc(g.title) + '</span></div><div class="list">' + g.rows.join('') + '</div>';
        }).join('') : '<p class="hint">没有匹配的题目、题库或资料。</p>';
        var hits = out.querySelectorAll('.search-hit');
        total = hits.length;
        if (resetActive) active = 0;
        if (active >= total) active = Math.max(0, total - 1);
        hits.forEach(function (b, i) {
          b.classList.toggle('is-active', i === active);
          b.onmouseenter = function () { active = i; paint(false); };
          b.onclick = function () {
            closeDialog();
            if (b.dataset.run) { var c = cHits[Array.prototype.indexOf.call(hits, b) - (total - cHits.length)]; if (c) { c.run(); return; } }
            var hash = b.dataset.h;
            if (hash) guardNavigate(hash);
          };
        });
      }
      input.oninput = function () { paint(true); };
      input.oncompositionstart = function () { input._composing = true; };
      input.oncompositionend = function () { input._composing = false; paint(true); };
      input.onkeydown = function (e) {
        if (e.isComposing || e.keyCode === 229 || input._composing) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(total - 1, active + 1); paint(false); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); paint(false); }
        else if (e.key === 'Enter') {
          e.preventDefault();
          var hits = out.querySelectorAll('.search-hit');
          if (hits[active]) hits[active].click();
        }
      };
      paint(true);
      setTimeout(function () { input.focus(); }, 40);
    }
  });
}

/* ------------------------------------------------------------- 页面渲染 --- */
var mountedView = null;
var lastPath = null;
var navIntent = 'push';
var scrollPositions = {};
var lastFocusKey = null;

function closeOverlays(force) {
  closeDialog(true); closeDrawer(!!force); closeMenu(false);
}
EE.closeAllOverlays = function () { closeDialog(true); closeDrawer(true); closeMenu(false); };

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

function resolveRoute(ctx) {
  var segs = ctx.segs;
  var name = 'today', activeKey = 'today', crumb;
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
  else if (segs.length) { name = 'notFound'; }
  return { name: name, activeKey: activeKey };
}

function render() {
  EE.autoSettleExpiredExams();
  var ctx = parseHash();
  var segs = ctx.segs;
  var route = resolveRoute(ctx);
  var name = route.name, activeKey = route.activeKey, crumb;
  var focusSnap = captureFocus();
  var scrollY = window.scrollY;
  var prevPath = lastPath;
  var pathChanged = prevPath != null && prevPath !== ctx.path;
  var key = ctx.path + (Object.keys(ctx.query).length ? '?' + JSON.stringify(ctx.query) : '');
  if (prevPath != null) scrollPositions[prevPath] = scrollY;
  if (pathChanged) closeOverlays(true);
  lastPath = ctx.path;

  if (!S.signedIn && name !== 'login') { location.replace('#/login'); return; }
  if (S.signedIn && !EE.currentUser() && name !== 'login') { location.replace('#/login'); return; }

  if (mountedView && mountedView.unmount) { try { mountedView.unmount(); } catch (e) {} }
  mountedView = null;

  var b = segs[1] ? EE.bank(segs[1]) : null;
  if (name === 'workspace') crumb = [{ label: '题库', hash: '#/banks' }, { label: b ? b.name : '题库' }];
  else if (name === 'question') crumb = [{ label: '题库', hash: '#/banks' }, { label: b ? b.name : '题库', hash: b ? '#/banks/' + b.id : null }, { label: '题目' }];
  else if (name === 'diagnosis') crumb = [{ label: '复习', hash: '#/review?tab=due' }, { label: '学习档案' }];
  else if (name === 'instance') crumb = [{ label: '设置', hash: '#/settings' }, { label: '实例管理' }];
  else if (name === 'practice') crumb = [{ label: '今天', hash: '#/today' }, { label: '练习' }];
  else if (name === 'exam') crumb = [{ label: '模考', hash: '#/exams' }, { label: ctx.query.report ? '成绩报告' : '考场' }];

  if (name === 'login') { renderLogin(); return; }
  if (name === 'practice' || (name === 'exam' && !ctx.query.report)) {
    var focusKey = ctx.path + '|' + questionKey(name, ctx);
    var toTop = pathChanged || focusKey !== lastFocusKey;
    lastFocusKey = focusKey;
    renderFocus(name, ctx, toTop, scrollY);
    return;
  }

  renderShell(activeKey, { crumb: crumb });
  var view = V[name];
  if (!view) {
    viewRoot.innerHTML = '<div class="empty">' + icon('compass') + '<h3 class="empty-title">这个页面不存在</h3>' +
      '<p class="empty-desc">链接可能已经过期，或地址里的参数不完整。</p>' +
      '<div class="empty-actions"><a class="btn btn-primary" href="#/today">回到今天</a><a class="btn" href="#/banks">去题库</a></div></div>';
    document.title = '页面不存在 · 易考宝';
    return;
  }
  viewRoot.innerHTML = view.render(ctx);
  mountedView = view;
  if (view.mount) view.mount(viewRoot, ctx);
  translateTree(viewRoot);
  restoreFocus(focusSnap);
  document.title = t((TITLES[activeKey] ? TITLES[activeKey][0] : '今天')) + ' · ' + (S.settings.lang === 'en' ? 'EasyExam' : '易考宝');
  if (!location.hash) location.replace('#/today');
  if (pathChanged) {
    if (navIntent === 'pop' && scrollPositions[key] != null) window.scrollTo(0, scrollPositions[key]);
    else window.scrollTo(0, 0);
    navIntent = 'push';
  } else {
    window.scrollTo(0, scrollY);
  }
  if (ctx.query.focus) focusElement(ctx.query.focus);
}
EE.render = render;

function questionKey(name, ctx) {
  if (name === 'practice' || name === 'exam') {
    var sess = EE.sessionById(ctx.segs[1]);
    if (!sess) return 'none';
    return (sess.index || 0) + ':' + (sess.qids[sess.index || 0] || '');
  }
  return '';
}

function focusElement(id) {
  var el = document.getElementById(id);
  if (el) { el.focus(); }
}

function renderLogin() {
  shell.innerHTML = '';
  var wrap = document.createElement('div');
  shell.appendChild(wrap);
  var view = V.login;
  wrap.innerHTML = view.render({ segs: ['login'], query: {} });
  mountedView = view;
  if (view.mount) view.mount(wrap, {});
  translateTree(wrap);
  window.scrollTo(0, 0);
  document.title = (S.settings.lang === 'en' ? 'Sign in' : '登录') + ' · ' + (S.settings.lang === 'en' ? 'EasyExam' : '易考宝');
}

/* 答题器与考场：脱离应用外壳，占满整屏；同题重绘不回到顶部 */
function renderFocus(name, ctx, toTop, previousY) {
  shell.innerHTML = '';
  var wrap = document.createElement('div');
  wrap.className = 'focus-host';
  shell.appendChild(wrap);
  var view = V[name];
  if (!view) { wrap.innerHTML = '<p style="padding:40px">页面不存在</p>'; return; }
  wrap.innerHTML = view.render(ctx);
  mountedView = view;
  if (view.mount) view.mount(wrap, ctx);
  translateTree(wrap);
  if (toTop) window.scrollTo(0, 0);
  else window.scrollTo(0, previousY || 0);
}

/* --------------------------------------------------------------- 启动 --- */
function boot() {
  root = document.getElementById('app-root');
  shell = document.createElement('div');
  shell.id = 'shell';
  root.appendChild(shell);
  loadSettings();
  applyPreferences();
  if (window.history && 'scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { applyPreferences(); });
  window.addEventListener('popstate', function () { navIntent = 'pop'; });
  window.addEventListener('hashchange', render);
  window.addEventListener('beforeunload', function (e) {
    if (EE.drawerIsDirty()) { e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') EE.autoSettleExpiredExams();
  });
  render();
}
EE.boot = boot;
})(window);
