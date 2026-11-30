/* 实例管理：用户列表、注册开关、禁用与重置密码；保护最后一个管理员，不做自重置。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

var statusFilter = 'all';
var q = '';
/* 注册开关以领域状态为准，按账号切换时不会被页内旧值覆盖 */

V.instance = {
  render: function () {
    var me = EE.currentUser();
    var isAdmin = me && me.role === '管理员';
    if (!isAdmin) {
      return '<div class="forbidden">' +
        '<span class="forbidden-code">403</span>' +
        '<h1 class="page-title" style="font-size:var(--fs-2xl)">需要实例管理员权限</h1>' +
        '<p class="page-sub" style="margin-top:12px">当前账号是「' + EE.esc(me ? me.name : '未知') + '」，不是管理员。实例管理只对管理员开放，其他账号可以照常做题与看自己的档案。</p>' +
        '<div class="od-cluster" style="margin-top:24px;justify-content:center"><a class="btn btn-primary" href="#/today">回到今天</a><a class="btn" href="#/login">切换账号</a></div>' +
        '<p class="hint" style="margin-top:20px;text-align:center">想体验管理员视角？去「切换示例账号」选一名管理员。</p></div>';
    }
    var users = S.users.filter(function (u) {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (q && u.name.toLowerCase().indexOf(q.toLowerCase()) < 0) return false;
      return true;
    });
    var adminCount = S.users.filter(function (u) { return u.role === '管理员' && u.status === '正常'; }).length;
    var registrationOpen = S.instance.registrationOpen !== false;

    return '<header class="page-head"><div><p class="page-eyebrow">设置 / 实例管理</p><h1 class="page-title">实例管理</h1>' +
      '<p class="page-sub">这个实例下所有账号。学习记录彼此隔离，管理员也看不到别人做过什么题。</p></div>' +
      '<div class="page-actions"><a class="btn" href="#/settings">回到设置</a></div></header>' +

      '<div class="notice info" style="margin-top:16px">' + EE.icon('shield') +
        '<div class="notice-body"><span class="notice-title">这里改的是原型自己的示例账号</span>' +
        '<span>禁用、改角色、注册开关会真的改变这份示例数据，刷新后恢复种子状态。重置密码只生成一个演示字符串，不对应任何可用凭据。正式版本由后端执行并记录审计日志。</span></div></div>' +

      '<section style="margin-top:20px"><div class="section-head"><h2 class="section-title">切换示例账号</h2>' +
        '<span class="section-note">当前：' + EE.esc(me.name) + '（' + me.role + '）</span></div>' +
        '<p class="hint" style="margin-top:6px">切换后，题库里的角色、可练范围、实例管理权限都会按新身份生效；学习记录、资料与考试历史也各自隔离，不会看到上一个账号做过什么。</p>' +
        '<div class="od-cluster" style="margin-top:10px">' +
          S.users.filter(function (u) { return u.status === '正常'; }).map(function (u) {
            var on = u.id === me.id;
            return '<button class="chip' + (on ? ' is-on' : '') + '" type="button" data-as="' + u.id + '">' + EE.esc(u.name.replace(/^accept_/, '')) + ' · ' + u.role + (on ? ' · 当前' : '') + '</button>';
          }).join('') +
        '</div>' +
      '</section>' +

      '<section style="margin-top:28px"><div class="section-head"><h2 class="section-title">注册</h2>' +
        '<label class="switch-row" style="border:0;padding:0"><span class="switch-text"><span class="switch-title" id="reg-state">' + (registrationOpen ? '开放注册' : '关闭注册') + '</span>' +
        '<span class="switch-desc">' + (registrationOpen ? '任何人都可以注册账号。家庭使用通常保持开放。' : '登录页不再显示注册入口，已有账号仍可登录。') + '</span></span>' +
        '<input type="checkbox" class="switch" id="reg-switch"' + (registrationOpen ? ' checked' : '') + '></label></div>' +
        '<p class="hint" style="margin-top:10px">第一个注册的用户会自动成为管理员。之后注册的账号默认是普通用户，由管理员按需提升。</p></section>' +

      '<section style="margin-top:32px"><div class="section-head"><h2 class="section-title">账号 <span class="section-count">' + S.users.length + '</span></h2>' +
        '<span class="section-note">' + adminCount + ' 名管理员 · 至少保留 1 名</span></div>' +
        '<div class="od-row" style="margin-top:14px;gap:12px;flex-wrap:wrap">' +
          '<div class="search-box" style="flex:1;min-width:200px">' + EE.icon('search') + '<input class="input" id="u-q" placeholder="搜索用户名" value="' + EE.esc(q) + '"></div>' +
          '<div class="segmented">' +
            [['all', '全部'], ['正常', '正常'], ['已禁用', '已禁用']].map(function (p) {
              return '<button class="segment" type="button" data-status="' + p[0] + '" aria-checked="' + (statusFilter === p[0]) + '">' + p[1] + '</button>';
            }).join('') + '</div>' +
        '</div>' +
        '<div class="list" style="margin-top:14px">' + (users.length ? users.map(function (u) {
          var isMe = u.id === EE.currentUser().id;
          var isLastAdmin = u.role === '管理员' && u.status === '正常' && adminCount <= 1;
          return '<div class="list-row static">' +
            '<span class="user-avatar" aria-hidden="true">' + EE.esc(u.name.replace(/^accept_/, '').slice(0, 1)) + '</span>' +
            '<div class="list-main"><span class="list-title" style="font-weight:400">' + EE.esc(u.name) + (isMe ? ' <span class="tag plain">我</span>' : '') + '</span>' +
              '<span class="list-meta">' + EE.esc(u.role) + ' · 创建于 ' + u.created + ' · 最近活跃 ' + u.active + '</span></div>' +
            '<div class="list-side">' +
              (u.status === '已禁用' ? '<span class="tag plain">已禁用</span>' : '<span class="tag ok">正常</span>') +
              (isMe ? '<span class="hint">不能对自己操作</span>'
                : '<button class="icon-btn sm" type="button" data-user-menu="' + u.id + '" aria-label="账号操作">' + EE.icon('more') + '</button>') +
            '</div>' +
          '</div>' + (isLastAdmin && users.length > 1 ? '<p class="hint" style="padding:0 0 4px 44px">这是唯一可用的管理员，不能被禁用或降级。</p>' : '');
        }).join('') : C.empty('没有匹配的账号', '换个关键词或切换状态筛选。', '')) + '</div>' +
      '</section>' +

      '<section style="margin-top:32px"><div class="section-head"><h2 class="section-title">这个实例</h2></div>' +
        '<dl class="kv" style="margin-top:14px">' +
          '<div><dt>部署方式</dt><dd>自托管，单实例</dd></div>' +
          '<div><dt>用户数</dt><dd>' + S.users.length + ' 人</dd></div>' +
          '<div><dt>数据位置</dt><dd>本机数据库；备份由实例管理员负责</dd></div>' +
        '</dl></section>';
  },
  mount: function (root) {
    var rq = root.querySelector('#u-q');
    if (rq) {
      var t = null;
      rq.oninput = function () {
        q = rq.value;
        clearTimeout(t);
        t = setTimeout(function () { EE.render(); }, 250);
      };
    }
    root.querySelectorAll('[data-status]').forEach(function (b) { b.onclick = function () { statusFilter = b.dataset.status; EE.render(); }; });
    root.querySelectorAll('[data-as]').forEach(function (b) { b.onclick = function () {
      if (!EE.switchUser(b.dataset.as)) return;
      EE.toast('已切换到 ' + EE.currentUser().name + '，权限、可见范围与个人数据随之变化');
      EE.nav('#/today');
    }; });
    var reg = root.querySelector('#reg-switch');
    if (reg) reg.onchange = function () {
      S.instance.registrationOpen = reg.checked;
      EE.toast(reg.checked ? '已开放注册' : '已关闭注册，登录页不再显示注册入口');
      EE.render();
    };
    root.querySelectorAll('[data-user-menu]').forEach(function (b) {
      b.onclick = function () {
        var u = S.users.find(function (x) { return x.id === b.dataset.userMenu; });
        var adminCount = S.users.filter(function (x) { return x.role === '管理员' && x.status === '正常'; }).length;
        var items = [
          { label: u.status === '已禁用' ? '启用账号' : '禁用账号', icon: 'lock', danger: u.status !== '已禁用',
            onClick: function () { toggleDisable(u, adminCount); } },
          { label: '重置密码', icon: 'key', onClick: function () { resetPassword(u); } },
          { sep: true },
          { label: u.role === '管理员' ? '降为普通用户' : '提升为管理员', icon: 'users',
            onClick: function () { toggleRole(u, adminCount); } }
        ];
        EE.openMenu(b, items);
      };
    });
  }
};

function toggleDisable(u, adminCount) {
  if (u.status === '正常') {
    if (u.role === '管理员' && adminCount <= 1) {
      EE.openDialog({ title: '不能禁用最后一个管理员', narrow: true,
        body: '<p style="margin:0;font-size:var(--fs-sm);color:var(--ink-2)">这个实例只剩这一名可用的管理员。禁用后将没有人能管理账号。先提升另一名用户为管理员，再禁用这个账号。</p>',
        foot: '<button class="btn" type="button" data-close>知道了</button>' });
      return;
    }
    EE.confirmDialog({ title: '禁用「' + u.name + '」？', body: '对方会立即退出，之后无法登录。他的学习记录、题库与资料都保留；重新启用后一切照旧。', confirm: '禁用', danger: true,
      onConfirm: function () { u.status = '已禁用'; EE.toast('已禁用'); EE.render(); } });
    return;
  }
  u.status = '正常'; EE.toast('已启用'); EE.render();
}

function toggleRole(u, adminCount) {
  if (u.role === '管理员' && adminCount <= 1) {
    EE.openDialog({ title: '不能降级最后一个管理员', narrow: true,
      body: '<p style="margin:0;font-size:var(--fs-sm);color:var(--ink-2)">实例必须至少保留一名可用的管理员。先提升另一名用户，再操作这个账号。</p>',
      foot: '<button class="btn" type="button" data-close>知道了</button>' });
    return;
  }
  if (u.role === '管理员') {
    EE.confirmDialog({ title: '降为普通用户？', body: '对方会失去实例管理权限，但自己的题库与学习记录不受影响。', confirm: '降级',
      onConfirm: function () { u.role = '普通用户'; EE.toast('已降为普通用户'); EE.render(); } });
  } else {
    EE.confirmDialog({ title: '提升为管理员？', body: '管理员可以管理所有账号与注册开关，但看不到别人的学习记录。', confirm: '提升',
      onConfirm: function () { u.role = '管理员'; EE.toast('已提升为管理员'); EE.render(); } });
  }
}

function resetPassword(u) {
  var pwd = 'EE-' + Math.random().toString(36).slice(2, 6) + '-' + Math.random().toString(36).slice(2, 6);
  EE.openDialog({ title: '重置「' + u.name + '」的密码', eyebrow: '只显示这一次', narrow: true,
    body: '<p style="margin:0 0 12px;font-size:var(--fs-sm);color:var(--ink-2)">关闭后无法再次查看这个密码。请通过安全的方式交给对方，并提醒他登录后立即修改。</p>' +
      '<div class="pwd-box"><span class="mono" id="new-pwd">' + pwd + '</span>' +
      '<button class="icon-btn sm" type="button" id="pwd-copy" aria-label="复制">' + EE.icon('copy') + '</button></div>' +
      '<p class="hint" style="margin-top:8px">这是演示字符串，不是真实凭据。正式版本里旧密码会立即失效，已登录的会话会在下次验证时退出。</p>',
    foot: '<button class="btn btn-primary" type="button" id="pwd-done">我已抄下</button>',
    onMount: function (d) {
      d.querySelector('#pwd-copy').onclick = function () {
        if (navigator.clipboard) navigator.clipboard.writeText(pwd).then(function () { EE.toast('已复制'); }, function () { EE.toast('复制失败，请手动抄写'); });
        else EE.toast('这个环境不支持自动复制，请手动抄写');
      };
      d.querySelector('#pwd-done').onclick = function () { EE.closeDialog(); EE.toast('密码已重置'); };
    } });
}
})(window);
