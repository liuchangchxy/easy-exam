/* 答题器：保留题干/选项/判定三段结构；评级由得分比自动推导，只留一个「太简单」微调。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

V.practice = {
  render: function (ctx) {
    var id = ctx.segs[1];
    var sess = S.sessions.find(function (s) { return s.id === id; });
    if (!sess) {
      return '<header class="page-head"><div><h1 class="page-title">会话不存在</h1>' +
        '<p class="page-sub">这个练习可能已经结束，或者链接已过期。</p></div></header>' +
        '<div class="empty"><p class="empty-desc">去今天页看看还有什么可以做。</p><div class="empty-actions"><button class="btn btn-primary" type="button" data-go="#/today">回到今天</button></div></div>';
    }
    if (sess.done) return doneView(sess);
    var qids = sess.qids, idx = sess.index || 0;
    var q = EE.q(qids[idx]);
    if (!q) { sess.done = true; return doneView(sess); }
    var answered = sess.verdicts[q.id];
    var selected = sess.answers[q.id];

    var sheet = '<div class="sheet-grid">' + qids.map(function (qid, i) {
      var cls = 'sheet-cell' + (sess.verdicts[qid] ? ' is-answered' : '') + (i === idx ? ' is-current' : '');
      return '<button class="' + cls + '" type="button" data-jump="' + i + '" aria-label="第 ' + (i + 1) + ' 题">' + (i + 1) + '</button>';
    }).join('') + '</div>';

    var body =
      '<div class="q-meta"><span>第 ' + (idx + 1) + ' 题 · 共 ' + qids.length + ' 题</span><span class="tag plain">' + C.typeLabel(q.type) + '</span>' +
      (EE.S.settings.showTimer ? '<span class="timer" id="ptimer">00:00</span>' : '') + '</div>' +
      '<h1 class="q-stem" id="q-stem">' + EE.esc(q.stem) + '</h1>' +
      (answered ? '' : '<p class="hint" id="q-tip">' + (q.type === 'MULTI' ? '多选题：选完全部正确项后提交。' : q.type === 'FILL' ? '填空题：按原文填写，忽略空格差异。' : q.type === 'ESSAY' ? '问答题：保存后标记为已作答·未判分。' : '选择后提交，提交前可以改。') + '</p>') +
      (q.type === 'FILL'
        ? '<div class="field" style="margin-top:8px"><label class="label" for="fill-in">你的答案</label><input class="input" id="fill-in" value="' + EE.esc(selected == null ? '' : selected) + '"' + (answered ? ' disabled' : '') + ' placeholder="填写答案"></div>'
        : q.type === 'ESSAY'
        ? '<div class="field" style="margin-top:8px"><label class="label" for="essay-in">你的作答</label><textarea class="textarea" id="essay-in" style="min-height:160px" ' + (answered ? 'disabled' : '') + ' placeholder="写下你的思路与要点">' + EE.esc(selected || '') + '</textarea></div>'
        : C.optionList(q, selected, { reveal: !!answered, disabled: !!answered })) +
      (answered ? '<div id="feedback">' + feedbackHtml(q, sess) + '</div>' : '');

    var foot = '<button class="btn" type="button" id="p-prev"' + (idx === 0 ? ' disabled' : '') + '>' + EE.icon('arrow-left') + '上一题</button>' +
      '<div class="od-spacer"></div>' +
      '<span class="mono" style="font-size:var(--fs-sm);color:var(--ink-3)">' + (idx + 1) + ' / ' + qids.length + '</span>' +
      '<button class="btn" type="button" id="p-sheet">答题卡</button>' +
      (answered
        ? '<button class="btn btn-primary btn-hero" type="button" id="p-next">' + (idx === qids.length - 1 ? '查看结果' : '下一题') + '</button>'
        : '<button class="btn btn-primary btn-hero" type="button" id="p-submit">提交答案</button>');

    return '<div class="focus-shell" style="background:var(--gasket)">' +
      '<div class="focus-top"><button class="btn btn-quiet btn-sm" type="button" id="p-exit">' + EE.icon('arrow-left') + '退出</button>' +
        '<span class="tag plain focus-title">' + EE.esc(sess.title || '练习') + '</span>' +
        '<div class="od-spacer"></div>' +
        '<div class="focus-actions">' +
          '<button class="btn btn-quiet btn-sm" type="button" id="p-weak">' + EE.icon('flag') + '标记薄弱</button>' +
          '<span class="kbd">F</span>' +
          '<button class="btn btn-quiet btn-sm" type="button" id="p-exclude">不再练此题</button>' +
          '<button class="btn btn-quiet btn-sm" type="button" id="p-finish">结束本次</button>' +
        '</div>' +
        '<button class="icon-btn focus-more" type="button" id="p-more" aria-label="更多操作">' + EE.icon('more') + '</button></div>' +
      '<div class="focus-body"><div class="focus-main">' + body + '</div>' +
        '<aside class="focus-rail"><div><span class="expl-label">进度</span>' +
          '<div class="od-row" style="margin-top:6px"><span class="mono">' + Object.keys(sess.verdicts).length + ' / ' + qids.length + '</span>' +
          '<div class="progress" style="flex:1"><span class="progress-fill" style="width:' + Math.round(Object.keys(sess.verdicts).length / qids.length * 100) + '%"></span></div></div></div>' +
          '<div><span class="expl-label">答题卡</span><div style="margin-top:8px">' + sheet + '</div></div>' +
          '<div><span class="expl-label">本次练习</span><p class="hint" style="margin-top:4px">' + EE.esc(EE.bank(sess.bank) ? EE.bank(sess.bank).name : '') + '</p>' +
          '<p class="hint">键盘：A–D 选择 · Enter 提交 / 下一题 · F 标记薄弱</p></div>' +
        '</aside></div>' +
      '<div class="focus-foot">' + foot + '</div>' +
      '<div class="drawer-scrim" id="p-sheet-scrim" hidden></div>' +
      '<div class="drawer" id="p-sheet-drawer" hidden></div>' +
    '</div>';
  },
  mount: function (root, ctx) {
    var sess = S.sessions.find(function (s) { return s.id === ctx.segs[1]; });
    if (!sess || sess.done) return;
    var qids = sess.qids, idx = sess.index || 0, q = EE.q(qids[idx]);
    if (!q) return;

    function go(i) { sess.index = Math.max(0, Math.min(qids.length - 1, i)); EE.render(); }
    function persistDraft() {
      if (q.type === 'FILL') { var f = root.querySelector('#fill-in'); if (f) sess.answers[q.id] = f.value; }
      if (q.type === 'ESSAY') { var e = root.querySelector('#essay-in'); if (e) sess.answers[q.id] = e.value; }
    }
    function toggleOpt(k) {
      if (sess.verdicts[q.id]) return;
      if (q.type === 'MULTI') {
        var arr = Array.isArray(sess.answers[q.id]) ? sess.answers[q.id].slice() : [];
        var at = arr.indexOf(k);
        if (at >= 0) arr.splice(at, 1); else arr.push(k);
        sess.answers[q.id] = arr.sort();
      } else sess.answers[q.id] = k;
      EE.render();
    }
    root.querySelectorAll('[data-opt]').forEach(function (b) { b.onclick = function () {
      toggleOpt(b.dataset.opt);
      var settings = S.settings;
      if (settings.judgeOnSelect && q.type !== 'MULTI' && !sess.verdicts[q.id]) {
        var btn = root.querySelector('#p-submit'); if (btn) btn.click();
      }
    }; });

    var timerEl = root.querySelector('#ptimer');
    if (timerEl) {
      var started = sess.startedAt || Date.now();
      var tickTimer = function () {
        if (!root.contains(timerEl)) { clearInterval(timerId); return; }
        var sec = Math.floor((Date.now() - started) / 1000);
        timerEl.textContent = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
      };
      var timerId = setInterval(tickTimer, 1000); tickTimer();
    }

    var submit = root.querySelector('#p-submit');
    if (submit) submit.onclick = function () {
      var ans = sess.answers[q.id];
      if (q.type === 'FILL') { ans = root.querySelector('#fill-in').value; sess.answers[q.id] = ans; }
      if (q.type === 'ESSAY') { ans = root.querySelector('#essay-in').value; sess.answers[q.id] = ans; }
      var empty = ans == null || ans === '' || (Array.isArray(ans) && !ans.length);
      if (empty) { EE.toast('先作答再提交'); return; }
      var out = EE.submit(q, ans, { inElimination: sess.inElimination });
      sess.verdicts[q.id] = out;
      EE.render();
    };

    var next = root.querySelector('#p-next');
    if (next) next.onclick = function () { persistDraft(); if (idx === qids.length - 1) { sess.done = true; EE.render(); } else go(idx + 1); };

    var prev = root.querySelector('#p-prev'); if (prev) prev.onclick = function () { persistDraft(); go(idx - 1); };
    root.querySelectorAll('[data-jump]').forEach(function (b) { b.onclick = function () { persistDraft(); go(+b.dataset.jump); }; });

    var sheetBtn = root.querySelector('#p-sheet');
    if (sheetBtn) sheetBtn.onclick = function () {
      var dr = root.querySelector('#p-sheet-drawer');
      dr.hidden = false; root.querySelector('#p-sheet-scrim').hidden = false;
      dr.innerHTML = '<div class="drawer-head"><h2 class="dlg-title">答题卡</h2><button class="icon-btn" type="button" id="sd-close">' + EE.icon('x') + '</button></div>' +
        '<div class="drawer-body"><div class="sheet-grid">' + qids.map(function (qid, i) {
          return '<button class="sheet-cell' + (sess.verdicts[qid] ? ' is-answered' : '') + (i === idx ? ' is-current' : '') + '" type="button" data-dj="' + i + '">' + (i + 1) + '</button>';
        }).join('') + '</div><p class="hint" style="margin-top:10px">已答 ' + Object.keys(sess.verdicts).length + ' / ' + qids.length + '。点题号可直接跳转。</p></div>';
      dr.querySelector('#sd-close').onclick = function () { dr.hidden = true; root.querySelector('#p-sheet-scrim').hidden = true; };
      dr.querySelectorAll('[data-dj]').forEach(function (b) { b.onclick = function () { dr.hidden = true; root.querySelector('#p-sheet-scrim').hidden = true; go(+b.dataset.dj); }; });
    };
    var scrim = root.querySelector('#p-sheet-scrim'); if (scrim) scrim.onclick = function () { root.querySelector('#p-sheet-drawer').hidden = true; scrim.hidden = true; };

    var weak = root.querySelector('#p-weak');
    if (weak) weak.onclick = function () { var on = EE.toggleWeak(q.id); EE.toast(on ? '已标记薄弱' : '已取消薄弱'); EE.render(); };

    var excl = root.querySelector('#p-exclude');
    if (excl) excl.onclick = function () {
      EE.confirmDialog({ title: '不再练习这道题？', eyebrow: '已排除题目',
        body: '它会离开推荐、复习与练习队列，学习记录保留。之后可以在「已排除」里恢复。',
        confirm: '不再练习', danger: true,
        onConfirm: function () { EE.setExcluded(q.id, true); EE.toast('已排除，可在「复习 · 已排除」恢复'); EE.render(); }
      });
    };

    var fin = root.querySelector('#p-finish');
    if (fin) fin.onclick = function () {
      EE.confirmDialog({ title: '结束本次练习？', body: '已作答的题已经计入学习记录。未作答的题保持原状态。', confirm: '结束',
        onConfirm: function () { sess.done = true; EE.render(); } });
    };
    var ex = root.querySelector('#p-exit');
    if (ex) ex.onclick = function () {
      persistDraft();
      EE.confirmDialog({ title: '退出练习？', body: '这次练习与已填的答案会保留，之后可以从今天页继续。', confirm: '退出', onCancel: null,
        onConfirm: function () { EE.nav('#/today'); } });
    };

    var more = root.querySelector('#p-more');
    if (more) more.onclick = function () {
      EE.openMenu(more, [
        { label: '不再练此题', icon: 'flag', onClick: function () { root.querySelector('#p-exclude').click(); } },
        { label: '结束本次', icon: 'check', onClick: function () { root.querySelector('#p-finish').click(); } },
        { label: '答题卡', icon: 'grid', onClick: function () { var s = root.querySelector('#p-sheet'); if (s) s.click(); } },
        { sep: true },
        { label: '退出练习', icon: 'logout', danger: true, onClick: function () { root.querySelector('#p-exit').click(); } }
      ]);
    };

    root.querySelector('#feedback') && root.querySelector('#feedback').querySelectorAll('[data-simpler]').forEach(function (b) {
      b.onclick = function () {
        var out = sess.verdicts[q.id];
        var card = EE.rerate(q.id, 4, out.prevCard);
        out.dueAt = card.dueAt; out.manualRating = 4;
        EE.toast('已记为「太简单」，这次间隔改为 ' + EE.rel(card.dueAt));
        EE.render();
      };
    });

    document.onkeydown = function (e) {
      /* 对话框打开时，键盘属于对话框：不能把 F / Enter 透到后面的答题器 */
      var dlg = document.getElementById('ee-dialog');
      if (dlg && dlg.open) return;
      if (!EE.S.settings.keyboard) return;
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { if (e.key === 'Enter' && q.type === 'FILL') root.querySelector('#p-submit') && root.querySelector('#p-submit').click(); return; }
      if (e.key === 'Enter') {
        if (root.querySelector('#p-submit') && !sess.verdicts[q.id]) root.querySelector('#p-submit').click();
        else if (root.querySelector('#p-next')) root.querySelector('#p-next').click();
      } else if (e.key === 'f' || e.key === 'F') {
        root.querySelector('#p-weak') && root.querySelector('#p-weak').click();
      } else if (q.type !== 'MULTI' && /^[a-dA-D]$/.test(e.key) && !sess.verdicts[q.id]) {
        toggleOpt(e.key.toUpperCase());
      }
    };
  },
  unmount: function () { document.onkeydown = null; }
};

function feedbackHtml(q, sess) {
    var out = sess.verdicts[q.id];
    var res = out.result;
    return C.verdict(res, res.correctness === 'UNGRADED' ? '作答已保存，等待人工判分' : '已写入学习记录') +
    '<div style="margin-top:16px">' + C.answerLines(q, sess.answers[q.id]) + '</div>' +
    '<div style="margin-top:16px">' + C.explanation(q) + '</div>' +
    C.lastAnswer(q) +
    (res.correctness === 'CORRECT' && S.settings.autoRate
      ? '<div class="rating-hint" style="margin-top:12px"><span>已按得分自动安排下次复习：' + EE.rel(out.dueAt) + '</span>' +
        (out.manualRating ? '<span>已手动记为「太简单」</span>' : '<button class="link-btn" type="button" data-simpler>这次其实很简单</button>') + '</div>'
      : res.correctness === 'INCORRECT'
      ? '<div class="rating-hint" style="margin-top:12px"><span>明天会再出现一次。' + (S.state[q.id].mistakes > 0 && !S.state[q.id].cleared ? '答对 ' + EE.clearsIn(q.id) + ' 次后从错题里清除。' : '') + '</span></div>'
      : '') +
    (S.state[q.id].cause ? '<div class="hint" style="margin-top:8px">错因：' + EE.esc(S.state[q.id].cause) + ' · <button class="link-btn" type="button" data-cause>修改</button></div>' : '') +
    '<div style="margin-top:16px">' + C.aiBlock(q) + '</div>';
}

function doneView(sess) {
  var done = Object.keys(sess.verdicts).length;
  var correct = Object.keys(sess.verdicts).filter(function (k) { return sess.verdicts[k].result.correctness === 'CORRECT'; }).length;
  var weak = Object.keys(sess.verdicts).filter(function (k) { return sess.verdicts[k].result.correctness !== 'CORRECT'; }).length;
  return '<div class="focus-shell" style="background:var(--gasket)"><div class="focus-top"><button class="btn btn-quiet btn-sm" type="button" data-go="#/today">' + EE.icon('arrow-left') + '回到今天</button></div>' +
    '<div class="focus-body" style="grid-template-columns:1fr"><div class="focus-main">' +
      '<p class="page-eyebrow">' + EE.esc(sess.title || '练习') + ' · 已完成</p>' +
      '<h1 class="page-title" style="margin-top:4px">这一组做完了</h1>' +
      '<div class="stat-row" style="margin-top:24px">' + C.stat(correct + ' / ' + done, '答对') + C.stat(weak, '需要再看') + C.stat(done, '本次作答') + '</div>' +
      '<div style="margin-top:24px" class="od-cluster">' +
        '<a class="btn btn-primary" href="#/review?tab=mistakes">去看错题</a>' +
        '<a class="btn" href="#/today">回到今天</a>' +
        '<button class="btn btn-quiet" type="button" data-go="#/diagnosis">看学习档案</button>' +
      '</div>' +
      '<div style="margin-top:32px"><h2 class="section-title">逐题结果</h2>' +
        '<div class="list" style="margin-top:8px">' + sess.qids.map(function (qid) {
          var q = EE.q(qid), v = sess.verdicts[qid];
          if (!q || !v) return '';
          var mark = v.result.correctness === 'CORRECT' ? '<span class="tag ok">正确</span>' : v.result.correctness === 'PARTIAL' ? '<span class="tag warn">部分正确</span>' : v.result.correctness === 'UNGRADED' ? '<span class="tag plain">未判分</span>' : '<span class="tag bad">错误</span>';
          return '<div class="list-row static">' + '<span class="mono" style="width:26px;color:var(--ink-3);font-size:var(--fs-xs)">' + (sess.qids.indexOf(qid) + 1) + '</span>' +
            '<div class="list-main"><span class="list-title" style="font-weight:400">' + EE.esc(q.stem) + '</span></div>' + mark + '</div>';
        }).join('') + '</div></div>' +
    '</div></div></div>';
}
})(window);
