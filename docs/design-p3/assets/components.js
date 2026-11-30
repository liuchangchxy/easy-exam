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
      '<span class="list-title">' + EE.esc(b.name) + (b.shared ? ' <span class="tag plain">共享</span>' : '') + '</span>' +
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
  return '<div class="opt-list" role="' + (multi ? 'group' : 'radiogroup') + '" aria-label="选项">' + keys.map(function (k, i) {
    var text = q.options[i] == null ? '' : q.options[i];
    var sel = multi ? (Array.isArray(selected) && selected.indexOf(k) >= 0) : selected === k;
    var cls = 'opt' + (sel ? ' is-selected' : '');
    var markTxt = '';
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

C.aiBlock = function (q) {
  var cfg = S.settings;
  if (!cfg.aiConfigured) {
    return '<div class="notice info" style="margin-top:16px">' + EE.icon('info') +
      '<div class="notice-body"><span class="notice-title">AI 尚未配置</span>' +
      '<span>官方解析已完整可用。配置后可以获得追问、变式题与联网核查。</span>' +
      '<a href="#/settings?tab=ai" style="align-self:flex-start;margin-top:4px;font-size:var(--fs-sm)">去配置</a></div></div>';
  }
  return '<div class="expl" style="margin-top:16px"><span class="expl-label">AI 补充 · 示例内容</span>' +
    '<p class="expl-body" style="margin:0">这道题考的是 <b>' + EE.esc(q.chapter) + '</b> 里的核心区分点。' +
    '先记住定义边界，再对照选项逐条排除；错选通常来自把相邻概念混用。</p>' +
    '<p class="hint" style="margin-top:6px">这段是按题目结构生成的示例说明，不是模型返回的内容。</p>' +
    '<div class="od-cluster" style="margin-top:8px"><button class="btn btn-sm" type="button" data-ai-chat>继续追问</button>' +
    '<button class="btn btn-sm" type="button" data-ai-variant>生成变式题</button></div></div>';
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

/** 开始作答：统一的入口。scope 决定给哪些题，不决定作答结果。
    新建练习会先妥善处理上一份未完成的练习（有作答则保留供恢复，空白则放弃）。 */
C.startSession = function (opts) {
  var qids = opts.qids.slice();
  if (!qids.length) { EE.toast('没有可练的题'); return null; }
  var sess = EE.createSession({
    mode: opts.mode || 'PRACTICE', bank: opts.bank, title: opts.title,
    qids: qids, record: opts.record, profile: opts.profile, minutes: opts.minutes, deadline: opts.deadline
  });
  EE.nav('#/practice/' + sess.id);
  return sess;
};

function bankChapters(bankId) {
  return EE.chapterRows({ id: bankId }).filter(function (c) { return c.count > 0; });
}

/* 自主练习：题库 → 章节 / 标签 / 题型 / 状态 → 题量 → 顺序。
   切换题库会同步刷新章节与可练量，若干选中项在新题库里不存在就清掉。 */
C.openStartPanel = function (bankId) {
  var banks = S.banks.filter(function (b) { return !b.archived && EE.canAccess(b) && EE.bankCounts(b).mine > 0; });
  if (!banks.length) { EE.toast('还没有可练的题，先导入或新建题库'); return; }
  var b = bankId && banks.some(function (x) { return x.id === bankId; }) ? bankId : banks[0].id;
  var state = { order: 'seq', count: 10, chapter: '', tag: '', type: '', status: '' };

  function tagsFor(bid) {
    var map = {};
    S.questions.filter(function (x) { return x.bank === bid && EE.practiceable(x); })
      .forEach(function (x) { x.tags.forEach(function (t) { map[t] = (map[t] || 0) + 1; }); });
    return Object.keys(map);
  }
  function pool() {
    return S.questions.filter(EE.practiceable).filter(function (x) {
      if (x.bank !== b) return false;
      if (state.chapter && x.chapter !== state.chapter) return false;
      if (state.tag && x.tags.indexOf(state.tag) < 0) return false;
      if (state.type && x.type !== state.type) return false;
      var st = S.state[x.id];
      if (state.status === 'new' && st.attempts > 0) return false;
      if (state.status === 'wrong' && !(st.mistakes > 0 && !st.cleared)) return false;
      if (state.status === 'weak' && !st.weak) return false;
      if (state.status === 'unseen' && st.attempts > 0) return false;
      return true;
    });
  }
  function refresh(d) {
    var chSel = d.querySelector('#sp-chapter');
    var tgSel = d.querySelector('#sp-tag');
    var c = EE.bankCounts(EE.bank(b));
    chSel.innerHTML = '<option value="">全部章节</option>' + bankChapters(b).map(function (ch) {
      return '<option value="' + EE.esc(ch.name) + '"' + (state.chapter === ch.name ? ' selected' : '') + '>' + EE.esc(ch.name) + '（' + ch.count + '）</option>';
    }).join('');
    if (state.chapter && !bankChapters(b).some(function (c2) { return c2.name === state.chapter; })) state.chapter = '';
    tgSel.innerHTML = '<option value="">全部标签</option>' + tagsFor(b).map(function (t) {
      return '<option value="' + EE.esc(t) + '"' + (state.tag === t ? ' selected' : '') + '>' + EE.esc(t) + '</option>';
    }).join('');
    if (state.tag && tagsFor(b).indexOf(state.tag) < 0) state.tag = '';
    d.querySelector('#sp-avail').textContent = '当前可练 ' + c.mine + ' 题，按这些筛选条件有 ' + pool().length + ' 题。';
  }

  EE.openDialog({
    title: '开始一次自主练习', eyebrow: '入口决定选题范围，不改变作答后的学习规则', wide: true,
    body:
      '<div class="od-stack" style="--gap:16px">' +
        '<div class="field"><label class="label" for="sp-bank">题库</label>' +
          '<select class="select" id="sp-bank">' + banks.map(function (x) {
            return '<option value="' + x.id + '"' + (x.id === b ? ' selected' : '') + '>' + EE.esc(x.name) + '（可练 ' + EE.bankCounts(x).mine + ' 题）</option>';
          }).join('') + '</select></div>' +
        '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
          '<div class="field"><label class="label" for="sp-chapter">章节</label><select class="select" id="sp-chapter"></select></div>' +
          '<div class="field"><label class="label" for="sp-tag">标签</label><select class="select" id="sp-tag"></select></div>' +
        '</div>' +
        '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
          '<div class="field"><label class="label" for="sp-type">题型</label><select class="select" id="sp-type"><option value="">全部题型</option>' +
            ['SINGLE', 'MULTI', 'JUDGE', 'FILL', 'ESSAY'].map(function (t) { return '<option value="' + t + '">' + C.TYPE_LABEL[t] + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label class="label" for="sp-status">题目状态</label><select class="select" id="sp-status">' +
            '<option value="">全部</option><option value="new">从未作答</option><option value="wrong">未清除错题</option><option value="weak">薄弱</option><option value="unseen">今天还没做</option></select></div>' +
        '</div>' +
        '<div class="field"><span class="label">出题顺序</span>' +
          '<div class="segmented" id="sp-order" role="radiogroup">' +
            '<button class="segment" type="button" role="radio" aria-checked="true" data-v="seq">顺序</button>' +
            '<button class="segment" type="button" role="radio" aria-checked="false" data-v="rand">随机</button>' +
          '</div><span class="hint">顺序沿用题库里的题目顺序；随机只打乱抽取顺序。</span></div>' +
        '<div class="field"><span class="label">题量</span>' +
          '<div class="od-cluster" id="sp-count">' +
            ['10 题', '20 题', '50 题', '全部'].map(function (t, i) {
              return '<button class="chip' + (i === 0 ? ' is-on' : '') + '" type="button" data-n="' + (i === 3 ? 0 : [10, 20, 50][i]) + '">' + t + '</button>';
            }).join('') +
          '</div><span class="hint" id="sp-avail">—</span></div>' +
      '</div>',
    foot: '<button class="btn" type="button" data-close>取消</button>' +
      '<button class="btn btn-primary" type="button" id="sp-go">开始</button>',
    onMount: function (d) {
      refresh(d);
      d.querySelectorAll('#sp-order .segment').forEach(function (s) {
        s.onclick = function () {
          d.querySelectorAll('#sp-order .segment').forEach(function (x) { x.setAttribute('aria-checked', 'false'); });
          s.setAttribute('aria-checked', 'true'); state.order = s.dataset.v;
        };
      });
      d.querySelectorAll('#sp-count .chip').forEach(function (s) {
        s.onclick = function () {
          d.querySelectorAll('#sp-count .chip').forEach(function (x) { x.classList.remove('is-on'); });
          s.classList.add('is-on'); state.count = +s.dataset.n;
        };
      });
      d.querySelector('#sp-bank').onchange = function () { b = this.value; refresh(d); };
      d.querySelector('#sp-chapter').onchange = function () { state.chapter = this.value; refresh(d); };
      d.querySelector('#sp-tag').onchange = function () { state.tag = this.value; refresh(d); };
      d.querySelector('#sp-type').onchange = function () { state.type = this.value; refresh(d); };
      d.querySelector('#sp-status').onchange = function () { state.status = this.value; refresh(d); };
      d.querySelector('#sp-go').onclick = function () {
        var qs = pool();
        if (!qs.length) { EE.toast('这些筛选条件下没有可练的题'); return; }
        if (state.order === 'rand') qs = qs.slice().sort(function () { return Math.random() - .5; });
        var n = state.count === 0 ? qs.length : Math.min(state.count, qs.length);
        if (state.count && qs.length < state.count) EE.toast('符合条件的只有 ' + qs.length + ' 题，按实际题量开始');
        qs = qs.slice(0, n);
        EE.closeDialog();
        C.startSession({ qids: qs.map(function (x) { return x.id; }), mode: 'PRACTICE', bank: b, title: '练习 · ' + EE.bank(b).name + ' · ' + qs.length + ' 题' });
      };
    }
  });
};

C.typeLabel = function (t) { return C.TYPE_LABEL[t] || t; };

/** 组卷预览：与「开始考试」共用同一个抽题函数，预览与实际一致 */
C.previewPaper = function (profile, bank) {
  var built = EE.buildPaper(profile, bank);
  return {
    qids: built.qids, short: built.short,
    count: built.qids.length,
    points: profilePointsFor(built.qids, profile)
  };
};
function profilePointsFor(qids, profile) {
  var total = 0;
  qids.forEach(function (qid) {
    var x = EE.q(qid); if (!x) return;
    var pts = 1;
    if (profile && profile.segments) {
      var seg = profile.segments.find(function (s) { return s.type === x.type; });
      if (seg && seg.points) pts = seg.points;
    }
    total += pts;
  });
  return total;
}
})(window);
