/* 模考中心：开考表单 + 进行中的考试 + 考试方案 + 考试记录。
   预览与「开始考试」共用同一份组卷结果；方案编辑使用独立草稿，取消不写入。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;
var cfg = { bank: 'b_main', count: 10, minutes: 120, timed: true, record: true };
var histFilter = { range: 'all', via: 'all' };
var previewKey = '';
var preview = null;

V.exams = {
  render: function () {
    var banks = S.banks.filter(function (b) { return !b.archived && EE.canAccess(b) && EE.bankCounts(b).mine > 0; });
    if (!banks.some(function (b) { return b.id === cfg.bank; })) cfg.bank = banks.length ? banks[0].id : '';
    var latest = S.examHistory[0];
    var running = EE.activeExams();

    var h = S.examHistory.filter(function (r) {
      var via = typeof r.via === 'string' ? r.via : '';
      if (histFilter.via !== 'all' && via !== histFilter.via) return false;
      if (histFilter.range !== 'all') {
        var days = +histFilter.range;
        var t = endTime(r);
        if (t != null && Date.now() - t > days * 86400000) return false;
      }
      return true;
    });

    return '<header class="page-head"><div>' +
      '<p class="page-eyebrow">模考</p><h1 class="page-title">模考</h1>' +
      '<p class="page-sub">按题库抽题或按方案组卷，交卷前不显示对错与解析。是否纳入学习记录由你决定，成绩与报告都会保留。</p></div>' +
      '<div class="page-actions"><a class="btn" href="#/diagnosis">学习档案</a></div></header>' +

      (running.length ? '<div class="notice warn" style="margin:16px 0 0">' + EE.icon('clock') +
        '<div class="notice-body"><span class="notice-title">有 ' + running.length + ' 场考试还在进行</span>' +
        '<span>' + running.map(function (s) { return EE.esc(s.title) + '（' + (s.timed === false ? '不限时' : '截止 ' + EE.fmtAt(s.deadline)) + '）'; }).join(' · ') + '</span>' +
        '<span class="od-cluster" style="margin-top:6px">' + running.map(function (s) {
          return '<a class="btn btn-sm btn-primary" href="#/exam/' + s.id + '">继续「' + EE.esc(String(s.title).replace(/^模考 · /, '')) + '」</a>';
        }).join('') + '</span></div></div>' : '') +

      (latest ? '<div class="notice info" style="margin:16px 0 0">' + EE.icon('chart') +
        '<div class="notice-body"><span class="notice-title">最近一次：' + EE.esc(latest.name) + '</span>' +
        '<span>' + EE.esc(EE.fmtAt(latest.at)) + ' · ' + (EE.examRate(latest) == null ? '—' : EE.examRate(latest) + '% 得分率') + ' · ' + latest.score + ' / ' + latest.full + ' 分' + (latest.record === false ? ' · 未纳入学习记录' : '') + '</span>' +
        '<button class="btn btn-sm" style="align-self:flex-start;margin-top:6px" type="button" data-report="' + latest.id + '">看成绩报告</button></div></div>' : '') +

      '<section style="margin-top:28px"><div class="section-head"><h2 class="section-title">开始一场</h2>' +
        '<span class="section-note">按题库随机抽题</span></div>' +
        (banks.length ? '<div class="od-grid" style="--od-cols:3;--od-gap:16px;margin-top:16px">' +
          '<div class="field"><label class="label" for="ex-bank">题库</label><select class="select" id="ex-bank">' +
            banks.map(function (b) { return '<option value="' + b.id + '"' + (b.id === cfg.bank ? ' selected' : '') + '>' + EE.esc(b.name) + '（可抽 ' + EE.bankCounts(b).mine + ' 题）</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label class="label" for="ex-count">题目数量</label>' +
            '<div class="od-cluster"><input class="input" id="ex-count" type="number" min="1" value="' + cfg.count + '" style="max-width:90px">' +
            ['10', '20', '50'].map(function (n) { return '<button class="chip" type="button" data-count="' + n + '">' + n + ' 题</button>'; }).join('') + '</div></div>' +
          '<div class="field"><label class="label" for="ex-min">考试时长</label>' +
            '<div class="od-cluster"><input class="input" id="ex-min" type="number" min="1" value="' + cfg.minutes + '" style="max-width:90px"' + (cfg.timed ? '' : ' disabled') + '><span class="hint">分钟</span></div></div>' +
        '</div>' +
        '<div class="od-row" style="margin-top:16px;flex-wrap:wrap;gap:16px">' +
          '<label class="check"><input type="checkbox" id="ex-timed"' + (cfg.timed ? ' checked' : '') + '> 限时（绝对截止时间）</label>' +
          '<label class="check"><input type="checkbox" id="ex-record"' + (cfg.record ? ' checked' : '') + '> 纳入学习记录</label>' +
          '<span class="hint">关闭学习记录后这一场不计错题、不改复习计划，成绩与报告仍保留。</span>' +
          '<div class="od-spacer"></div>' +
          '<button class="btn" type="button" id="ex-preview">预览组卷</button>' +
          '<button class="btn btn-primary btn-hero" type="button" id="ex-go">开始考试</button>' +
        '</div>' +
        '<div id="ex-preview-box">' + (preview && previewKey === cfgKey() ? previewHtml(preview, EE.bank(cfg.bank)) : '') + '</div>'
          : C.empty('还没有可抽题的题库', '先在题库里导入题目，或等共享题库里出现题目。', '<a class="btn btn-primary" href="#/banks">去题库</a>')) +
      '</section>' +

      '<section style="margin-top:36px"><div class="section-head"><h2 class="section-title">考试方案 <span class="section-count">' + S.examProfiles.length + '</span></h2>' +
        '<button class="btn btn-sm" type="button" id="pf-new">新建方案</button></div>' +
        '<p class="hint" style="margin-top:6px">方案由配额段组成：每种题型抽几题、每题几分，再定时长与扣分规则。没有配额段的方案不能开考。</p>' +
        '<div class="list" style="margin-top:8px">' + S.examProfiles.map(function (p) {
          var need = EE.profileQuestionCount(p);
          var pts = EE.profilePoints(p);
          var done = S.examHistory.filter(function (r) { return r.profile === p.id; }).length;
          var desc = need ? (p.segments.length + ' 个配额段 · 共 ' + need + ' 题 · 客观题满分 ' + (pts == null ? '—' : pts + ' 分') + ' · ' + (p.timed === false ? '不限时' : (p.minutes || 0) + ' 分钟')) : '尚未添加配额段，不能开考';
          return '<div class="list-row static"><div class="list-main">' +
            '<span class="list-title">' + EE.esc(p.name) + (need ? '' : ' <span class="tag warn">未配置配额</span>') + '</span>' +
            '<span class="list-meta">' + EE.esc(desc) + ' · 已考 ' + done + ' 场' + (p.negative ? ' · 答错扣 ' + p.negative + ' 分' : '') + '</span></div>' +
            '<div class="list-side"><button class="btn btn-sm" type="button" data-pf-edit="' + p.id + '">编辑方案</button>' +
            (need ? '<button class="btn btn-sm btn-primary" type="button" data-pf-start="' + p.id + '">按方案开考</button>' : '<button class="btn btn-sm" type="button" disabled>按方案开考</button>') + '</div></div>';
        }).join('') + '</div>' +
      '</section>' +

      '<section style="margin-top:36px"><div class="section-head"><h2 class="section-title">考试记录 <span class="section-count">' + S.examHistory.length + '</span></h2>' +
        '<div class="od-cluster">' +
          '<select class="select" id="h-range" style="width:auto"><option value="all">全部时间</option><option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option></select>' +
          '<select class="select" id="h-via" style="width:auto"><option value="all">全部交卷方式</option><option value="手动交卷">手动交卷</option><option value="到点自动交卷">到点自动交卷</option></select>' +
        '</div></div>' +
        '<div class="list" style="margin-top:8px">' + (h.length ? h.map(function (r) {
          var viaTag = r.via === '到点自动交卷' ? '<span class="tag warn">到点自动交卷</span>' : '<span class="tag plain">手动交卷</span>';
          return '<div class="list-row static"><div class="list-main">' +
            '<span class="list-title">' + EE.esc(r.name) + (r.record === false ? ' <span class="tag plain">未纳入学习记录</span>' : '') + '</span>' +
            '<span class="list-meta">' + EE.esc(EE.fmtAt(r.at)) + ' · 用时 ' + r.mins + ' 分钟 · ' + r.items + ' 题 ' + viaTag + '</span></div>' +
            '<div class="list-side"><span class="list-end"><b>' + r.score + ' / ' + r.full + '</b> 分<span class="muted"> · ' + (EE.examRate(r) == null ? '—' : EE.examRate(r) + '%') + '</span></span>' +
            '<button class="btn btn-sm" type="button" data-report="' + r.id + '">查看报告</button></div></div>';
        }).join('') : C.empty('没有符合条件的记录', '换一个时间范围或交卷方式。', '')) + '</div>' +
        '<details style="margin-top:16px"><summary class="link-btn" style="cursor:pointer">得分率与正确率有什么区别？</summary>' +
          '<p class="hint" style="margin-top:8px;max-width:70ch">得分率 = 客观题得分 ÷ 客观题满分，未作答的题按 0 分计入分子、但仍占满分。已答正确率 = 答对的已答客观题 ÷ 已答客观题，只看你实际做过的题。两个分母不同，所以数值会不一样。</p></details>' +
      '</section>';
  },
  mount: function (root) {
    function touchCfg() {
      if (previewKey !== cfgKey()) {
        preview = null; previewKey = '';
        var box = root.querySelector('#ex-preview-box'); if (box) box.innerHTML = '';
      }
      var mn = root.querySelector('#ex-min'); if (mn) mn.disabled = !cfg.timed;
    }

    var bankSel = root.querySelector('#ex-bank');
    if (bankSel) bankSel.onchange = function () { cfg.bank = bankSel.value; touchCfg(); };
    var cnt = root.querySelector('#ex-count');
    if (cnt) cnt.oninput = function () { cfg.count = Math.max(1, +cnt.value || 1); touchCfg(); };
    root.querySelectorAll('[data-count]').forEach(function (b) { b.onclick = function () { cfg.count = +b.dataset.count; if (cnt) cnt.value = cfg.count; touchCfg(); }; });
    var mn = root.querySelector('#ex-min');
    if (mn) mn.oninput = function () { cfg.minutes = Math.max(1, +mn.value || 1); touchCfg(); };
    var timed = root.querySelector('#ex-timed'); if (timed) timed.onchange = function () { cfg.timed = timed.checked; touchCfg(); };
    var rec = root.querySelector('#ex-record'); if (rec) rec.onchange = function () { cfg.record = rec.checked; touchCfg(); };

    var hr = root.querySelector('#h-range'), hv = root.querySelector('#h-via');
    if (hr) { hr.value = histFilter.range; hr.onchange = function () { histFilter.range = hr.value; EE.render(); }; }
    if (hv) { hv.value = histFilter.via; hv.onchange = function () { histFilter.via = hv.value; EE.render(); }; }

    var pv = root.querySelector('#ex-preview');
    if (pv) pv.onclick = function () {
      if (!cfg.bank) { EE.toast('还没有可抽题的题库'); return; }
      var b = EE.bank(cfg.bank);
      preview = EE.buildQuickPaper(cfg.bank, cfg.count);
      previewKey = cfgKey();
      root.querySelector('#ex-preview-box').innerHTML = previewHtml(preview, b);
    };
    var go = root.querySelector('#ex-go');
    if (go) go.onclick = function () {
      if (!cfg.bank) { EE.toast('还没有可抽题的题库'); return; }
      var paper = (preview && previewKey === cfgKey()) ? preview : EE.buildQuickPaper(cfg.bank, cfg.count);
      if (!paper.rows.length) { EE.toast('这个题库没有可抽的题'); return; }
      startExam({
        bank: cfg.bank, rows: paper.rows, minutes: cfg.minutes, timed: cfg.timed, record: cfg.record,
        title: '模考 · ' + (EE.bank(cfg.bank) ? EE.bank(cfg.bank).name : '随机抽题')
      });
    };

    root.querySelectorAll('[data-pf-start]').forEach(function (b) {
      b.onclick = function () {
        var p = S.examProfiles.find(function (x) { return x.id === b.dataset.pfStart; });
        if (!EE.profileQuestionCount(p)) { EE.toast('这个方案还没有配额段，先去编辑方案'); return; }
        openProfileStart(p);
      };
    });

    root.querySelectorAll('[data-pf-edit]').forEach(function (b) {
      b.onclick = function () {
        var p = S.examProfiles.find(function (x) { return x.id === b.dataset.pfEdit; });
        openProfileEditor(p, false, function () { EE.render(); });
      };
    });
    var pfNew = root.querySelector('#pf-new');
    if (pfNew) pfNew.onclick = function () {
      var p = { id: 'p' + Date.now(), name: '新考试方案', segments: [], negative: 0, floorZero: true, record: true, minutes: 60, timed: true };
      openProfileEditor(p, true, function () { EE.render(); });
    };
    root.querySelectorAll('[data-report]').forEach(function (b) { b.onclick = function () { EE.nav('#/exam/' + b.dataset.report + '?report=1'); }; });
    root.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { EE.nav(b.dataset.go); }; });
  },
  reset: function () { preview = null; previewKey = ''; histFilter = { range: 'all', via: 'all' }; }
};

function cfgKey() { return cfg.bank + '|' + cfg.count + '|' + cfg.minutes + '|' + cfg.timed + '|' + cfg.record; }

function previewHtml(paper, b) {
  var need = cfg.count, fix = paper.count;
  return '<div class="panel-rule" style="margin-top:16px;padding:20px">' +
    '<div class="od-row"><span class="list-title">组卷预览</span><div class="od-spacer"></div><span class="tag ' + (paper.short.length ? 'warn' : 'ok') + '">' + (paper.short.length ? '可抽题不足' : '配额充足') + '</span></div>' +
    '<div class="od-stack" style="--gap:6px;margin-top:12px;font-size:var(--fs-sm)">' +
      '<div class="od-row"><span style="color:var(--ink-3);width:96px">题库</span><span>' + EE.esc(b ? b.name : '—') + '</span></div>' +
      '<div class="od-row"><span style="color:var(--ink-3);width:96px">本次题量</span><span>' + need + ' 题</span></div>' +
      '<div class="od-row"><span style="color:var(--ink-3);width:96px">实际出卷</span><span>' + fix + ' 题 · 客观满分 ' + paper.points + ' 分' + (fix < need ? '（题库可抽题不够，按实际出卷）' : '') + '</span></div>' +
      '<div class="od-row"><span style="color:var(--ink-3);width:96px">时长</span><span>' + (cfg.timed ? cfg.minutes + ' 分钟' : '不限时') + '</span></div>' +
      '<div class="od-row"><span style="color:var(--ink-3);width:96px">学习记录</span><span>' + (cfg.record ? '纳入' : '不纳入') + '</span></div>' +
    '</div><p class="hint" style="margin-top:8px">开始考试会直接使用这份预览的题目，不会重新抽题。</p></div>';
}

function endTime(r) {
  if (r.endedAt) return r.endedAt;
  if (typeof r.at === 'number') return r.at;
  if (typeof r.at === 'string') { var t = Date.parse(r.at); return isNaN(t) ? null : t; }
  return null;
}

/* ---------------------------------------------------------- 方案开考 --- */
function openProfileStart(p) {
  var banks = S.banks.filter(function (b) { return !b.archived && EE.canAccess(b) && EE.bankCounts(b).mine > 0; });
  if (!banks.length) { EE.toast('还没有可抽题的题库'); return; }
  var bankId = banks.some(function (b) { return b.id === cfg.bank; }) ? cfg.bank : banks[0].id;
  var paper = null;
  function build() { paper = C.previewPaper(p, bankId); }
  build();
  EE.openDialog({
    title: '按「' + p.name + '」开考', eyebrow: '开考确认', wide: true,
    body: '<div class="od-stack" style="--gap:16px">' +
      '<div class="field"><label class="label" for="pf-bank">适用题库</label><select class="select" id="pf-bank">' +
        banks.map(function (b) { return '<option value="' + b.id + '"' + (b.id === bankId ? ' selected' : '') + '>' + EE.esc(b.name) + '（可练 ' + EE.bankCounts(b).mine + ' 题）</option>'; }).join('') +
      '</select><span class="hint">按方案在本场明确选择题库，不隐式沿用上方普通模考的题库。</span></div>' +
      '<div class="notice info" id="pf-start-sum">' + EE.icon('info') + '<div class="notice-body"></div></div>' +
      '<div class="field"><span class="label">本场规则</span><div class="od-stack" style="--gap:4px;font-size:var(--fs-sm)">' +
        '<div class="od-row"><span style="color:var(--ink-3);width:80px">时长</span><span>' + (p.timed === false ? '不限时' : (p.minutes || 60) + ' 分钟') + '</span></div>' +
        '<div class="od-row"><span style="color:var(--ink-3);width:80px">扣分</span><span>' + (p.negative ? '答错每题扣 ' + p.negative + ' 分' + (p.floorZero !== false ? '，不低于 0' : '，允许负分') : '答错不扣分') + '</span></div>' +
        '<div class="od-row"><span style="color:var(--ink-3);width:80px">学习记录</span><span>' + (p.record ? '纳入' : '不纳入') + '</span></div>' +
      '</div></div></div>',
    foot: '<button class="btn" type="button" data-close>取消</button>' +
      '<button class="btn btn-primary" type="button" id="pf-start-go">按实际 ' + (paper ? paper.count : 0) + ' 题开考</button>',
    onMount: function (d) {
      function paint() {
        build();
        var body = d.querySelector('#pf-start-sum .notice-body');
        var shortTxt = paper.short.length ? paper.short.map(function (s) {
          return C.typeLabel(s.seg.type || '') + (s.seg.chapter ? ' · ' + s.seg.chapter : '') + ' 缺 ' + s.need + ' 题';
        }).join('；') : '';
        body.innerHTML = '<span class="notice-title">实际出卷 ' + paper.count + ' 题 · 客观满分 ' + paper.points + ' 分</span>' +
          (shortTxt ? '<span>题库里的题不够：' + EE.esc(shortTxt) + '。可以按实际题量开考，或先去补充题目。</span>' : '<span>各配额段都能满足。</span>');
        var btn = d.querySelector('#pf-start-go');
        btn.textContent = '按实际 ' + paper.count + ' 题开考';
        btn.disabled = paper.count === 0;
      }
      d.querySelector('#pf-bank').onchange = function () { bankId = this.value; paint(); };
      d.querySelector('#pf-start-go').onclick = function () {
        if (!paper.rows.length) { EE.toast('没有可抽的题，不能空卷开考'); return; }
        EE.closeDialog();
        startExam({
          bank: bankId, rows: paper.rows, minutes: p.minutes || 60, timed: p.timed !== false,
          record: p.record !== false, profile: p, title: '模考 · ' + p.name
        });
      };
      paint();
    }
  });
}

/* ---------------------------------------------------------- 方案编辑 --- */
function openProfileEditor(p, isNew, onSaved) {
  var draft = JSON.parse(JSON.stringify(p));
  var original = JSON.parse(JSON.stringify(p));

  function render(keepScroll) {
    function segRows() {
      return (draft.segments || []).map(function (s, i) {
        return '<div class="list-row static"><span class="mono" style="width:20px;color:var(--ink-3);font-size:var(--fs-xs)">' + (i + 1) + '</span>' +
          '<div class="list-main"><span class="list-title" style="font-weight:400">' + C.typeLabel(s.type) + (s.chapter ? ' · ' + EE.esc(s.chapter) : '') + (s.level ? ' · ' + EE.esc(s.level) : '') + '</span>' +
          '<span class="list-meta">抽 ' + s.count + ' 题 · 每题 ' + s.points + ' 分</span></div>' +
          '<div class="list-side"><button class="btn btn-sm" type="button" data-seg-edit="' + i + '">改</button>' +
          '<button class="icon-btn sm" type="button" data-seg-del="' + i + '" aria-label="删除配额段">' + EE.icon('trash') + '</button></div></div>';
      }).join('') || '<p class="hint">还没有配额段。至少加一段才能开考。</p>';
    }
    var need = EE.profileQuestionCount(draft), pts = EE.profilePoints(draft);
    EE.openDrawer({
      title: isNew ? '新建考试方案' : '编辑方案',
      body: '<div class="od-stack" style="--gap:18px">' +
        '<div class="field"><label class="label" for="pf-n">名称</label><input class="input" id="pf-n" value="' + EE.esc(draft.name) + '"></div>' +
        '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
          '<div class="field"><label class="label" for="pf-min">时长（分钟）</label><input class="input" id="pf-min" type="number" min="1" value="' + (draft.minutes || 60) + '"' + (draft.timed === false ? ' disabled' : '') + '></div>' +
          '<div class="field"><label class="label" for="pf-neg">答错每题扣分</label><input class="input" id="pf-neg" type="number" min="0" max="5" step="0.5" value="' + (draft.negative || 0) + '"></div>' +
        '</div>' +
        '<label class="check"><input type="checkbox" id="pf-timed"' + (draft.timed !== false ? ' checked' : '') + '> 限时（使用绝对截止时间）</label>' +
        '<label class="check"><input type="checkbox" id="pf-floor"' + (draft.floorZero !== false ? ' checked' : '') + '> 总分不低于 0（关闭后允许负分）</label>' +
        '<div class="field"><span class="label">配额段</span><div class="list" style="margin-top:6px">' + segRows() + '</div>' +
          '<button class="btn btn-sm" type="button" id="pf-addseg" style="align-self:flex-start;margin-top:10px">添加配额段</button>' +
          '<span class="hint" id="pf-sum">' + (need ? '共 ' + need + ' 题，客观题满分 ' + pts + ' 分。' : '还没有配额段，不能开考。') + '</span></div>' +
        '<label class="check"><input type="checkbox" id="pf-rec"' + (draft.record ? ' checked' : '') + '> 默认纳入学习记录</label>' +
        '</div>',
      foot: (isNew ? '<div class="od-spacer"></div>' : '<button class="btn btn-danger" type="button" id="pf-del">删除方案</button><div class="od-spacer"></div>') +
        '<button class="btn" type="button" id="pf-cancel">取消</button><button class="btn btn-primary" type="button" id="pf-save">保存</button>',
      onMount: function (dr) {
        function collect() {
          draft.name = dr.querySelector('#pf-n').value.trim() || draft.name;
          draft.minutes = Math.max(1, +dr.querySelector('#pf-min').value || 60);
          draft.negative = Math.max(0, +dr.querySelector('#pf-neg').value || 0);
          draft.floorZero = dr.querySelector('#pf-floor').checked;
          draft.timed = dr.querySelector('#pf-timed').checked;
          draft.record = dr.querySelector('#pf-rec').checked;
        }
        dr.querySelector('#pf-timed').onchange = function () { collect(); render(); };
        dr.querySelector('#pf-addseg').onclick = function () { collect(); segEditor(null); };
        dr.querySelectorAll('[data-seg-edit]').forEach(function (el) { el.onclick = function () { collect(); segEditor(+el.dataset.segEdit); }; });
        dr.querySelectorAll('[data-seg-del]').forEach(function (el) {
          el.onclick = function () { collect(); draft.segments.splice(+el.dataset.segDel, 1); render(); };
        });
        dr.querySelector('#pf-cancel').onclick = function () {
          var changed = JSON.stringify(draft) !== JSON.stringify(original);
          var close = function () { EE.forceCloseDrawer(); if (onSaved) onSaved(); };
          if (!changed) { close(); return; }
          EE.confirmDialog({ title: '放弃未保存的方案修改？', body: '取消后方案保持原样，不会写入空配额段。', confirm: '放弃修改', danger: true, onConfirm: close });
        };
        dr.querySelector('#pf-save').onclick = function () {
          collect();
          draft.segments = (draft.segments || []).filter(function (s) { return (s.count || 0) > 0; });
          if (!draft.name) { EE.toast('写一个方案名称'); return; }
          if (isNew) S.examProfiles.push(JSON.parse(JSON.stringify(draft)));
          else {
            var target = S.examProfiles.find(function (x) { return x.id === p.id; });
            if (target) Object.assign(target, JSON.parse(JSON.stringify(draft)));
          }
          EE.forceCloseDrawer(); EE.toast('方案已保存'); if (onSaved) onSaved();
        };
        var del = dr.querySelector('#pf-del');
        if (del) del.onclick = function () {
          EE.confirmDialog({ title: '删除方案？', body: '已经考过的成绩报告不受影响，永久保留。', confirm: '删除', danger: true,
            onConfirm: function () {
              S.examProfiles = S.examProfiles.filter(function (x) { return x.id !== p.id; });
              EE.forceCloseDrawer(); EE.toast('已删除'); if (onSaved) onSaved();
            } });
        };
      }
    });
  }

  function segEditor(i) {
    var s = i == null ? { type: 'SINGLE', chapter: '', level: '', count: 5, points: 2 } : draft.segments[i];
    var chapters = {};
    S.questions.filter(function (x) { return !x.archived && EE.canAccess(EE.bank(x.bank)); }).forEach(function (x) { chapters[x.chapter] = 1; });
    EE.openDialog({ title: (i == null ? '添加' : '编辑') + '配额段', narrow: true,
      body: '<div class="od-stack" style="--gap:14px">' +
        '<div class="field"><label class="label" for="sg-type">题型</label><select class="select" id="sg-type">' +
          ['SINGLE', 'MULTI', 'JUDGE', 'FILL', 'ESSAY'].map(function (t) { return '<option value="' + t + '"' + (s.type === t ? ' selected' : '') + '>' + C.typeLabel(t) + '</option>'; }).join('') + '</select></div>' +
        '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
          '<div class="field"><label class="label" for="sg-count">抽题数量</label><input class="input" id="sg-count" type="number" min="0" value="' + s.count + '"></div>' +
          '<div class="field"><label class="label" for="sg-points">每题分值</label><input class="input" id="sg-points" type="number" min="0.5" step="0.5" value="' + s.points + '"></div>' +
        '</div>' +
        '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
          '<div class="field"><label class="label" for="sg-ch">章节（含子章节）</label><select class="select" id="sg-ch"><option value="">不限</option>' +
            Object.keys(chapters).map(function (c) { return '<option value="' + EE.esc(c) + '"' + (s.chapter === c ? ' selected' : '') + '>' + EE.esc(c) + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label class="label" for="sg-lv">难度（可选）</label><select class="select" id="sg-lv"><option value="">不限</option>' +
            ['基础', '进阶', '困难'].map(function (l) { return '<option' + (s.level === l ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select></div>' +
        '</div></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="sg-go">保存配额段</button>',
      onMount: function (d) {
        d.querySelector('#sg-go').onclick = function () {
          var v = {
            id: s.id || ('sg' + Date.now()), type: d.querySelector('#sg-type').value,
            chapter: d.querySelector('#sg-ch').value, level: d.querySelector('#sg-lv').value,
            count: Math.max(0, +d.querySelector('#sg-count').value || 0),
            points: Math.max(0.5, +d.querySelector('#sg-points').value || 1)
          };
          if (i == null) draft.segments.push(v); else draft.segments[i] = v;
          EE.closeDialog(); render();
        };
      } });
  }

  render();
}

/* --------------------------------------------------------------- 开考 --- */
function startExam(o) {
  var rows = (o.rows || []).slice();
  if (!rows.length) { EE.toast('没有可抽的题，不能空卷开考'); return; }
  var active = EE.activeExams();
  if (active.length) {
    EE.openDialog({ title: '还有考试正在进行', eyebrow: '先处理它，再开始新的',
      body: '<p style="margin:0 0 10px;font-size:var(--fs-sm);color:var(--ink-2);line-height:1.7">' +
        active.map(function (s) { return EE.esc(s.title) + '（' + (s.timed === false ? '不限时' : '截止 ' + EE.fmtAt(s.deadline)) + '）'; }).join('；') +
        '。继续原场不会新建会话；结束后再开新场会按当前答案交卷并生成报告。</p>',
      foot: '<button class="btn" type="button" data-close>取消</button>' +
        '<button class="btn" type="button" id="ax-end">结束原场并开新场</button>' +
        (active.length === 1 ? '<button class="btn btn-primary" type="button" id="ax-go">继续原场</button>' : '<button class="btn btn-primary" type="button" id="ax-go">去模考中心</button>'),
      onMount: function (d) {
        d.querySelector('#ax-go').onclick = function () {
          EE.closeDialog();
          if (active.length === 1) EE.nav('#/exam/' + active[0].id); else EE.nav('#/exams');
        };
        d.querySelector('#ax-end').onclick = function () {
          EE.closeDialog();
          active.forEach(function (s) { EE.finishExam(s, '提前结束'); });
          create();
        };
      } });
    return;
  }
  create();
  function create() {
    var minutes = o.minutes || 60;
    var timed = o.timed !== false;
    var rules = {
      negative: o.profile ? (o.profile.negative || 0) : 0,
      floorZero: o.profile ? o.profile.floorZero !== false : true,
      record: o.record !== false,
      minutes: timed ? minutes : null,
      timed: timed,
      deadline: timed ? Date.now() + minutes * 60000 : null
    };
    var sess = EE.createSession({
      mode: 'EXAM', bank: o.bank, title: o.title || '模考', qids: rows.map(function (r) { return r.qid; }),
      rows: rows, rules: rules, record: rules.record, profile: o.profile || null,
      minutes: rules.minutes, timed: timed, deadline: rules.deadline
    });
    EE.nav('#/exam/' + sess.id);
  }
}

V.exams.reset = function () { preview = null; previewKey = ''; histFilter = { range: 'all', via: 'all' }; };
})(window);
