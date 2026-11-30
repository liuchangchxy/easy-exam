/* 考试会话与成绩报告：绝对截止时间、交卷即快照、两率分列。
   报告只读交卷时写下的快照，之后改题不影响当次结果。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;
var examTimer = null, visHandler = null;

function examOf(id) { return EE.sessionById(id); }
function snapOf(sess, qid) { return EE.sessionQuestion(sess, qid); }
function timeLeft(sess) { return sess.deadline ? Math.max(0, Math.floor((sess.deadline - Date.now()) / 1000)) : null; }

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
      return '<div class="focus-shell" style="background:var(--gasket)"><div class="focus-top"><button class="btn btn-quiet btn-sm" type="button" data-go="#/exams">' + EE.icon('arrow-left') + '回到模考</button></div>' +
        '<div class="focus-body" style="grid-template-columns:1fr"><div class="focus-main">' +
        '<h1 class="page-title">这场考试已经交卷</h1><p class="page-sub">考场不再接受作答，成绩报告已生成。</p>' +
        '<div class="od-cluster" style="margin-top:20px"><a class="btn btn-primary" href="#/exam/' + sess.id + '?report=1">看成绩报告</a><a class="btn" href="#/exams">回到模考</a></div>' +
        '</div></div></div>';
    }

    var idx = sess.index || 0, qid = sess.qids[idx], snap = snapOf(sess, qid);
    if (!snap) return '<div class="focus-shell"><div class="focus-main"><p>这场考试的题目快照不完整。</p></div></div>';
    var left = timeLeft(sess);
    var mm = left == null ? '—' : String(Math.floor(left / 60)).padStart(2, '0');
    var ss = left == null ? '—' : String(left % 60).padStart(2, '0');
    var count = EE.answeredCount(sess);
    var draft = sess.drafts[qid];
    var flagged = !!sess.flags[qid];

    var sheet = '<div class="sheet-grid">' + sess.qids.map(function (q2, i) {
      var cls = 'sheet-cell' + (EE.meaningful(sess.drafts[q2]) ? ' is-answered' : '') + (i === idx ? ' is-current' : '') + (sess.flags[q2] ? ' is-flagged' : '');
      return '<button class="' + cls + '" type="button" data-jump="' + i + '">' + (i + 1) + '</button>';
    }).join('') + '</div>';

    return '<div class="focus-shell">' +
      '<div class="focus-top"><button class="btn btn-quiet btn-sm" type="button" id="ex-exit">' + EE.icon('arrow-left') + '退出</button>' +
        '<span class="tag plain focus-title">' + EE.esc(sess.title) + '</span>' +
        '<span class="tag plain focus-hide-sm">考场中 · 不显示答案</span>' +
        '<div class="od-spacer"></div>' +
        (sess.timed === false
          ? '<span class="tag plain" id="ex-timer">不限时</span>'
          : '<span class="timer' + (left < 60 ? ' low' : '') + '" id="ex-timer">' + mm + ':' + ss + '</span>') +
        '<button class="btn btn-primary" type="button" id="ex-submit">交卷</button></div>' +
      '<div class="focus-body"><div class="focus-main">' +
        '<div class="q-meta"><span>第 ' + (idx + 1) + ' 题 · 共 ' + sess.qids.length + ' 题</span><span class="tag plain">' + C.typeLabel(snap.type) + '</span>' +
          (flagged ? '<span class="tag warn">待复查</span>' : '') +
          '<button class="btn btn-sm btn-quiet" type="button" id="ex-flag">' + EE.icon('flag') + (flagged ? '取消复查' : '标记待复查') + '</button></div>' +
        '<h1 class="q-stem">' + EE.esc(snap.stem) + '</h1>' +
        (snap.type === 'FILL'
          ? '<div class="field"><label class="label" for="ex-fill">你的答案</label><input class="input" id="ex-fill" value="' + EE.esc(Array.isArray(draft) ? draft.join('') : (draft || '')) + '"></div>'
          : snap.type === 'ESSAY'
          ? '<div class="field"><label class="label" for="ex-essay">你的作答</label><textarea class="textarea" id="ex-essay" style="min-height:160px">' + EE.esc(draft || '') + '</textarea></div>'
          : C.optionList(snap, draft, {})) +
        '<p class="hint" style="margin-top:12px">交卷前不显示对错与解析。' + (snap.type === 'ESSAY' ? '问答题保存后标记为已作答·未判分。' : '') + '</p>' +
      '</div>' +
      '<aside class="focus-rail"><div><span class="expl-label">答题卡</span><div style="margin-top:8px">' + sheet + '</div>' +
        '<p class="hint" style="margin-top:8px">已答 ' + count + ' / ' + sess.qids.length + '。角标为待复查。</p></div>' +
        '<div><span class="expl-label">本场规则</span><div class="od-stack" style="--gap:4px;margin-top:6px;font-size:var(--fs-sm)">' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">时长</span><span>' + (sess.timed === false ? '不限时' : (sess.minutes || 0) + ' 分钟') + '</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">学习记录</span><span>' + (sess.record ? '纳入' : '不纳入') + '</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">扣分</span><span>' + ((sess.rules && sess.rules.negative) ? '答错扣 ' + sess.rules.negative + ' 分' : '答错不扣分') + '</span></div>' +
          '<div class="od-row"><span style="color:var(--ink-3);width:64px">满分</span><span>' + (sess.rules && sess.rules.full ? sess.rules.full + ' 分' : '按题计 1 分') + '</span></div>' +
        '</div></div></aside></div>' +
      '<div class="focus-foot"><button class="btn" type="button" id="ex-prev"' + (idx === 0 ? ' disabled' : '') + '>上一题</button>' +
        '<button class="btn btn-quiet" type="button" id="ex-skip">跳过</button>' +
        '<div class="od-spacer"></div>' +
        '<span class="mono">' + (idx + 1) + ' / ' + sess.qids.length + '</span>' +
        '<button class="btn" type="button" id="ex-sheet">答题卡</button>' +
        '<button class="btn btn-primary btn-hero" type="button" id="ex-next">' + (idx === sess.qids.length - 1 ? '交卷' : '下一题') + '</button></div>' +
      '<div class="drawer-scrim" id="ex-sheet-scrim" hidden></div>' +
      '<div class="drawer" id="ex-sheet-drawer" hidden aria-label="答题卡"></div>' +
    '</div>';
  },
  mount: function (root, ctx) {
    root.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { EE.nav(b.dataset.go); }; });
    if (ctx.query.report) { V.examReportMount(root); return; }
    var sess = examOf(ctx.segs[1]);
    if (!sess || sess.mode !== 'EXAM' || EE.isTerminal(sess)) return;
    if (sess.timed !== false && sess.deadline && sess.deadline <= Date.now()) { autoFinish(sess); return; }
    var qid = sess.qids[sess.index || 0], snap = snapOf(sess, qid);
    if (!snap) return;

    function expired() { return sess.timed !== false && sess.deadline && sess.deadline <= Date.now(); }
    function guardExpired() {
      if (!expired()) return false;
      autoFinish(sess);
      return true;
    }

    var t = root.querySelector('#ex-timer');
    if (examTimer) { clearInterval(examTimer); examTimer = null; }
    if (sess.timed !== false && sess.deadline) {
      examTimer = setInterval(function () {
        if (!root.contains(t)) { clearInterval(examTimer); examTimer = null; return; }
        var left = timeLeft(sess);
        if (left == null) return;
        t.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
        t.classList.toggle('low', left < 60);
        if (left <= 0) { clearInterval(examTimer); examTimer = null; autoFinish(sess); }
      }, 1000);
    }
    if (visHandler) document.removeEventListener('visibilitychange', visHandler);
    visHandler = function () {
      if (document.visibilityState === 'visible' && !EE.isTerminal(sess) && expired()) autoFinish(sess);
    };
    document.addEventListener('visibilitychange', visHandler);

    /* 输入只写草稿；到期后拒绝新的写入 */
    var fill = root.querySelector('#ex-fill');
    if (fill) fill.oninput = function () { if (guardExpired()) return; sess.drafts[qid] = fill.value; };
    var essay = root.querySelector('#ex-essay');
    if (essay) essay.oninput = function () { if (guardExpired()) return; sess.drafts[qid] = essay.value; };

    var optionKeys = snap.type === 'JUDGE' ? ['A', 'B'] : (snap.options || []).map(function (_, i) { return String.fromCharCode(65 + i); });
    function toggleOpt(k) {
      if (guardExpired()) return;
      if (optionKeys.indexOf(k) < 0) return;
      if (snap.type === 'MULTI') {
        var arr = Array.isArray(sess.drafts[qid]) ? sess.drafts[qid].slice() : [];
        var at = arr.indexOf(k);
        if (at >= 0) arr.splice(at, 1); else arr.push(k);
        sess.drafts[qid] = arr.sort();
      } else sess.drafts[qid] = k;
      EE.render();
    }
    root.querySelectorAll('[data-opt]').forEach(function (b) { b.onclick = function () { toggleOpt(b.dataset.opt); }; });

    function go(i) { if (guardExpired()) return; sess.index = Math.max(0, Math.min(sess.qids.length - 1, i)); EE.render(); }
    var flag = root.querySelector('#ex-flag');
    if (flag) flag.onclick = function () { sess.flags[qid] = !sess.flags[qid]; EE.render(); };
    var prev = root.querySelector('#ex-prev'); if (prev) prev.onclick = function () { go((sess.index || 0) - 1); };
    var skip = root.querySelector('#ex-skip'); if (skip) skip.onclick = function () { go((sess.index || 0) + 1); };
    var next = root.querySelector('#ex-next');
    if (next) next.onclick = function () { if ((sess.index || 0) === sess.qids.length - 1) askFinish(); else go((sess.index || 0) + 1); };
    var submit = root.querySelector('#ex-submit'); if (submit) submit.onclick = askFinish;
    var exIt = root.querySelector('#ex-exit');
    if (exIt) exIt.onclick = function () {
      EE.confirmDialog({ title: '退出考试？', eyebrow: '倒计时不会暂停', body: '草稿会暂存，绝对截止时间继续走；到期后按当前答案自动交卷。之后可以在模考中心继续这一场。', confirm: '退出到模考',
        onConfirm: function () { EE.nav('#/exams'); } });
    };

    var drEl = root.querySelector('#ex-sheet-drawer'), scrimEl = root.querySelector('#ex-sheet-scrim');
    function closeSheet() { if (drEl) drEl.hidden = true; if (scrimEl) scrimEl.hidden = true; }
    var sh = root.querySelector('#ex-sheet');
    if (sh) sh.onclick = function () {
      var dr = drEl, scrim = scrimEl, i0 = sess.index || 0;
      var answeredCount = EE.answeredCount(sess);
      var cells = '<div class="sheet-grid">' + sess.qids.map(function (q2, i) {
        var cls = 'sheet-cell' + (EE.meaningful(sess.drafts[q2]) ? ' is-answered' : '') + (i === i0 ? ' is-current' : '') + (sess.flags[q2] ? ' is-flagged' : '');
        return '<button class="' + cls + '" type="button" data-jump="' + i + '">' + (i + 1) + '</button>';
      }).join('') + '</div>';
      dr.hidden = false; scrim.hidden = false;
      dr.innerHTML = '<div class="drawer-head"><h2 class="dlg-title">答题卡</h2><button class="icon-btn" type="button" id="ex-sd-close" aria-label="关闭">' + EE.icon('x') + '</button></div>' +
        '<div class="drawer-body">' + cells + '<p class="hint" style="margin-top:10px">已答 ' + answeredCount + ' / ' + sess.qids.length + '。右上角有小三角的是标记待复查的题。</p></div>';
      dr.querySelector('#ex-sd-close').onclick = closeSheet;
      dr.querySelectorAll('[data-jump]').forEach(function (b) { b.onclick = function () { closeSheet(); go(+b.dataset.jump); }; });
      setTimeout(function () { var f = dr.querySelector('button'); if (f) f.focus(); }, 20);
    };
    if (scrimEl) scrimEl.onclick = closeSheet;
    root.querySelectorAll('[data-jump]').forEach(function (b) { b.onclick = function () { go(+b.dataset.jump); }; });

    function askFinish() {
      if (guardExpired()) return;
      var unanswered = sess.qids.filter(function (q2) { return !EE.meaningful(sess.drafts[q2]); }).length;
      EE.openDialog({ title: '交卷？', eyebrow: unanswered ? '有 ' + unanswered + ' 题未作答' : '全部已作答',
        body: '<p style="margin:0 0 8px;font-size:var(--fs-sm);color:var(--ink-2)">交卷后对错与解析会一并出现在成绩报告里。' +
          (sess.record ? '这一场会纳入学习记录，答错的题会进入复习。' : '这一场不纳入学习记录，不影响错题与复习，但成绩与报告会保留。') + '</p>' +
          (unanswered ? '<p class="hint">未作答的客观题按 0 分计入得分，但仍占满分。倒计时不会因为弹窗暂停。</p>' : '') +
          (sess.timed === false ? '' : '<p class="hint">关闭弹窗不会暂停计时；到点会自动按当前答案交卷。</p>'),
        foot: '<button class="btn" type="button" data-close>继续作答</button><button class="btn btn-primary" type="button" id="ex-confirm">确认交卷</button>',
        onMount: function (d) {
          d.querySelector('#ex-confirm').onclick = function () { EE.closeDialog(); finish(sess, '手动交卷'); };
        } });
    }

    document.onkeydown = function (e) {
      var dlg = document.getElementById('ee-dialog');
      if (dlg && dlg.open) return;
      if (document.getElementById('ee-menu')) return;
      if (drEl && !drEl.hidden) {
        if (e.key === 'Escape') { e.preventDefault(); closeSheet(); }
        return;
      }
      if (!S.settings.keyboard) return;
      if (e.isComposing || e.keyCode === 229) return;
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.key === 'Escape') { e.preventDefault(); exIt.click(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); next.click(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); if (prev && !prev.disabled) prev.click(); }
      else if (e.key === 'r' || e.key === 'R') { flag.click(); }
      else if (/^[a-hA-H]$/.test(e.key)) {
        var k = e.key.toUpperCase();
        if (optionKeys.indexOf(k) >= 0) { e.preventDefault(); toggleOpt(k); }
      }
    };
  },
  unmount: function () {
    document.onkeydown = null;
    if (examTimer) { clearInterval(examTimer); examTimer = null; }
    if (visHandler) { document.removeEventListener('visibilitychange', visHandler); visHandler = null; }
  }
};

function closeExamOverlays() { try { EE.closeDialog(true); EE.closeDrawer(true); } catch (e) {} }

function autoFinish(sess) {
  if (EE.isTerminal(sess)) return;
  closeExamOverlays();
  finish(sess, '到点自动交卷');
}

/* 交卷只结算一次：finishExam 内部检查终态；答案先从草稿落到 answers */
function finish(sess, via) {
  if (EE.isTerminal(sess)) { if (sess) EE.nav('#/exam/' + sess.id + '?report=1'); return; }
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
  if (sess && !EE.isTerminal(sess) && !sess.examResult) {
    return '<div class="empty">' + EE.icon('clock') + '<h3 class="empty-title">这场考试还没有交卷</h3>' +
      '<p class="empty-desc">交卷后才会生成成绩报告；交卷前不显示答案与解析。</p><div class="empty-actions"><a class="btn btn-primary" href="#/exam/' + sess.id + '">回到考场</a></div></div>';
  }

  var res = sess && sess.examResult;
  var score, full, rate, acc, wrongObj, rows, ungraded, neg, floorZero, record, title, via, minsText, answeredAll, items, objCount, partial;
  if (res) {
    score = res.score; full = res.full; wrongObj = res.wrong; ungraded = res.ungraded; neg = res.negative; floorZero = res.floorZero;
    rate = res.rate; acc = res.accuracy; rows = res.rows; record = sess.record; title = sess.title; via = sess.via;
    minsText = Math.max(1, Math.round((sess.endedAt - sess.startedAt) / 60000));
    answeredAll = res.answeredAll; items = res.items; objCount = res.objCount; partial = res.partial;
  } else {
    score = rec.score; full = rec.full; wrongObj = rec.wrong || 0; ungraded = rec.ungraded || 0; neg = 0; floorZero = true;
    rate = EE.examRate(rec); acc = EE.answeredAccuracy(rec); rows = null; record = rec.record; title = rec.name; via = rec.via; minsText = rec.mins;
    answeredAll = rec.answeredAll != null ? rec.answeredAll : rec.answered; items = rec.items; objCount = rec.answered; partial = rec.partial || 0;
  }

  var header =
    '<header class="page-head"><div><p class="page-eyebrow">成绩报告' + (res ? '' : ' · 历史') + '</p>' +
    '<h1 class="page-title" style="font-size:var(--fs-2xl)">' + EE.esc(title) + '</h1>' +
    '<p class="page-sub">' + EE.esc(EE.fmtAt(res ? sess.endedAt : rec.at)) + ' · ' + EE.esc(via) + ' · 用时 ' + minsText + ' 分钟 · 共 ' + items + ' 题</p></div>' +
    '<div class="page-actions"><a class="btn" href="#/exams">回到模考</a><a class="btn" href="#/today">去今天</a></div></header>';

  var noObj = objCount === 0;
  var stats = '<div class="stat-row" style="margin-top:20px">' +
    C.stat(noObj ? '不适用' : (full ? score + ' / ' + full : '—'), noObj ? '没有客观题可计分' : ('客观题得分 · 得分率 ' + (rate == null ? '—' : rate + '%'))) +
    C.stat(noObj ? '不适用' : (acc == null ? '—' : acc + '%'), '已答客观题正确率') +
    C.stat(answeredAll + ' / ' + items, '已作答（含主观）') +
    C.stat(ungraded || '—', '主观未判分') +
    C.stat(record ? '纳入' : '不纳入', '学习记录') +
  '</div>';

  var note = '<div class="notice info" style="margin-top:16px">' + EE.icon('info') + '<div class="notice-body">' +
    (noObj
      ? '<span class="notice-title">本场没有客观题</span><span>得分率与已答正确率不适用；主观题只记录作答，不自动判分。</span>'
      : '<span class="notice-title">两个数的分母不同</span><span>得分率 = 客观得分 ÷ 客观满分，未作答的客观题按 0 分计入、但仍占满分；已答正确率只算你实际做过的客观题。</span>') +
    (neg ? '<span>本场答错每题扣 ' + neg + ' 分' + (floorZero ? '，扣分后不低于 0。' : '，允许出现负分。') + '部分正确与未作答不扣负分。</span>' : '<span>本场答错不扣分。</span>') +
    (record
      ? (wrongObj || partial ? '<span>答错 ' + wrongObj + ' 题、部分正确 ' + partial + ' 题已写入学习记录与复习调度。</span>' : '<span>本场没有答错的客观题，错题与复习计划没有因本场变化。</span>')
      : '<span>本场未纳入学习记录：学习统计、错题与复习计划都不受影响，但成绩与这份报告保留。</span>') +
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
        var pts = snap.type === 'ESSAY' ? '主观题' : (row.points + ' / ' + row.full + ' 分' + (row.penalty ? ' · 扣 ' + row.penalty : ''));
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

  var actions = '';
  if (sess && rows) {
    var wrongIds = rows.filter(function (r) { return r.correct === 'INCORRECT' || r.correct === 'PARTIAL'; }).map(function (r) { return r.qid; });
    actions = '<div class="od-cluster" style="margin-top:24px">' +
      (wrongIds.length ? '<button class="btn btn-primary" type="button" id="rp-wrong">重做本场错题 · ' + wrongIds.length + '</button>' : '') +
      '<button class="btn" type="button" id="rp-retake">重新考试</button>' +
      '<a class="btn btn-quiet" href="#/review?tab=mistakes">去错题复习</a></div>';
  }
  return header + stats + note + detail + actions;
}

V.examReportMount = function (root) {
  var sess = null;
  var ex = root.querySelector('#rp-expand');
  if (ex) ex.onclick = function () {
    var items = root.querySelectorAll('#rp-list details');
    var anyClosed = Array.prototype.some.call(items, function (d) { return !d.open; });
    Array.prototype.forEach.call(items, function (d) { d.open = anyClosed; });
    ex.textContent = anyClosed ? '全部收起' : '全部展开';
  };
  var hash = location.hash;
  var id = (hash.match(/\/exam\/([^?]+)/) || [])[1];
  sess = id ? EE.sessionById(id) : null;
  var wrongBtn = root.querySelector('#rp-wrong');
  if (wrongBtn && sess && sess.examResult) {
    wrongBtn.onclick = function () {
      var ids = sess.examResult.rows.filter(function (r) { return r.correct === 'INCORRECT' || r.correct === 'PARTIAL'; }).map(function (r) { return r.qid; });
      if (!ids.length) { EE.toast('本场没有错题'); return; }
      EE.C.startSession({ qids: ids, mode: 'PRACTICE', title: '本场错题 · ' + (sess.title || '模考') });
    };
  }
  var retake = root.querySelector('#rp-retake');
  if (retake && sess && sess.examResult) {
    retake.onclick = function () {
      EE.confirmDialog({ title: '重新考试？', eyebrow: '同一组题目与规则',
        body: '会按本场的题目快照和评分规则新建一场考试，生成新的截止时间与成绩报告；已交卷的这一场不受影响。',
        confirm: '开始', onConfirm: function () {
          var rows = sess.examResult.rows.map(function (r) { return { qid: r.qid, points: r.snap.points, segmentId: r.snap.segmentId }; });
          var rules = Object.assign({}, sess.rules);
          var minutes = rules.minutes || 60;
          if (rules.timed !== false) { rules.deadline = Date.now() + minutes * 60000; }
          var ns = EE.createSession({
            mode: 'EXAM', bank: sess.bank, title: sess.title, qids: rows.map(function (r) { return r.qid; }),
            rows: rows, rules: rules, record: sess.record, profile: sess.profile, timed: rules.timed, minutes: minutes,
            deadline: rules.deadline
          });
          EE.nav('#/exam/' + ns.id);
        } });
    };
  }
  root.querySelectorAll('.exam-report, [data-report]').forEach(function () {});
};

})(window);
