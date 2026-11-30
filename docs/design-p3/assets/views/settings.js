/* 设置：外观 / 练习 / AI / 关于与数据。每一项都必须真的生效，不做装饰性开关。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

var TABS = [
  { key: 'appearance', label: '外观', note: '主题、配色、密度、语言' },
  { key: 'practice', label: '练习', note: '每日预算、评级、键盘与计时' },
  { key: 'ai', label: 'AI 辅助', note: '模型接入与密钥' },
  { key: 'account', label: '账户与安全', note: '改密、会话、演示数据' },
  { key: 'about', label: '关于与数据', note: '版本、导出、隐私' }
];

V.settings = {
  render: function (ctx) {
    var tab = ctx.query.tab || 'appearance';
    if (!TABS.some(function (t) { return t.key === tab; })) tab = 'appearance';
    var nav = '<nav class="set-nav" aria-label="设置分区">' + TABS.map(function (t) {
      return '<button class="set-nav-item' + (t.key === tab ? ' is-active' : '') + '" type="button" data-set="' + t.key + '">' +
        '<span class="set-nav-label">' + t.label + '</span><span class="set-nav-note">' + t.note + '</span></button>';
    }).join('') + '</nav>';

    return '<header class="page-head"><div><p class="page-eyebrow">设置</p><h1 class="page-title">设置</h1>' +
      '<p class="page-sub">这里的改动立刻生效，并只保存在这台机器上。</p></div></header>' +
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
  /* 密钥永远不进持久化对象：导出与本地存储都只看到地址与模型 */
  if (EE.S.settings.aiKey) delete EE.S.settings.aiKey;
  if (EE.saveSettings) EE.saveSettings();
}

/* 导出时过滤敏感字段：即使旧配置里残留了密钥，也不写进文件 */
function safeSettings() {
  var out = {};
  Object.keys(S.settings).forEach(function (k) {
    if (/key|secret|token|password/i.test(k)) return;
    out[k] = S.settings[k];
  });
  return out;
}

/* ------------------------------------------------------------- 外观 --- */
function panel(tab) {
  if (tab === 'appearance') return appearancePanel();
  if (tab === 'practice') return practicePanel();
  if (tab === 'ai') return aiPanel();
  if (tab === 'account') return accountPanel();
  return aboutPanel();
}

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
  return '<section class="set-section"><div class="section-head"><h2 class="section-title">主题</h2>' +
      '<span class="section-note">当前：' + (s.theme === 'system' ? '跟随系统' : s.theme === 'dark' ? '暗色' : '亮色') + '</span></div>' +
      '<div class="choice-grid" style="margin-top:16px">' + themes.map(function (t) {
        return '<button class="choice-card' + (s.theme === t.v ? ' is-on' : '') + '" type="button" data-theme="' + t.v + '" aria-pressed="' + (s.theme === t.v) + '">' +
          '<span class="choice-swatch"><span style="background:' + t.sw[0] + '"></span><span style="background:' + t.sw[1] + '"></span></span>' +
          '<span class="choice-title">' + t.t + '</span><span class="choice-desc">' + t.d + '</span></button>';
      }).join('') + '</div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">配色</h2>' +
      '<span class="section-note">只改强调色，不改纸与墨</span></div>' +
      '<div class="choice-grid" style="margin-top:16px">' + palettes.map(function (p) {
        return '<button class="choice-card' + (s.palette === p.v ? ' is-on' : '') + '" type="button" data-palette="' + p.v + '" aria-pressed="' + (s.palette === p.v) + '">' +
          '<span class="palette-dot" style="background:' + p.dot + '"></span>' +
          '<span class="choice-title">' + p.t + '</span><span class="choice-desc">' + p.d + '</span></button>';
      }).join('') + '</div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">密度</h2><span class="section-note">影响列表与表单的间距</span></div>' +
      '<div class="od-row" style="margin-top:16px;flex-wrap:wrap;gap:12px"><div class="segmented" role="radiogroup" aria-label="密度">' +
        '<button class="segment" type="button" role="radio" aria-checked="' + (s.density !== 'compact') + '" data-density="standard">标准</button>' +
        '<button class="segment" type="button" role="radio" aria-checked="' + (s.density === 'compact') + '" data-density="compact">紧凑</button>' +
      '</div><span class="hint">标准 15px 正文、34px 控件；紧凑用于一屏看更多题。</span></div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">语言</h2></div>' +
      '<p class="hint" style="margin-top:12px">当前界面语言：中文。英文界面尚未翻译完成，因此这里不提供会切出一半中文的假开关。</p></section>';
}

function practicePanel() {
  var s = S.settings;
  var perDay = Math.max(1, Math.round(s.dailyBudget / 1.4));
  return '<section class="set-section"><div class="section-head"><h2 class="section-title">每日预算</h2>' +
      '<span class="section-note">只限制推荐量，不限制记录</span></div>' +
      '<div class="od-row" style="margin-top:16px;gap:16px;flex-wrap:wrap">' +
        '<input class="range" type="range" min="10" max="90" step="5" value="' + s.dailyBudget + '" id="set-budget" style="flex:1;min-width:220px" aria-label="每天学习分钟数">' +
        '<span class="mono" id="set-budget-num" style="min-width:78px;text-align:right">' + s.dailyBudget + ' 分钟</span></div>' +
      '<p class="hint" style="margin-top:8px">按你的节奏换算成约 <b id="set-budget-q">' + perDay + '</b> 题。超出预算的到期题不会消失，也不会改变学习状态，只是顺延到之后的今天页。</p>' +
      '<div class="od-row" style="margin-top:16px;gap:16px;flex-wrap:wrap">' +
        '<span class="label" style="width:110px">每日新题上限</span>' +
        '<input class="input" type="number" min="0" max="60" value="' + (s.newPerDay || 20) + '" id="set-new" style="max-width:90px">' +
        '<span class="hint">只影响新题进入队列的数量。0 表示不主动放入新题。</span></div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">评级</h2></div>' +
      '<label class="switch-row" style="margin-top:12px"><span class="switch-text"><span class="switch-title">按得分自动评级</span>' +
        '<span class="switch-desc">答对记「良好」，答错记「忘记」，多选部分正确记「一般」。评级只决定下次复习间隔。</span></span>' +
        '<input type="checkbox" class="switch" id="set-autorate"' + (s.autoRate ? ' checked' : '') + '></span></label>' +
      '<p class="hint" style="margin-top:8px">自动评级之后，答对的题里仍可点「这次其实很简单」把这一次改记为「简单」，间隔会更长。关闭自动评级时，每题都按「良好」安排，并保留这个微调。</p></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">作答时</h2></div>' +
      '<div class="od-stack" style="--gap:0;margin-top:8px">' +
        switchRow('showTimer', '显示计时', '在答题器顶部显示本次用时，不计入成绩。', s.showTimer) +
        switchRow('keyboard', '键盘快捷键', 'A–D 选择、Enter 提交或下一题、F 标记薄弱。', s.keyboard) +
        switchRow('judgeOnSelect', '选择即判定', '单选与判断题点选后立刻判定，不必再按提交。多选题仍需提交。', s.judgeOnSelect) +
      '</div></section>';
}

function switchRow(key, title, desc, on) {
  return '<label class="switch-row"><span class="switch-text"><span class="switch-title">' + title + '</span>' +
    '<span class="switch-desc">' + desc + '</span></span>' +
    '<input type="checkbox" class="switch" data-flag="' + key + '"' + (on ? ' checked' : '') + '></label>';
}

function aiPanel() {
  var s = S.settings;
  var state = s.aiState || (s.aiConfigured ? 'saved' : 'unconfigured');
  var configured = state === 'saved' || state === 'error';
  var statusMap = {
    unconfigured: ['plain', '未配置', '官方解析已完整可用。配置后可以获得追问与变式题。'],
    saved: ['ok', '已保存 · 未验证', '字段完整并保存在本机。原型不会向外部服务发起请求，正式版本由后端托管密钥并代理调用。'],
    testing: ['warn', '测试中', '正在校验配置字段…'],
    error: ['bad', '配置有误', '检查服务地址是否以 http(s) 开头，以及模型名与密钥是否填写完整。']
  };
  var st = statusMap[state] || statusMap.unconfigured;
  return '<section class="set-section"><div class="section-head"><h2 class="section-title">模型接入</h2>' +
      '<span class="tag ' + st[0] + '">' + st[1] + '</span></div>' +
      '<div class="notice ' + (state === 'error' ? 'bad' : 'info') + '" style="margin-top:14px">' + EE.icon('cpu') +
        '<div class="notice-body"><span class="notice-title">' + st[1] + '</span><span>' + st[2] + '</span></div></div>' +
      '<div class="od-stack" style="--gap:16px;margin-top:20px;max-width:560px">' +
        '<div class="field"><label class="label" for="ai-base">服务地址</label><input class="input" id="ai-base" placeholder="https://api.example.com/v1" value="' + EE.esc(s.aiBase || '') + '"><span class="hint">兼容 OpenAI 协议的服务，地址以 /v1 结尾。</span></div>' +
        '<div class="field"><label class="label" for="ai-model">模型</label><input class="input" id="ai-model" placeholder="例如 gpt-4o-mini / claude-sonnet" value="' + EE.esc(s.aiModel || '') + '">' +
          '<span class="hint"><button class="link-btn" type="button" id="ai-suggest">用这套题的默认模型</button></span></div>' +
        '<div class="field"><label class="label" for="ai-key">API 密钥</label>' +
          '<div class="od-row"><input class="input" id="ai-key" type="password" placeholder="输入密钥（只用于本次会话校验，不保存）" autocomplete="off" style="flex:1">' +
          (configured ? '<button class="btn btn-sm" type="button" id="ai-clear">清除已保存状态</button>' : '') + '</div>' +
          '<span class="hint">原型不保存、不写入本地存储、也不导出密钥。点「保存并校验」只检查字段格式，密钥用完即弃。正式版本由后端托管密钥并代理调用。</span></div>' +
        '<div class="od-cluster"><button class="btn btn-primary" type="button" id="ai-save">保存并校验</button>' +
          (configured ? '<button class="btn" type="button" id="ai-test">测试连接</button>' : '') + '</div>' +
      '</div></section>' +

      '<section class="set-section"><div class="section-head"><h2 class="section-title">AI 在哪些地方出现</h2></div>' +
        '<p class="hint" style="margin-top:10px;max-width:66ch">只在题目页的「AI 补充」区域出现：追问、变式题、对解析的核查。它不改判分、不改评级、不改学习状态。未配置时该区域显示一行说明，不留空白。</p></section>';
}

/* ------------------------------------------------------------ 账户与安全 --- */
function accountPanel() {
  var me = EE.currentUser();
  return '<section class="set-section"><div class="section-head"><h2 class="section-title">当前账号</h2>' +
      '<span class="section-note">示例账号</span></div>' +
      '<div class="od-row" style="margin-top:14px;gap:14px"><span class="user-avatar" aria-hidden="true">' + EE.esc(String(me.name).replace(/^accept_/, '').charAt(0)) + '</span>' +
        '<div class="list-main"><span class="list-title">' + EE.esc(me.name) + '</span>' +
        '<span class="list-meta">' + EE.esc(me.role) + ' · 状态 ' + EE.esc(me.status) + ' · 创建于 ' + EE.esc(me.created) + '</span></div>' +
        '<div class="od-spacer"></div><label class="vh" for="acct-switch">切换示例账号</label>' +
        '<select class="select" id="acct-switch" style="max-width:190px">' + S.users.filter(function (u) { return u.status === '正常'; }).map(function (u) {
          return '<option value="' + u.id + '"' + (u.id === me.id ? ' selected' : '') + '>' + EE.esc(String(u.name).replace(/^accept_/, '')) + ' · ' + EE.esc(u.role) + '</option>';
        }).join('') + '</select></div>' +
      '<p class="hint" style="margin-top:10px">学习记录属于账号本人，管理员也看不到别人做过什么题。切换账号后，题库角色与可练范围会跟着变。</p></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">修改密码</h2></div>' +
      '<p class="hint" style="margin-top:10px">正式版本会校验旧密码、要求新密码强度，并在修改后撤销其他会话。原型只做表单校验，不保存也不发送密码。</p>' +
      '<div class="od-stack" style="--gap:14px;margin-top:14px;max-width:520px">' +
        '<div class="field"><label class="label" for="pw-old">当前密码</label><input class="input" id="pw-old" type="password" autocomplete="current-password"></div>' +
        '<div class="field"><label class="label" for="pw-new">新密码</label><input class="input" id="pw-new" type="password" autocomplete="new-password"><span class="field-err" id="pw-err" hidden>至少 8 位，且不能与当前密码相同</span></div>' +
        '<div class="field"><label class="label" for="pw-new2">再输一次</label><input class="input" id="pw-new2" type="password" autocomplete="new-password"></div>' +
        '<div><button class="btn btn-primary" type="button" id="pw-save">修改密码</button></div>' +
      '</div></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">登录设备</h2>' +
      '<span class="section-note">示例数据</span></div>' +
      '<div class="list" style="margin-top:12px">' +
        '<div class="list-row static"><div class="list-main"><span class="list-title">这台设备 · 当前会话</span><span class="list-meta">Windows · 最近活跃 刚刚</span></div><span class="tag ok">当前</span></div>' +
        '<div class="list-row static"><div class="list-main"><span class="list-title">手机浏览器</span><span class="list-meta">最近活跃 昨天 21:40</span></div><button class="btn btn-sm" type="button" data-signout="phone">退出</button></div>' +
      '</div>' +
      '<button class="btn btn-sm" style="margin-top:10px;align-self:flex-start" type="button" id="signout-others">退出其他设备</button></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">语言</h2></div>' +
      '<p class="hint" style="margin-top:12px">当前界面语言：中文。英文界面尚未翻译完成，因此这里不提供会切出一半中文的假开关。</p></section>' +

    '<section class="set-section"><div class="section-head"><h2 class="section-title">演示数据</h2></div>' +
      '<p class="hint" style="margin-top:10px">题库、学习记录、资料与考试历史只在当前页面内存里，刷新即回到种子状态。只有外观、预算与练习偏好会写进本地存储。</p>' +
      '<div class="od-cluster" style="margin-top:12px"><button class="btn" type="button" id="demo-reset">重置演示数据与偏好</button></div></section>';
}

function bindAccount(root) {
  var sw = root.querySelector('#acct-switch');
  if (sw) sw.onchange = function () {
    S.currentUserId = sw.value;
    EE.toast('已切换示例账号：' + String(EE.currentUser().name).replace(/^accept_/, ''));
    EE.render();
  };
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
    b.closest('.list-row').remove();
    EE.toast('已退出该设备（示例操作）');
  }; });
  var others = root.querySelector('#signout-others');
  if (others) others.onclick = function () {
    root.querySelectorAll('[data-signout]').forEach(function (b) { b.closest('.list-row').remove(); });
    EE.toast('已退出其他设备（示例操作）');
  };
  var reset = root.querySelector('#demo-reset');
  if (reset) reset.onclick = function () {
    EE.confirmDialog({ title: '重置演示数据？', body: '会清掉本地保存的外观与练习偏好，并回到种子状态。当前页面里的作答与编辑也会丢失。', confirm: '重置', danger: true,
      onConfirm: function () {
        try { localStorage.removeItem('ee.settings.v3'); } catch (e) {}
        location.hash = '#/today';
        location.reload();
      } });
  };
}

function aboutPanel() {  return '<section class="set-section"><div class="section-head"><h2 class="section-title">关于这个原型</h2></div>' +
      '<dl class="kv" style="margin-top:14px">' +
        '<div><dt>版本</dt><dd>0.3.0 · P3 交互原型</dd></div>' +
        '<div><dt>方向</dt><dd>Direction D · Editorial Precision</dd></div>' +
        '<div><dt>数据</dt><dd>题库、学习记录、资料与考试历史只在当前浏览器内存里；刷新后回到种子状态。只有外观、预算与练习偏好会保存在本地</dd></div>' +
        '<div><dt>不包含</dt><dd>真实登录鉴权、真实文件上传、真实 AI 调用、真实导入解析</dd></div>' +
      '</dl>' +
      '<p class="hint" style="margin-top:12px;max-width:66ch">原型里可以真实操作的：作答与判分、错题与薄弱的状态变化、复习间隔、排除与恢复、CSV / JSON / Markdown 导出、考试计时与交卷、笔记与文件预览下载。不能真实完成的动作，界面都会直说，不用「成功」提示掩盖。</p></section>' +

      '<section class="set-section"><div class="section-head"><h2 class="section-title">导出数据</h2></div>' +
      '<p class="hint" style="margin-top:10px">把当前的学习状态、题库与记录导出为 JSON，方便迁移或检查。导出的是这个原型此刻的真实状态，且不含任何密钥。</p>' +
      '<div class="od-cluster" style="margin-top:12px"><button class="btn" type="button" id="dt-export">导出 JSON</button>' +
      '<button class="btn" type="button" id="dt-preview">先看看里面有什么</button></div>' +
      '<div id="dt-box"></div></section>' +

      '<section class="set-section"><div class="section-head"><h2 class="section-title">实例</h2></div>' +
      '<p class="hint" style="margin-top:10px">账号、注册开关与密码由实例管理员管理；个人学习档案只有本人能看。</p>' +
      '<a class="btn" style="margin-top:12px;align-self:flex-start" href="#/instance">进入实例管理</a></section>';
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
}

function bindPractice(root) {
  var s = S.settings;
  var range = root.querySelector('#set-budget');
  if (range) {
    range.oninput = function () {
      s.dailyBudget = +range.value;
      root.querySelector('#set-budget-num').textContent = s.dailyBudget + ' 分钟';
      root.querySelector('#set-budget-q').textContent = Math.max(1, Math.round(s.dailyBudget / 1.4));
    };
    range.onchange = function () { persist(); EE.toast('每日预算已改为 ' + s.dailyBudget + ' 分钟'); };
  }
  var nw = root.querySelector('#set-new');
  if (nw) nw.onchange = function () {
    var v = Math.max(0, +nw.value || 0);
    s.newPerDay = v;
    nw.value = v;   /* 0 也要如实回显，不弹回默认值 */
    persist();
    EE.toast(v === 0 ? '新题上限已设 0：今天不会主动放新题，到期与错题照常' : '新题上限已改为 ' + v);
  };
  root.querySelectorAll('[data-flag]').forEach(function (el) {
    el.onchange = function () { s[el.dataset.flag] = el.checked; persist(); EE.toast('已保存'); EE.render(); };
  });
  var ar = root.querySelector('#set-autorate');
  if (ar) ar.onchange = function () { s.autoRate = ar.checked; persist(); EE.toast(ar.checked ? '已开启自动评级' : '已关闭自动评级'); EE.render(); };
}

function bindAI(root) {
  var s = S.settings;
  var save = root.querySelector('#ai-save');
  if (save) save.onclick = function () {
    var base = root.querySelector('#ai-base').value.trim();
    var model = root.querySelector('#ai-model').value.trim();
    var keyInput = root.querySelector('#ai-key');
    var key = keyInput ? keyInput.value.trim() : '';
    /* 校验失败不覆盖已经有效的配置 */
    var ok = /^https:\/\/.+/.test(base) && !!model;
    if (!ok) {
      s.aiState = 'error';
      persist();
      EE.toast(base && !/^https:/.test(base) ? '服务地址需要以 https:// 开头' : '配置不完整，未生效；原有配置保持不变');
      if (keyInput) keyInput.value = '';
      EE.render(); return;
    }
    s.aiBase = base; s.aiModel = model;
    s.aiState = 'saved'; s.aiConfigured = true;
    /* 密钥只在本次校验里使用，绝不写入 settings、不持久化、不导出 */
    if (keyInput) keyInput.value = '';
    persist();
    EE.toast(key ? '字段校验通过，密钥未保存。原型不发起真实请求' : '已保存地址与模型；原型不发起真实请求');
    EE.render();
  };
  var test = root.querySelector('#ai-test');
  if (test) test.onclick = function () {
    s.aiState = 'testing'; persist(); EE.render();
    setTimeout(function () {
      s.aiState = s.aiConfigured ? 'saved' : 'error';
      persist();
      EE.toast(s.aiConfigured ? '本地校验通过；原型不发起外部请求' : '配置不完整');
      EE.render();
    }, 700);
  };
  var sug = root.querySelector('#ai-suggest');
  if (sug) sug.onclick = function () {
    var m = root.querySelector('#ai-model');
    var b = root.querySelector('#ai-base');
    if (b && !b.value) b.value = 'https://api.openai.com/v1';
    if (m) m.value = 'gpt-4o-mini';
  };
  var clr = root.querySelector('#ai-clear');
  if (clr) clr.onclick = function () {
    /* 旧版原型曾把密钥存进浏览器存储：这里一并清掉历史残留，不影响其他设置 */
    try { localStorage.removeItem('ee.settings.v3'); } catch (e) {}
    s.aiBase = ''; s.aiModel = ''; s.aiConfigured = false; s.aiState = 'unconfigured';
    persist(); EE.toast('已清除本地保存的 AI 配置；如果之前输入过真实密钥，建议去服务商控制台轮换'); EE.render();
  };
}

function bindAbout(root) {
  var ex = root.querySelector('#dt-export');
  if (ex) ex.onclick = function () {
    var data = {
      exportedAt: new Date().toISOString(),
      settings: safeSettings(),
      banks: S.banks,
      questions: S.questions,
      state: S.state,
      notes: S.notes,
      examProfiles: S.examProfiles,
      examHistory: S.examHistory,
      practiceHistory: S.practiceHistory
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'easyexam-prototype-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    EE.toast('已导出 JSON');
  };
  var pv = root.querySelector('#dt-preview');
  if (pv) pv.onclick = function () {
    var box = root.querySelector('#dt-box');
    if (box.innerHTML) { box.innerHTML = ''; return; }
    var counts = {
      '题库': S.banks.length, '题目': S.questions.length,
      '有学习状态的题': Object.keys(S.state).filter(function (k) { return S.state[k].attempts > 0; }).length,
      '资料': S.notes.length, '考试历史': S.examHistory.length, '练习会话': S.sessions.length
    };
    box.innerHTML = '<div class="panel-rule" style="margin-top:14px;padding:16px"><div class="stat-row" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
      Object.keys(counts).map(function (k) { return C.stat(counts[k], k); }).join('') + '</div></div>';
  };
}
})(window);
