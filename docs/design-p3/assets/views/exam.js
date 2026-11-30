/* 考试会话与成绩报告：两率分列，逐题判分版本只在变化时显示，错题一键进今天。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

function tick() {}

V.exam = {
  render: function (ctx) {
    var id = ctx.segs[1];
    if (ctx.query.report) return reportView(id);
    var sess = S.sessions.find(function (s) { return s.id === id; });
    if (!sess) return '<div class="empty"><h3 class="empty-title">这场考试不存在</h3><p class="empty-desc">它可能已经交卷，或链接已过期。</p><div class="empty-actions"><a class="btn btn-primary" href="#/exams">回到模考</a></div></div>';
    if (sess.done) return reportView(id);

    var idx = sess.index || 0, q = EE.q(sess.qids[idx]);
    var answered = sess.answers[q.id] != null;
    var left = Math.max(0, Math.floor((sess.deadline - Date.now()) / 1000));
    var mm = String(Math.floor(left / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0');
    var count = sess.qids.filter(function (qid) { return sess.answers[qid] != null; }).length;

    var sheet = '<div class="sheet-grid">' + sess.qids.map(function (qid, i) {
      var cls = 'sheet-cell' + (sess.answers[qid] != null ? ' is-answered' : '') + (i === idx ? ' is-current' : '');
      return '<button class="' + cls + '" type="button" data-jump="' + i + '">' + (i + 1) + '</button>';
    }).join('') + '</div>';

    return '<div class="focus-shell">' +
      '<div class="focus-top"><button class="btn btn-quiet btn-sm" type="button" id="ex-exit">' + EE.icon('arrow-left') + '退出</button>' +
        '<span class="tag plain focus-title">' + EE.esc(sess.title) + '</span>' +
        '<span class="tag plain focus-hide-sm">考场中 · 不显示答案</span>' +
        '<div class="od-spacer"></div>' +
        '<span class="timer' + (left < 60 ? ' low' : '') + '" id="ex-timer">' + mm + ':' + ss + '</span>' +
        '<button class="btn btn-primary" type="button" id="ex-submit">交卷</button></div>' +
      '<div class="focus-body"><div class="focus-main">' +
        '<div class="q-meta"><span>第 ' + (idx + 1) + ' 题 · 共 ' + sess.qids.length + ' 题</span><span class="tag plain">' + C.typeLabel(q.type) + '</span>' +
          '<button class="btn btn-sm btn-quiet" type="button" id="ex-flag">' + EE.icon('flag') + (sess.flags[q.id] ? '已标记复查' : '标记待复查') + '</button></div>' +
        '<h1 class="q-stem">' + EE.esc(q.stem) + '</h1>' +
        (q.type === 'FILL'
          ? '<div class="field"><label class="label" for="ex-fill">你的答案</label><input class="input" id="ex-fill" value="' + EE.esc(sess.answers[q.id] || '') + '"></div>'
          : q.type === 'ESSAY'
          ? '<div class="field"><label class="label" for="ex-essay">你的作答</label><textarea class="textarea" id="ex-essay" style="min-height:160px">' + EE.esc(sess.answers[q.id] || '') + '</textarea></div>'
          : C.optionList(q, sess.answers[q.id], {})) +
        '<p class="hint" style="margin-top:12px">交卷前不显示对错与解析。' + (q.type === 'ESSAY' ? '问答题保存后标记为已作答·未判分。' : '') + '</p>' +
      '</div>' +
      '<aside class="focus-rail"><div><span class="expl-label">答题卡</span><div style="margin-top:8px">' + sheet + '</div>' +
        '<p class="hint" style="margin-top:8px">已答 ' + count + ' / ' + sess.qids.length + '</p></div>' +
        '<div><span class="expl-label">本场规则</span><div class="od-stack" style="--gap:4px;margin-top:6px;font-size:var(--fs-sm)">' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">时长</span><span>' + sess.minutes + ' 分钟</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">学习记录</span><span>' + (sess.record ? '纳入' : '不纳入') + '</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">扣分</span><span>' + ((sess.profile && sess.profile.negative) ? '答错扣 ' + sess.profile.negative + ' 分' : '答错不扣分') + '</span></div>' +
        '</div></div></aside></div>' +
      '<div class="focus-foot"><button class="btn" type="button" id="ex-prev"' + (idx === 0 ? ' disabled' : '') + '>上一题</button>' +
        '<button class="btn btn-quiet" type="button" id="ex-skip">跳过</button>' +
        '<div class="od-spacer"></div>' +
        '<span class="mono">' + (idx + 1) + ' / ' + sess.qids.length + '</span>' +
        '<button class="btn" type="button" id="ex-sheet">答题卡</button>' +
        '<button class="btn btn-primary btn-hero" type="button" id="ex-next">' + (idx === sess.qids.length - 1 ? '交卷' : '下一题') + '</button></div>' +
      '<div class="drawer-scrim" id="ex-sheet-scrim" hidden></div>' +
      '<div class="drawer" id="ex-sheet-drawer" hidden></div>' +
    '</div>';
  },
  mount: function (root, ctx) {
    var id = ctx.segs[1];
    if (ctx.query.report) {
      return V.examReportMount ? V.examReportMount(root) : null;
    }
    var sess = S.sessions.find(function (s) { return s.id === id; });
    if (!sess) return;
    if (sess.done) { return V.examReportMount ? V.examReportMount(root) : null; }
    var q = EE.q(sess.qids[sess.index || 0]);

    var t = root.querySelector('#ex-timer');
    var timer = setInterval(function () {
      if (!root.contains(t)) { clearInterval(timer); return; }
      var left = Math.max(0, Math.floor((sess.deadline - Date.now()) / 1000));
      t.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
      t.classList.toggle('low', left < 60);
      if (left <= 0) { clearInterval(timer); finish(true); }
    }, 1000);

    function go(i) { sess.index = i; EE.render(); }
    function saveDraft() {
      if (q.type === 'FILL') { var f = root.querySelector('#ex-fill'); if (f) sess.answers[q.id] = f.value; }
      if (q.type === 'ESSAY') { var e = root.querySelector('#ex-essay'); if (e) sess.answers[q.id] = e.value; if (e && e.value.trim()) sess.answers[q.id] = e.value; }
    }
    root.querySelectorAll('[data-opt]').forEach(function (b) { b.onclick = function () {
      if (q.type === 'MULTI') {
        var arr = Array.isArray(sess.answers[q.id]) ? sess.answers[q.id].slice() : [];
        var at = arr.indexOf(b.dataset.opt);
        if (at >= 0) arr.splice(at, 1); else arr.push(b.dataset.opt);
        sess.answers[q.id] = arr.sort();
      } else sess.answers[q.id] = b.dataset.opt;
      EE.render();
    }; });
    root.querySelector('#ex-flag').onclick = function () { sess.flags[q.id] = !sess.flags[q.id]; EE.render(); };
    root.querySelector('#ex-prev').onclick = function () { saveDraft(); go(Math.max(0, (sess.index || 0) - 1)); };
    root.querySelector('#ex-skip').onclick = function () { saveDraft(); go(Math.min(sess.qids.length - 1, (sess.index || 0) + 1)); };
    root.querySelector('#ex-next').onclick = function () { saveDraft(); if ((sess.index || 0) === sess.qids.length - 1) finish(false); else go((sess.index || 0) + 1); };
    root.querySelector('#ex-submit').onclick = function () { saveDraft(); finish(false); };
    root.querySelector('#ex-exit').onclick = function () {
      EE.confirmDialog({ title: '退出考试？', eyebrow: '会暂存草稿', body: '倒计时会继续走。之后可以在模考中心继续这一场。', confirm: '退出', onConfirm: function () { EE.nav('#/exams'); } });
    };
    var sh = root.querySelector('#ex-sheet');
    if (sh) sh.onclick = function () {
      var dr = root.querySelector('#ex-sheet-drawer'), scrim = root.querySelector('#ex-sheet-scrim');
      var i0 = sess.index || 0;
      var answeredCount = sess.qids.filter(function (qid) { return sess.answers[qid] != null; }).length;
      var cells = '<div class="sheet-grid">' + sess.qids.map(function (qid, i) {
        var cls = 'sheet-cell' + (sess.answers[qid] != null ? ' is-answered' : '') + (i === i0 ? ' is-current' : '');
        return '<button class="' + cls + '" type="button" data-jump="' + i + '">' + (i + 1) + (sess.flags[qid] ? '<span class="flag-dot" aria-label="已标记复查"></span>' : '') + '</button>';
      }).join('') + '</div>';
      dr.hidden = false; scrim.hidden = false;
      dr.innerHTML = '<div class="drawer-head"><h2 class="dlg-title">答题卡</h2><button class="icon-btn" type="button" id="ex-sd-close">' + EE.icon('x') + '</button></div>' +
        '<div class="drawer-body">' + cells + '<p class="hint" style="margin-top:10px">已答 ' + answeredCount + ' / ' + sess.qids.length + '。右上角有小三角的是标记待复查的题。</p></div>';
      dr.querySelector('#ex-sd-close').onclick = function () { dr.hidden = true; scrim.hidden = true; };
      dr.querySelectorAll('[data-jump]').forEach(function (b) { b.onclick = function () { saveDraft(); dr.hidden = true; scrim.hidden = true; go(+b.dataset.jump); }; });
    };
    var exScrim = root.querySelector('#ex-sheet-scrim');
    if (exScrim) exScrim.onclick = function () { root.querySelector('#ex-sheet-drawer').hidden = true; exScrim.hidden = true; };
    root.querySelectorAll('[data-jump]').forEach(function (b) { b.onclick = function () { saveDraft(); go(+b.dataset.jump); }; });

    function finish(auto) {
      var unanswered = sess.qids.filter(function (qid) { return sess.answers[qid] == null; }).length;
      var doFinish = function () {
        clearInterval(timer);
        sess.done = true;
        sess.via = auto ? '到点自动交卷' : '手动交卷';
        recordExam(sess);
        EE.nav('#/exam/' + sess.id + '?report=1');
      };
      if (auto) { doFinish(); return; }
      EE.openDialog({ title: '交卷？', eyebrow: unanswered ? '有 ' + unanswered + ' 题未作答' : '全部已作答',
        body: '<p style="margin:0 0 8px;font-size:var(--fs-sm);color:var(--ink-2)">交卷后对错与解析会一并出现在成绩报告里。' +
          (sess.record ? '这一场会纳入学习记录，答错的题会进入复习。' : '这一场不纳入学习记录，不影响错题与复习。') + '</p>' +
          (unanswered ? '<p class="hint">未作答的客观题按 0 分计入得分，但仍占满分。</p>' : ''),
        foot: '<button class="btn" type="button" data-close>继续作答</button><button class="btn btn-primary" type="button" id="ex-confirm">确认交卷</button>',
        onMount: function (d) { d.querySelector('#ex-confirm').onclick = function () { EE.closeDialog(); doFinish(); }; } });
    }
  }
};

/* 交卷时才写学习记录：每一道已作答的客观题走同一个 submit，
   错题、薄弱与 FSRS 间隔都由领域层决定，考试页不另算一套。 */
function recordExam(sess) {
  if (sess.recorded) return;
  sess.recorded = true;
  var objFull = 0, objScore = 0, correct = 0, answeredObj = 0, wrong = 0;
  sess.qids.forEach(function (qid) {
    var q = EE.q(qid), a = sess.answers[qid];
    if (!q) return;
    if (a == null) {
      if (q.type !== 'ESSAY') objFull += 1;
      return;
    }
    if (sess.record) EE.submit(q, a, {});
    if (q.type === 'ESSAY') return;
    objFull += 1;
    answeredObj += 1;
    var r = EE.judge(q, a);
    objScore += (r.ratio || 0);
    if (r.correctness === 'CORRECT') correct += 1; else wrong += 1;
  });
  var neg = (sess.profile && sess.profile.negative) ? sess.profile.negative : 0;
  var score = Math.max(0, objScore - neg * wrong);
  sess.result = { score: score, full: objFull, answeredObj: answeredObj, correct: correct, wrong: wrong };
  if (!sess.record) return;
  S.examHistory.unshift({
    id: sess.id, profile: sess.profile ? sess.profile.id : '', name: sess.title.replace(/^模考 · /, ''),
    at: new Date().toLocaleString('zh-CN'), via: sess.via,
    mins: Math.max(1, Math.round((Date.now() - sess.startedAt) / 60000)),
    score: Math.round(score * 10) / 10, full: objFull, answered: answeredObj,
    correct: correct, items: sess.qids.length, record: true
  });
}

function reportView(id) {  var sess = S.sessions.find(function (s) { return s.id === id; });
  var rec = S.examHistory.find(function (r) { return r.id === id; });
  if (!sess && !rec) return '<div class="empty"><h3 class="empty-title">找不到这场考试的报告</h3><p class="empty-desc">报告链接可能已失效。</p><div class="empty-actions"><a class="btn" href="#/exams">回到模考</a></div></div>';

  if (rec && !sess) {
    return '<header class="page-head"><div><p class="page-eyebrow">成绩报告 · 历史</p><h1 class="page-title" style="font-size:var(--fs-2xl)">' + EE.esc(rec.name) + '</h1>' +
      '<p class="page-sub">' + rec.at + ' · ' + rec.via + ' · 用时 ' + rec.mins + ' 分钟</p></div>' +
      '<div class="page-actions"><a class="btn" href="#/exams">回到模考</a></div></header>' +
      '<div class="notice info" style="margin:16px 0">' + EE.icon('info') + '<div class="notice-body">' +
        '<span class="notice-title">这份报告按交卷时的口径计算，永久不变</span><span>早期报告只记录了单一正确率；新报告分列得分率与已答正确率。</span></div></div>' +
      '<div class="stat-row" style="margin-top:16px">' + C.stat(rec.score + ' / ' + rec.full, '得分 ' + (EE.examRate(rec) == null ? '' : '· 得分率 ' + EE.examRate(rec) + '%')) +
        C.stat(EE.answeredAccuracy(rec) + '%', '已答正确率') + C.stat(rec.items, '本场题数') + C.stat(rec.mins + ' 分钟', '用时') + '</div>' +
      '<p class="hint" style="margin-top:12px">这一场的历史数据没有保存逐题快照，因此不在这里展开逐题明细。之后的考试都会保存。</p>';
  }

  var answered = sess.qids.filter(function (q) { return sess.answers[q] != null; }).length;
  var snap = sess.result;
  var score, objFull, rate, acc, wrongObj;
  if (snap) {
    score = snap.score; objFull = snap.full; wrongObj = snap.wrong;
    rate = objFull ? Math.round(score / objFull * 100) : null;
    acc = snap.answeredObj ? Math.round(snap.correct / snap.answeredObj * 100) : null;
  } else {
    var objList = sess.qids.map(function (qid) { return EE.q(qid); }).filter(function (q) { return q && q.type !== 'ESSAY'; });
    objFull = objList.length;
    var objScore2 = 0, correct2 = 0, answeredObj2 = 0;
    objList.forEach(function (q) {
      var a = sess.answers[q.id];
      if (a == null) return;
      answeredObj2 += 1;
      var r = EE.judge(q, a);
      objScore2 += (r.ratio || 0);
      if (r.correctness === 'CORRECT') correct2 += 1;
    });
    var neg0 = (sess.profile && sess.profile.negative) ? sess.profile.negative : 0;
    wrongObj = answeredObj2 - correct2;
    score = Math.max(0, objScore2 - neg0 * wrongObj);
    rate = objFull ? Math.round(score / objFull * 100) : null;
    acc = answeredObj2 ? Math.round(correct2 / answeredObj2 * 100) : null;
  }
  var neg = (sess.profile && sess.profile.negative) ? sess.profile.negative : 0;

  var rows = sess.qids.map(function (qid, i) {
    var q = EE.q(qid), a = sess.answers[qid];
    var r = a == null ? { correctness: 'BLANK' } : EE.judge(q, a);
    var label = a == null ? '<span class="tag plain">未作答</span>'
      : r.correctness === 'CORRECT' ? '<span class="tag ok">正确</span>'
      : r.correctness === 'PARTIAL' ? '<span class="tag warn">部分正确</span>'
      : r.correctness === 'UNGRADED' ? '<span class="tag plain">未判分</span>'
      : '<span class="tag bad">错误</span>';
    return '<div class="rep-item"><details><summary class="rep-item-head" style="list-style:none">' +
      '<span class="rep-item-n">' + (i + 1) + '</span>' +
      '<span style="flex:1;min-width:0;font-size:var(--fs-sm);line-height:1.55">' + EE.esc(q.stem) + '</span>' + label +
      '<span class="rep-chev" style="color:var(--ink-3)">' + EE.icon('chevron-down') + '</span></summary>' +
      '<div class="rep-item-body">' +
        C.answerLines(q, a) +
        C.explanation(q) +
      '</div></details></div>';
  }).join('');

  return '<header class="page-head"><div><p class="page-eyebrow">成绩报告</p>' +
    '<h1 class="page-title" style="font-size:var(--fs-2xl)">' + EE.esc(sess.title) + '</h1>' +
    '<p class="page-sub">' + sess.via + ' · 用时 ' + Math.max(1, Math.round((Date.now() - sess.startedAt) / 60000)) + ' 分钟 · 共 ' + sess.qids.length + ' 题</p></div>' +
    '<div class="page-actions"><a class="btn" href="#/exams">回到模考</a><a class="btn btn-primary" href="#/today">去今天</a></div></header>' +
    '<div class="stat-row" style="margin-top:20px">' +
      C.stat(score + ' / ' + objFull, '客观题得分 · 得分率 ' + (rate == null ? '—' : rate + '%')) +
      C.stat(acc == null ? '—' : acc + '%', '已答客观题正确率') +
      C.stat(answered + ' / ' + sess.qids.length, '已作答') +
      C.stat(sess.record ? '纳入' : '不纳入', '学习记录') +
    '</div>' +
    '<div class="notice info" style="margin-top:16px">' + EE.icon('info') + '<div class="notice-body">' +
      '<span class="notice-title">两个数的分母不同</span>' +
      '<span>得分率把未作答的客观题按 0 分计入、但仍占满分；已答正确率只算你做过的那部分。' + (neg ? '本场答错每题扣 ' + neg + ' 分，扣分后不低于 0。' : '') + '</span>' +
      (sess.record
        ? (wrongObj ? '<span>答错的 ' + wrongObj + ' 题已进入复习，明天会出现在今天队列里。</span>' : '<span>本场没有答错的客观题，错题与复习计划都没有变化。</span>')
        : '<span>本场未纳入学习记录，错题与复习计划都不受影响。</span>') + '</div></div>' +
    '<section style="margin-top:28px"><div class="section-head"><h2 class="section-title">逐题明细 <span class="section-count">' + sess.qids.length + '</span></h2>' +
      '<button class="btn btn-sm" type="button" id="rp-expand">全部展开</button></div>' +
      '<div class="list" id="rp-list" style="margin-top:8px">' + rows + '</div></section>' +
    (wrongObj ? '<div class="od-cluster" style="margin-top:24px"><a class="btn btn-primary" href="#/review?tab=mistakes">去看本场错题</a><a class="btn" href="#/today">回到今天</a></div>' : '');
}

V.examReportMount = function (root) {
  var ex = root.querySelector('#rp-expand');
  if (!ex) return;
  ex.onclick = function () {
    var items = root.querySelectorAll('#rp-list details');
    var anyClosed = Array.prototype.some.call(items, function (d) { return !d.open; });
    Array.prototype.forEach.call(items, function (d) { d.open = anyClosed; });
    ex.textContent = anyClosed ? '全部收起' : '全部展开';
  };
};
})(window);
