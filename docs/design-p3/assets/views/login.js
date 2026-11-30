/* 登录：整页，左侧书脊、右侧纸面。原型不校验密码，这一点直说。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S;
var V = EE.views;

V.login = {
  render: function () {
    var open = S.instance.registrationOpen !== false;
    var noUsers = S.users.length === 0;
    return '<div class="login-shell">' +
      '<aside class="login-spine">' +
        '<div class="login-brand"><span class="brand-mark" aria-hidden="true">易</span>' +
          '<span><span class="brand-name">易考宝</span><span class="brand-sub">私人学习档案</span></span></div>' +
        '<div class="login-spine-body">' +
          '<p class="login-kicker">自托管 · 家庭与小团队</p>' +
          '<h1 class="login-statement">今天只做一份<br>排好的队列。</h1>' +
          '<ul class="login-points">' +
            '<li><span class="login-point-n">01</span><span>今天页只给你一份去重后的队列：到期错题、到期复习、错题、薄弱、新题，按顺序排好。</span></li>' +
            '<li><span class="login-point-n">02</span><span>答对的题不会凭空变成错题，也不会被偷偷建卡；错题只在你答错或标了薄弱时产生。</span></li>' +
            '<li><span class="login-point-n">03</span><span>题库可以共享，学习记录不行。管理员也看不到别人做过什么题。</span></li>' +
            '<li><span class="login-point-n">04</span><span>数据在你自己的机器上。换机、备份、删除，都由你决定。</span></li>' +
          '</ul>' +
        '</div>' +
        '<p class="login-foot-note">易考宝 · 本地部署，无云端账号</p>' +
      '</aside>' +
      '<main class="login-main">' +
        '<div class="login-card">' +
          '<div class="notice info" id="proto-note" style="margin-bottom:20px">' + EE.icon('info') +
            '<div class="notice-body"><span class="notice-title">这是交互原型</span>' +
            '<span>原型没有接入真实登录鉴权，不会校验密码。下面的表单展示正式版的登录形态；点「进入」会以演示账号直接打开产品。</span></div></div>' +
          (noUsers
            ? '<p class="page-eyebrow">首次启动</p><h2 class="login-title">创建第一个管理员</h2>' +
              '<p class="page-sub">这个实例还没有账号。第一个注册的人会成为管理员，可以管理后续账号与注册开关。</p>'
            : '<p class="page-eyebrow">登录</p><h2 class="login-title">继续你的学习</h2>' +
              '<p class="page-sub">用这个实例里的账号登录。忘记密码请联系实例管理员重置。</p>') +
          '<div class="od-stack" style="--gap:16px;margin-top:20px">' +
            '<div class="field"><label class="label" for="lg-user">用户名</label><input class="input input-lg" id="lg-user" autocomplete="username" placeholder="例如 accept_admin_1794570360969"></div>' +
            '<div class="field"><label class="label" for="lg-pass">密码</label><input class="input input-lg" id="lg-pass" type="password" autocomplete="current-password" placeholder="••••••••"></div>' +
            '<button class="btn btn-primary btn-hero btn-block" type="button" id="lg-go">' + (noUsers ? '创建并进入' : '进入') + '</button>' +
          '</div>' +
          '<p class="hint" style="margin-top:12px">原型不校验密码，点击后会打开演示账号。</p>' +
          (open
            ? '<div class="login-alt"><span class="hint">还没有账号？</span><button class="link-btn" type="button" id="lg-reg">注册</button></div>'
            : '<div class="login-alt"><span class="hint">这个实例已关闭注册。已有账号仍可登录；需要新账号请联系管理员。</span></div>') +
          '<div class="login-divider"><span>或</span></div>' +
          '<button class="btn btn-block" type="button" id="lg-demo">以演示账号浏览，不填表单</button>' +
        '</div>' +
        '<p class="login-legal">易考宝不放广告、不做学习排名、不把题目发给第三方。AI 辅助默认关闭，开启后由你自己填写服务地址与密钥。</p>' +
      '</main>' +
    '</div>';
  },
  mount: function (root) {
    var user = root.querySelector('#lg-user');
    var pass = root.querySelector('#lg-pass');
    var go = root.querySelector('#lg-go');
    if (go) go.onclick = function () {
      /* 不校验密码；按用户名匹配实例里的示例账号。禁用账号拒绝进入，匹配不到不假装成功。 */
      var v = (user.value || '').trim();
      var active = S.users.filter(function (u) { return u.status === '正常'; });
      var hit = null;
      if (v) {
        hit = active.find(function (u) { return u.name.toLowerCase() === v.toLowerCase(); }) ||
          active.find(function (u) { return u.name.toLowerCase().indexOf(v.toLowerCase()) >= 0; });
        if (!hit) {
          var off = S.users.find(function (u) { return u.name.toLowerCase().indexOf(v.toLowerCase()) >= 0; });
          if (off) { EE.toast('「' + off.name + '」已被实例管理员禁用，不能登录'); return; }
          EE.toast('这个实例里没有匹配的账号：' + v); return;
        }
      } else {
        hit = (EE.currentUser && EE.currentUser() && EE.currentUser().status === '正常') ? EE.currentUser() : active[0];
        if (!hit) { EE.toast('这个实例还没有可用的账号'); return; }
        EE.toast('原型不校验密码，已用示例账号「' + hit.name + '」进入');
      }
      if (!EE.signIn(hit.id)) return;
      EE.nav('#/today');
    };
    [user, pass].forEach(function (el) {
      if (el) el.onkeydown = function (e) { if (e.key === 'Enter') go.click(); };
    });
    var demo = root.querySelector('#lg-demo');
    if (demo) demo.onclick = function () {
      var admin = S.users.find(function (u) { return u.role === '管理员' && u.status === '正常'; }) ||
        S.users.find(function (u) { return u.status === '正常'; });
      if (!admin) { EE.toast('这个实例还没有可用的账号'); return; }
      if (!EE.signIn(admin.id)) return;
      EE.toast('已以「' + admin.name + '」进入示例实例');
      EE.nav('#/today');
    };
    var reg = root.querySelector('#lg-reg');
    if (reg) reg.onclick = function () {
      EE.openDialog({ title: '注册账号', eyebrow: '这个实例', narrow: true,
        body: '<p style="margin:0 0 12px;font-size:var(--fs-sm);color:var(--ink-2)">正式版里，注册会创建账号。第一个注册的用户自动成为管理员。</p>' +
          '<div class="od-stack" style="--gap:14px"><div class="field"><label class="label" for="rg-u">用户名</label><input class="input" id="rg-u"></div>' +
          '<div class="field"><label class="label" for="rg-p">密码</label><input class="input" id="rg-p" type="password"></div></div>' +
          '<p class="hint" style="margin-top:10px">原型不会真的创建账号，也不会把输入保存到任何地方。</p>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="rg-go">注册并进入</button>',
        onMount: function (d) { d.querySelector('#rg-go').onclick = function () {
          EE.closeDialog();
          EE.toast('原型不会创建账号，也没有把你输入的密码保存到任何地方；请用上方示例账号进入');
        }; } });
    };
  }
};

V.forbidden = {
  render: function (ctx) {
    var reason = ctx.query.reason;
    var admin = reason === 'admin';
    return '<div class="forbidden">' +
      '<span class="forbidden-code">' + (admin ? '403' : '403') + '</span>' +
      '<h1 class="page-title" style="font-size:var(--fs-2xl)">' + (admin ? '需要实例管理员权限' : '你没有这个题库的访问权限') + '</h1>' +
      '<p class="page-sub" style="margin-top:12px">' + (admin
        ? '实例管理只对管理员开放。如果你是家庭里负责部署的人，请用管理员账号登录；其他账号可以照常做题与看自己的档案。'
        : '这个题库由别人共享，或已取消共享给你。你的学习记录仍然保留，只是现在打不开它的题目。') + '</p>' +
      '<div class="od-cluster" style="margin-top:24px;justify-content:center">' +
        '<a class="btn btn-primary" href="#/today">回到今天</a>' +
        '<a class="btn" href="#/banks">去题库列表</a>' +
        (admin ? '<a class="btn" href="#/login">切换账号</a>' : '') +
      '</div>' +
      '<p class="hint" style="margin-top:20px;text-align:center;max-width:48ch">不是权限问题？<button class="link-btn" type="button" id="fb-report">报告一个链接错误</button></p>' +
    '</div>';
  },
  mount: function (root) {
    var b = root.querySelector('#fb-report');
    if (b) b.onclick = function () {
      EE.openDialog({ title: '报告链接错误', narrow: true,
        body: '<div class="field"><label class="label" for="fb-note">发生了什么</label><textarea class="textarea" id="fb-note" placeholder="例如：从资料页点过来打不开"></textarea></div>' +
          '<p class="hint" style="margin-top:8px">原型不会真的发送，只展示提交后的反馈。</p>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="fb-go">提交</button>',
        onMount: function (d) { d.querySelector('#fb-go').onclick = function () {
          EE.closeDialog();
          EE.toast('已记录（原型不发送）');
        }; } });
    };
  }
};
})(window);
