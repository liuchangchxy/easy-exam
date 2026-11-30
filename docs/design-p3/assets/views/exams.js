/* 模考中心：默认只给一个开考表单 + 最近成绩；考试方案与历史按需要展开。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;
var cfg = { bank: 'b_main', count: 10, minutes: 120, record: true };
var histFilter = { range: 'all', via: 'all' };

V.exams = {
  render: function () {
    var banks = S.banks.filter(function (b) { return !b.archived && EE.canAccess(b); });
    var latest = S.examHistory[0];
    var h = S.examHistory.filter(function (r) {
      if (histFilter.via !== 'all' && r.via !== histFilter.via) return false;
      if (histFilter.range !== 'all') {
        var days = +histFilter.range;
        var t = Date.parse(r.at.replace(' ', 'T'));
        if (!isNaN(t) && Date.now() - t > days * 86400000) return false;
      }
      return true;
    });

    return '<header class="page-head"><div>' +
      '<p class="page-eyebrow">模考</p><h1 class="page-title">模考</h1>' +
      '<p class="page-sub">按题库随机组卷，交卷前不显示对错与解析。也可以使用准备好的考试方案。</p></div>' +
      '<div class="page-actions"><a class="btn" href="#/diagnosis">学习档案</a></div></header>' +

      (latest ? '<div class="notice info" style="margin:16px 0 0">' + EE.icon('chart') +
        '<div class="notice-body"><span class="notice-title">最近一次：' + EE.esc(latest.name) + '</span>' +
        '<span>' + latest.at + ' · ' + EE.examRate(latest) + '% 得分率 · ' + latest.score + ' / ' + latest.full + ' 分</span>' +
        '<button class="btn btn-sm" style="align-self:flex-start;margin-top:6px" type="button" data-report="' + latest.id + '">看成绩报告</button></div></div>' : '') +

      '<section style="margin-top:28px"><div class="section-head"><h2 class="section-title">开始一场</h2>' +
        '<span class="section-note">默认随机抽题</span></div>' +
        '<div class="od-grid" style="--od-cols:3;--od-gap:16px;margin-top:16px">' +
          '<div class="field"><label class="label" for="ex-bank">题库</label><select class="select" id="ex-bank">' +
            banks.map(function (b) { return '<option value="' + b.id + '"' + (b.id === cfg.bank ? ' selected' : '') + '>' + EE.esc(b.name) + '（可抽 ' + EE.bankCounts(b).mine + ' 题）</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label class="label" for="ex-count">题目数量</label>' +
            '<div class="od-cluster"><input class="input" id="ex-count" type="number" min="1" value="' + cfg.count + '" style="max-width:90px">' +
            ['10', '20', '50'].map(function (n) { return '<button class="chip" type="button" data-count="' + n + '">' + n + ' 题</button>'; }).join('') + '</div></div>' +
          '<div class="field"><label class="label" for="ex-min">考试时长</label>' +
            '<div class="od-cluster"><input class="input" id="ex-min" type="number" min="1" value="' + cfg.minutes + '" style="max-width:90px"><span class="hint">分钟</span></div></div>' +
        '</div>' +
        '<div class="od-row" style="margin-top:16px;flex-wrap:wrap;gap:16px">' +
          '<label class="check"><input type="checkbox" id="ex-record"' + (cfg.record ? ' checked' : '') + '> 纳入学习记录</label>' +
          '<span class="hint">关闭后这一场不计错题、不改复习计划，报告仍可回看。</span>' +
          '<div class="od-spacer"></div>' +
          '<button class="btn" type="button" id="ex-preview">预览组卷</button>' +
          '<button class="btn btn-primary btn-hero" type="button" id="ex-go">开始考试</button>' +
        '</div>' +
        '<div id="ex-preview-box"></div>' +
      '</section>' +

      '<section style="margin-top:36px"><div class="section-head"><h2 class="section-title">考试方案 <span class="section-count">' + S.examProfiles.length + '</span></h2>' +
        '<button class="btn btn-sm" type="button" id="pf-new">新建方案</button></div>' +
        '<p class="hint" style="margin-top:6px">按题型、难度、章节与分值配比组卷。没有蓝图时，上面那套随机抽题照样可用。</p>' +
        '<div class="list" style="margin-top:8px">' + S.examProfiles.map(function (p) {
          return '<div class="list-row static"><div class="list-main">' +
            '<span class="list-title">' + EE.esc(p.name) + (p.unconfigured ? ' <span class="tag warn">未配置配额</span>' : '') + '</span>' +
            '<span class="list-meta">' + EE.esc(p.blueprint) + ' · 已考 ' + p.records + ' 场' + (p.negative ? ' · 答错扣 ' + p.negative + ' 分' : '') + '</span></div>' +
            '<div class="list-side"><button class="btn btn-sm" type="button" data-pf-edit="' + p.id + '">编辑方案</button>' +
            '<button class="btn btn-sm btn-primary" type="button" data-pf-start="' + p.id + '">按方案开考</button></div></div>';
        }).join('') + '</div>' +
      '</section>' +

      '<section style="margin-top:36px"><div class="section-head"><h2 class="section-title">考试记录 <span class="section-count">' + S.examHistory.length + '</span></h2>' +
        '<div class="od-cluster">' +
          '<select class="select" id="h-range" style="width:auto"><option value="all">全部</option><option value="30">近 30 天</option><option value="90">近 90 天</option></select>' +
          '<select class="select" id="h-via" style="width:auto"><option value="all">全部交卷方式</option><option value="手动交卷">手动交卷</option><option value="到点自动交卷">到点自动交卷</option></select>' +
        '</div></div>' +
        '<div class="list" style="margin-top:8px">' + (h.length ? h.map(function (r) {
          var viaTag = r.via === '到点自动交卷' ? '<span class="tag warn">到点自动交卷</span>' : '<span class="tag plain">手动交卷</span>';
          return '<div class="list-row static"><div class="list-main">' +
            '<span class="list-title">' + EE.esc(r.name) + '</span>' +
            '<span class="list-meta">' + r.at + ' · 用时 ' + r.mins + ' 分钟 · ' + r.items + ' 题 ' + viaTag + '</span></div>' +
            '<div class="list-side"><span class="list-end"><b>' + r.score + ' / ' + r.full + '</b> 分<span class="muted"> · ' + EE.examRate(r) + '%</span></span>' +
            '<button class="btn btn-sm" type="button" data-report="' + r.id + '">查看报告</button></div></div>';
        }).join('') : C.empty('没有符合条件的记录', '换一个时间范围或交卷方式。', '')) + '</div>' +
        '<details style="margin-top:16px"><summary class="link-btn" style="cursor:pointer">得分率与正确率有什么区别？</summary>' +
          '<p class="hint" style="margin-top:8px;max-width:70ch">得分率 = 客观题得分 ÷ 客观题满分，未作答的题按 0 分计入分子、但仍占满分。已答正确率 = 答对的已答客观题 ÷ 已答客观题，只看你实际做过的题。两个分母不同，所以数值会不一样。</p></details>' +
      '</section>';
  },
  mount: function (root) {
    var bankSel = root.querySelector('#ex-bank');
    bankSel.onchange = function () { cfg.bank = bankSel.value; };
    var cnt = root.querySelector('#ex-count'); cnt.oninput = function () { cfg.count = Math.max(1, +cnt.value || 1); };
    root.querySelectorAll('[data-count]').forEach(function (b) { b.onclick = function () { cfg.count = +b.dataset.count; cnt.value = cfg.count; }; });
    var mn = root.querySelector('#ex-min'); mn.oninput = function () { cfg.minutes = Math.max(1, +mn.value || 1); };
    var rec = root.querySelector('#ex-record'); rec.onchange = function () { cfg.record = rec.checked; };

    /* 历史筛选：真的筛，不是摆设 */
    var hr = root.querySelector('#h-range'), hv = root.querySelector('#h-via');
    if (hr) hr.onchange = function () { histFilter.range = hr.value; EE.render(); };
    if (hv) hv.onchange = function () { histFilter.via = hv.value; EE.render(); };
    if (hr) hr.value = histFilter.range;
    if (hv) hv.value = histFilter.via;

    root.querySelector('#ex-preview').onclick = function () {
      var b = EE.bank(cfg.bank), avail = EE.bankCounts(b).mine;
      var need = cfg.count, fix = Math.min(need, avail);
      var box = root.querySelector('#ex-preview-box');
      box.innerHTML = '<div class="panel-rule" style="margin-top:16px;padding:20px">' +
        '<div class="od-row"><span class="list-title">组卷预览</span><div class="od-spacer"></div><span class="tag ' + (fix < need ? 'warn' : 'ok') + '">' + (fix < need ? '补足 ' + (need - fix) + ' 题' : '配额充足') + '</span></div>' +
        '<div class="od-stack" style="--gap:6px;margin-top:12px;font-size:var(--fs-sm)">' +
          '<div class="od-row"><span style="color:var(--ink-3);width:96px">题库可抽</span><span>' + avail + ' 题</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:96px">本次题量</span><span>' + need + ' 题</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:96px">实际出卷</span><span>' + fix + ' 题' + (fix < need ? '（可抽题不足，已按规则补齐到题库上限）' : '') + '</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:96px">时长</span><span>' + cfg.minutes + ' 分钟</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:96px">学习记录</span><span>' + (cfg.record ? '纳入' : '不纳入') + '</span></div>' +
        '</div></div>';
    };

    root.querySelector('#ex-go').onclick = function () { startExam(cfg); };
    root.querySelectorAll('[data-pf-start]').forEach(function (b) {
      b.onclick = function () {
        var p = S.examProfiles.find(function (x) { return x.id === b.dataset.pfStart; });
        if (p.unconfigured) { EE.toast('这个方案还没有配额段，先用随机抽题'); return; }
        EE.confirmDialog({ title: '按「' + p.name + '」开考？', body: '将按方案配额抽题：' + p.blueprint + '。交卷前不显示对错。', confirm: '开始',
          onConfirm: function () { startExam({ bank: cfg.bank, count: 12, minutes: 120, record: p.record, profile: p }); } });
      };
    });
    root.querySelectorAll('[data-pf-edit]').forEach(function (b) { b.onclick = function () {
      var p = S.examProfiles.find(function (x) { return x.id === b.dataset.pfEdit; });
      EE.openDrawer({ title: '编辑方案', body:
        '<div class="od-stack" style="--gap:16px">' +
        '<div class="field"><label class="label" for="pf-n">名称</label><input class="input" id="pf-n" value="' + EE.esc(p.name) + '"></div>' +
        '<div class="field"><span class="label">配额段</span><span class="hint">' + EE.esc(p.blueprint) + '</span>' +
          '<button class="btn btn-sm" type="button" style="align-self:flex-start" id="pf-addseg">添加配额段</button></div>' +
        '<div class="field"><label class="label" for="pf-neg">答错扣分</label><input class="input" id="pf-neg" type="number" min="0" max="5" step="0.5" value="' + p.negative + '"><span class="hint">0 表示不扣分。扣分不会低于 0 分。</span></div>' +
        '<label class="check"><input type="checkbox" id="pf-rec"' + (p.record ? ' checked' : '') + '> 默认纳入学习记录</label>' +
        '</div>',
        foot: '<button class="btn" type="button" id="pf-del">删除方案</button><div class="od-spacer"></div><button class="btn" type="button" id="pf-cancel">取消</button><button class="btn btn-primary" type="button" id="pf-save">保存</button>',
        onMount: function (dr) {
          dr.querySelector('#pf-addseg').onclick = function () { EE.toast('配额段：题型 / 难度 / 章节 / 数量（演示环境未接入编辑器）'); };
          dr.querySelector('#pf-save').onclick = function () {
            p.name = dr.querySelector('#pf-n').value || p.name;
            p.negative = +dr.querySelector('#pf-neg').value || 0;
            p.record = dr.querySelector('#pf-rec').checked;
            EE.closeDrawer(); EE.toast('方案已保存'); EE.render();
          };
          dr.querySelector('#pf-cancel').onclick = EE.closeDrawer;
          dr.querySelector('#pf-del').onclick = function () {
            EE.confirmDialog({ title: '删除方案？', body: '已考过的成绩报告不受影响，永久保留。', confirm: '删除', danger: true,
              onConfirm: function () { S.examProfiles = S.examProfiles.filter(function (x) { return x.id !== p.id; }); EE.closeDrawer(); EE.toast('已删除'); EE.render(); } });
          };
        } });
    }; });
    root.querySelector('#pf-new').onclick = function () {
      S.examProfiles.push({ id: 'p' + Date.now(), name: '新考试方案', blueprint: '尚未添加配额段', negative: 0, floorZero: true, record: true, records: 0, unconfigured: true });
      EE.toast('已新建方案，去配额段里补充'); EE.render();
    };
    root.querySelectorAll('[data-report]').forEach(function (b) { b.onclick = function () { EE.nav('#/exam/' + b.dataset.report + '?report=1'); }; });
  }
};

function startExam(o) {
  var pool = S.questions.filter(EE.practiceable).filter(function (q) { return q.bank === o.bank; });
  if (!pool.length) { EE.toast('这个题库没有可抽的题'); return; }
  var n = Math.min(o.count, pool.length);
  var qids = pool.slice().sort(function () { return Math.random() - .5; }).slice(0, n).map(function (q) { return q.id; });
  var sess = { id: 'ex' + Date.now(), mode: 'EXAM', bank: o.bank, title: '模考 · ' + EE.bank(o.bank).name,
    qids: qids, index: 0, answers: {}, verdicts: {}, flags: {}, done: false,
    startedAt: Date.now(), deadline: Date.now() + o.minutes * 60000, minutes: o.minutes, record: o.record, profile: o.profile };
  S.sessions.unshift(sess);
  EE.nav('#/exam/' + sess.id);
}
})(window);
