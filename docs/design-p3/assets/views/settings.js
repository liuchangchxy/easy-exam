/* 设置：外观 / 练习 / AI / 账户与安全 / 关于与数据。每一项都必须真的生效。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;
function T(s) { return EE.t ? EE.t(s) : s; }

var TABS = [
  { key: 'appearance', label: '外观', note: '主题、配色、密度、语言' },
  { key: 'practice', label: '练习', note: '每日预算、新题上限、键盘与计时' },
  { key: 'ai', label: 'AI 辅助', note: '模型、搜索服务与草稿审核' },
  { key: 'account', label: '账户与安全', note: '改密、设备、示例数据' },
  { key: 'about', label: '关于与数据', note: '版本、导出、隐私' }
];

V.settings = {
  render: function (ctx) {
    var tab = ctx.query.tab || 'appearance';
    if (!TABS.some(function (t) { return t.key === tab; })) tab = 'appearance';
    var nav = '<nav class="set-nav" aria-label="设置分区">' + TABS.map(function (t) {
      return '<button class="set-nav-item' + (t.key === tab ? ' is-active' : '') + '" type="button" data-set="' + t.key + '">' +
        '<span class="set-nav-label">' + T(t.label) + '</span><span class="set-nav-note">' + T(t.note) + '</span></button>';
    }).join('') + '</nav>';

    return '<header class="page-head"><div><p class="page-eyebrow">' + T('设置') + '</p><h1 class="page-title">' + T('设置') + '</h1>' +
      '<p class="page-sub">' + T('外观偏好保存在这台设备；练习与 AI 偏好属于当前账号。') + '</p></div></header>' +
      '<div class="set-layout">' + nav + '<div class="set-panel">' + panel(tab) + '</div></div>';
  },
  mount: function (root, ctx) {
    root.querySelectorAll('[data-set]').forEach(function (b) {
      b.onclick = function () { EE.nav('#/settings?tab=' + b.dataset.set); };
    });
    var tab = ctx.query.tab || 'appearance';
    if (tab === 'appearance') bindAppearance(root);
    else if (tab === 'practice') bindPractice(root);
    else if (tab === 'ai') bindAI(root);
    else if (tab === 'account') bindAccount(root);
    else bindAbout(root);
  }
};

function persist() {
  if (EE.S.settings.aiKey) delete EE.S.settings.aiKey;
  if (EE.saveSettings) EE.saveSettings();
}

function safeSettings() {
  var out = {};
  Object.keys(S.settings).forEach(function (k) {
    if (/apikey|secret|token|password/i.test(k)) return;
    out[k] = S.settings[k];
  });
  return out;
}

function panel(tab) {
  if (tab === 'appearance') return appearancePanel();
  if (tab === 'practice') return practicePanel();
  if (tab === 'ai') return aiPanel();
  if (tab === 'account') return accountPanel();
  return aboutPanel();
}

/* ------------------------------------------------------------- 外观 --- */
function appearancePanel() {
  var s = S.settings;
  var themes = [
    { v: 'light', t: '亮色', d: '纸白与墨', sw: ['#f5f2ea', '#1d211c'] },
    { v: 'dark', t: '暗色', d: '夜读纸面', sw: ['#23261f', '#0e100d'] },
    { v: 'system', t: '跟随系统', d: '随设备切换', sw: ['#f5f2ea', '#23261f'] }
  ];
  var palettes = [
    { v: 'editorial', t: '墨绿', d: '默认。沉稳、低饱和。', dot: '#23554b' },
    { v: 'brick', t: '砖红', d: '更暖的强调色。', dot: '#8a3620' }
  ];
  return '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('主题') + '</h2>' +
      '<span class="section-note">当前：' + T(s.theme === 'system' ? '跟随系统' : s.theme === 'dark' ? '暗色' : '亮色') + '</span></div>' +
      '<div class="choice-grid" style="margin-top:16px">' + themes.map(function (t) {
        return '<button class="choice-card' + (s.theme === t.v ? ' is-on' : '') + '" type="button" data-theme="' + t.v + '" aria-pressed="' + (s.theme === t.v) + '">' +
          '<span class="choice-swatch"><span style="background:' + t.sw[0] + '"></span><span style="background:' + t.sw[1] + '"></span></span>' +
          '<span class="choice-title">' + T(t.t) + '</span><span class="choice-desc">' + T(t.d) + '</span></button>';
      }).join('') + '</div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('配色') + '</h2>' +
      '<span class="section-note">' + T('只改强调色，不改纸与墨') + '</span></div>' +
      '<div class="choice-grid" style="margin-top:16px">' + palettes.map(function (p) {
        return '<button class="choice-card' + (s.palette === p.v ? ' is-on' : '') + '" type="button" data-palette="' + p.v + '" aria-pressed="' + (s.palette === p.v) + '">' +
          '<span class="palette-dot" style="background:' + p.dot + '"></span>' +
          '<span class="choice-title">' + T(p.t) + '</span><span class="choice-desc">' + T(p.d) + '</span></button>';
      }).join('') + '</div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('密度') + '</h2><span class="section-note">' + T('影响列表与表单的间距') + '</span></div>' +
      '<div class="od-row" style="margin-top:16px;flex-wrap:wrap;gap:12px"><div class="segmented" role="radiogroup" aria-label="密度">' +
        '<button class="segment" type="button" role="radio" aria-checked="' + (s.density !== 'compact') + '" data-density="standard">' + T('标准') + '</button>' +
        '<button class="segment" type="button" role="radio" aria-checked="' + (s.density === 'compact') + '" data-density="compact">' + T('紧凑') + '</button>' +
      '</div><span class="hint">' + T('标准 15px 正文、34px 控件；紧凑用于一屏看更多题。') + '</span></div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('语言') + '</h2></div>' +
      '<div class="segmented" style="margin-top:12px" role="radiogroup" aria-label="界面语言">' +
        '<button class="segment" type="button" role="radio" aria-checked="' + (s.lang !== 'en') + '" data-lang="zh">中文</button>' +
        '<button class="segment" type="button" role="radio" aria-checked="' + (s.lang === 'en') + '" data-lang="en">English</button>' +
      '</div><p class="hint" style="margin-top:10px">' + T('English 覆盖导航、页面标题、按钮与设置等核心界面，日期与数字改用英文格式；题目、选项、笔记等用户内容保持原文。') + '</p></section>';
}

/* ------------------------------------------------------------- 练习 --- */
function practicePanel() {
  var s = S.settings;
  var perDay = Math.max(1, Math.round(s.dailyBudget / EE.minutesPerQuestion()));
  var newVal = typeof s.newPerDay === 'number' ? s.newPerDay : 20;
  return '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('每日预算') + '</h2>' +
      '<span class="section-note">' + T('只限制推荐量，不限制记录') + '</span></div>' +
      '<div class="od-row" style="margin-top:16px;gap:16px;flex-wrap:wrap">' +
        '<input class="range" type="range" min="10" max="90" step="5" value="' + s.dailyBudget + '" id="set-budget" style="flex:1;min-width:220px" aria-label="每天学习分钟数">' +
        '<span class="mono" id="set-budget-num" style="min-width:78px;text-align:right">' + s.dailyBudget + ' ' + T('分钟') + '</span></div>' +
      '<p class="hint" style="margin-top:8px">' + T('按近期每题用时换算成约') + ' <b id="set-budget-q">' + perDay + '</b> ' + T('题。超出预算的到期题不会消失，也不会改变学习状态，只是顺延到之后的今天页。') + '</p>' +
      '<div class="od-row" style="margin-top:16px;gap:16px;flex-wrap:wrap">' +
        '<span class="label" style="width:130px">' + T('每日新题上限') + '</span>' +
        '<input class="input" type="number" min="0" max="60" value="' + newVal + '" id="set-new" style="max-width:90px">' +
        '<span class="hint">' + T('只影响新题进入队列的数量。0 表示不主动放入新题；回显保持 0，不会弹回默认值。') + '</span></div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('评级') + '</h2></div>' +
      '<p class="hint" style="margin-top:12px">' + T('自动评级为主：答错记「忘记」，部分正确记「一般」，答对记「良好」。答完仍可手动调整这一次的评级；首次答对也能主动加入复习。评级只决定下次复习间隔，不改判分与历史。') + '</p></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('作答时') + '</h2></div>' +
      '<div class="od-stack" style="--gap:0;margin-top:8px">' +
        switchRow('showTimer', T('显示计时'), T('在答题器顶部显示本次用时，不计入成绩。'), s.showTimer) +
        switchRow('keyboard', T('键盘快捷键'), T('有效选项字母选择、Enter 提交或下一题、F 标记薄弱、R 标记复查。'), s.keyboard) +
        switchRow('judgeOnSelect', T('选择即判定'), T('单选与判断题点选后立刻判定，不必再按提交；多选题仍需提交。'), s.judgeOnSelect) +
      '</div></section>';
}

function switchRow(key, title, desc, on) {
  return '<label class="switch-row"><span class="switch-text"><span class="switch-title">' + title + '</span>' +
    '<span class="switch-desc">' + desc + '</span></span>' +
    '<input type="checkbox" class="switch" data-flag="' + key + '"' + (on ? ' checked' : '') + '></label>';
}

/* --------------------------------------------------------------- AI --- */
function aiPanel() {
  var s = S.settings;
  var state = s.aiState || (s.aiConfigured ? 'saved' : 'unconfigured');
  var configured = state === 'saved' || state === 'error';
  var statusMap = {
    unconfigured: ['plain', '未配置', '官方解析已完整可用。配置后可以生成补充解析、追问、核查证据与变式题。'],
    saved: ['ok', '已保存 · 未验证', '字段完整并保存在本机。原型不会向外部服务发起请求，正式版本由后端托管密钥并代理调用。'],
    testing: ['warn', '测试中', '正在校验配置字段…'],
    error: ['bad', '配置有误', '检查服务地址是否以 https:// 开头，以及模型名与密钥是否填写完整。']
  };
  var st = statusMap[state] || statusMap.unconfigured;
  var searchState = s.aiSearchState || (s.aiSearchConfigured ? 'saved' : 'unconfigured');
  var searchSt = statusMap[searchState] || statusMap.unconfigured;
  var drafts = (S.ai && S.ai.drafts) || [];

  return '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('模型接入') + '</h2>' +
      '<span class="tag ' + st[0] + '">' + T(st[1]) + '</span></div>' +
      '<div class="notice ' + (state === 'error' ? 'bad' : 'info') + '" style="margin-top:14px">' + EE.icon('cpu') +
        '<div class="notice-body"><span class="notice-title">' + T(st[1]) + '</span><span>' + T(st[2]) + '</span></div></div>' +
      '<div class="od-stack" style="--gap:16px;margin-top:20px;max-width:560px">' +
        '<div class="field"><label class="label" for="ai-base">' + T('服务地址') + '</label><input class="input" id="ai-base" placeholder="https://api.example.com/v1" value="' + EE.esc(s.aiBase || '') + '"><span class="hint">' + T('兼容 OpenAI 协议的服务，地址以 /v1 结尾。') + '</span></div>' +
        '<div class="field"><label class="label" for="ai-model">' + T('模型') + '</label><input class="input" id="ai-model" placeholder="例如 gpt-4o-mini / claude-sonnet" value="' + EE.esc(s.aiModel || '') + '">' +
          '<span class="hint"><button class="link-btn" type="button" id="ai-suggest">' + T('用示例默认值') + '</button></span></div>' +
        '<div class="field"><label class="label" for="ai-key">' + T('API 密钥') + '</label>' +
          '<div class="od-row"><input class="input" id="ai-key" type="password" placeholder="' + T('输入密钥（只用于本次校验，不保存）') + '" autocomplete="off" style="flex:1">' +
          (configured ? '<button class="btn btn-sm" type="button" id="ai-clear">' + T('清除已保存状态') + '</button>' : '') + '</div>' +
          '<span class="hint">' + T('原型不保存、不写入本地存储、也不导出密钥。点「保存并校验」只检查字段格式。') + '</span></div>' +
        '<div class="od-cluster"><button class="btn btn-primary" type="button" id="ai-save">' + T('保存并校验') + '</button>' +
          (configured ? '<button class="btn" type="button" id="ai-test">' + T('测试连接') + '</button>' : '') + '</div>' +
      '</div></section>' +

      '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('独立搜索服务') + '</h2>' +
        '<span class="tag ' + searchSt[0] + '">' + T(searchSearchLabel(searchState)) + '</span></div>' +
        '<div class="od-stack" style="--gap:14px;margin-top:14px;max-width:560px">' +
        '<div class="field"><label class="label" for="ai-search">' + T('搜索服务地址') + '</label><input class="input" id="ai-search" placeholder="https://search.example.com" value="' + EE.esc(s.aiSearchBase || '') + '"></div>' +
        '<div class="od-cluster"><button class="btn btn-sm" type="button" id="ai-search-save">' + T('保存并测试') + '</button>' +
          '<span class="hint">' + T('只做本地格式校验，不发起真实联网请求。') + '</span></div></div></section>' +

      '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('AI 草稿审核') + '</h2>' +
        '<span class="section-count">' + drafts.length + '</span></div>' +
        (drafts.length ? '<div class="list" style="margin-top:8px">' + drafts.map(function (d, i) {
          var bk = EE.bank(d.bank);
          return '<div class="list-row static"><div class="list-main"><span class="list-title" style="font-weight:400">' + EE.esc(d.stem) + '</span>' +
            '<span class="list-meta">' + EE.esc(bk ? bk.name : d.bank) + ' · ' + C.typeLabel(d.type) + ' · ' + EE.fmtAt(d.at) + '</span></div>' +
            '<div class="list-side"><button class="btn btn-sm" type="button" data-draft-adopt="' + i + '"' + (bk && EE.canEdit(bk) ? '' : ' disabled title="需要目标题库编辑权限"') + '>' + T('采纳为新题') + '</button>' +
            '<button class="btn btn-sm" type="button" data-draft-drop="' + i + '">' + T('忽略') + '</button></div></div>';
        }).join('') + '</div>' : '<p class="hint" style="margin-top:8px">' + T('在题目页的 AI 补充里生成变式题后，草稿会进入这里等待审核；不会自动写入题库。') + '</p>') +
      '</section>' +

      '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('AI 在哪些地方出现') + '</h2></div>' +
        '<p class="hint" style="margin-top:10px;max-width:66ch">' + T('只在题目页与答题反馈的「AI 补充」区域出现：补充解析、追问、核查证据、变式题与个人解析。它不改判分、不改评级、不改学习状态。') + '</p></section>';
}

function searchSearchLabel(state) {
  return state === 'saved' ? '已保存 · 未验证' : state === 'error' ? '配置有误' : state === 'testing' ? '测试中' : '未配置';
}

/* ------------------------------------------------------------ 账户与安全 --- */
function accountPanel() {
  var me = EE.currentUser();
  if (!me) return C.empty('没有登录账号', '回到登录页选择一个示例账号。', '<a class="btn btn-primary" href="#/login">去登录</a>');
  var devices = S.devices || [];
  return '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('当前账号') + '</h2>' +
      '<span class="section-note">' + T('示例账号') + '</span></div>' +
      '<div class="od-row" style="margin-top:14px;gap:14px"><span class="user-avatar" aria-hidden="true">' + EE.esc(String(me.name).replace(/^accept_/, '').charAt(0)) + '</span>' +
        '<div class="list-main"><span class="list-title">' + EE.esc(me.name) + '</span>' +
        '<span class="list-meta">' + EE.esc(me.role) + ' · ' + T('状态') + ' ' + EE.esc(me.status) + ' · ' + T('创建于') + ' ' + EE.esc(me.created) + '</span></div>' +
        '<div class="od-spacer"></div><button class="btn btn-sm" type="button" id="acct-switch">' + T('切换示例账号') + '</button></div>' +
      '<p class="hint" style="margin-top:10px">' + T('学习记录、资料、会话与考试历史属于账号本人，管理员也看不到别人做过什么题。切换账号会清理不属于新账号的选中项与临时搜索。') + '</p></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('修改密码') + '</h2></div>' +
      '<p class="hint" style="margin-top:10px">' + T('正式版本会校验旧密码、要求新密码强度，并在修改后撤销其他会话。原型只做表单校验，不保存也不发送密码。') + '</p>' +
      '<div class="od-stack" style="--gap:14px;margin-top:14px;max-width:520px">' +
        '<div class="field"><label class="label" for="pw-old">' + T('当前密码') + '</label><input class="input" id="pw-old" type="password" autocomplete="current-password"></div>' +
        '<div class="field"><label class="label" for="pw-new">' + T('新密码') + '</label><input class="input" id="pw-new" type="password" autocomplete="new-password"><span class="field-err" id="pw-err" hidden>' + T('至少 8 位，且不能与当前密码相同') + '</span></div>' +
        '<div class="field"><label class="label" for="pw-new2">' + T('再输一次') + '</label><input class="input" id="pw-new2" type="password" autocomplete="new-password"></div>' +
        '<div><button class="btn btn-primary" type="button" id="pw-save">' + T('修改密码') + '</button></div>' +
      '</div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('登录设备') + '</h2>' +
      '<span class="section-note">' + T('示例数据，会真实保存到本轮会话') + '</span></div>' +
      '<div class="list" style="margin-top:12px">' + (devices.length ? devices.map(function (dv) {
        return '<div class="list-row static"><div class="list-main"><span class="list-title">' + EE.esc(dv.name) + '</span><span class="list-meta">' + EE.esc(dv.meta) + '</span></div>' +
          (dv.current ? '<span class="tag ok">' + T('当前') + '</span>' : '<button class="btn btn-sm" type="button" data-signout="' + dv.id + '">' + T('退出') + '</button>') + '</div>';
      }).join('') : '<p class="hint">没有其他设备。</p>') + '</div>' +
      '<button class="btn btn-sm" style="margin-top:10px;align-self:flex-start" type="button" id="signout-others">' + T('退出其他设备') + '</button></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('语言') + '</h2></div>' +
      '<div class="segmented" style="margin-top:12px"><button class="segment" type="button" aria-checked="' + (S.settings.lang !== 'en') + '" data-lang="zh">中文</button>' +
      '<button class="segment" type="button" aria-checked="' + (S.settings.lang === 'en') + '" data-lang="en">English</button></div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('演示数据') + '</h2></div>' +
      '<p class="hint" style="margin-top:10px">' + T('题库、学习记录、资料与考试历史只在当前页面内存里，刷新即回到种子状态。外观偏好保存在本地；练习偏好按账号保存在本地。') + '</p>' +
      '<div class="od-cluster" style="margin-top:12px"><button class="btn" type="button" id="demo-reset">' + T('重置演示数据与偏好') + '</button></div></section>';
}

function bindAccount(root) {
  var sw = root.querySelector('#acct-switch');
  if (sw) sw.onclick = function () { EE.openAccountSwitch(); };
  var save = root.querySelector('#pw-save');
  if (save) save.onclick = function () {
    var oldP = root.querySelector('#pw-old').value;
    var a = root.querySelector('#pw-new').value;
    var b = root.querySelector('#pw-new2').value;
    var err = root.querySelector('#pw-err');
    if (!oldP) { EE.toast('先填当前密码'); return; }
    if (a.length < 8 || a === oldP) { err.hidden = false; return; }
    err.hidden = true;
    if (a !== b) { EE.toast('两次输入的新密码不一致'); return; }
    root.querySelector('#pw-old').value = '';
    root.querySelector('#pw-new').value = '';
    root.querySelector('#pw-new2').value = '';
    EE.toast('表单校验通过；原型不保存密码，也不撤销真实会话');
  };
  root.querySelectorAll('[data-signout]').forEach(function (b) { b.onclick = function () {
    S.devices = (S.devices || []).filter(function (d) { return d.id !== b.dataset.signout; });
    EE.savePersonal();
    EE.toast('已退出该设备（示例操作，重新进入设置也不会回来）');
    EE.render();
  }; });
  var others = root.querySelector('#signout-others');
  if (others) others.onclick = function () {
    S.devices = (S.devices || []).filter(function (d) { return d.current; });
    EE.savePersonal();
    EE.toast('已退出其他设备（示例操作）');
    EE.render();
  };
  var reset = root.querySelector('#demo-reset');
  if (reset) reset.onclick = function () {
    EE.confirmDialog({ title: '重置演示数据？', body: '会清掉本地保存的外观与练习偏好，并回到种子状态。当前页面里的作答与编辑也会丢失。', confirm: '重置', danger: true,
      onConfirm: function () {
        try { localStorage.removeItem('ee.settings.v4'); localStorage.removeItem('ee.settings.v3'); } catch (e) {}
        location.hash = '#/today';
        location.reload();
      } });
  };
  bindLang(root);
}

/* --------------------------------------------------------- 关于与数据 --- */
function aboutPanel() {
  return '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('关于这个原型') + '</h2></div>' +
      '<dl class="kv" style="margin-top:14px">' +
        '<div><dt>' + T('版本') + '</dt><dd>0.3.1 · P3 ' + T('交互原型') + '</dd></div>' +
        '<div><dt>' + T('方向') + '</dt><dd>Direction D · Editorial Precision</dd></div>' +
        '<div><dt>' + T('数据') + '</dt><dd>' + T('题库、学习记录、资料与考试历史只在当前浏览器内存里；刷新后回到种子状态。外观偏好保存在本地，练习偏好按账号保存在本地。') + '</dd></div>' +
        '<div><dt>' + T('不包含') + '</dt><dd>' + T('真实登录鉴权、真实文件解析、真实 AI 调用、真实导入解析。') + '</dd></div>' +
      '</dl>' +
      '<p class="hint" style="margin-top:12px;max-width:66ch">' + T('可以真实操作的：作答与判分、错题与薄弱状态、复习间隔、排除与恢复、考试计时与交卷、笔记与文件预览下载、JSON / CSV / TXT / Markdown 导出。不能真实完成的动作，界面都会直说。') + '</p></section>' +

      '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('导出当前账号数据') + '</h2></div>' +
      '<p class="hint" style="margin-top:10px">' + T('只导出当前账号有访问权的题库与自己的个人数据；不包含其他账号的学习记录、资料、会话或考试历史，也不包含任何密钥。上传文件只存在内存里，不会写进 JSON。') + '</p>' +
      '<div class="od-cluster" style="margin-top:12px"><button class="btn" type="button" id="dt-export">' + T('导出 JSON') + '</button>' +
      '<button class="btn" type="button" id="dt-preview">' + T('先看看里面有什么') + '</button></div>' +
      '<div id="dt-box"></div></section>' +

      '<section class="set-section"><div class="section-head"><h2 class="section-title">' + T('实例') + '</h2></div>' +
      '<p class="hint" style="margin-top:10px">' + T('账号、注册开关与密码由实例管理员管理；个人学习档案只有本人能看。') + '</p>' +
      (EE.isAdmin() ? '<a class="btn" style="margin-top:12px;align-self:flex-start" href="#/instance">' + T('进入实例管理') + '</a>' : '<p class="hint" style="margin-top:8px">' + T('当前账号不是实例管理员，不显示实例管理入口。') + '</p>') +
      '</section>';
}

/* ------------------------------------------------------------- 绑定 --- */
function bindAppearance(root) {
  root.querySelectorAll('[data-theme]').forEach(function (b) {
    b.onclick = function () {
      S.settings.theme = b.dataset.theme;
      EE.applyPreferences(); persist(); EE.render();
    };
  });
  root.querySelectorAll('[data-palette]').forEach(function (b) {
    b.onclick = function () {
      S.settings.palette = b.dataset.palette;
      EE.applyPreferences(); persist(); EE.render();
    };
  });
  root.querySelectorAll('[data-density]').forEach(function (b) {
    b.onclick = function () {
      S.settings.density = b.dataset.density;
      EE.applyPreferences(); persist(); EE.render();
    };
  });
  bindLang(root);
}

function bindLang(root) {
  root.querySelectorAll('[data-lang]').forEach(function (b) {
    b.onclick = function () {
      S.settings.lang = b.dataset.lang === 'en' ? 'en' : 'zh';
      EE.applyPreferences(); persist();
      EE.toast(S.settings.lang === 'en' ? 'Core interface switched to English; user content stays unchanged' : '已切换回中文界面');
      EE.render();
    };
  });
}

function bindPractice(root) {
  var s = S.settings;
  var range = root.querySelector('#set-budget');
  if (range) {
    range.oninput = function () {
      s.dailyBudget = +range.value;
      root.querySelector('#set-budget-num').textContent = s.dailyBudget + ' 分钟';
      root.querySelector('#set-budget-q').textContent = Math.max(1, Math.round(s.dailyBudget / EE.minutesPerQuestion()));
    };
    range.onchange = function () { persist(); EE.toast('每日预算已改为 ' + s.dailyBudget + ' 分钟'); };
  }
  var nw = root.querySelector('#set-new');
  if (nw) nw.onchange = function () {
    var v = Math.max(0, +nw.value || 0);
    s.newPerDay = v;
    nw.value = v;
    persist();
    EE.toast(v === 0 ? '新题上限已设 0：今天不会主动放新题，到期与错题照常' : '新题上限已改为 ' + v);
  };
  root.querySelectorAll('[data-flag]').forEach(function (el) {
    el.onchange = function () { s[el.dataset.flag] = el.checked; persist(); EE.toast('已保存'); EE.render(); };
  });
}

function bindAI(root) {
  var s = S.settings;
  var save = root.querySelector('#ai-save');
  if (save) save.onclick = function () {
    var base = root.querySelector('#ai-base').value.trim();
    var model = root.querySelector('#ai-model').value.trim();
    var keyInput = root.querySelector('#ai-key');
    var key = keyInput ? keyInput.value.trim() : '';
    var ok = /^https:\/\/.+/.test(base) && !!model;
    if (!ok) {
      s.aiState = 'error'; persist();
      EE.toast(base && !/^https:/.test(base) ? '服务地址需要以 https:// 开头' : '配置不完整，未生效；原有配置保持不变');
      if (keyInput) keyInput.value = '';
      EE.render(); return;
    }
    s.aiBase = base; s.aiModel = model;
    s.aiState = 'saved'; s.aiConfigured = true;
    if (keyInput) keyInput.value = '';
    persist();
    EE.toast(key ? '字段校验通过，密钥未保存。原型不发起真实请求' : '已保存地址与模型；原型不发起真实请求');
    EE.render();
  };
  var test = root.querySelector('#ai-test');
  if (test) test.onclick = function () {
    s.aiState = 'testing'; persist(); EE.render();
    setTimeout(function () {
      s.aiState = s.aiConfigured ? 'saved' : 'error'; persist();
      EE.toast(s.aiConfigured ? '本地校验通过；原型不发起外部请求' : '配置不完整');
      EE.render();
    }, 700);
  };
  var sug = root.querySelector('#ai-suggest');
  if (sug) sug.onclick = function () {
    var m = root.querySelector('#ai-model'), b = root.querySelector('#ai-base');
    if (b && !b.value) b.value = 'https://api.openai.com/v1';
    if (m) m.value = 'gpt-4o-mini';
  };
  var clr = root.querySelector('#ai-clear');
  if (clr) clr.onclick = function () {
    s.aiBase = ''; s.aiModel = ''; s.aiConfigured = false; s.aiState = 'unconfigured';
    persist(); EE.toast('已清除 AI 配置；如果之前输入过真实密钥，建议去服务商控制台轮换'); EE.render();
  };
  var ss = root.querySelector('#ai-search-save');
  if (ss) ss.onclick = function () {
    var v = root.querySelector('#ai-search').value.trim();
    if (!/^https:\/\/.+/.test(v)) { s.aiSearchState = 'error'; persist(); EE.toast('搜索地址需要以 https:// 开头'); EE.render(); return; }
    s.aiSearchBase = v; s.aiSearchConfigured = true; s.aiSearchState = 'saved';
    persist(); EE.toast('搜索服务字段校验通过；原型不发起真实联网请求'); EE.render();
  };
  root.querySelectorAll('[data-draft-adopt]').forEach(function (b) {
    b.onclick = function () {
      var d = S.ai.drafts[+b.dataset.draftAdopt];
      if (!d) return;
      var bk = EE.bank(d.bank);
      if (!bk || !EE.canEdit(bk)) { EE.toast('需要目标题库编辑权限'); return; }
      EE.addQuestion({
        bank: d.bank, chapter: d.chapter || '未分类', type: d.type, stem: d.stem,
        options: (d.options || []).slice(), answer: d.answer, explanation: d.explanation,
        tags: (d.tags || []).slice(), difficulty: 1, level: d.level || '基础', version: 1, archived: false
      });
      S.ai.drafts.splice(+b.dataset.draftAdopt, 1);
      EE.logBank(bk, '采纳 AI 草稿', d.stem.slice(0, 24));
      EE.toast('已采纳为新题；标准答案与已有学习记录未改变'); EE.render();
    };
  });
  root.querySelectorAll('[data-draft-drop]').forEach(function (b) {
    b.onclick = function () { S.ai.drafts.splice(+b.dataset.draftDrop, 1); EE.toast('已忽略草稿'); EE.render(); };
  });
}

function bindAbout(root) {
  function scoped() {
    var banks = S.banks.filter(function (b) { return EE.canAccess(b); });
    var ids = {}; banks.forEach(function (b) { ids[b.id] = 1; });
    var questions = S.questions.filter(function (x) { return ids[x.bank]; });
    var qids = {}; questions.forEach(function (x) { qids[x.id] = 1; });
    var state = {};
    Object.keys(S.state).forEach(function (id) { if (qids[id]) state[id] = S.state[id]; });
    return {
      banks: banks, questions: questions, state: state,
      notes: S.notes, practiceHistory: S.practiceHistory, sessions: S.sessions,
      examProfiles: S.examProfiles, examHistory: S.examHistory
    };
  }
  var ex = root.querySelector('#dt-export');
  if (ex) ex.onclick = function () {
    var sc = scoped();
    var data = {
      exportedAt: new Date().toISOString(),
      account: EE.currentUser() ? EE.currentUser().id : null,
      settings: safeSettings(),
      banks: sc.banks, questions: sc.questions, state: sc.state,
      notes: sc.notes, examProfiles: sc.examProfiles, examHistory: sc.examHistory,
      practiceHistory: sc.practiceHistory, sessions: sc.sessions,
      omitted: ['其他账号的个人数据', '无访问权限的题库与题目', '上传文件的内存内容', 'AI 密钥']
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'easyexam-prototype-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    EE.toast('已导出当前账号数据（不含其他账号与密钥）');
  };
  var pv = root.querySelector('#dt-preview');
  if (pv) pv.onclick = function () {
    var box = root.querySelector('#dt-box');
    if (box.innerHTML) { box.innerHTML = ''; return; }
    var sc = scoped();
    var counts = {
      '题库': sc.banks.length, '题目': sc.questions.length,
      '有学习状态的题': Object.keys(sc.state).filter(function (k) { return sc.state[k].attempts > 0; }).length,
      '资料': sc.notes.length, '考试历史': sc.examHistory.length, '练习会话': sc.sessions.length
    };
    box.innerHTML = '<div class="panel-rule" style="margin-top:14px;padding:16px"><div class="stat-row" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
      Object.keys(counts).map(function (k) { return C.stat(counts[k], k); }).join('') + '</div>' +
      '<p class="hint" style="margin-top:10px">上传文件的二进制、其他账号的个人数据、无访问权限的题库与任何密钥都不包含在内。</p></div>';
  };
}
})(window);
