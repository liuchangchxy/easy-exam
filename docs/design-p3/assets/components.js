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

C.reasonTag = function (reason) {
  var cls = { '到期错题': 'bad', '到期复习': 'brand', '错题': 'warn', '薄弱': 'plain', '新题': 'plain', '巩固': 'plain' }[reason] || 'plain';
  return '<span class="tag ' + cls + '">' + EE.esc(reason) + '</span>';
};

C.stateTags = function (q) {
  var s = EE.stateFor(q.id), tags = [];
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
  var right = opts.right || '';
  return '<div class="list-row static" data-qid="' + q.id + '">' +
    '<div class="list-main">' +
      '<span class="list-title" style="font-weight:400;line-height:1.55;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + EE.esc(q.stem) + '</span>' +
      '<span class="list-meta">' + C.TYPE_LABEL[q.type] + ' · ' + EE.esc(q.chapter) + ' · 难度 ' + EE.esc(q.level) + ' ' + C.stateTags(q) + '</span>' +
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
  var c = EE.bankCounts(b);
  var disabled = c.mine === 0;
  return '<div class="list-row static">' +
    '<div class="list-main">' +
      '<span class="list-title">' + EE.esc(b.name) + (EE.isShared(b) ? ' <span class="tag plain">共享</span>' : '') + '</span>' +
      '<span class="list-meta">' + EE.esc(b.subject) + ' · 共 ' + c.count + ' 题 · 我可练 ' + c.mine + ' 题 · 学过 ' + c.learned + ' 题</span>' +
      (c.mine ? '<div class="progress" style="margin-top:6px"><span class="progress-fill" style="width:' + Math.round(c.learned / Math.max(1, c.count) * 100) + '%"></span></div>' : '') +
      (c.mine === 0 ? '<span class="list-meta" style="margin-top:6px">这个库还没有可练的题。' + (EE.canEdit(b) ? '导入题目即可开始。' : '等所有者导入题目。') + '</span>' : '') +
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
  var keys = (q.options || []).map(function (_, i) { return String.fromCharCode(65 + i); });
  if (q.type === 'JUDGE') { keys = ['A', 'B']; }
  var multi = q.type === 'MULTI';
  return '<div class="opt-list" role="' + (multi ? 'group' : 'radiogroup') + '" aria-label="选项" data-type="' + q.type + '">' + keys.map(function (k, i) {
    var text = q.options[i] == null ? '' : q.options[i];
    var sel = multi ? (Array.isArray(selected) && selected.indexOf(k) >= 0) : selected === k;
    var cls = 'opt' + (sel ? ' is-selected' : '');
    var markTxt = '';
    if (opts.reveal) {
      var correctSet = q.type === 'MULTI' ? String(q.answer || '').split('') : [q.answer];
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
  var map = {
    CORRECT: ['ok', 'check', '回答正确'],
    PARTIAL: ['partial', 'info', '部分正确'],
    INCORRECT: ['bad', 'x', '回答错误'],
    UNGRADED: ['partial', 'info', '已作答 · 未判分'],
    BLANK: ['partial', 'info', '未作答']
  };
  var m = map[res.correctness] || map.UNGRADED;
  var pct = res.ratio == null ? '—' : Math.round(res.ratio * 100) + '%';
  return '<div class="verdict">' +
    '<span class="verdict-icon ' + m[0] + '">' + EE.icon(m[1]) + '</span>' +
    '<div class="od-stack" style="--gap:2px">' +
      '<span class="verdict-text">' + m[2] + '</span>' +
      '<span class="verdict-meta">得分率 ' + pct + ' · ' + (extra || '已写入学习记录') + '</span>' +
    '</div></div>';
};

/** 选项/答案按题目内容渲染；可传入快照，历史报告不被改题影响 */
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

/** 上次作答：取「本次提交之前」的那一条，不取刚写入的记录 */
C.lastAnswer = function (q, prevLast) {
  var last = prevLast;
  if (!last && S.state[q.id] && S.state[q.id].history) {
    var h = S.state[q.id].history;
    last = h.length > 1 ? h[h.length - 2] : null;
  }
  if (!last) return '';
  var when = EE.fmtAt(last.at);
  var ans = last.answer == null || last.answer === '' ? '未作答' : (Array.isArray(last.answer) ? last.answer.join(' ') : last.answer);
  var verdict = last.correct ? '<span style="color:var(--ok)">正确</span>' : '<span style="color:var(--bad)">错误</span>';
  return '<div class="last-answer">上次作答 · ' + EE.esc(when) + '：' + EE.esc(ans) + ' · ' + verdict + '</div>';
};

C.chart = function (series, opts) {
  opts = opts || {};
  var w = 1000, hgt = opts.height || 220, pad = 34, padL = 48;
  var solid = series.filter(function (s) { return !s.empty; });
  var max = 100;
  var step = series.length > 1 ? (w - pad - padL) / (series.length - 1) : 0;
  var x = function (i) { return padL + i * step; };
  var y = function (s) { return hgt - pad - (s.value / max) * (hgt - pad * 2); };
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

/* ------------------------------------------------------------ 开始作答 --- */
function currentOrigin() {
  var hash = location.hash;
  if (!hash || /^#?\/(practice|exam)\b/.test(hash)) return '#/today';
  return hash;
}
C.currentOrigin = currentOrigin;

function conflictDialog(active, then) {
  var drafts = EE.draftCount(active);
  var answered = EE.answeredCount(active);
  EE.openDialog({
    title: '还有一份没做完的练习', eyebrow: '先处理它，再开始新的',
    body: '<p style="margin:0 0 10px;font-size:var(--fs-sm);color:var(--ink-2);line-height:1.7">' +
      EE.esc(active.title || '练习') + ' 已答 ' + answered + ' / ' + active.qids.length + ' 题' +
      (drafts ? '，另有 ' + drafts + ' 道已填未提交。' : '。') +
      '你可以继续它，或先结束它（已填草稿会按当前答案结算）再开始新的。</p>',
    foot: '<button class="btn" type="button" data-close>取消</button>' +
      '<button class="btn" type="button" id="cf-end">结束旧的，开始新的</button>' +
      '<button class="btn btn-primary" type="button" id="cf-continue">继续旧的</button>',
    onMount: function (d) {
      d.querySelector('#cf-continue').onclick = function () { EE.closeDialog(); EE.nav('#/practice/' + active.id); };
      d.querySelector('#cf-end').onclick = function () {
        EE.closeDialog();
        EE.finishPractice(active, 'manual');
        then();
      };
    }
  });
}

/** 开始作答：统一入口。有作答的旧练习不静默替换。 */
C.startSession = function (opts) {
  var qids = (opts.qids || []).slice();
  if (!qids.length) { EE.toast('没有可练的题'); return null; }
  var active = EE.activePractice();
  var create = function () {
    var sess = EE.createSession({
      mode: opts.mode || 'PRACTICE', bank: opts.bank, title: opts.title,
      qids: qids, rows: opts.rows, record: opts.record, profile: opts.profile,
      rules: opts.rules, minutes: opts.minutes, timed: opts.timed, deadline: opts.deadline,
      source: opts.source || currentOrigin()
    });
    EE.nav('#/practice/' + sess.id);
    return sess;
  };
  if (active && EE.sessionTouched(active)) { conflictDialog(active, create); return null; }
  return create();
};

function bankChapters(bankId) {
  return EE.chapterRows({ id: bankId }).filter(function (c) { return c.count > 0; });
}

/* 自主练习：多题库范围 → 章节 / 标签 / 题型 / 难度 / 状态 → 题量 → 顺序。 */
C.openStartPanel = function (bankId) {
  var banks = S.banks.filter(function (b) { return !b.archived && EE.canAccess(b) && EE.bankCounts(b).mine > 0; });
  if (!banks.length) { EE.toast('还没有可练的题，先导入或新建题库'); return; }
  if (bankId) {
    var asked = EE.bank(bankId);
    if (!asked || asked.archived || !EE.canAccess(asked)) { EE.toast('这个题库已归档或不可访问，恢复后才能开始练习'); return; }
    if (EE.bankCounts(asked).mine === 0) { EE.toast('这个题库还没有可练的题'); return; }
  }
  var selected = {};
  var first = bankId && banks.some(function (x) { return x.id === bankId; }) ? bankId : banks[0].id;
  selected[first] = true;
  var state = { order: 'seq', count: 10, custom: false, chapter: '', tag: '', type: '', level: '', status: '' };

  function selectedBanks() { return banks.filter(function (b) { return selected[b.id]; }); }
  function chapterOptions() {
    var map = {};
    selectedBanks().forEach(function (b) {
      EE.chapterRows(b).forEach(function (c) { if (c.count) map[c.name] = (map[c.name] || 0) + c.count; });
    });
    return map;
  }
  function tagsFor() {
    var map = {};
    S.questions.filter(function (x) { return selected[x.bank] && EE.practiceable(x); })
      .forEach(function (x) { x.tags.forEach(function (t) { map[t] = (map[t] || 0) + 1; }); });
    return map;
  }
  function chapterOrder(bankId, name) {
    var rows = EE.chapterRows({ id: bankId });
    var i = rows.findIndex(function (c) { return c.name === name; });
    return i < 0 ? 99 : i;
  }
  function pool() {
    var list = S.questions.filter(EE.practiceable).filter(function (x) {
      if (!selected[x.bank]) return false;
      if (state.chapter && !EE.chapterMatch(x.bank, x.chapter, state.chapter)) return false;
      if (state.tag && x.tags.indexOf(state.tag) < 0) return false;
      if (state.type && x.type !== state.type) return false;
      if (state.level && x.level !== state.level) return false;
      var st = EE.stateFor(x.id);
      if (state.status === 'new' && st.attempts > 0) return false;
      if (state.status === 'unseen' && !(st.attempts > 0 && !EE.answeredToday(x.id))) return false;
      if (state.status === 'wrong' && !(st.mistakes > 0 && !st.cleared)) return false;
      if (state.status === 'weak' && !st.weak) return false;
      if (state.status === 'due' && !(st.card && st.card.dueAt <= Date.now())) return false;
      return true;
    });
    if (state.order === 'seq') {
      list.sort(function (a, b) {
        var ca = chapterOrder(a.bank, a.chapter), cb = chapterOrder(b.bank, b.chapter);
        if (a.bank !== b.bank) return a.bank < b.bank ? -1 : 1;
        if (ca !== cb) return ca - cb;
        return (a.order || 0) - (b.order || 0);
      });
    }
    return list;
  }
  function refresh(d) {
    var chSel = d.querySelector('#sp-chapter');
    var tgSel = d.querySelector('#sp-tag');
    var chs = chapterOptions(), tags = tagsFor();
    if (state.chapter && !chs[state.chapter]) state.chapter = '';
    if (state.tag && !tags[state.tag]) state.tag = '';
    chSel.innerHTML = '<option value="">全部章节（含子章节）</option>' + Object.keys(chs).map(function (c) {
      return '<option value="' + EE.esc(c) + '"' + (state.chapter === c ? ' selected' : '') + '>' + EE.esc(c) + '（' + chs[c] + '）</option>';
    }).join('');
    tgSel.innerHTML = '<option value="">全部标签</option>' + Object.keys(tags).map(function (t) {
      return '<option value="' + EE.esc(t) + '"' + (state.tag === t ? ' selected' : '') + '>' + EE.esc(t) + '（' + tags[t] + '）</option>';
    }).join('');
    var avail = pool().length;
    d.querySelector('#sp-avail').textContent = '当前范围有 ' + avail + ' 道可练题' + (state.count && avail < state.count ? '，不足 ' + state.count + ' 题，按实际题量开始' : '') + '。';
    d.querySelectorAll('#sp-banks .chip').forEach(function (c) { c.classList.toggle('is-on', !!selected[c.dataset.bank]); });
    d.querySelector('#sp-custom-count').value = state.custom ? state.count : '';
  }

  EE.openDialog({
    title: '开始一次自主练习', eyebrow: '入口决定选题范围，不改变作答后的学习规则', wide: true,
    body:
      '<div class="od-stack" style="--gap:16px">' +
        '<div class="field"><span class="label">题库范围（可多选）</span>' +
          '<div class="od-cluster" id="sp-banks">' + banks.map(function (x) {
            return '<button class="chip' + (selected[x.id] ? ' is-on' : '') + '" type="button" data-bank="' + x.id + '">' + EE.esc(x.name) + ' <span class="count">' + EE.bankCounts(x).mine + '</span></button>';
          }).join('') + '</div></div>' +
        '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
          '<div class="field"><label class="label" for="sp-chapter">章节</label><select class="select" id="sp-chapter"></select></div>' +
          '<div class="field"><label class="label" for="sp-tag">标签</label><select class="select" id="sp-tag"></select></div>' +
        '</div>' +
        '<div class="od-grid" style="--od-cols:3;--od-gap:12px">' +
          '<div class="field"><label class="label" for="sp-type">题型</label><select class="select" id="sp-type"><option value="">全部题型</option>' +
            ['SINGLE', 'MULTI', 'JUDGE', 'FILL', 'ESSAY'].map(function (t) { return '<option value="' + t + '">' + C.TYPE_LABEL[t] + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label class="label" for="sp-level">难度</label><select class="select" id="sp-level"><option value="">全部难度</option>' +
            ['基础', '进阶', '困难'].map(function (t) { return '<option value="' + t + '">' + t + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label class="label" for="sp-status">题目状态</label><select class="select" id="sp-status">' +
            '<option value="">全部</option><option value="new">从未作答</option><option value="unseen">今天还没做</option><option value="due">已到期</option><option value="wrong">未清除错题</option><option value="weak">薄弱</option></select></div>' +
        '</div>' +
        '<div class="field"><span class="label">出题顺序</span>' +
          '<div class="segmented" id="sp-order" role="radiogroup">' +
            '<button class="segment" type="button" role="radio" aria-checked="true" data-v="seq">顺序</button>' +
            '<button class="segment" type="button" role="radio" aria-checked="false" data-v="rand">随机</button>' +
          '</div><span class="hint">顺序按题库的章节顺序，再按题号；随机只打乱抽取顺序。</span></div>' +
        '<div class="field"><span class="label">题量</span>' +
          '<div class="od-cluster" id="sp-count">' +
            ['10 题', '20 题', '50 题', '全部'].map(function (t, i) {
              return '<button class="chip' + (i === 0 ? ' is-on' : '') + '" type="button" data-n="' + (i === 3 ? 0 : [10, 20, 50][i]) + '">' + t + '</button>';
            }).join('') +
            '<input class="input" id="sp-custom-count" type="number" min="1" placeholder="自定义" style="max-width:110px">' +
          '</div><span class="hint" id="sp-avail">—</span></div>' +
      '</div>',
    foot: '<button class="btn" type="button" data-close>取消</button>' +
      '<button class="btn btn-primary" type="button" id="sp-go">开始</button>',
    onMount: function (d) {
      refresh(d);
      d.querySelectorAll('#sp-banks .chip').forEach(function (c) {
        c.onclick = function () {
          var id = c.dataset.bank;
          if (selected[id] && selectedBanks().length === 1) { EE.toast('至少保留一个题库'); return; }
          selected[id] = !selected[id];
          refresh(d);
        };
      });
      d.querySelectorAll('#sp-order .segment').forEach(function (s) {
        s.onclick = function () {
          d.querySelectorAll('#sp-order .segment').forEach(function (x) { x.setAttribute('aria-checked', 'false'); });
          s.setAttribute('aria-checked', 'true'); state.order = s.dataset.v;
        };
      });
      d.querySelectorAll('#sp-count .chip').forEach(function (s) {
        s.onclick = function () {
          d.querySelectorAll('#sp-count .chip').forEach(function (x) { x.classList.remove('is-on'); });
          s.classList.add('is-on'); state.count = +s.dataset.n; state.custom = false; refresh(d);
        };
      });
      d.querySelector('#sp-custom-count').oninput = function () {
        var v = Math.max(1, +this.value || 1);
        state.count = v; state.custom = true;
        d.querySelectorAll('#sp-count .chip').forEach(function (x) { x.classList.remove('is-on'); });
        refresh(d);
      };
      d.querySelector('#sp-chapter').onchange = function () { state.chapter = this.value; refresh(d); };
      d.querySelector('#sp-tag').onchange = function () { state.tag = this.value; refresh(d); };
      d.querySelector('#sp-type').onchange = function () { state.type = this.value; refresh(d); };
      d.querySelector('#sp-level').onchange = function () { state.level = this.value; refresh(d); };
      d.querySelector('#sp-status').onchange = function () { state.status = this.value; refresh(d); };
      d.querySelector('#sp-go').onclick = function () {
        var qs = pool();
        if (!qs.length) { EE.toast('这些筛选条件下没有可练的题'); return; }
        if (state.order === 'rand') qs = qs.slice().sort(function () { return Math.random() - .5; });
        var n = state.count === 0 ? qs.length : Math.min(state.count, qs.length);
        if (state.count && qs.length < state.count) EE.toast('符合条件的只有 ' + qs.length + ' 题，按实际题量开始');
        qs = qs.slice(0, n);
        var banksNow = selectedBanks();
        EE.closeDialog();
        C.startSession({
          qids: qs.map(function (x) { return x.id; }), mode: 'PRACTICE',
          bank: banksNow.length === 1 ? banksNow[0].id : null,
          title: '练习 · ' + (banksNow.length === 1 ? banksNow[0].name : banksNow.length + ' 个题库') + ' · ' + qs.length + ' 题'
        });
      };
    }
  });
};

C.typeLabel = function (t) { return C.TYPE_LABEL[t] || t; };

/** 组卷预览：与「开始考试」共用同一个组卷结果 */
C.previewPaper = function (profile, bank) {
  var built = EE.buildPaper(profile, bank);
  return {
    rows: built.rows, qids: built.qids, short: built.short,
    count: built.count, points: built.points
  };
};

/* ------------------------------------------------------------ AI 辅助 --- */
function aiData() {
  if (!S.ai) S.ai = { chats: {}, explanations: {}, drafts: [] };
  if (!S.ai.chats) S.ai.chats = {};
  if (!S.ai.explanations) S.ai.explanations = {};
  if (!S.ai.drafts) S.ai.drafts = [];
  return S.ai;
}
function aiConfigured() { return !!S.settings.aiConfigured && S.settings.aiState !== 'error'; }
C.aiConfigured = aiConfigured;

C.aiBlock = function (q) {
  if (!aiConfigured()) {
    return '<div class="notice info" style="margin-top:16px">' + EE.icon('info') +
      '<div class="notice-body"><span class="notice-title">AI 尚未配置</span>' +
      '<span>官方解析已完整可用。配置后可以生成补充解析、追问、核查证据与变式题。</span>' +
      '<a href="#/settings?tab=ai" style="align-self:flex-start;margin-top:4px;font-size:var(--fs-sm)">去配置</a></div></div>';
  }
  var data = aiData();
  var ex = data.explanations[q.id];
  return '<details class="ai-block" data-ai-qid="' + q.id + '" style="margin-top:16px">' +
    '<summary class="ai-summary">' + EE.icon('cpu') + '<span>AI 补充 · 示例</span>' +
      (ex && ex.adopted ? '<span class="tag ok">已采纳个人解析</span>' : '') +
      '<span class="hint" style="margin-left:auto">按需展开，不打断刷题</span></summary>' +
    '<div class="ai-body">' +
      '<div class="ai-tools od-cluster">' +
        '<button class="btn btn-sm" type="button" data-ai="generate">生成补充解析</button>' +
        '<button class="btn btn-sm" type="button" data-ai="evidence">联网核查（示例）</button>' +
        '<button class="btn btn-sm" type="button" data-ai="variant">生成变式题</button>' +
      '</div>' +
      '<div class="ai-note hint">所有 AI 内容都是本地模拟，不会调用外部服务，也不会改标准答案、判分或学习状态。</div>' +
      '<div class="ai-out" data-ai-out></div>' +
      '<div class="ai-explain" data-ai-explain></div>' +
    '</div></details>';
};

C.bindAI = function (root, q) {
  var block = root.querySelector('.ai-block[data-ai-qid="' + q.id + '"]');
  if (!block) return;
  var out = block.querySelector('[data-ai-out]');
  var exWrap = block.querySelector('[data-ai-explain]');
  function data() { return aiData(); }
  function entry() {
    var d = data();
    if (!d.explanations[q.id]) d.explanations[q.id] = { versions: [], adopted: '', chat: [], evidence: [] };
    return d.explanations[q.id];
  }
  function renderExplain() {
    var e = entry();
    var html = '';
    if (e.adopted) {
      html += '<div class="ai-adopted"><span class="expl-label">我的解析（已采纳）</span>' +
        '<p class="expl-body" style="margin:0">' + EE.esc(e.adopted) + '</p>' +
        '<div class="od-cluster" style="margin-top:6px"><button class="btn btn-sm" type="button" data-ai-edit>编辑</button>' +
        '<button class="btn btn-sm" type="button" data-ai-unadopt>取消采纳</button></div></div>';
    }
    if (e.versions.length) {
      html += '<div class="ai-versions"><span class="expl-label">解析版本</span><div class="list">' + e.versions.map(function (v, i) {
        return '<div class="list-row static"><div class="list-main"><span class="list-title" style="font-weight:400">第 ' + v.v + ' 版 · ' + EE.esc(EE.fmtAt(v.at)) + '</span>' +
          '<span class="list-meta" style="display:block">' + EE.esc(v.text.slice(0, 80)) + (v.text.length > 80 ? '…' : '') + '</span></div>' +
          '<div class="list-side"><button class="btn btn-sm" type="button" data-ai-adopt="' + i + '">采纳</button></div></div>';
      }).join('') + '</div></div>';
    }
    if (!html) html = '<p class="hint">还没有生成补充解析。点上面的按钮开始（模拟）。</p>';
    exWrap.innerHTML = html;
    exWrap.querySelectorAll('[data-ai-adopt]').forEach(function (b) {
      b.onclick = function () {
        var e2 = entry(), v = e2.versions[+b.dataset.aiAdopt];
        if (!v) return;
        e2.adopted = v.text;
        EE.toast('已采纳为个人解析；标准答案与判分没有变化');
        renderExplain();
      };
    });
    var edit = exWrap.querySelector('[data-ai-edit]');
    if (edit) edit.onclick = function () {
      var e2 = entry();
      EE.openDialog({ title: '编辑个人解析', wide: true,
        body: '<div class="field"><label class="label" for="aie">个人解析</label><textarea class="textarea" id="aie" style="min-height:180px">' + EE.esc(e2.adopted) + '</textarea></div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="aie-go">保存</button>',
        onMount: function (d) { d.querySelector('#aie-go').onclick = function () {
          e2.adopted = d.querySelector('#aie').value.trim();
          EE.closeDialog(); EE.toast('个人解析已保存'); renderExplain();
        }; } });
    };
    var un = exWrap.querySelector('[data-ai-unadopt]');
    if (un) un.onclick = function () { entry().adopted = ''; EE.toast('已取消采纳，官方解析仍然可用'); renderExplain(); };
  }
  function fakeText() {
    return '围绕「' + (q.chapter || '本题') + '」：先区分题干中的条件与结论，再逐项排除与定义边界冲突的选项。' +
      '这条解析由本地示例模板生成，用于演示生成、采纳与编辑流程，不是模型返回的真实内容。';
  }
  function renderChat() {
    var e = entry();
    if (!e.chat.length) return '';
    return '<div class="ai-chat">' + e.chat.map(function (m) {
      return '<div class="ai-msg ' + m.role + '"><span class="expl-label">' + (m.role === 'user' ? '我' : 'AI 示例') + '</span><p>' + EE.esc(m.text) + '</p></div>';
    }).join('') + '</div>';
  }
  function paintOut(extra) {
    var e = entry();
    out.innerHTML = (extra || '') + renderChat() +
      '<div class="od-cluster ai-chat-tools"><button class="btn btn-sm" type="button" data-ai="followup">继续追问</button></div>';
    out.querySelector('[data-ai="followup"]').onclick = function () { askFollowup(); };
  }
  function askFollowup() {
    EE.openDialog({ title: '继续追问', eyebrow: '模拟对话', narrow: true,
      body: '<div class="field"><label class="label" for="aif">你想问什么</label><input class="input" id="aif" placeholder="例如：为什么 B 不对？"></div>',
      foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="aif-go">发送</button>',
      onMount: function (d) { d.querySelector('#aif-go').onclick = function () {
        var v = d.querySelector('#aif').value.trim();
        if (!v) return;
        var e = entry();
        e.chat.push({ role: 'user', text: v });
        e.chat.push({ role: 'ai', text: '（示例回答）这道题的关键在于' + (q.chapter || '题干条件') + '。先锁定题目问的是「不正确」还是「正确」，再对照选项逐条排除。这条回答是本地模拟，不是真实模型输出。' });
        EE.closeDialog(); paintOut();
      }; } });
  }
  block.querySelectorAll('[data-ai]').forEach(function (b) {
    if (b.dataset.ai === 'followup') return;
    b.onclick = function () {
      var kind = b.dataset.ai;
      if (kind === 'generate') {
        out.innerHTML = '<div class="hint"><span class="spinner"></span> 正在生成示例解析…</div>';
        setTimeout(function () {
          var e = entry();
          e.versions.unshift({ v: e.versions.length + 1, at: Date.now(), text: fakeText() });
          paintOut('<div class="notice ok" style="margin-bottom:8px">' + EE.icon('check') + '<div class="notice-body"><span class="notice-title">已生成第 ' + e.versions[0].v + ' 版示例解析</span><span>可以采纳、编辑或忽略；不影响标准答案。</span></div></div>');
          renderExplain();
        }, 650);
      } else if (kind === 'evidence') {
        out.innerHTML = '<div class="hint"><span class="spinner"></span> 正在整理示例证据…</div>';
        setTimeout(function () {
          var e = entry();
          e.evidence = [
            { title: '教材章节 · ' + (q.chapter || '相关章节'), note: '与题干定义边界一致的示例出处', url: '#' },
            { title: '标准条款 · 示例', note: '用于演示来源与核查状态，不是真实联网结果', url: '#' }
          ];
          paintOut('<div class="ai-evidence"><span class="expl-label">核查证据（模拟）</span>' + e.evidence.map(function (s) {
            return '<div class="ai-ev"><b>' + EE.esc(s.title) + '</b><span>' + EE.esc(s.note) + '</span></div>';
          }).join('') + '<p class="hint">没有发起联网请求，来源为本地示例。</p></div>');
        }, 600);
      } else if (kind === 'variant') {
        out.innerHTML = '<div class="hint"><span class="spinner"></span> 正在生成变式题…</div>';
        setTimeout(function () {
          var draft = {
            id: 'aid' + Date.now(), qid: q.id, bank: q.bank, at: Date.now(),
            stem: '（变式·示例）' + q.stem.replace(/（\s*）/g, '（  ）'),
            options: (q.options || []).slice(), answer: q.answer, explanation: fakeText(),
            type: q.type, chapter: q.chapter, level: q.level, tags: ['AI 草稿']
          };
          var d = data(); d.drafts.unshift(draft);
          paintOut('<div class="ai-draft"><span class="expl-label">变式题草稿</span>' +
            '<p style="margin:4px 0;font-family:var(--font-serif)">' + EE.esc(draft.stem) + '</p>' +
            '<p class="hint">草稿已进入「设置 · AI 辅助 · 草稿审核」，不会自动写入题库。</p>' +
            '<div class="od-cluster"><button class="btn btn-sm" type="button" data-ai-review>去审核</button></div></div>');
          out.querySelector('[data-ai-review]').onclick = function () { EE.nav('#/settings?tab=ai'); };
        }, 650);
      }
    };
  });
  renderExplain();
};

/* ------------------------------------------------------------ 版本历史 --- */
C.openVersions = function (bank, q, onChanged) {
  var list = (S.versions[q.id] || []).slice();
  var body = '<div class="list">' +
    '<div class="list-row static"><div class="list-main"><span class="list-title">第 ' + q.version + ' 版 · 当前</span>' +
      '<span class="list-meta" style="display:block">' + EE.esc(q.stem) + '</span>' +
      '<span class="list-meta">答案 ' + EE.esc(q.answer == null ? '—' : q.answer) + '</span></div></div>' +
    (list.length ? list.map(function (v, i) {
      return '<div class="list-row static"><div class="list-main"><span class="list-title">第 ' + v.version + ' 版</span>' +
        '<span class="list-meta" style="display:block">' + EE.fmtAt(v.at) + ' · 答案 ' + EE.esc(v.answer == null ? '—' : v.answer) + '</span>' +
        '<span class="list-meta">' + EE.esc(v.stem) + '</span></div>' +
        '<div class="list-side"><button class="btn btn-sm" type="button" data-view="' + i + '">预览</button>' +
        (EE.canEdit(bank) && !q.archived ? '<button class="btn btn-sm" type="button" data-adopt="' + i + '">采纳</button>' : '') + '</div></div>';
    }).join('') : '<p class="hint" style="margin-top:8px">还没有历史版本。编辑题干、选项、答案或解析会在这里留下旧版本。</p>') +
    '</div>';
  EE.openDrawer({ title: '版本历史 · 当前第 ' + q.version + ' 版', body: body });
  var dr = document.getElementById('ee-drawer');
  dr.querySelectorAll('[data-view]').forEach(function (x) {
    x.onclick = function () {
      var v = list[+x.dataset.view];
      if (!v) return;
      EE.openDialog({ title: '第 ' + v.version + ' 版的内容', wide: true,
        body: '<p class="hint" style="margin-top:0">' + EE.fmtAt(v.at) + ' 保存的题目内容。历史报告里的判分按这个版本解释。</p>' +
          '<h3 class="q-stem" style="font-size:var(--fs-lg)">' + EE.esc(v.stem) + '</h3>' +
          (v.options && v.options.length ? C.optionList(v, null, { reveal: true, disabled: true }) : '') +
          C.answerLines(v, null) + C.explanation(v),
        foot: '<button class="btn" type="button" data-close>关闭</button>' });
    };
  });
  dr.querySelectorAll('[data-adopt]').forEach(function (x) {
    x.onclick = function () {
      var v = list[+x.dataset.adopt];
      if (!v) return;
      EE.confirmDialog({ title: '采纳第 ' + v.version + ' 版？', eyebrow: '会生成一个新版本',
        body: '当前内容会先保存为一个历史版本，再写入第 ' + v.version + ' 版的内容。已经开始的会话仍按自己的快照判分。',
        confirm: '采纳', onConfirm: function () {
          EE.recordVersion(q);
          q.stem = v.stem; q.options = (v.options || []).slice(); q.answer = v.answer;
          q.explanation = v.explanation; q.type = v.type; q.chapter = v.chapter; q.level = v.level;
          q.version += 1;
          EE.logBank(bank, '采纳历史版本', '题目 ' + q.id + ' 采纳第 ' + v.version + ' 版，生成第 ' + q.version + ' 版');
          EE.forceCloseDrawer(); EE.toast('已采纳并生成第 ' + q.version + ' 版'); if (onChanged) onChanged();
        } });
    };
  });
};

/* ------------------------------------------------------------ 导出面板 --- */
C.openExportPanel = function (opts) {
  opts = opts || {};
  var bankIds = (opts.banks || []).slice();
  var selectedQids = (opts.qids || []).slice();
  var banks = bankIds.map(EE.bank).filter(Boolean).filter(function (b) { return EE.canAccess(b); });
  if (!banks.length) { EE.toast('没有可导出的题库'); return; }
  var state = { format: 'csv', includeArchived: false, scope: selectedQids.length ? 'selected' : 'all' };
  function questions() {
    var ids = {};
    banks.forEach(function (b) { ids[b.id] = 1; });
    var list = S.questions.filter(function (x) { return ids[x.bank]; });
    if (state.scope === 'selected' && selectedQids.length) list = list.filter(function (x) { return selectedQids.indexOf(x.id) >= 0; });
    if (!state.includeArchived) list = list.filter(function (x) { return !x.archived; });
    return list;
  }
  function rowsFor(list) {
    return list.map(function (x) {
      return {
        '题库': (EE.bank(x.bank) || {}).name || x.bank,
        '题号': x.id,
        '题干': x.stem,
        '题型': C.TYPE_LABEL[x.type] || x.type,
        '选项': (x.options || []).join(' | '),
        '答案': x.answer == null ? '' : x.answer,
        '解析': x.explanation,
        '章节': x.chapter,
        '标签': (x.tags || []).join(' '),
        '难度': x.level,
        '版本': x.version,
        '归档': x.archived ? '是' : '否'
      };
    });
  }
  function toCsv(rows) {
    if (!rows.length) return '﻿';
    var heads = Object.keys(rows[0]);
    var body = rows.map(function (r) {
      return heads.map(function (h) { return '"' + String(r[h] == null ? '' : r[h]).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
    return '﻿' + heads.join(',') + '\r\n' + body;
  }
  function toTxt(rows) {
    return rows.map(function (r, i) {
      return '【' + (i + 1) + '】' + r['题干'] + '\r\n' +
        (r['选项'] ? '选项：' + r['选项'] + '\r\n' : '') +
        '答案：' + r['答案'] + '\r\n题型：' + r['题型'] + ' · 章节：' + r['章节'] + ' · 难度：' + r['难度'] + '\r\n' +
        '标签：' + r['标签'] + '\r\n解析：' + r['解析'] + '\r\n';
    }).join('\r\n');
  }
  function toJson(rows) {
    return JSON.stringify({
      exportedAt: new Date().toISOString(), format: 'easyexam-p3',
      scope: state.scope, includeArchived: state.includeArchived, count: rows.length,
      banks: banks.map(function (b) { return { id: b.id, name: b.name, subject: b.subject }; }),
      questions: rows
    }, null, 2);
  }
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  function summaryHtml() {
    var list = questions();
    return '将导出 <b>' + list.length + '</b> 道题 · ' + banks.length + ' 个题库 · ' +
      (state.includeArchived ? '包含归档题' : '不含归档题') + ' · ' +
      (state.scope === 'selected' ? '仅已选题目' : '题库内全部题目');
  }
  EE.openDialog({
    title: '导出题目', eyebrow: '统一导出面板', wide: true,
    body: '<div class="od-stack" style="--gap:16px">' +
      '<div class="field"><span class="label">格式</span><div class="segmented" id="ex-fmt">' +
        [['json', 'JSON'], ['csv', 'CSV'], ['txt', 'TXT'], ['xlsx', 'XLSX']].map(function (f) {
          return '<button class="segment" type="button" data-fmt="' + f[0] + '" aria-checked="' + (state.format === f[0]) + '">' + f[1] + '</button>';
        }).join('') + '</div></div>' +
      (selectedQids.length ? '<div class="field"><span class="label">范围</span><label class="check"><input type="radio" name="exscope" value="selected"' + (state.scope === 'selected' ? ' checked' : '') + '> 仅已选 ' + selectedQids.length + ' 题</label>' +
        '<label class="check"><input type="radio" name="exscope" value="all"' + (state.scope === 'all' ? ' checked' : '') + '> 所选题库内全部题目</label></div>' : '') +
      '<label class="check"><input type="checkbox" id="ex-arch"' + (state.includeArchived ? ' checked' : '') + '> 包含已归档题目（默认不含）</label>' +
      '<div class="notice info" id="ex-sum">' + EE.icon('info') + '<div class="notice-body"><span>—</span></div></div>' +
      '<p class="hint" id="ex-xlsx" hidden>XLSX：原型不引入重型依赖，不生成伪造的 .xlsx 文件。这里只展示正式版会导出的字段与行数，正式版提供真实 XLSX 下载。</p>' +
      '</div>',
    foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="ex-go">导出</button>',
    onMount: function (d) {
      function paint() {
        d.querySelector('#ex-sum').querySelector('.notice-body').innerHTML = '<span>' + summaryHtml() + '</span>';
        d.querySelectorAll('[data-fmt]').forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.fmt === state.format)); });
        d.querySelector('#ex-xlsx').hidden = state.format !== 'xlsx';
      }
      d.querySelectorAll('[data-fmt]').forEach(function (b) { b.onclick = function () { state.format = b.dataset.fmt; paint(); }; });
      d.querySelectorAll('[name=exscope]').forEach(function (r) { r.onchange = function () { state.scope = r.value; paint(); }; });
      d.querySelector('#ex-arch').onchange = function () { state.includeArchived = this.checked; paint(); };
      d.querySelector('#ex-go').onclick = function () {
        var list = questions(), rows = rowsFor(list);
        if (!list.length) { EE.toast('没有符合条件的题目可导出'); return; }
        if (state.format === 'xlsx') {
          EE.openDialog({ title: 'XLSX 正式版格式预览', wide: true,
            body: '<p class="hint" style="margin-top:0">原型不生成 .xlsx 文件；下面是正式版会写入的行与字段。</p>' +
              '<div class="dtable-wrap"><table class="dtable"><thead><tr>' + Object.keys(rows[0]).map(function (h) { return '<th>' + EE.esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
              rows.slice(0, 8).map(function (r) { return '<tr>' + Object.keys(r).map(function (h) { return '<td>' + EE.esc(r[h]) + '</td>'; }).join('') + '</tr>'; }).join('') +
              '</tbody></table></div><p class="hint">共 ' + rows.length + ' 行，此处预览前 8 行。</p>',
            foot: '<button class="btn" type="button" data-close>关闭</button>' });
          return;
        }
        var text, name, type;
        if (state.format === 'json') { text = toJson(rows); name = 'easyexam-questions.json'; type = 'application/json'; }
        else if (state.format === 'csv') { text = toCsv(rows); name = 'easyexam-questions.csv'; type = 'text/csv;charset=utf-8'; }
        else { text = toTxt(rows); name = 'easyexam-questions.txt'; type = 'text/plain;charset=utf-8'; }
        download(name, text, type);
        EE.closeDialog();
        EE.toast('已导出 ' + rows.length + ' 道题（' + state.format.toUpperCase() + '）');
      };
      paint();
    }
  });
};
})(window);
