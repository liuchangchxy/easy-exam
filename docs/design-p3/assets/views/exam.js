/* 考试会话与成绩报告：绝对截止时间、交卷即快照、两率分列。
   报告只读交卷时写下的快照，之后改题不影响当次结果。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

function examOf(id) { return EE.sessionById(id); }

V.exam = {
  render: function (ctx) {
    var id = ctx.segs[1];
    if (ctx.query.report) return reportView(id);
    var sess = examOf(id);
    if (!sess || sess.mode !== 'EXAM') {
      return '<div class="focus-shell" style="background:var(--gasket)"><div class="focus-top"><button class="btn btn-quiet btn-sm" type="button" data-go="#/exams">' + EE.icon('arrow-left') + '回到模考</button></div>' +
        '<div class="focus-body" style="grid-template-columns:1fr"><div class="focus-main">' +
        '<h1 class="page-title">这场考试不存在</h1><p class="page-sub">它可能已经交卷，或链接已经过期。</p>' +
        '<div class="od-cluster" style="margin-top:20px"><a class="btn btn-primary" href="#/exams">回到模考</a></div>' +
        '</div></div></div>';
    }
    if (EE.isTerminal(sess)) {
      /* 已交卷：转到报告，而不是在考场里继续答题 */
      return '<div class="focus-shell" style="background:var(--gasket)"><div class="focus-top"><button class="btn btn-quiet btn-sm" type="button" data-go="#/exams">' + EE.icon('arrow-left') + '回到模考</button></div>' +
        '<div class="focus-body" style="grid-template-columns:1fr"><div class="focus-main">' +
        '<h1 class="page-title">这场考试已经交卷</h1><p class="page-sub">考场不再接受作答，成绩报告已生成。</p>' +
        '<div class="od-cluster" style="margin-top:20px"><a class="btn btn-primary" href="#/exam/' + sess.id + '?report=1">看成绩报告</a><a class="btn" href="#/exams">回到模考</a></div>' +
        '</div></div></div>';
    }

    var idx = sess.index || 0, q = EE.q(sess.qids[idx]);
    var left = Math.max(0, Math.floor(((sess.deadline || 0) - Date.now()) / 1000));
    var mm = String(Math.floor(left / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0');
    var count = EE.answeredCount(sess);
    var draft = sess.drafts[q.id];

    var sheet = '<div class="sheet-grid">' + sess.qids.map(function (qid, i) {
      var cls = 'sheet-cell' + (EE.meaningful(sess.drafts[qid]) ? ' is-answered' : '') + (i === idx ? ' is-current' : '');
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
          ? '<div class="field"><label class="label" for="ex-fill">你的答案</label><input class="input" id="ex-fill" value="' + EE.esc(Array.isArray(draft) ? draft.join('') : (draft || '')) + '"></div>'
          : q.type === 'ESSAY'
          ? '<div class="field"><label class="label" for="ex-essay">你的作答</label><textarea class="textarea" id="ex-essay" style="min-height:160px">' + EE.esc(draft || '') + '</textarea></div>'
          : C.optionList(q, draft, {})) +
        '<p class="hint" style="margin-top:12px">交卷前不显示对错与解析。' + (q.type === 'ESSAY' ? '问答题保存后标记为已作答·未判分。' : '') + '</p>' +
      '</div>' +
      '<aside class="focus-rail"><div><span class="expl-label">答题卡</span><div style="margin-top:8px">' + sheet + '</div>' +
        '<p class="hint" style="margin-top:8px">已答 ' + count + ' / ' + sess.qids.length + '</p></div>' +
        '<div><span class="expl-label">本场规则</span><div class="od-stack" style="--gap:4px;margin-top:6px;font-size:var(--fs-sm)">' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">时长</span><span>' + sess.minutes + ' 分钟</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">学习记录</span><span>' + (sess.record ? '纳入' : '不纳入') + '</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">扣分</span><span>' + ((sess.profile && sess.profile.negative) ? '答错扣 ' + sess.profile.negative + ' 分' : '答错不扣分') + '</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">满分</span><span>' + (sess.profile && EE.profilePoints(sess.profile) != null ? EE.profilePoints(sess.profile) + ' 分' : '按题计 1 分') + '</span></div>' +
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
    root.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { EE.nav(b.dataset.go); }; });
    var sess = examOf(ctx.segs[1]);
    if (!sess || sess.mode !== 'EXAM' || EE.isTerminal(sess)) return;
    var q = EE.q(sess.qids[sess.index || 0]);
    if (!q) return;

    var t = root.querySelector('#ex-timer');
    var timer = setInterval(function () {
      if (!root.contains(t)) { clearInterval(timer); return; }
      var left = Math.max(0, Math.floor(((sess.deadline || 0) - Date.now()) / 1000));
      t.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
      t.classList.toggle('low', left < 60);
      /* 到点先结算再跳报告；结算后的会话不再接受作答 */
      if (left <= 0) { clearInterval(timer); closeExamOverlays(); autoFinish(sess); }
    }, 1000);
    if (((sess.deadline || 0) - Date.now()) <= 0) { autoFinish(sess); return; }

    /* 输入只写草稿，不重绘 */
    var fill = root.querySelector('#ex-fill'); if (fill) fill.oninput = function () { sess.drafts[q.id] = fill.value; };
    var essay = root.querySelector('#ex-essay'); if (essay) essay.oninput = function () { sess.drafts[q.id] = essay.value; };

    function go(i) { sess.index = i; EE.render(); }
    root.querySelectorAll('[data-opt]').forEach(function (b) { b.onclick = function () {
      if (q.type === 'MULTI') {
        var arr = Array.isArray(sess.drafts[q.id]) ? sess.drafts[q.id].slice() : [];
        var at = arr.indexOf(b.dataset.opt);
        if (at >= 0) arr.splice(at, 1); else arr.push(b.dataset.opt);
        sess.drafts[q.id] = arr.sort();
      } else sess.drafts[q.id] = b.dataset.opt;
      EE.render();
    }; });
    var flag = root.querySelector('#ex-flag');
    if (flag) flag.onclick = function () { sess.flags[q.id] = !sess.flags[q.id]; EE.render(); };
    var prev = root.querySelector('#ex-prev'); if (prev) prev.onclick = function () { go(Math.max(0, (sess.index || 0) - 1)); };
    var skip = root.querySelector('#ex-skip'); if (skip) skip.onclick = function () { go(Math.min(sess.qids.length - 1, (sess.index || 0) + 1)); };
    var next = root.querySelector('#ex-next');
    if (next) next.onclick = function () { if ((sess.index || 0) === sess.qids.length - 1) askFinish(sess); else go((sess.index || 0) + 1); };
    var submit = root.querySelector('#ex-submit'); if (submit) submit.onclick = function () { askFinish(sess); };
    var exIt = root.querySelector('#ex-exit');
    if (exIt) exIt.onclick = function () {
      clearInterval(timer);
      EE.confirmDialog({ title: '退出考试？', eyebrow: '会暂存草稿', body: '倒计时会继续走，到期后按当前答案自动交卷。之后可以在模考中心继续这一场。', confirm: '退出',
        onConfirm: function () { EE.nav('#/exams'); } });
    };
    var sh = root.querySelector('#ex-sheet');
    if (sh) sh.onclick = function () {
      var dr = root.querySelector('#ex-sheet-drawer'), scrim = root.querySelector('#ex-sheet-scrim');
      var i0 = sess.index || 0;
      var answeredCount = EE.answeredCount(sess);
      var cells = '<div class="sheet-grid">' + sess.qids.map(function (qid, i) {
        var cls = 'sheet-cell' + (EE.meaningful(sess.drafts[qid]) ? ' is-answered' : '') + (i === i0 ? ' is-current' : '');
        return '<button class="' + cls + '" type="button" data-jump="' + i + '">' + (i + 1) + (sess.flags[qid] ? '<span class="flag-dot" aria-label="已标记复查"></span>' : '') + '</button>';
      }).join('') + '</div>';
      dr.hidden = false; scrim.hidden = false;
      dr.innerHTML = '<div class="drawer-head"><h2 class="dlg-title">答题卡</h2><button class="icon-btn" type="button" id="ex-sd-close">' + EE.icon('x') + '</button></div>' +
        '<div class="drawer-body">' + cells + '<p class="hint" style="margin-top:10px">已答 ' + answeredCount + ' / ' + sess.qids.length + '。右上角有小三角的是标记待复查的题。</p></div>';
      dr.querySelector('#ex-sd-close').onclick = function () { dr.hidden = true; scrim.hidden = true; };
      dr.querySelectorAll('[data-jump]').forEach(function (b) { b.onclick = function () { dr.hidden = true; scrim.hidden = true; go(+b.dataset.jump); }; });
    };
    var exScrim = root.querySelector('#ex-sheet-scrim');
    if (exScrim) exScrim.onclick = function () { root.querySelector('#ex-sheet-drawer').hidden = true; exScrim.hidden = true; };
    root.querySelectorAll('[data-jump]').forEach(function (b) { b.onclick = function () { go(+b.dataset.jump); }; });

    function askFinish() {
      /* 交卷前再查一次时间：可能正好到点 */
      if (((sess.deadline || 0) - Date.now()) <= 0) { clearInterval(timer); autoFinish(sess); return; }
      var unanswered = sess.qids.filter(function (qid) { return !EE.meaningful(sess.drafts[qid]); }).length;
      clearInterval(timer);
      EE.openDialog({ title: '交卷？', eyebrow: unanswered ? '有 ' + unanswered + ' 题未作答' : '全部已作答',
        body: '<p style="margin:0 0 8px;font-size:var(--fs-sm);color:var(--ink-2)">交卷后对错与解析会一并出现在成绩报告里。' +
          (sess.record ? '这一场会纳入学习记录，答错的题会进入复习。' : '这一场不纳入学习记录，不影响错题与复习，但成绩与报告会保留。') + '</p>' +
          (unanswered ? '<p class="hint">未作答的客观题按 0 分计入得分，但仍占满分。</p>' : ''),
        foot: '<button class="btn" type="button" data-close>继续作答</button><button class="btn btn-primary" type="button" id="ex-confirm">确认交卷</button>',
        onMount: function (d) {
          d.querySelector('[data-close]').onclick = function () { EE.closeDialog(); remountTimer(); };
          d.querySelector('#ex-confirm').onclick = function () { EE.closeDialog(); finish(sess, '手动交卷'); };
        } });
    }
    function remountTimer() { EE.render(); }
  }
};

function closeExamOverlays() { try { EE.closeDialog(); EE.closeDrawer(); } catch (e) {} }

function autoFinish(sess) {
  if (EE.isTerminal(sess)) return;
  closeExamOverlays();
  finish(sess, '到点自动交卷');
}

/* 交卷只结算一次：finishExam 内部会检查终态；答案先从草稿落到 answers */
function finish(sess, via) {
  if (EE.isTerminal(sess)) return;
  sess.qids.forEach(function (qid) {
    var d = (sess.drafts || {})[qid];
    if (EE.meaningful(d)) sess.answers[qid] = Array.isArray(d) ? d.slice() : d;
  });
  EE.finishExam(sess, via);
  EE.nav('#/exam/' + sess.id + '?report=1');
}

/* --------------------------------------------------------------- 报告 --- */
function reportView(id) {
  var sess = examOf(id);
  var rec = S.examHistory.find(function (r) { return r.id === id; });
  if (!sess && !rec) {
    return '<div class="empty">' + EE.icon('alert-triangle') + '<h3 class="empty-title">找不到这场考试的报告</h3>' +
      '<p class="empty-desc">报告链接可能已失效。</p><div class="empty-actions"><a class="btn" href="#/exams">回到模考</a></div></div>';
  }
  /* 未交卷的考试不能看报告：报告只在交卷后生成 */
  if (sess && !EE.isTerminal(sess) && !sess.examResult) {
    return '<div class="empty">' + EE.icon('clock') + '<h3 class="empty-title">这场考试还没有交卷</h3>' +
      '<p class="empty-desc">交卷后才会生成成绩报告。</p><div class="empty-actions"><a class="btn btn-primary" href="#/exam/' + sess.id + '">回到考场</a></div></div>';
  }

  var res = sess && sess.examResult;
  var score, full, rate, acc, wrongObj, rows, ungraded, neg, floorZero, record, title, via, minsText;
  if (res) {
    score = res.score; full = res.full; wrongObj = res.wrong; ungraded = res.ungraded; neg = res.negative; floorZero = res.floorZero;
    rate = full ? Math.round(score / full * 100) : null;
    acc = res.answeredObj ? Math.round(res.correct / res.answeredObj * 100) : null;
    rows = res.rows; record = sess.record; title = sess.title; via = sess.via;
    minsText = Math.max(1, Math.round((sess.endedAt - sess.startedAt) / 60000));
  } else {
    score = rec.score; full = rec.full; wrongObj = rec.wrong || 0; ungraded = 0; neg = 0; floorZero = true;
    rate = EE.examRate(rec); acc = EE.answeredAccuracy(rec); rows = null; record = rec.record; title = rec.name; via = rec.via; minsText = rec.mins;
  }

  var header =
    '<header class="page-head"><div><p class="page-eyebrow">成绩报告' + (res ? '' : ' · 历史') + '</p>' +
    '<h1 class="page-title" style="font-size:var(--fs-2xl)">' + EE.esc(title) + '</h1>' +
    '<p class="page-sub">' + EE.esc(EE.fmtAt(res ? sess.endedAt : rec.at)) + ' · ' + EE.esc(via) + ' · 用时 ' + minsText + ' 分钟 · 共 ' + (res ? res.items : rec.items) + ' 题</p></div>' +
    '<div class="page-actions"><a class="btn" href="#/exams">回到模考</a><a class="btn btn-primary" href="#/today">去今天</a></div></header>';

  var stats = '<div class="stat-row" style="margin-top:20px">' +
    C.stat(full ? score + ' / ' + full : '—', '客观题得分' + (full ? ' · 得分率 ' + (rate == null ? '—' : rate + '%') : '')) +
    C.stat(acc == null ? '—' : acc + '%', '已答客观题正确率') +
    C.stat((res ? res.answeredObj + ' / ' + res.items : rec.answered + ' / ' + rec.items), '已作答') +
    C.stat(record ? '纳入' : '不纳入', '学习记录') +
    C.stat(ungraded || '—', '主观未判分') +
  '</div>';

  var note = '<div class="notice info" style="margin-top:16px">' + EE.icon('info') + '<div class="notice-body">' +
    '<span class="notice-title">两个数的分母不同</span>' +
    '<span>得分率把未作答的客观题按 0 分计入、但仍占满分；已答正确率只算你做过的那部分。' +
    (neg ? '本场答错每题扣 ' + neg + ' 分' + (floorZero ? '，扣分后不低于 0。' : '，允许出现负分。') : '本场答错不扣分。') + '</span>' +
    (record
      ? (wrongObj ? '<span>答错的 ' + wrongObj + ' 题已进入复习，明天会出现在今天队列里。</span>' : '<span>本场没有答错的客观题，错题与复习计划都没有变化。</span>')
      : '<span>本场未纳入学习记录：学习统计、错题与复习计划都不受影响，但成绩与这份报告永久保留。</span>') +
    '</div></div>';

  var detail;
  if (rows) {
    detail = '<section style="margin-top:28px"><div class="section-head"><h2 class="section-title">逐题明细 <span class="section-count">' + rows.length + '</span></h2>' +
      '<button class="btn btn-sm" type="button" id="rp-expand">全部展开</button></div>' +
      '<p class="hint" style="margin-top:4px">下面是交卷时保存的题目快照与判定。之后编辑题目，这些内容都不会变。</p>' +
      '<div class="list" id="rp-list" style="margin-top:8px">' + rows.map(function (row, i) {
        var snap = row.snap;
        var label = row.correct === 'BLANK' ? '<span class="tag plain">未作答</span>'
          : row.correct === 'CORRECT' ? '<span class="tag ok">正确</span>'
          : row.correct === 'PARTIAL' ? '<span class="tag warn">部分正确</span>'
          : row.correct === 'UNGRADED' ? '<span class="tag plain">未判分</span>'
          : '<span class="tag bad">错误</span>';
        var pts = snap.type === 'ESSAY' ? '主观题' : (row.points + ' / ' + row.full + ' 分');
        return '<div class="rep-item"><details><summary class="rep-item-head" style="list-style:none">' +
          '<span class="rep-item-n">' + (i + 1) + '</span>' +
          '<span style="flex:1;min-width:0;font-size:var(--fs-sm);line-height:1.55">' + EE.esc(snap.stem) + '</span>' +
          '<span class="mono" style="color:var(--ink-3);font-size:var(--fs-xs)">' + pts + '</span>' + label +
          '<span class="rep-chev" style="color:var(--ink-3)">' + EE.icon('chevron-down') + '</span></summary>' +
          '<div class="rep-item-body">' +
            '<p class="hint" style="margin:0 0 8px">第 ' + snap.version + ' 版 · ' + C.typeLabel(snap.type) + ' · ' + EE.esc(snap.chapter) + '</p>' +
            C.answerLines(snap, row.answer) +
            C.explanation(snap) +
          '</div></details></div>';
      }).join('') + '</div></section>';
  } else {
    detail = '<p class="hint" style="margin-top:24px">这一场是早期报告，只保存了汇总数据，没有逐题快照。之后的考试都会保存逐题内容。</p>';
  }

  return header + stats + note + detail +
    (record && wrongObj ? '<div class="od-cluster" style="margin-top:24px"><a class="btn btn-primary" href="#/review?tab=mistakes">去看本场错题</a><a class="btn" href="#/today">回到今天</a></div>' : '');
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
