/* ==========================================================================
   EasyExam · 共享组件
   同一概念在全产品只有一个外观：题目行、题库卡、状态徽章、空态、统计。
   各视图只组合这些片段，不再各自重写列表与卡片。
   ========================================================================== */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S;
var C = EE.C = {};

C.TYPE_LABEL = { SINGLE: '单选题', MULTI: '多选题', JUDGE: '判断题', FILL: '填空题', ESSAY: '问答题' };
C.TYPE_LABEL_BY_STEM = 1;

C.reasonTag = function (reason) {
  var cls = { '到期错题': 'bad', '到期复习': 'brand', '错题': 'warn', '薄弱': 'plain', '新题': 'plain', '巩固': 'plain' }[reason] || 'plain';
  return '<span class="tag ' + cls + '">' + EE.esc(reason) + '</span>';
};

C.stateTags = function (q) {
  var s = S.state[q.id], tags = [];
  if (s.excluded) tags.push('<span class="tag plain">已排除</span>');
  if (s.mistakes > 0 && !s.cleared) {
    var n = EE.clearsIn(q.id);
    tags.push('<span class="tag bad">错题 · 再答对 ' + n + ' 次清除</span>');
  } else if (s.mistakes > 0 && s.cleared) tags.push('<span class="tag ok">错题已清除</span>');
  if (s.weak) tags.push('<span class="tag plain">薄弱</span>');
  if (s.card && EE.isDue(q.id)) tags.push('<span class="tag brand">到期</span>');
  else if (s.card) tags.push('<span class="tag plain">' + EE.rel(s.card.dueAt) + '</span>');
  if (s.attempts === 0) tags.push('<span class="tag plain">未作答</span>');
  return tags.join(' ');
};

/** 题目行：题干 + 类型/章节/状态；右侧可放操作 */
C.questionRow = function (q, opts) {
  opts = opts || {};
  var s = S.state[q.id];
  var right = opts.right || '';
  return '<div class="list-row static" data-qid="' + q.id + '">' +
    '<div class="list-main">' +
      '<span class="list-title" style="font-weight:400;line-height:1.55;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + EE.esc(q.stem) + '</span>' +
      '<span class="list-meta">' + C.TYPE_LABEL[q.type] + ' · ' + EE.esc(q.chapter) + ' · 难度 ' + EE.esc(q.level) + C.stateTags(q) + '</span>' +
    '</div>' +
    (right ? '<div class="list-side">' + right + '</div>' : '') +
  '</div>';
};

C.questionRowButton = function (q, action, label, opts) {
  return C.questionRow(q, { right: '<button class="btn btn-sm' + ((opts && opts.primary) ? ' btn-primary' : '') + '" type="button" data-act="' + action + '" data-qid="' + q.id + '">' + EE.esc(label) + '</button>' });
};

C.empty = function (title, desc, actions) {
  return '<div class="empty">' + EE.icon('inbox') +
    '<h3 class="empty-title">' + EE.esc(title) + '</h3>' +
    '<p class="empty-desc">' + EE.esc(desc) + '</p>' +
    (actions ? '<div class="empty-actions">' + actions + '</div>' : '') + '</div>';
};

C.stat = function (num, cap) { return '<div class="stat"><span class="stat-num">' + num + '</span><span class="stat-cap">' + EE.esc(cap) + '</span></div>'; };

C.bankCard = function (b) {
  var c = EE.bankCounts(b), s = S.state;
  var disabled = c.mine === 0;
  return '<div class="list-row static">' +
    '<div class="list-main">' +
      '<span class="list-title">' + EE.esc(b.name) + (b.shared ? ' <span class="tag plain">共享</span>' : '') + '</span>' +
      '<span class="list-meta">' + EE.esc(b.subject) + ' · 共 ' + c.count + ' 题 · 我可练 ' + c.mine + ' 题 · 学过 ' + c.learned + ' 题</span>' +
      (c.mine ? '<div class="progress" style="margin-top:6px"><span class="progress-fill" style="width:' + Math.round(c.learned / Math.max(1, c.count) * 100) + '%"></span></div>' : '') +
      (c.mine === 0 ? '<span class="list-meta" style="margin-top:6px">这个库还没有可练的题。' + (b.role === 'OWNER' ? '导入题目即可开始。' : '等所有者导入题目。') + '</span>' : '') +
    '</div>' +
    '<div class="list-side">' +
      (disabled
        ? '<button class="btn btn-sm" type="button" disabled>开始练习</button>'
        : '<button class="btn btn-sm" type="button" data-start-bank="' + b.id + '">开始练习</button>') +
      '<button class="icon-btn sm" type="button" data-bank-menu="' + b.id + '" aria-label="更多操作">' + EE.icon('more') + '</button>' +
    '</div>' +
  '</div>';
};

C.optionList = function (q, selected, opts) {
  opts = opts || {};
  var keys = q.options.map(function (_, i) { return String.fromCharCode(65 + i); });
  if (q.type === 'JUDGE') { keys = ['A', 'B']; }
  var multi = q.type === 'MULTI';
  return '<div class="opt-list" role="' + (multi ? 'group' : 'radiogroup') + '" aria-label="选项">' + keys.map(function (k, i) {
    var text = q.options[i] == null ? '' : q.options[i];
    var sel = multi ? (Array.isArray(selected) && selected.indexOf(k) >= 0) : selected === k;
    var cls = 'opt' + (sel ? ' is-selected' : '');
    var markCls = '', markTxt = '';
    if (opts.reveal) {
      var correctSet = q.type === 'MULTI' ? String(q.answer).split('') : [q.answer];
      if (correctSet.indexOf(k) >= 0) { cls = 'opt is-correct'; markTxt = '正确答案'; }
      if (sel && correctSet.indexOf(k) < 0) { cls = 'opt is-wrong'; markTxt = '你的选择'; }
      if (sel && correctSet.indexOf(k) >= 0) markTxt = '你的选择 · 正确';
    }
    return '<button class="' + cls + '" type="button" data-opt="' + k + '"' + (opts.reveal || opts.disabled ? ' disabled' : '') + '>' +
      '<span class="opt-key">' + k + '</span>' +
      '<span style="flex:1;min-width:0">' + EE.esc(text) + '</span>' +
      (markTxt ? '<span class="opt-mark">' + markTxt + '</span>' : '') +
    '</button>';
  }).join('') + '</div>';
};

C.verdict = function (res, extra) {
  var map = { CORRECT: ['ok', 'check', '回答正确'], PARTIAL: ['partial', 'info', '部分正确'], INCORRECT: ['bad', 'x', '回答错误'], UNGRADED: ['partial', 'info', '已作答 · 未判分'] };
  var m = map[res.correctness] || map.UNGRADED;
  var pct = res.ratio == null ? '—' : Math.round(res.ratio * 100) + '%';
  return '<div class="verdict">' +
    '<span class="verdict-icon ' + m[0] + '">' + EE.icon(m[1]) + '</span>' +
    '<div class="od-stack" style="--gap:2px">' +
      '<span class="verdict-text">' + m[2] + '</span>' +
      '<span class="verdict-meta">得分率 ' + pct + ' · ' + (extra || '已写入学习记录') + '</span>' +
    '</div></div>';
};

C.answerLines = function (q, myAnswer) {
  function fmt(a) {
    if (a == null || a === '' || (Array.isArray(a) && !a.length)) return '<span class="miss">未作答</span>';
    return EE.esc(Array.isArray(a) ? a.join(' ') : a);
  }
  return '<dl class="answer-block" style="margin:0">' +
    '<div class="answer-line"><dt>标准答案</dt><dd>' + EE.esc(q.answer == null ? '—' : q.answer) + '</dd></div>' +
    '<div class="answer-line"><dt>我的作答</dt><dd>' + fmt(myAnswer) + '</dd></div>' +
  '</dl>';
};

C.explanation = function (q, opts) {
  opts = opts || {};
  return '<div class="expl"><span class="expl-label">官方解析</span>' +
    '<p class="expl-body" style="margin:0">' + EE.esc(q.explanation) + '</p>' +
  '</div>';
};

C.aiBlock = function (q) {
  var cfg = S.settings;
  if (!cfg.aiConfigured) {
    return '<div class="notice info" style="margin-top:16px">' + EE.icon('info') +
      '<div class="notice-body"><span class="notice-title">AI 尚未配置</span>' +
      '<span>官方解析已完整可用。配置后可以获得追问、变式题与联网核查。</span>' +
      '<a href="#/settings?tab=ai" style="align-self:flex-start;margin-top:4px;font-size:var(--fs-sm)">去配置</a></div></div>';
  }
  return '<div class="expl" style="margin-top:16px"><span class="expl-label">AI 补充</span>' +
    '<p class="expl-body" style="margin:0">这道题考的是 <b>' + EE.esc(q.chapter) + '</b> 里的核心区分点。' +
    '先记住定义边界，再对照选项逐条排除；错选通常来自把相邻概念混用。</p>' +
    '<div class="od-cluster" style="margin-top:8px"><button class="btn btn-sm" type="button" data-ai-chat>继续追问</button>' +
    '<button class="btn btn-sm" type="button" data-ai-variant>生成变式题</button></div></div>';
};

C.lastAnswer = function (q) {
  var s = S.state[q.id];
  if (!s.lastAt || !s.history.length) return '';
  var last = s.history[s.history.length - 1];
  var when = new Date(last.at).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
  var ans = last.answer == null || last.answer === '' ? '未作答' : (Array.isArray(last.answer) ? last.answer.join(' ') : last.answer);
  return '<div class="last-answer">上次作答 · ' + when + '：' + EE.esc(ans) + ' · ' + (last.correct ? '<span style="color:var(--ok)">正确</span>' : '<span style="color:var(--bad)">错误</span>') + '</div>';
};

C.chart = function (series, opts) {
  opts = opts || {};
  var w = 1000, hgt = opts.height || 220, pad = 34, padL = 48;
  var solid = series.filter(function (s) { return !s.empty; });
  var max = 100;
  var step = series.length > 1 ? (w - pad - padL) / (series.length - 1) : 0;
  var x = function (i) { return padL + i * step; };
  var y = function (s) { return hgt - pad - (s.value / max) * (hgt - pad * 2); };
  /* 只连有数据的相邻点：中间空一天就断开，不拿前一天的数值去替它的 0% */
  var segs = [], cur = [];
  series.forEach(function (s, i) {
    if (s.empty) { if (cur.length) { segs.push(cur); cur = []; } return; }
    cur.push([x(i), y(s), i]);
  });
  if (cur.length) segs.push(cur);
  var pathFor = function (seg) { return seg.map(function (p, k) { return (k ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' '); };
  var dots = solid.map(function (s) {
    var i = series.indexOf(s);
    return '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(s).toFixed(1) + '" r="3.5" fill="var(--brand)"/>' +
      '<title>' + EE.esc(s.label) + ' · 正确率 ' + s.value + '%（' + (s.n || 0) + ' 次作答）</title>';
  }).join('');
  var grid = [0, 50, 100].map(function (v) {
    var yy = hgt - pad - (v / max) * (hgt - pad * 2);
    return '<line x1="' + padL + '" y1="' + yy + '" x2="' + (w - pad) + '" y2="' + yy + '" stroke="var(--line)" stroke-width="1" stroke-dasharray="' + (v ? '3 5' : '0') + '"/>' +
      '<text x="' + (padL - 10) + '" y="' + (yy + 4) + '" font-size="11" fill="var(--ink-4)" text-anchor="end">' + v + '%</text>';
  }).join('');
  return '<svg class="chart" viewBox="0 0 ' + w + ' ' + hgt + '" role="img" aria-label="' + EE.esc(opts.label || '趋势图') + '">' +
    grid +
    segs.map(function (seg) { return '<path d="' + pathFor(seg) + '" fill="none" stroke="var(--brand)" stroke-width="1.5"/>'; }).join('') +
    dots +
    series.map(function (s, i) {
      return '<text x="' + x(i).toFixed(1) + '" y="' + (hgt - 10) + '" font-size="11" fill="' + (s.empty ? 'var(--ink-4)' : 'var(--ink-3)') + '" text-anchor="middle">' + EE.esc(s.label) + (s.empty ? ' ·' : '') + '</text>';
    }).join('') +
  '</svg>';
};

C.bar = function (value, total) {
  var pct = total ? Math.max(0, Math.min(100, Math.round(value / total * 100))) : 0;
  return '<div class="progress"><span class="progress-fill" style="width:' + pct + '%"></span></div>';
};

/** 开始作答：统一的入口。scope 决定给哪些题，不决定作答结果。 */
C.startSession = function (opts) {
  var qids = opts.qids.slice();
  if (!qids.length) { EE.toast('没有可练的题'); return; }
  var sess = {
    id: 's' + Date.now(),
    mode: opts.mode || 'PRACTICE',
    bank: opts.bank || S.questions.find(function (x) { return x.id === qids[0]; }).bank,
    title: opts.title || '练习',
    qids: qids, index: 0, answers: {}, verdicts: {}, done: false,
    startedAt: Date.now(), inElimination: opts.mode === 'ELIMINATION'
  };
  S.sessions.unshift(sess);
  EE.nav('#/practice/' + sess.id);
  return sess;
};

C.openStartPanel = function (bankId) {
  var banks = S.banks.filter(function (b) { return !b.archived && EE.canAccess(b); });
  var b = bankId || (banks[0] && banks[0].id);
  var c = EE.bankCounts(EE.bank(b));
  EE.openDialog({
    title: '开始一次学习', eyebrow: '选择范围 · 系统会按你的作答更新学习记录',
    body:
      '<div class="od-stack" style="--gap:16px">' +
        '<div class="field"><label class="label" for="sp-bank">题库</label>' +
          '<select class="select" id="sp-bank">' + banks.map(function (x) {
            var cc = EE.bankCounts(x);
            return '<option value="' + x.id + '"' + (x.id === b ? ' selected' : '') + '>' + EE.esc(x.name) + '（可练 ' + cc.mine + ' 题）</option>';
          }).join('') + '</select></div>' +
        '<div class="field"><label class="label" for="sp-order">出题顺序</label>' +
          '<div class="segmented" id="sp-order" role="radiogroup">' +
            '<button class="segment" type="button" role="radio" aria-checked="true" data-v="seq">顺序</button>' +
            '<button class="segment" type="button" role="radio" aria-checked="false" data-v="rand">随机</button>' +
          '</div><span class="hint">顺序按题库既有顺序，随机按章节打散。</span></div>' +
        '<div class="field"><label class="label" for="sp-count">题量</label>' +
          '<div class="od-cluster" id="sp-count">' +
            ['10 题', '20 题', '50 题', '全部'].map(function (t, i) {
              return '<button class="chip' + (i === 0 ? ' is-on' : '') + '" type="button" data-n="' + (i === 3 ? 0 : [10, 20, 50][i]) + '">' + t + '</button>';
            }).join('') +
          '</div><span class="hint" id="sp-avail">当前可练 ' + c.mine + ' 题。</span></div>' +
        '<div class="field"><label class="label">范围筛选</label>' +
          '<div class="od-cluster">' +
            '<select class="select" id="sp-chapter" style="max-width:180px"><option value="">全部章节</option>' +
              S.chapters.filter(function (ch) { return ch.bank === b; }).map(function (ch) { return '<option value="' + EE.esc(ch.name) + '">' + EE.esc(ch.name) + '（' + ch.count + '）</option>'; }).join('') +
            '</select>' +
            '<select class="select" id="sp-type" style="max-width:150px"><option value="">全部题型</option>' +
              ['SINGLE', 'MULTI', 'JUDGE', 'FILL', 'ESSAY'].map(function (t) { return '<option value="' + t + '">' + C.TYPE_LABEL[t] + '</option>'; }).join('') +
            '</select>' +
          '</div></div>' +
      '</div>',
    foot: '<button class="btn" type="button" data-close>取消</button>' +
      '<button class="btn btn-primary" type="button" id="sp-go">开始</button>',
    onMount: function (d) {
      var order = 'seq', count = 10;
      d.querySelectorAll('#sp-order .segment').forEach(function (s) {
        s.onclick = function () {
          d.querySelectorAll('#sp-order .segment').forEach(function (x) { x.setAttribute('aria-checked', 'false'); });
          s.setAttribute('aria-checked', 'true'); order = s.dataset.v;
        };
      });
      d.querySelectorAll('#sp-count .chip').forEach(function (s) {
        s.onclick = function () {
          d.querySelectorAll('#sp-count .chip').forEach(function (x) { x.classList.remove('is-on'); });
          s.classList.add('is-on'); count = +s.dataset.n;
        };
      });
      d.querySelector('#sp-bank').onchange = function () {
        var nb = EE.bank(this.value), cc = EE.bankCounts(nb);
        d.querySelector('#sp-avail').textContent = '当前可练 ' + cc.mine + ' 题。';
      };
      d.querySelector('#sp-go').onclick = function () {
        var bid = d.querySelector('#sp-bank').value;
        var chapter = d.querySelector('#sp-chapter').value;
        var type = d.querySelector('#sp-type').value;
        var qs = S.questions.filter(EE.practiceable).filter(function (x) {
          return x.bank === bid && (!chapter || x.chapter === chapter) && (!type || x.type === type);
        });
        if (order === 'rand') qs = qs.slice().sort(function () { return Math.random() - .5; });
        var n = count === 0 ? qs.length : Math.min(count, qs.length);
        if (!qs.length) { EE.toast('没有符合条件的题'); return; }
        if (count && qs.length < count) EE.toast('符合条件的只有 ' + qs.length + ' 题，按实际题量开始');
        qs = qs.slice(0, n);
        EE.closeDialog();
        C.startSession({ qids: qs.map(function (x) { return x.id; }), mode: 'PRACTICE', bank: bid, title: '练习 · ' + EE.bank(bid).name + ' · ' + qs.length + ' 题' });
      };
    }
  });
};

C.typeLabel = function (t) { return C.TYPE_LABEL[t] || t; };
})(window);
