/* 答题器：题干/选项/判定三段；快照贯穿展示、判分、反馈与结果页。
   评级以自动为主，手动调整使用「作答前卡片 + 本次作答时间」重算。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;
var timerId = null;

function draftOf(sess, qid) { return (sess.drafts && sess.drafts[qid]) || ''; }
function snapOf(sess, qid) { return EE.sessionQuestion(sess, qid); }

V.practice = {
  render: function (ctx) {
    var id = ctx.segs[1];
    var sess = EE.sessionById(id);
    if (!sess || sess.mode === 'EXAM') {
      return '<div class="focus-shell" style="background:var(--gasket)"><div class="focus-top"><button class="btn btn-quiet btn-sm" type="button" data-go="#/today">' + EE.icon('arrow-left') + '回到今天</button></div>' +
        '<div class="focus-body" style="grid-template-columns:1fr"><div class="focus-main">' +
        '<h1 class="page-title">这次练习不存在或已结束</h1><p class="page-sub">链接可能指向一场考试，或这份练习已被清理。</p>' +
        '<div class="od-cluster" style="margin-top:20px"><a class="btn btn-primary" href="#/today">回到今天</a><a class="btn" href="#/diagnosis">看学习档案</a></div>' +
        '</div></div></div>';
    }
    if (EE.isTerminal(sess)) return doneView(sess);
    var qids = sess.qids, idx = sess.index || 0;
    var qid = qids[idx], snap = snapOf(sess, qid);
    if (!snap) { EE.finishPractice(sess, 'missing'); return doneView(sess); }
    var answered = sess.verdicts[qid];
    var draft = draftOf(sess, qid);
    var flagged = !!sess.flags[qid];
    var sheet = '<div class="sheet-grid">' + qids.map(function (q2, i) {
      var v = sess.verdicts[q2], hasDraft = !v && EE.meaningful(sess.drafts[q2]);
      var cls = 'sheet-cell' + (v ? ' is-answered' : hasDraft ? ' is-draft' : '') + (i === idx ? ' is-current' : '') + (sess.flags[q2] ? ' is-flagged' : '');
      return '<button class="' + cls + '" type="button" data-jump="' + i + '" aria-label="第 ' + (i + 1) + ' 题">' + (i + 1) + '</button>';
    }).join('') + '</div>';

    var body =
      '<div class="q-meta"><span>第 ' + (idx + 1) + ' 题 · 共 ' + qids.length + ' 题</span><span class="tag plain">' + C.typeLabel(snap.type) + '</span>' +
      (flagged ? '<span class="tag warn">待复查</span>' : '') +
      (S.settings.showTimer ? '<span class="timer" id="ptimer">00:00</span>' : '') +
      '<button class="btn btn-sm btn-quiet" type="button" id="p-flag" style="margin-left:auto">' + EE.icon('flag') + (flagged ? '取消复查' : '标记复查') + '</button></div>' +
      '<h1 class="q-stem" id="q-stem">' + EE.esc(snap.stem) + '</h1>' +
      (answered ? '' : '<p class="hint" id="q-tip">' + (snap.type === 'MULTI' ? '多选题：选完全部正确项后提交。' : snap.type === 'FILL' ? '填空题：按原文填写，忽略空格差异。' : snap.type === 'ESSAY' ? '问答题：保存后标记为已作答·未判分。' : '选择后提交，提交前可以改。') + '</p>') +
      (snap.type === 'FILL'
        ? '<div class="field" style="margin-top:8px"><label class="label" for="fill-in">你的答案</label><input class="input" id="fill-in" value="' + EE.esc(Array.isArray(draft) ? draft.join('') : draft) + '"' + (answered ? ' disabled' : '') + ' placeholder="填写答案"></div>'
        : snap.type === 'ESSAY'
        ? '<div class="field" style="margin-top:8px"><label class="label" for="essay-in">你的作答</label><textarea class="textarea" id="essay-in" style="min-height:160px" ' + (answered ? 'disabled' : '') + ' placeholder="写下你的思路与要点">' + EE.esc(draft) + '</textarea></div>'
        : C.optionList(snap, draft, { reveal: !!answered, disabled: !!answered })) +
      (answered ? '<div id="feedback">' + feedbackHtml(snap, sess) + '</div>' : '');

    var foot = '<button class="btn" type="button" id="p-prev"' + (idx === 0 ? ' disabled' : '') + '>' + EE.icon('arrow-left') + '上一题</button>' +
      '<div class="od-spacer"></div>' +
      '<span class="mono" style="font-size:var(--fs-sm);color:var(--ink-3)">' + (idx + 1) + ' / ' + qids.length + '</span>' +
      '<button class="btn" type="button" id="p-sheet">答题卡</button>' +
      '<button class="btn btn-quiet" type="button" id="p-next-unanswered">跳到下一未答</button>' +
      (answered
        ? '<button class="btn btn-primary btn-hero" type="button" id="p-next">' + (idx === qids.length - 1 ? '查看结果' : '下一题') + '</button>'
        : '<button class="btn btn-primary btn-hero" type="button" id="p-submit">提交答案</button>');

    return '<div class="focus-shell" style="background:var(--gasket)">' +
      '<div class="focus-top"><button class="btn btn-quiet btn-sm" type="button" id="p-exit">' + EE.icon('arrow-left') + '退出</button>' +
        '<span class="tag plain focus-title">' + EE.esc(sess.title || '练习') + '</span>' +
        '<div class="od-spacer"></div>' +
        '<div class="focus-actions">' +
          '<button class="btn btn-quiet btn-sm" type="button" id="p-weak">' + EE.icon('flag') + (S.state[qid].weak ? '取消薄弱' : '标记薄弱') + '</button>' +
          '<span class="kbd">F</span>' +
          '<button class="btn btn-quiet btn-sm" type="button" id="p-exclude">' + (S.state[qid].excluded ? '恢复练习' : '不再练此题') + '</button>' +
          '<button class="btn btn-quiet btn-sm" type="button" id="p-finish">结束本次</button>' +
        '</div>' +
        '<button class="icon-btn focus-more" type="button" id="p-more" aria-label="更多操作">' + EE.icon('more') + '</button></div>' +
      '<div class="focus-body"><div class="focus-main">' + body + '</div>' +
        '<aside class="focus-rail"><div><span class="expl-label">进度</span>' +
          '<div class="od-row" style="margin-top:6px"><span class="mono">' + Object.keys(sess.verdicts).length + ' / ' + qids.length + '</span>' +
          '<div class="progress" style="flex:1"><span class="progress-fill" style="width:' + Math.round(Object.keys(sess.verdicts).length / qids.length * 100) + '%"></span></div></div></div>' +
          '<div><span class="expl-label">答题卡</span><div style="margin-top:8px">' + sheet + '</div>' +
            '<p class="hint" style="margin-top:8px">已答、草稿、待复查分别标记；点格跳题。</p></div>' +
          '<div><span class="expl-label">本次练习</span><p class="hint" style="margin-top:4px">' + EE.esc(EE.bank(sess.bank) ? EE.bank(sess.bank).name : '') + '</p>' +
          '<p class="hint">键盘：有效选项字母选择 · Enter 提交 / 下一题 · F 标记薄弱 · R 标记复查</p></div>' +
        '</aside></div>' +
      '<div class="focus-foot">' + foot + '</div>' +
      '<div class="drawer-scrim" id="p-sheet-scrim" hidden></div>' +
      '<div class="drawer" id="p-sheet-drawer" hidden aria-label="答题卡"></div>' +
    '</div>';
  },
  mount: function (root, ctx) {
    var sess = EE.sessionById(ctx.segs[1]);
    if (!sess || sess.mode === 'EXAM') { bindGo(root); return; }
    if (EE.isTerminal(sess)) { bindDone(root, sess); return; }
    var qids = sess.qids, idx = sess.index || 0, qid = qids[idx], snap = snapOf(sess, qid);
    if (!snap) return;

    function go(i) { sess.index = Math.max(0, Math.min(qids.length - 1, i)); EE.render(); }
    function advance() {
      if (idx >= qids.length - 1) { EE.render(); return; }
      go(idx + 1);
    }

    /* 输入只写回会话草稿，不重绘，因此光标与输入法都不会被打断 */
    var fill = root.querySelector('#fill-in');
    if (fill) fill.oninput = function () { sess.drafts[qid] = fill.value; };
    var essay = root.querySelector('#essay-in');
    if (essay) essay.oninput = function () { sess.drafts[qid] = essay.value; };

    function optionKeys() {
      if (snap.type === 'JUDGE') return ['A', 'B'];
      return (snap.options || []).map(function (_, i) { return String.fromCharCode(65 + i); });
    }
    function toggleOpt(k) {
      if (sess.verdicts[qid]) return;
      if (optionKeys().indexOf(k) < 0) return;
      if (snap.type === 'MULTI') {
        var arr = Array.isArray(sess.drafts[qid]) ? sess.drafts[qid].slice() : [];
        var at = arr.indexOf(k);
        if (at >= 0) arr.splice(at, 1); else arr.push(k);
        sess.drafts[qid] = arr.sort();
        EE.render();
      } else {
        sess.drafts[qid] = k;
        if (S.settings.judgeOnSelect) submitAnswer();
        else EE.render();
      }
    }
    root.querySelectorAll('[data-opt]').forEach(function (b) {
      b.onclick = function () { toggleOpt(b.dataset.opt); };
    });

    function submitAnswer() {
      var ans = sess.drafts[qid];
      if (!EE.meaningful(ans)) { EE.toast('空答案不算作答，先写点内容再提交'); return; }
      sess.answers[qid] = Array.isArray(ans) ? ans.slice() : ans;
      var out = EE.submit(snap, sess.answers[qid], { inElimination: sess.inElimination, sessionId: sess.id, mode: sess.mode });
      sess.verdicts[qid] = out;
      sess.drafts[qid] = sess.answers[qid];
      if (sess.inElimination && out.restored) EE.toast('这题已恢复正常练习');
      EE.render();
    }

    var timerEl = root.querySelector('#ptimer');
    if (timerEl) {
      if (timerId) clearInterval(timerId);
      var started = sess.startedAt || Date.now();
      timerId = setInterval(function () {
        if (!root.contains(timerEl)) { clearInterval(timerId); timerId = null; return; }
        var sec = Math.floor((Date.now() - started) / 1000);
        timerEl.textContent = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
      }, 1000);
    }

    var submit = root.querySelector('#p-submit');
    if (submit) submit.onclick = submitAnswer;

    var next = root.querySelector('#p-next');
    if (next) next.onclick = function () {
      if (idx === qids.length - 1) { EE.finishPractice(sess, 'manual'); EE.render(); return; }
      advance();
    };
    var prev = root.querySelector('#p-prev'); if (prev) prev.onclick = function () { go(idx - 1); };
    root.querySelectorAll('[data-jump]').forEach(function (b) { b.onclick = function () { go(+b.dataset.jump); }; });

    var nextUn = root.querySelector('#p-next-unanswered');
    if (nextUn) nextUn.onclick = function () {
      for (var k = 1; k <= qids.length; k++) {
        var j = (idx + k) % qids.length;
        if (!sess.verdicts[qids[j]] && !EE.meaningful(sess.drafts[qids[j]])) { go(j); return; }
      }
      EE.toast('没有未作答的题了');
    };

    var flagBtn = root.querySelector('#p-flag');
    if (flagBtn) flagBtn.onclick = function () { sess.flags[qid] = !sess.flags[qid]; EE.render(); };

    var sheetBtn = root.querySelector('#p-sheet');
    if (sheetBtn) sheetBtn.onclick = openSheet;
    function openSheet() {
      var dr = root.querySelector('#p-sheet-drawer'), scrim = root.querySelector('#p-sheet-scrim');
      if (!dr || !scrim) return;
      dr.hidden = false; scrim.hidden = false;
      dr.innerHTML = '<div class="drawer-head"><h2 class="dlg-title">答题卡</h2><button class="icon-btn" type="button" id="sd-close" aria-label="关闭">' + EE.icon('x') + '</button></div>' +
        '<div class="drawer-body"><div class="sheet-grid">' + qids.map(function (q2, i) {
          var v = sess.verdicts[q2], hasDraft = !v && EE.meaningful(sess.drafts[q2]);
          return '<button class="sheet-cell' + (v ? ' is-answered' : hasDraft ? ' is-draft' : '') + (i === idx ? ' is-current' : '') + (sess.flags[q2] ? ' is-flagged' : '') + '" type="button" data-dj="' + i + '">' + (i + 1) + '</button>';
        }).join('') + '</div>' +
        '<div class="od-cluster" style="margin-top:12px"><button class="btn btn-sm" type="button" id="sd-next-un">跳到下一未答</button></div>' +
        '<p class="hint" style="margin-top:10px">已答 ' + Object.keys(sess.verdicts).length + ' / ' + qids.length + '。草稿、待复查角标与答题状态分开显示。</p></div>';
      dr.querySelector('#sd-close').onclick = closeSheet;
      dr.querySelectorAll('[data-dj]').forEach(function (b) { b.onclick = function () { closeSheet(); go(+b.dataset.dj); }; });
      var nu = dr.querySelector('#sd-next-un');
      if (nu) nu.onclick = function () { closeSheet(); nextUn.click(); };
      setTimeout(function () { var f = dr.querySelector('button'); if (f) f.focus(); }, 20);
    }
    function closeSheet() {
      var dr = root.querySelector('#p-sheet-drawer'), scrim = root.querySelector('#p-sheet-scrim');
      if (dr) dr.hidden = true; if (scrim) scrim.hidden = true;
    }
    var scrim = root.querySelector('#p-sheet-scrim'); if (scrim) scrim.onclick = closeSheet;

    var weak = root.querySelector('#p-weak');
    if (weak) weak.onclick = function () {
      var on = EE.toggleWeak(qid);
      EE.toast(on ? '已标记薄弱，' + EE.rel(S.state[qid].card.dueAt) + '起进入待复习' : '已取消薄弱标记，已有卡片的复习不受影响');
      EE.render();
    };

    var excl = root.querySelector('#p-exclude');
    if (excl) excl.onclick = function () {
      if (S.state[qid].excluded) { EE.setExcluded(qid, false); EE.toast('已恢复练习'); EE.render(); return; }
      excludeCurrent();
    };

    function removeCurrentFromSession() {
      var at = sess.qids.indexOf(qid);
      if (at >= 0) sess.qids.splice(at, 1);
      delete sess.snapshot[qid]; delete sess.answers[qid]; delete sess.drafts[qid];
      delete sess.verdicts[qid]; delete sess.flags[qid];
      if (!sess.qids.length) { EE.finishPractice(sess, 'empty'); EE.render(); return; }
      if (at < sess.index) sess.index -= 1;
      sess.index = Math.max(0, Math.min(sess.index, sess.qids.length - 1));
      EE.render();
    }
    function excludeCurrent() {
      var draft = sess.drafts[qid], answered = sess.verdicts[qid];
      if (answered) {
        EE.setExcluded(qid, true);
        EE.toast('已排除；这道题已作答的记录保留');
        removeCurrentFromSession();
        return;
      }
      if (EE.meaningful(draft)) {
        EE.openDialog({ title: '先处理这道题的草稿', eyebrow: '已填但未提交',
          body: '<p style="margin:0;font-size:var(--fs-sm);color:var(--ink-2);line-height:1.7">你为这道题写了答案，但还没有提交。排除后它不再出现在本次练习里。你要先提交这次作答，还是直接作废草稿？</p>',
          foot: '<button class="btn" type="button" data-close>取消</button>' +
            '<button class="btn" type="button" id="ex-drop">作废草稿并排除</button>' +
            '<button class="btn btn-primary" type="button" id="ex-submit">提交并排除</button>',
          onMount: function (d) {
            d.querySelector('#ex-submit').onclick = function () {
              EE.closeDialog();
              sess.answers[qid] = Array.isArray(draft) ? draft.slice() : draft;
              sess.verdicts[qid] = EE.submit(snap, sess.answers[qid], { inElimination: sess.inElimination, sessionId: sess.id, mode: sess.mode });
              EE.setExcluded(qid, true);
              removeCurrentFromSession();
            };
            d.querySelector('#ex-drop').onclick = function () {
              EE.closeDialog(); EE.setExcluded(qid, true);
              EE.toast('草稿已作废，这道题不再出现在本次练习');
              removeCurrentFromSession();
            };
          } });
        return;
      }
      EE.confirmDialog({ title: '不再练习这道题？', eyebrow: '已排除题目',
        body: '它会离开推荐、复习与练习队列，学习记录保留。之后可以在「复习 · 已排除」里恢复。',
        confirm: '不再练习', danger: true,
        onConfirm: function () { EE.setExcluded(qid, true); EE.toast('已排除，可在「复习 · 已排除」恢复'); removeCurrentFromSession(); }
      });
    }

    var fin = root.querySelector('#p-finish');
    if (fin) fin.onclick = function () { finishDialog(sess); };
    var ex = root.querySelector('#p-exit');
    if (ex) ex.onclick = function () {
      EE.confirmDialog({ title: '退出练习？', body: '这次练习与已填的答案会保留，之后可以从今天页继续。', confirm: '退出',
        onConfirm: function () { EE.nav(sess.source || '#/today'); } });
    };

    var more = root.querySelector('#p-more');
    if (more) more.onclick = function () {
      var bank = EE.bank(sess.bank);
      var items = [
        { label: S.state[qid].weak ? '取消薄弱' : '标记薄弱', icon: 'flag', onClick: function () { weak.click(); } },
        { label: S.state[qid].excluded ? '恢复练习' : '不再练此题', icon: 'minus', onClick: function () { excl.click(); } },
        { label: '答题卡', icon: 'grid', onClick: function () { openSheet(); } },
        { label: '跳到下一未答', icon: 'arrow-right', onClick: function () { nextUn.click(); } }
      ];
      if (bank && EE.canEdit(bank) && !EE.q(qid).archived) {
        items.push({ sep: true });
        items.push({ label: '修正这道题', icon: 'edit', onClick: function () {
          if (EE.openQuestionEditorFor) EE.openQuestionEditorFor(bank, EE.q(qid), function () { EE.render(); });
          else EE.toast('编辑器没有加载');
        } });
      }
      items.push({ sep: true });
      items.push({ label: '结束本次', icon: 'check', onClick: function () { finishDialog(sess); } });
      items.push({ label: '退出练习', icon: 'logout', danger: true, onClick: function () { ex.click(); } });
      EE.openMenu(more, items);
    };

    var fb = root.querySelector('#feedback');
    if (fb) bindFeedback(fb, sess, snap);

    document.onkeydown = function (e) {
      var dlg = document.getElementById('ee-dialog');
      if (dlg && dlg.open) return;
      if (document.getElementById('ee-menu')) return;
      var dr = root.querySelector('#p-sheet-drawer');
      if (dr && !dr.hidden) {
        if (e.key === 'Escape') { e.preventDefault(); closeSheet(); }
        return;
      }
      if (!S.settings.keyboard) return;
      if (e.isComposing || e.keyCode === 229) return;
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) {
        if (e.key === 'Enter' && snap.type === 'FILL') { e.preventDefault(); var s2 = root.querySelector('#p-submit'); if (s2) s2.click(); }
        return;
      }
      if (e.key === 'Escape') {
        if (!dr || dr.hidden) { e.preventDefault(); ex.click(); }
      } else if (e.key === 'Enter') {
        if (root.querySelector('#p-submit') && !sess.verdicts[qid]) submitAnswer();
        else if (root.querySelector('#p-next')) root.querySelector('#p-next').click();
      } else if (e.key === 'f' || e.key === 'F') {
        weak.click();
      } else if (e.key === 'r' || e.key === 'R') {
        flagBtn.click();
      } else if (/^[a-hA-H]$/.test(e.key) && !sess.verdicts[qid]) {
        var k = e.key.toUpperCase();
        if (optionKeys().indexOf(k) >= 0) { e.preventDefault(); toggleOpt(k); }
      }
    };
  },
  unmount: function () {
    document.onkeydown = null;
    if (timerId) { clearInterval(timerId); timerId = null; }
  }
};

function bindGo(root) { root.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { EE.nav(b.dataset.go); }; }); }

function ratingLabel(r) { return { 2: '猜对', 3: '勉强答对', 4: '很熟练' }[r] || '已调整'; }

function bindFeedback(fb, sess, snap) {
  if (C.bindAI) C.bindAI(fb, snap);
  fb.querySelectorAll('[data-rating]').forEach(function (b) {
    b.onclick = function () {
      var out = sess.verdicts[snap.id];
      if (!out) return;
      var rating = +b.dataset.rating;
      var card = EE.rerate(snap.id, rating, out.prevCard, out.attemptId, out.attemptAt);
      if (card && card.stale) { EE.toast('这次作答之后已经有更新的记录，不能再改它的评级'); return; }
      if (!card) { EE.toast('这道题没有可调整的复习卡'); return; }
      out.dueAt = card.dueAt; out.manualRating = rating;
      EE.toast('已记为「' + ratingLabel(rating) + '」，这次间隔改为 ' + EE.rel(card.dueAt));
      EE.render();
    };
  });
  fb.querySelectorAll('[data-cause]').forEach(function (c) { c.onclick = function () { editCause(snap.id); }; });
  fb.querySelectorAll('[data-force-card]').forEach(function (c) {
    c.onclick = function () {
      var out = sess.verdicts[snap.id];
      var card = EE.forceCard(snap.id, 3);
      if (card) { out.dueAt = card.dueAt; out.manualRating = 3; EE.toast('已加入复习，下次 ' + EE.rel(card.dueAt)); }
      EE.render();
    };
  });
  fb.querySelectorAll('[data-ai-chat]').forEach(function (b) { b.onclick = function () { EE.toast('在题目页的 AI 补充里继续追问'); }; });
  fb.querySelectorAll('[data-ai-variant]').forEach(function (b) { b.onclick = function () { EE.toast('在题目页的 AI 补充里生成变式题'); }; });
}

/* 结束本次：有意义的未提交草稿先按规则结算，空草稿保持未答；明确告知各有多少 */
function finishDialog(sess) {
  var drafts = EE.draftCount(sess);
  var unanswered = sess.qids.filter(function (qid) { return !sess.verdicts[qid] && !EE.meaningful(sess.drafts[qid]); }).length;
  EE.confirmDialog({
    title: '结束本次练习？', eyebrow: drafts ? '有 ' + drafts + ' 题已填但未提交' : '没有未提交的内容',
    body: (drafts ? '这 ' + drafts + ' 道已填的题会按现在的答案提交并计入学习记录。' : '已提交的题已经计入学习记录。') +
      (unanswered ? '另有 ' + unanswered + ' 题没有作答，保持原状态。' : '') + '\n结束后这份练习不能再继续。',
    confirm: '结束', danger: !!drafts,
    onConfirm: function () {
      var r = EE.finishPractice(sess, 'manual');
      EE.toast('已结束：结算 ' + (r ? r.settled : 0) + ' 道草稿，共 ' + (r ? r.answered : 0) + ' 题已作答');
      EE.render();
    }
  });
}

function editCause(qid, after) {
  var s = EE.stateFor(qid);
  var presets = ['概念混淆', '审题不清', '记忆不牢', '计算失误', '完全不会'];
  EE.openDialog({ title: s.cause ? '修改错因' : '记录错因', narrow: true,
    body: '<div class="field"><span class="label">常见错因</span><div class="od-cluster">' + presets.map(function (p) {
      return '<button class="chip' + (s.cause === p ? ' is-on' : '') + '" type="button" data-cause-p="' + EE.esc(p) + '">' + EE.esc(p) + '</button>';
    }).join('') + '</div></div>' +
      '<div class="field" style="margin-top:12px"><label class="label" for="cz">或者自己写</label><input class="input" id="cz" value="' + EE.esc(s.cause || '') + '" placeholder="例如 把相邻概念混用"></div>',
    foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="cz-go">保存</button>',
    onMount: function (d) {
      d.querySelectorAll('[data-cause-p]').forEach(function (b) { b.onclick = function () { d.querySelector('#cz').value = b.dataset.causeP; }; });
      d.querySelector('#cz-go').onclick = function () {
        s.cause = d.querySelector('#cz').value.trim() || null;
        EE.closeDialog(); EE.toast('已更新错因');
        if (after) after(); else EE.render();
      };
    } });
}

function feedbackHtml(snap, sess) {
  var out = sess.verdicts[snap.id];
  var res = out.result;
  var st = EE.stateFor(snap.id);
  var hasCard = !!st.card;
  var ratingLinks = '<span class="od-cluster">' +
    '<button class="link-btn" type="button" data-rating="2">猜对</button>' +
    '<button class="link-btn" type="button" data-rating="3">勉强答对</button>' +
    '<button class="link-btn" type="button" data-rating="4">很熟练</button></span>';
  var ratingBlock = '';
  if (res.correctness === 'CORRECT' || res.correctness === 'PARTIAL') {
    if (hasCard) {
      ratingBlock = '<div class="rating-hint" style="margin-top:12px"><span>下次复习：' + EE.rel(out.dueAt) + '</span>' +
        (out.manualRating ? '<span>已手动记为「' + ratingLabel(out.manualRating) + '」</span>' : '') +
        ratingLinks + '</div>';
    } else {
      ratingBlock = '<div class="rating-hint" style="margin-top:12px"><span>首次答对且未标记薄弱，这道题不建复习卡。若只是猜对，可以主动加入：</span>' +
        ratingLinks + '<button class="link-btn" type="button" data-force-card>按「良好」加入</button></div>';
    }
  } else if (res.correctness === 'INCORRECT' || res.correctness === 'PARTIAL') {
    ratingBlock = '<div class="rating-hint" style="margin-top:12px"><span>' + (hasCard ? '下次复习：' + EE.rel(out.dueAt) + '。' : '明天会再出现一次。') +
      (st.mistakes > 0 && !st.cleared ? '答对 ' + EE.clearsIn(snap.id) + ' 次后从错题里清除。' : '') + '</span></div>';
  } else if (res.correctness === 'UNGRADED') {
    ratingBlock = '<div class="rating-hint" style="margin-top:12px"><span>问答题已保存，不计入客观正确率，也不会自动建复习卡。</span></div>';
  }
  var cause = '';
  if (res.correctness === 'INCORRECT' || res.correctness === 'PARTIAL') {
    cause = '<div class="hint" style="margin-top:8px">' + (st.cause ? '错因：' + EE.esc(st.cause) + ' · ' : '') +
      '<button class="link-btn" type="button" data-cause>' + (st.cause ? '修改错因' : '记录错因') + '</button></div>';
  }
  return C.verdict(res, res.correctness === 'UNGRADED' ? '作答已保存，等待人工判分' : '已写入学习记录') +
    '<div style="margin-top:16px">' + C.answerLines(snap, sess.answers[snap.id]) + '</div>' +
    '<div style="margin-top:16px">' + C.explanation(snap) + '</div>' +
    C.lastAnswer(snap, out.prevLast) +
    ratingBlock + cause +
    '<div style="margin-top:16px">' + C.aiBlock(snap) + '</div>';
}
function doneView(sess) {
  var c = EE.practiceCounts(sess);
  var abandoned = sess.state === 'abandoned';
  var endedEarly = !abandoned && (sess.finishReason === 'manual' && c.blank > 0);
  var title = abandoned ? '这份练习已放弃' : endedEarly ? '这次练习提前结束' : '这一组做完了';
  var eyebrow = (sess.title || '练习') + (abandoned ? ' · 已放弃' : endedEarly ? ' · 提前结束' : ' · 已完成');
  var wrongIds = sess.qids.filter(function (qid) {
    var v = sess.verdicts[qid];
    return v && (v.result.correctness === 'INCORRECT' || v.result.correctness === 'PARTIAL');
  });
  var rows = sess.qids.map(function (qid, i) {
    var snap = snapOf(sess, qid), v = sess.verdicts[qid];
    if (!snap) return '';
    var mark = !v ? '<span class="tag plain">未作答</span>'
      : v.result.correctness === 'CORRECT' ? '<span class="tag ok">正确</span>'
      : v.result.correctness === 'PARTIAL' ? '<span class="tag warn">部分正确</span>'
      : v.result.correctness === 'UNGRADED' ? '<span class="tag plain">未判分</span>'
      : '<span class="tag bad">错误</span>';
    return '<div class="list-row static"><span class="mono" style="width:26px;color:var(--ink-3);font-size:var(--fs-xs)">' + (i + 1) + '</span>' +
      '<div class="list-main"><span class="list-title" style="font-weight:400">' + EE.esc(snap.stem) + '</span>' +
      '<span class="list-meta">' + C.typeLabel(snap.type) + ' · ' + EE.esc(snap.chapter) + '</span></div>' + mark + '</div>';
  }).join('');
  var actions = '<a class="btn btn-primary" href="' + EE.esc(sess.source || '#/today') + '">回到原页面</a>' +
    (wrongIds.length ? '<button class="btn" type="button" id="dn-wrong">重做本次错题 · ' + wrongIds.length + '</button>' : '') +
    '<button class="btn" type="button" id="dn-redo">重做本组</button>' +
    '<a class="btn btn-quiet" href="#/diagnosis">看学习档案</a>';
  return '<div class="focus-shell" style="background:var(--gasket)"><div class="focus-top"><button class="btn btn-quiet btn-sm" type="button" data-go="' + EE.esc(sess.source || '#/today') + '">' + EE.icon('arrow-left') + '回到原页面</button></div>' +
    '<div class="focus-body" style="grid-template-columns:1fr"><div class="focus-main">' +
      '<p class="page-eyebrow">' + EE.esc(eyebrow) + '</p>' +
      '<h1 class="page-title" style="margin-top:4px">' + title + '</h1>' +
      '<p class="page-sub" style="margin-top:8px">' + (abandoned ? '已作答的题已经计入学习记录，未作答的题保持原状态。' : '结果按交卷时的答题记录与题目快照计算，之后改题不会影响这次。') + '</p>' +
      '<div class="stat-row" style="margin-top:24px">' + C.stat(c.correct + ' / ' + (c.answered - c.ungraded), '客观题答对') +
        C.stat(c.partial, '部分正确') + C.stat(c.ungraded, '未判分') + C.stat(c.blank, '未作答') + '</div>' +
      '<div style="margin-top:24px" class="od-cluster">' + actions + '</div>' +
      '<div style="margin-top:32px"><h2 class="section-title">逐题结果</h2>' +
        '<div class="list" style="margin-top:8px">' + rows + '</div></div>' +
    '</div></div></div>';
}

function bindDone(root, sess) {
  bindGo(root);
  var wrongIds = sess.qids.filter(function (qid) {
    var v = sess.verdicts[qid];
    return v && (v.result.correctness === 'INCORRECT' || v.result.correctness === 'PARTIAL');
  });
  var w = root.querySelector('#dn-wrong');
  if (w) w.onclick = function () {
    C.startSession({ qids: wrongIds.slice(), mode: 'PRACTICE', title: '本次错题 · ' + wrongIds.length + ' 题' });
  };
  var r = root.querySelector('#dn-redo');
  if (r) r.onclick = function () {
    var ids = sess.qids.slice();
    C.startSession({ qids: ids, mode: 'PRACTICE', title: '重做 · ' + (sess.title || '练习') });
  };
}
})(window);
