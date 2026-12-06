(function () {
  "use strict";
  const E = window.EE;
  const runner = document.getElementById("runner");
  let ticker = null;
  let finishingMock = false;

  function pad(n) { return E.pad(n); }
  function current() { return E.currentSession(); }
  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    const x = a.slice().sort().join("");
    const y = b.slice().sort().join("");
    return x === y;
  }
  function itemFromQuestion(q) {
    return {
      qid: q.id,
      stem: q.stem,
      type: q.type,
      options: q.options.map(function (o) { return { key: o.key, text: o.text }; }),
      answer: q.answer.slice(),
      explanation: q.explanation,
      chapter: E.chapterOf(q) ? E.chapterOf(q).name : "",
      bank: E.bankOf(q) ? E.bankOf(q).short : "",
      source: q.source,
      version: q.version,
      difficulty: q.difficulty,
      chosen: [],
      submitted: false,
      correct: null,
      elapsed: 0,
      flagged: false,
      skipped: false,
      rated: null
    };
  }
  function itemFromSnapshot(s) {
    return {
      qid: s.qid,
      stem: s.stem,
      type: s.type,
      options: s.options.map(function (o) { return { key: o.key, text: o.text }; }),
      answer: s.answer.slice(),
      explanation: s.explanation || "",
      chapter: s.chapter,
      bank: s.bank,
      source: s.source,
      version: s.version,
      difficulty: s.difficulty,
      chosen: [],
      submitted: false,
      correct: null,
      elapsed: 0,
      flagged: false,
      skipped: false,
      rated: null
    };
  }
  function snapshotOf(q) { return window.EasyExamData.snapshotOf(q); }

  function openRunner() {
    runner.hidden = false;
    document.body.classList.add("runner-open");
  }
  function closeRunner() {
    runner.hidden = true;
    document.body.classList.remove("runner-open");
    stopTicker();
  }
  function stopTicker() {
    if (ticker) { clearInterval(ticker); ticker = null; }
  }
  function activeSeconds(s) {
    if (!s) return 0;
    if (s.kind === "mock") return Math.max(0, Math.round((Date.now() - s.startedAt) / 1000));
    const base = s.activeAccum || 0;
    if (s.activeStartedAt && !s.finished) return Math.round((base + (Date.now() - s.activeStartedAt)) / 1000);
    return Math.round(base / 1000);
  }
  function pauseTimer(s) {
    if (!s || s.kind === "mock") return;
    if (s.activeStartedAt) {
      s.activeAccum = (s.activeAccum || 0) + (Date.now() - s.activeStartedAt);
      s.activeStartedAt = null;
    }
  }
  function resumeTimer(s) {
    if (!s || s.kind === "mock" || s.finished) return;
    if (!s.activeStartedAt) s.activeStartedAt = Date.now();
  }
  function remainingSeconds(s) {
    if (!s.timed) return null;
    const limit = (s.limitSec || 0);
    return Math.max(0, limit - activeSeconds(s));
  }

  function startTicker() {
    stopTicker();
    ticker = setInterval(function () {
      const s = current();
      if (!s) { stopTicker(); return; }
      const el = document.getElementById("runnerTimer");
      if (!el) return;
      if (s.kind === "mock") {
        const rem = Math.max(0, Math.round((s.deadline - Date.now()) / 1000));
        el.textContent = pad(Math.floor(rem / 60)) + ":" + pad(rem % 60);
        el.classList.toggle("warn", rem <= 60);
        if (rem <= 0 && !finishingMock) {
          finishingMock = true;
          finishMock(true);
        }
      } else if (s.timed) {
        const rem = remainingSeconds(s);
        el.textContent = pad(Math.floor(rem / 60)) + ":" + pad(rem % 60);
        el.classList.toggle("warn", rem <= 60);
        if (rem <= 0) {
          finishPractice(true);
        }
      } else if (E.state.settings.timer) {
        const sec = activeSeconds(s);
        el.textContent = pad(Math.floor(sec / 60)) + ":" + pad(sec % 60);
      }
    }, 500);
  }

  /* --------------------------------------------------------------- sessions */
  function conflictFor(cfg) {
    return E.practiceSessions().find(function (s) {
      return s.preset === cfg.preset && s.bankId === cfg.bankId && s.mode === cfg.mode && s.feedback === cfg.feedback;
    });
  }

  function startPractice(cfg) {
    if (!cfg.items || !cfg.items.length) { E.showToast("当前范围没有可用题目"); return; }
    const existing = cfg.force ? null : conflictFor(cfg);
    if (existing) {
      E.showModalContent({
        title: "已有未完成会话",
        sub: "同范围、同作答方式已有暂存进度。继续原会话可保留已答记录。",
        size: "narrow",
        body: '<div class="conflict-box"><div class="t">' + E.esc(E.PRESET_LABEL[existing.preset] || "练习") + " · " + existing.index + " / " + existing.items.length + " 题</div>" +
          '<div class="s">' + (existing.recorded ? "计入学习记录" : "临时测试") + " · 已提交 " + existing.items.filter(function (i) { return i.submitted; }).length + " 题</div></div>",
        footer: '<button class="btn btn-ghost" data-close>取消</button><div class="grow"></div>' +
          '<button class="btn btn-secondary" data-act="conflict-new" data-preset="' + cfg.preset + '">放弃旧的并新建</button>' +
          '<button class="btn btn-primary" data-act="conflict-resume" data-id="' + existing.id + '">继续原会话</button>'
      });
      E.ui._pendingConfig = cfg;
      return;
    }
    const s = {
      id: "ps-" + Date.now(),
      kind: "practice",
      mode: cfg.mode || "practice",
      preset: cfg.preset || "custom",
      title: cfg.title || (E.PRESET_LABEL[cfg.preset] || "练习"),
      bankId: cfg.bankId || E.state.goal.bankId,
      items: cfg.items,
      index: 0,
      startedAt: Date.now(),
      questionStartedAt: Date.now(),
      activeStartedAt: Date.now(),
      activeAccum: 0,
      feedback: cfg.feedback || "instant",
      timed: Boolean(cfg.timed),
      limitSec: cfg.timed ? (cfg.minutes || 15) * 60 : 0,
      record: cfg.record !== false,
      recorded: cfg.record !== false,
      planTaskId: cfg.planTaskId || null,
      finished: false
    };
    E.state.sessions.practice.push(s);
    E.ui.summarySession = null;
    E.ui.runnerSessionId = s.id;
    E.saveNow();
    renderRunner();
  }

  function resumeSession(id) {
    const s = E.sessionById(id);
    if (!s) return;
    if (s.kind === "mock") { resumeMock(); return; }
    E.ui.summarySession = null;
    E.ui.runnerSessionId = id;
    resumeTimer(s);
    E.saveNow();
    renderRunner();
  }

  function discardSession(id) {
    const s = E.sessionById(id);
    if (!s) return;
    E.showModalContent({
      title: "放弃这次会话？",
      sub: s.recorded ? "已提交的作答仍保留在学习记录中；未提交的进度会丢失。" : "这是临时测试，尚未写入学习记录。放弃后不留痕迹。",
      size: "narrow",
      body: '<div class="tiny muted">放弃只移除会话进度，不删除已产生的作答历史与题目。</div>',
      footer: '<button class="btn btn-secondary" data-close>继续保留</button><div class="grow"></div><button class="btn btn-danger" data-act="confirm-discard" data-id="' + id + '">放弃会话</button>'
    });
  }

  /* ------------------------------------------------------------ practice UI */
  function renderRunner() {
    if (E.ui.summarySession) {
      openRunner();
      renderSummary(E.ui.summarySession);
      stopTicker();
      return;
    }
    const s = current();
    if (!s) { closeRunner(); return; }
    openRunner();
    if (s.kind === "mock") renderMockRunner(s);
    else if (s.mode === "recite") renderReciteRunner(s);
    else renderPracticeRunner(s);
    startTicker();
  }

  function practiceSegments(s) {
    return s.items.map(function (item, i) {
      let cls = "";
      if (item.submitted) cls = item.correct ? "is-correct" : "is-wrong";
      else if (i === s.index) cls = "is-now";
      return '<i class="' + cls + '"></i>';
    }).join("");
  }

  function renderPracticeRunner(s) {
    const item = s.items[s.index];
    const submitted = item.submitted;
    const instant = s.feedback === "instant";
    const reveal = submitted && instant;
    const correctKeys = item.answer;
    const chosen = item.chosen;
    const card = E.rec(item.qid).card;
    const isLast = s.index === s.items.length - 1;
    const submittedCount = s.items.filter(function (i) { return i.submitted; }).length;

    const options = item.options.map(function (o) {
      let cls = "option";
      let checked = chosen.indexOf(o.key) !== -1;
      if (reveal) {
        if (correctKeys.indexOf(o.key) !== -1) cls += " is-correct";
        else if (checked) cls += " is-wrong";
        else cls += " is-muted";
      }
      return '<button class="' + cls + '" data-act="practice-option" data-key="' + o.key + '" aria-checked="' + (reveal ? correctKeys.indexOf(o.key) !== -1 : checked) + '"' + (reveal || submitted ? " disabled" : "") + '>' +
        '<span class="key">' + o.key + "</span><span>" + E.esc(o.text) + "</span>" +
        '<span class="mark mark-ok">' + E.icon("check") + '</span><span class="mark mark-bad">' + E.icon("x") + "</span></button>";
    }).join("");

    const feedback = reveal ?
      '<section class="feedback"><div class="feedback-head">' +
        '<span class="verdict ' + (item.correct ? "ok" : "bad") + '">' + (item.correct ? "回答正确" : "回答错误") + "</span>" +
        '<span class="tiny muted">' + (item.correct ? "标准答案 " + correctKeys.join("") : "你的答案 " + (chosen.length ? chosen.join("") : "未答") + " · 正确答案 " + correctKeys.join("")) + "</span>" +
        '<span class="ans-note">' + (item.elapsed || 0) + " 秒</span></div>" +
        '<div class="feedback-body"><div class="explain-label">解析 <b>' + E.esc(item.chapter) + "</b></div>" +
          '<div class="explain-text">' + (item.explanation ? E.esc(item.explanation) : '<span class="warn">本题缺解析，题库质量检查已标记。</span>') + "</div>" +
          '<div class="source"><span>' + E.esc(item.source) + "</span><span>v" + item.version + "</span><span>" + E.esc(item.bank) + "</span></div></div>" +
        '<div class="feedback-tools">' +
          '<button class="tool-chip" data-act="runner-weak" aria-pressed="' + E.isWeak(E.qById(item.qid)) + '">' + E.icon("flag") + (E.isWeak(E.qById(item.qid)) ? "已标薄弱" : "标记薄弱") + "</button>" +
          (card ? '<span class="tiny muted">已建卡 · 稳定度 ' + card.stability.toFixed(1) + " 天 · 到期 " + E.cnDate(card.due) + "</span>" : '<span class="tiny muted">' + (item.correct ? "首次独立答对且无薄弱标记 · 不建卡" : "错答已进入复习流程") + "</span>") +
        "</div>" +
        (card && s.record ? '<div class="rating-row"><span class="tiny muted">这次回忆有多难？</span>' +
          [["again", "重来"], ["hard", "困难"], ["good", "良好"], ["easy", "轻松"]].map(function (r) {
            return '<button class="chip" data-act="rate" data-rating="' + r[0] + '" aria-pressed="' + (item.rated === r[0]) + '">' + r[1] + "</button>";
          }).join("") + "</div>" : "") +
      "</section>" :
      (submitted && !instant ? '<div class="inline-note">' + E.icon("check") + "<span>已记录本题，结果与解析将在完成练习后统一复盘。当前不显示答案。</span></div>" : "");

    runner.innerHTML =
      '<header class="runner-head"><button class="exit" data-act="runner-exit">' + E.icon("chevron-left", "icon-sm") + "退出</button>" +
        '<div class="runner-progress"><span class="count"><b>' + (s.index + 1) + "</b> / " + s.items.length + "</span>" +
          '<div class="seg-progress">' + practiceSegments(s) + "</div>" +
          '<span class="count tiny">已提交 ' + submittedCount + "</span></div>" +
        '<div class="r-tools">' + (s.timed ? '<span class="timer-pill" id="runnerTimer">' + timerText(s) + "</span>" : E.state.settings.timer ? '<span class="timer-pill" id="runnerTimer">' + timerText(s) + "</span>" : "") +
          '<button class="icon-btn" data-act="runner-help" aria-label="键盘帮助" title="键盘帮助">' + E.icon("keyboard") + "</button></div></header>" +
      '<div class="runner-body"><div class="runner-inner"><div class="q-meta">' +
        '<span class="badge">' + E.TYPE_LABEL[item.type] + '</span><span class="badge">' + E.esc(item.difficulty) + '</span><span class="badge">' + E.esc(item.chapter) + "</span>" +
        '<span class="qno">' + (s.feedback === "delayed" ? "延迟反馈" : "即时反馈") + " · " + (s.record ? "计入学习记录" : "临时测试 · 不计入") + "</span></div>" +
        '<h1 class="q-stem">' + E.esc(item.stem) + "</h1>" +
        '<div class="q-sub"><span>' + E.esc(item.bank) + '</span><span>' + E.esc(item.source) + '</span><span>v' + item.version + "</span>" +
          (item.type === "multiple" ? '<span class="warn">多选需精确匹配，少选/多选均不得分</span>' : "") + "</div>" +
        '<div class="q-options">' + options + "</div>" + feedback + "</div></div>" +
      '<footer class="runner-foot"><div class="runner-foot-inner">' +
        '<button class="btn btn-ghost btn-sm" data-act="runner-prev"' + (s.index === 0 ? " disabled" : "") + ">" + E.icon("arrow-left", "icon-sm") + "上一题</button>" +
        (!submitted ? '<button class="link-btn" data-act="runner-skip">跳过本题</button>' : "") +
        '<span class="hint"><span class="kbd">1–4</span> 选项 <span class="kbd">Enter</span> ' + (submitted ? "下一题" : "提交") + "</span>" +
        '<span class="spacer"></span><div class="f-actions">' +
          '<button class="tool-chip" data-act="runner-flag" aria-pressed="' + item.flagged + '">' + E.icon("flag") + (item.flagged ? "已标记" : "标记") + "</button>" +
          (!submitted ? '<button class="btn btn-primary" data-act="runner-submit"' + (chosen.length ? "" : " disabled") + ">" + (s.feedback === "delayed" ? "提交并下一题" : "提交答案") + "</button>"
            : '<button class="btn btn-primary" data-act="runner-next">' + (isLast ? "完成练习" : "下一题") + "</button>") +
        "</div></div></footer>";
  }

  function timerText(s) {
    if (s.kind === "mock") {
      const rem = Math.max(0, Math.round((s.deadline - Date.now()) / 1000));
      return pad(Math.floor(rem / 60)) + ":" + pad(rem % 60);
    }
    if (s.timed) {
      const rem = remainingSeconds(s);
      return pad(Math.floor(rem / 60)) + ":" + pad(rem % 60);
    }
    const sec = activeSeconds(s);
    return pad(Math.floor(sec / 60)) + ":" + pad(sec % 60);
  }

  function selectOption(key) {
    const s = current();
    if (!s || s.kind === "mock" || s.mode === "recite") return;
    const item = s.items[s.index];
    if (item.submitted) return;
    if (item.type === "multiple") {
      const i = item.chosen.indexOf(key);
      if (i === -1) item.chosen.push(key); else item.chosen.splice(i, 1);
      item.chosen.sort();
    } else {
      item.chosen = [key];
      if (E.state.settings.instantJudge) { submitCurrent(); return; }
    }
    E.save();
    renderRunner();
  }

  function submitCurrent() {
    const s = current();
    if (!s || s.mode === "recite") return;
    const item = s.items[s.index];
    if (item.submitted) return;
    if (!item.chosen.length) { E.showToast("先选择答案，或跳过本题"); return; }
    item.elapsed = Math.max(1, Math.round((Date.now() - (s.questionStartedAt || Date.now())) / 1000));
    item.correct = sameSet(item.chosen, item.answer);
    item.submitted = true;
    if (s.record && s.mode === "practice") {
      E.recordAttempt(item.qid, item.correct, {
        chosen: item.chosen.slice(),
        elapsed: item.elapsed,
        mode: "practice",
        sessionId: s.id
      });
      item.rated = null;
    }
    E.saveNow();
    if (s.feedback === "delayed") {
      E.showToast(item.correct ? "已提交，完成练习后统一复盘" : "已提交，完成练习后统一复盘");
      nextPractice();
      return;
    }
    renderRunner();
  }

  function nextPractice() {
    const s = current();
    if (!s) return;
    if (s.index >= s.items.length - 1) { finishPractice(false); return; }
    s.index += 1;
    s.questionStartedAt = Date.now();
    E.save();
    renderRunner();
  }

  function prevPractice() {
    const s = current();
    if (!s || s.index === 0) return;
    s.index -= 1;
    s.questionStartedAt = Date.now();
    E.save();
    renderRunner();
  }

  function skipCurrent() {
    const s = current();
    if (!s) return;
    const item = s.items[s.index];
    if (item.submitted) return;
    item.skipped = true;
    item.elapsed = Math.max(1, Math.round((Date.now() - (s.questionStartedAt || Date.now())) / 1000));
    E.saveNow();
    if (s.index >= s.items.length - 1) finishPractice(false);
    else { s.index += 1; s.questionStartedAt = Date.now(); E.save(); renderRunner(); }
  }

  function flagCurrent() {
    const s = current();
    if (!s) return;
    const item = s.items[s.index];
    item.flagged = !item.flagged;
    E.save();
    renderRunner();
  }

  function finishPractice(timedOut) {
    const s = current();
    if (!s || s.finished) return;
    pauseTimer(s);
    s.finished = true;
    s.durationSec = activeSeconds(s);
    s.timedOut = Boolean(timedOut);
    E.state.sessions.practice = E.state.sessions.practice.filter(function (x) { return x.id !== s.id; });
    const submitted = s.items.filter(function (i) { return i.submitted; });
    const correct = submitted.filter(function (i) { return i.correct; }).length;
    if (s.record) {
      E.state.practiceHistory.unshift({
        id: s.id,
        title: s.title + (s.record ? "" : " · 临时"),
        date: (function (t) { const d = new Date(t); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })(s.startedAt),
        total: submitted.length,
        correct: correct,
        answered: submitted.length,
        durationSec: s.durationSec,
        recorded: true,
        preset: s.preset,
        planTaskId: s.planTaskId || null
      });
      if (s.preset === "sequential" && s.bankId) {
        E.markSequentialDone(s.bankId, submitted.map(function (i) { return i.qid; }));
      }
      if (s.planTaskId) E.completeTask(s.planTaskId, s.id);
    }
    E.ui.summarySession = s;
    E.ui.runnerSessionId = null;
    E.saveNow();
    renderRunner();
    if (timedOut) E.showToast("限时练习已到时间，自动完成并结算");
  }

  /* --------------------------------------------------------------- recite UI */
  function renderReciteRunner(s) {
    const item = s.items[s.index];
    const readCount = s.items.filter(function (i) { return i.readDone; }).length;
    const isLast = s.index === s.items.length - 1;
    const options = item.options.map(function (o) {
      return '<div class="option' + (item.answer.indexOf(o.key) !== -1 ? " is-correct" : "") + '"><span class="key">' + o.key + "</span><span>" + E.esc(o.text) + "</span>" +
        (item.answer.indexOf(o.key) !== -1 ? '<span class="mark mark-ok">' + E.icon("check") + "</span>" : "") + "</div>";
    }).join("");
    runner.innerHTML =
      '<header class="runner-head"><button class="exit" data-act="runner-exit">' + E.icon("chevron-left", "icon-sm") + "退出</button>" +
        '<div class="runner-progress"><span class="count"><b>' + (s.index + 1) + "</b> / " + s.items.length + "</span>" +
          '<div class="seg-progress">' + s.items.map(function (it, i) {
            return '<i class="' + (it.readDone ? "is-done" : i === s.index ? "is-now" : "") + '"></i>';
          }).join("") + '</div><span class="count tiny">已读 ' + readCount + "</span></div>" +
        '<div class="r-tools"><span class="badge">快速背题 · 阅读进度</span></div></header>' +
      '<div class="runner-body"><div class="runner-inner"><div class="q-meta">' +
        '<span class="badge">' + E.TYPE_LABEL[item.type] + '</span><span class="badge">' + E.esc(item.chapter) + '</span>' +
        '<span class="qno">只记录阅读，不作为独立作答证据</span></div>' +
        '<h1 class="q-stem">' + E.esc(item.stem) + "</h1>" +
        '<div class="q-sub"><span>' + E.esc(item.bank) + '</span><span>' + E.esc(item.source) + '</span><span>v' + item.version + "</span></div>" +
        '<div class="q-options">' + options + "</div>" +
        '<div class="recite-box"><div class="t">标准答案</div><div class="ans">' + item.answer.join("") + "</div>" +
          '<div class="ex">' + (item.explanation ? E.esc(item.explanation) : "（本题缺解析）") + "</div></div></div></div>" +
      '<footer class="runner-foot"><div class="runner-foot-inner">' +
        '<button class="btn btn-ghost btn-sm" data-act="recite-prev"' + (s.index === 0 ? " disabled" : "") + ">" + E.icon("arrow-left", "icon-sm") + "上一题</button>" +
        '<span class="hint"><span class="kbd">→</span> 标记已读并下一题 · <span class="kbd">←</span> 返回</span>' +
        '<span class="spacer"></span><div class="f-actions">' +
          '<button class="tool-chip" data-act="runner-weak" aria-pressed="' + E.isWeak(E.qById(item.qid)) + '">' + E.icon("flag") + (E.isWeak(E.qById(item.qid)) ? "已标薄弱" : "标记薄弱") + "</button>" +
          '<button class="link-btn" data-act="recite-skip">跳过</button>' +
          '<button class="btn btn-primary" data-act="recite-next">' + (isLast ? "标记已读并完成" : "标记已读并下一题") + "</button>" +
        "</div></div></footer>";
  }

  function reciteNext() {
    const s = current();
    if (!s || s.mode !== "recite") return;
    const item = s.items[s.index];
    if (!item.readDone) {
      item.readDone = true;
      E.markRead(item.qid);
    }
    if (s.index >= s.items.length - 1) { finishRecite(); return; }
    s.index += 1;
    E.save();
    renderRunner();
  }

  function recitePrev() {
    const s = current();
    if (!s || s.index === 0) return;
    s.index -= 1;
    renderRunner();
  }

  function reciteSkip() {
    const s = current();
    if (!s) return;
    if (s.index >= s.items.length - 1) finishRecite();
    else { s.index += 1; E.save(); renderRunner(); }
  }

  function finishRecite() {
    const s = current();
    if (!s) return;
    s.finished = true;
    s.durationSec = activeSeconds(s);
    E.state.sessions.practice = E.state.sessions.practice.filter(function (x) { return x.id !== s.id; });
    E.ui.summarySession = s;
    E.ui.runnerSessionId = null;
    E.saveNow();
    renderRunner();
  }

  /* ----------------------------------------------------------------- mock UI */
  function pickPaper(bankId, count) {
    const bank = E.bankById(bankId);
    const pools = bank.chapters.map(function (c) {
      return E.state.questions.filter(function (q) {
        return q.bankId === bankId && q.chapterId === c.id && !E.isExcluded(q);
      });
    });
    const out = [];
    let round = 0;
    while (out.length < count && round < 20) {
      let added = false;
      pools.forEach(function (pool) {
        if (pool[round] && out.length < count) { out.push(pool[round]); added = true; }
      });
      if (!added) break;
      round += 1;
    }
    return out;
  }

  function openMockConfig(paper, planTaskId) {
    if (paper === "fixed") paper = "fixed";
    const active = E.activeMock();
    const goal = E.state.goal;
    const bank = E.bankById(goal.bankId);
    let count = paper === "quick" ? 10 : 20;
    let minutes = paper === "quick" ? 10 : 20;
    let title = paper === "quick" ? "快速测评 · 10 题" : paper === "retry" ? "错题再练 · 独立作答" : "模拟卷 A · 20 题";
    let pool = null;
    if (paper === "retry") {
      pool = E.reviewSets().wrong.slice(0, 20);
      count = Math.min(pool.length, 20);
      minutes = Math.max(5, count);
      title = "错题再练 · " + count + " 题";
    }
    const available = E.state.questions.filter(function (q) { return q.bankId === bank.id && !E.isExcluded(q); }).length;
    if (paper !== "retry" && available < count) {
      E.showModalContent({
        title: "候选题目不足",
        sub: "不会静默混入其他题库。",
        size: "narrow",
        body: '<div class="tiny muted">' + E.esc(bank.name) + " 当前可用 " + available + " 题，本次需要 " + count + " 题。请先在题库补充题目，或选择快速测评。</div>",
        footer: '<button class="btn btn-primary" data-close>知道了</button>'
      });
      return;
    }
    if (paper === "retry" && !count) { E.showToast("当前没有错题可组卷"); return; }
    if (active) {
      E.showModalContent({
        title: "已有进行中的模考",
        sub: "同一时间只保留一份进行中的模考；旧卷的计时仍在继续。",
        size: "narrow",
        body: '<div class="conflict-box"><div class="t">' + E.esc(active.title) + '</div><div class="s">已答 ' + active.items.filter(function (i) { return i.chosen && i.chosen.length; }).length + " / " + active.items.length + " · 剩余 " + Math.max(0, Math.round((active.deadline - Date.now()) / 60000)) + " 分钟</div></div>",
        footer: '<button class="btn btn-ghost" data-close>取消</button><div class="grow"></div><button class="btn btn-secondary" data-act="abandon-mock">放弃旧卷</button><button class="btn btn-primary" data-act="resume-mock">继续旧卷</button>'
      });
      return;
    }
    E.showModalContent({
      title: "确认开考 · " + title,
      sub: "开考后冻结题目与答案；限时按绝对截止时间计算，退出不暂停。",
      size: "narrow",
      body: '<div class="scope-summary"><span>题库 <b>' + E.esc(bank.short) + "</b></span><span>题量 <b>" + count + "</b></span><span>限时 <b>" + minutes + " 分钟</b></span><span>及格 <b>" + goal.pass + "</b></span></div>" +
        '<div class="field" style="margin-top:14px"><label class="switch-row"><span><span class="t">同时写入建卡与练习统计</span><span class="s">默认关闭：只生成独立报告；开启后按每题作答更新复习卡片</span></span><button class="switch" id="mockRecord" role="switch" aria-checked="false" aria-label="写入建卡与练习统计"></button></label></div>' +
        '<div class="note">' + E.icon("clock") + "<span>开始后倒计时立即生效；刷新或退出后再次进入，剩余时间按真实时间计算。</span></div>",
      footer: '<div class="grow tiny muted">' + (planTaskId ? "完成本卷会自动抵扣计划任务" : "独立成绩用于报告与诊断") + "</div>" +
        '<button class="btn btn-secondary" data-close>取消</button>' +
        '<button class="btn btn-primary" data-act="mock-confirm-start" data-paper="' + paper + '" data-plan-task="' + (planTaskId || "") + '">开始考试</button>',
      onMount: function (node) {
        const btn = node.querySelector("#mockRecord");
        btn.addEventListener("click", function () {
          const next = btn.getAttribute("aria-checked") !== "true";
          btn.setAttribute("aria-checked", String(next));
        });
      }
    });
  }

  function startMock(paper, planTaskId, record) {
    const goal = E.state.goal;
    const bankId = goal.bankId;
    let qs;
    let minutes;
    let title;
    if (paper === "retry") {
      qs = E.reviewSets().wrong.slice(0, 20);
      minutes = Math.max(5, qs.length);
      title = "错题再练 · " + qs.length + " 题";
    } else if (paper === "quick") {
      qs = pickPaper(bankId, 10);
      minutes = 10;
      title = "快速测评 · 10 题";
    } else {
      qs = pickPaper(bankId, 20);
      minutes = 20;
      title = "模拟卷 A · 20 题";
    }
    if (!qs.length) { E.showToast("没有可用题目"); return; }
    const items = qs.map(function (q) {
      const s = snapshotOf(q);
      return Object.assign(s, { chosen: [], flagged: false });
    });
    const s = {
      id: "mock-" + Date.now(),
      kind: "mock",
      mode: "mock",
      preset: paper,
      title: title,
      bankId: bankId,
      items: items,
      index: 0,
      startedAt: Date.now(),
      deadline: Date.now() + minutes * 60000,
      durationSec: minutes * 60,
      pass: goal.pass,
      target: goal.target,
      record: Boolean(record),
      planTaskId: planTaskId || null,
      finished: false
    };
    E.state.sessions.mock = s;
    E.ui.summarySession = null;
    E.ui.runnerSessionId = s.id;
    finishingMock = false;
    E.saveNow();
    renderRunner();
  }

  function startMockFromRecord(rec) {
    if (!rec) return;
    const active = E.activeMock();
    if (active) { E.showToast("请先完成或放弃当前模考"); return; }
    const items = rec.items.map(function (item) {
      return {
        qid: item.qid, stem: item.stem, type: item.type,
        options: item.options.map(function (o) { return { key: o.key, text: o.text }; }),
        answer: item.answer.slice(), explanation: item.explanation,
        chapter: item.chapter, bank: item.bank, source: item.source,
        version: item.version, difficulty: item.difficulty,
        chosen: [], flagged: false
      };
    });
    const minutes = Math.max(5, rec.items.length);
    const s = {
      id: "mock-" + Date.now(),
      kind: "mock", mode: "mock", preset: "retry-same",
      title: rec.title + " · 原卷重考",
      bankId: rec.bankId, items: items, index: 0,
      startedAt: Date.now(), deadline: Date.now() + minutes * 60000,
      durationSec: minutes * 60, pass: rec.pass, target: rec.target,
      record: false, planTaskId: null, finished: false
    };
    E.state.sessions.mock = s;
    E.ui.summarySession = null;
    E.ui.runnerSessionId = s.id;
    finishingMock = false;
    E.saveNow();
    renderRunner();
  }

  function resumeMock() {
    const s = E.activeMock();
    if (!s) return;
    if (Date.now() >= s.deadline) { finishMock(true); return; }
    E.ui.summarySession = null;
    E.ui.runnerSessionId = s.id;
    renderRunner();
  }

  function renderMockRunner(s) {
    const item = s.items[s.index];
    const answered = s.items.filter(function (i) { return i.chosen && i.chosen.length; }).length;
    const flagged = s.items.filter(function (i) { return i.flagged; }).length;
    const options = item.options.map(function (o) {
      const checked = (item.chosen || []).indexOf(o.key) !== -1;
      return '<button class="option" data-act="mock-option" data-key="' + o.key + '" aria-checked="' + checked + '">' +
        '<span class="key">' + o.key + "</span><span>" + E.esc(o.text) + "</span></button>";
    }).join("");
    const card = s.items.map(function (it, i) {
      let cls = "card-jump";
      if (i === s.index) cls += " is-now";
      else if (it.chosen && it.chosen.length) cls += " is-ans";
      if (it.flagged) cls += " is-flag";
      return '<button class="' + cls + '" data-act="mock-card" data-index="' + i + '" aria-label="第 ' + (i + 1) + ' 题' + (it.chosen && it.chosen.length ? "，已答" : "，未答") + (it.flagged ? "，已标记" : "") + '">' + (i + 1) + "</button>";
    }).join("");
    runner.innerHTML =
      '<header class="runner-head"><button class="exit" data-act="mock-exit">' + E.icon("chevron-left", "icon-sm") + "退出</button>" +
        '<div class="runner-progress"><span class="count"><b>' + E.esc(s.title) + "</b></span>" +
          '<div class="seg-progress">' + s.items.map(function (it, i) { return '<i class="' + (it.chosen && it.chosen.length ? "is-done" : i === s.index ? "is-now" : "") + '"></i>'; }).join("") + "</div>" +
          '<span class="count tiny">已答 ' + answered + " / " + s.items.length + "</span></div>" +
        '<div class="r-tools"><span class="timer-pill" id="runnerTimer">' + timerText(s) + "</span></div></header>" +
      '<div class="runner-body"><div class="mock-runner-grid"><div class="runner-inner">' +
        '<div class="q-meta"><span class="badge">' + E.TYPE_LABEL[item.type] + '</span><span class="badge">' + E.esc(item.chapter) + '</span><span class="qno">第 ' + (s.index + 1) + " 题 · 独立作答 · 不显示答案</span></div>" +
        '<h1 class="q-stem">' + E.esc(item.stem) + "</h1>" +
        '<div class="q-sub"><span>' + E.esc(item.bank) + '</span><span>v' + item.version + '</span><span class="warn">多选按精确集合判分</span></div>' +
        '<div class="q-options">' + options + "</div></div>" +
        '<aside class="mock-card-panel"><div class="section-title">答题卡</div>' +
          '<div class="tiny muted">已答 ' + answered + " · 未答 " + (s.items.length - answered) + " · 标记 " + flagged + "</div>" +
          '<div class="card-grid">' + card + "</div>" +
          '<div class="card-legend"><span class="key"><i style="background:var(--accent)"></i>当前</span><span class="key"><i style="background:var(--surface3)"></i>未答</span><span class="key"><i style="background:var(--surface2)"></i>已答</span><span class="key"><i style="background:var(--flag);border-radius:50%"></i>标记</span></div>' +
          '<button class="btn btn-primary" data-act="mock-submit" style="width:100%;margin-top:16px">交卷</button>' +
          '<div class="tiny muted" style="margin-top:8px">交卷后未答题按 0 分计，仍可在报告中复盘。</div>' +
        "</aside></div></div>" +
      '<footer class="runner-foot"><div class="runner-foot-inner">' +
        '<button class="btn btn-ghost btn-sm" data-act="mock-prev"' + (s.index === 0 ? " disabled" : "") + ">" + E.icon("arrow-left", "icon-sm") + "上一题</button>" +
        '<span class="hint"><span class="kbd">1–4</span> 选项 <span class="kbd">← →</span> 切题 <span class="kbd">F</span> 标记</span>' +
        '<span class="spacer"></span><div class="f-actions">' +
          '<button class="tool-chip" data-act="mock-flag" aria-pressed="' + item.flagged + '">' + E.icon("flag") + (item.flagged ? "已标记" : "标记") + "</button>" +
          (s.index < s.items.length - 1 ? '<button class="btn btn-primary" data-act="mock-next">下一题</button>' : '<button class="btn btn-primary" data-act="mock-submit">检查并交卷</button>') +
        "</div></div></footer>";
  }

  function mockSelect(key) {
    const s = E.activeMock();
    if (!s) return;
    const item = s.items[s.index];
    if (item.type === "multiple") {
      item.chosen = item.chosen || [];
      const i = item.chosen.indexOf(key);
      if (i === -1) item.chosen.push(key); else item.chosen.splice(i, 1);
      item.chosen.sort();
    } else {
      item.chosen = [key];
    }
    E.save();
    renderRunner();
  }

  function mockGo(index) {
    const s = E.activeMock();
    if (!s) return;
    s.index = Math.max(0, Math.min(s.items.length - 1, index));
    E.save();
    renderRunner();
  }

  function submitMock() {
    const s = E.activeMock();
    if (!s) return;
    const answered = s.items.filter(function (i) { return i.chosen && i.chosen.length; }).length;
    const unanswered = s.items.length - answered;
    E.showModalContent({
      title: "确认交卷？",
      sub: "交卷后将立即生成报告，无法再修改答案。",
      size: "narrow",
      body: '<div class="scope-summary"><span>已答 <b>' + answered + "</b></span><span>未答 <b>" + unanswered + "</b></span><span>标记 <b>" + s.items.filter(function (i) { return i.flagged; }).length + "</b></span><span>剩余 <b>" + Math.max(0, Math.round((s.deadline - Date.now()) / 60000)) + " 分</b></span></div>" +
        (unanswered ? '<div class="inline-warn" style="margin-top:12px">' + E.icon("alert") + "<span>有 " + unanswered + " 题未答，将按 0 分计入，并在报告中单列。</span></div>" : ""),
      footer: '<button class="btn btn-secondary" data-close>继续作答</button><div class="grow"></div><button class="btn btn-primary" data-act="mock-submit-confirm">确认交卷</button>'
    });
  }

  function finishMock(auto) {
    const s = E.state.sessions.mock;
    if (!s || s.finished) return;
    s.finished = true;
    const limit = s.durationSec || 1200;
    const actual = Math.round((Date.now() - s.startedAt) / 1000);
    const durationSec = auto ? limit : Math.min(actual, limit + 5);
    const items = s.items.map(function (item) {
      const correct = sameSet(item.chosen || [], item.answer);
      return {
        qid: item.qid, stem: item.stem, type: item.type,
        options: item.options.map(function (o) { return { key: o.key, text: o.text }; }),
        answer: item.answer.slice(), explanation: item.explanation,
        chapter: item.chapter, bank: item.bank, source: item.source,
        version: item.version, difficulty: item.difficulty,
        chosen: (item.chosen || []).slice(), correct: correct
      };
    });
    const correctCount = items.filter(function (i) { return i.correct; }).length;
    const answeredCount = items.filter(function (i) { return i.chosen && i.chosen.length; }).length;
    const sectionsMap = {};
    items.forEach(function (item) {
      if (!sectionsMap[item.chapter]) sectionsMap[item.chapter] = { name: item.chapter, count: 0, correct: 0 };
      sectionsMap[item.chapter].count += 1;
      if (item.correct) sectionsMap[item.chapter].correct += 1;
    });
    const record = {
      id: "mock-" + Date.now(),
      title: s.title,
      date: (function (t) { const d = new Date(t); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })(s.startedAt),
      score: Math.round((correctCount / items.length) * 100),
      total: 100,
      pass: s.pass,
      target: s.target,
      answeredCount: answeredCount,
      correctCount: correctCount,
      unanswered: items.length - answeredCount,
      accuracy: answeredCount ? Math.round((correctCount / answeredCount) * 100) : 0,
      durationSec: durationSec,
      finishMode: auto ? "到时自动收卷" : "手动交卷",
      recorded: Boolean(s.record),
      bankId: s.bankId,
      sections: Object.keys(sectionsMap).map(function (k) { return sectionsMap[k]; }),
      items: items,
      snapshotFrozen: true
    };
    E.state.mockHistory.unshift(record);
    E.state.sessions.mock = null;
    if (s.record) {
      items.forEach(function (item) {
        E.recordAttempt(item.qid, item.correct, {
          chosen: item.chosen,
          elapsed: Math.round(durationSec / items.length),
          mode: "mock",
          sessionId: record.id
        });
      });
    }
    if (s.planTaskId) E.completeTask(s.planTaskId, record.id);
    E.ui.reportId = record.id;
    E.ui.runnerSessionId = null;
    E.ui.summarySession = null;
    finishingMock = false;
    E.saveNow();
    closeRunner();
    E.navigate("report");
    E.showToast(auto ? "已到截止时间，自动收卷并生成报告" : "已交卷，报告已生成");
  }

  function abandonMock() {
    E.showModalContent({
      title: "放弃本次模考？",
      sub: "放弃不会生成报告，也不会计入独立成绩。",
      size: "narrow",
      body: '<div class="tiny muted">剩余时间不会保留。如需保留答题进度，请选择退出而不是放弃。</div>',
      footer: '<button class="btn btn-secondary" data-close>继续作答</button><div class="grow"></div><button class="btn btn-danger" data-act="mock-abandon-confirm">放弃模考</button>'
    });
  }

  /* --------------------------------------------------------------- summary */
  function renderSummary(s) {
    const submitted = s.items.filter(function (i) { return i.submitted; });
    const correct = submitted.filter(function (i) { return i.correct; }).length;
    const skipped = s.items.filter(function (i) { return i.skipped; }).length;
    const duration = s.durationSec || 0;
    const isRecite = s.mode === "recite";
    const readCount = s.items.filter(function (i) { return i.readDone; }).length;
    const wrongItems = submitted.filter(function (i) { return !i.correct; });
    const reviewRows = s.items.map(function (item, i) {
      const chosen = item.chosen || [];
      return '<details class="summary-item"' + (s.feedback === "delayed" || !item.submitted ? " open" : "") + '><summary>' +
        '<span class="num">' + pad(i + 1) + "</span>" +
        '<span class="body"><span class="t">' + E.esc(item.stem) + '</span><span class="s">' +
          (isRecite ? (item.readDone ? "已读" : "未读") : item.submitted
            ? (item.correct ? '<span class="ok">正确</span>' : '<span class="bad">错误</span>') + ' · 你的答案 ' + (chosen.length ? chosen.join("") : "未答") + " · 正确答案 " + item.answer.join("")
            : '<span class="warn">未作答</span> · 正确答案 ' + item.answer.join("")) +
          " · " + (item.elapsed || 0) + " 秒</span></span>" +
        '<span class="badge ' + (item.submitted ? (item.correct ? "badge-ok" : "badge-bad") : "") + '">' + (isRecite ? (item.readDone ? "已读" : "未读") : item.submitted ? (item.correct ? "对" : "错") : "未答") + "</span></summary>" +
        '<div class="summary-detail"><div class="options">' + item.options.map(function (o) {
          return '<div class="opt' + (item.answer.indexOf(o.key) !== -1 ? " is-correct" : "") + (chosen.indexOf(o.key) !== -1 && item.answer.indexOf(o.key) === -1 ? " is-picked-bad" : "") + '"><b>' + o.key + ".</b> " + E.esc(o.text) + "</div>";
        }).join("") + '</div><div class="explain">' + (item.explanation ? E.esc(item.explanation) : '<span class="warn">本题缺解析。</span>') + "</div></div></details>";
    }).join("");

    runner.innerHTML =
      '<header class="runner-head"><span class="count" style="font-family:var(--f-mono);font-size:12px;color:var(--muted)">' + (isRecite ? "快速背题 · 阅读总结" : "练习完成") + "</span>" +
        '<div class="runner-progress"><span class="count">' + E.esc(s.title) + "</span></div>" +
        '<div class="r-tools"><span class="badge ' + (s.record ? "badge-ok" : "badge-warn") + '">' + (isRecite ? "仅阅读记录" : s.record ? "已计入学习记录" : "临时测试 · 未记录") + "</span></div></header>" +
      '<div class="runner-body"><div class="summary-wrap"><div class="summary-hero">' +
        '<div class="eyebrow">' + (isRecite ? "阅读完成" : "本次练习") + "</div>" +
        "<h2>" + (isRecite ? "已读 " + readCount + " 题" : submitted.length ? "完成 " + submitted.length + " 题，答对 " + correct + " 题" : "本次没有提交作答") + "</h2>" +
        '<p>' + (isRecite ? "快速背题只累积阅读进度，不产生独立作答证据、不建卡、不影响正确率。" : s.record ? "本次作答已写入学习记录；错答与薄弱会按规则进入复习。" : "这是临时测试：本次作答、错题与卡片状态均未写入学习记录。") + "</p></div>" +
        (isRecite ? '<div class="segmented-summary"><div class="summary-cell"><b>' + readCount + "</b><span>已读题目</span></div><div class=\"summary-cell\"><b>" + (s.items.length - readCount) + "</b><span>未读</span></div><div class=\"summary-cell\"><b>" + E.minutesText(duration) + "</b><span>阅读用时</span></div></div>"
          : '<div class="segmented-summary"><div class="summary-cell"><b>' + submitted.length + " / " + s.items.length + "</b><span>已提交 / 总题</span></div>" +
            '<div class="summary-cell"><b>' + (submitted.length ? Math.round((correct / submitted.length) * 100) : 0) + "%</b><span>本次正确率</span></div>" +
            '<div class="summary-cell"><b>' + skipped + "</b><span>跳过</span></div>" +
            '<div class="summary-cell"><b>' + E.minutesText(duration) + "</b><span>真实用时</span></div></div>") +
        '<div class="row wrap" style="justify-content:space-between"><span class="tiny muted">' + (s.planTaskId ? "已联动完成计划任务 · " : "") + (s.record ? "题目版本已冻结，后续编辑不影响本次记录</span>" : "临时测试未写入记录 · 题目版本仍按组卷时冻结</span>") +
          '<span class="row"><button class="btn btn-secondary" data-act="summary-home">返回首页</button>' +
          (wrongItems.length ? '<button class="btn btn-secondary" data-act="summary-retry-wrong">再练错题 · ' + wrongItems.length + "</button>" : "") +
          '<button class="btn btn-primary" data-act="summary-done">完成</button></span></div>' +
        '<section class="summary-review"><div class="section-head"><div><div class="section-title">' + (isRecite ? "阅读清单" : "完整复盘") + '</div><div class="section-note">' + (isRecite ? "阅读进度与独立作答分开记录。" : "包含当时选项、你的答案、标准答案与解析。") + "</div></div></div>" +
          reviewRows + "</section></div></div>";
  }

  function clearSummary() {
    E.ui.summarySession = null;
    closeRunner();
  }

  /* ------------------------------------------------------------------- setup */
  function defaultPresetConfig(preset, opts) {
    opts = opts || {};
    const goal = E.state.goal;
    let bankId = opts.bankId || goal.bankId;
    let qids = null;
    let count = 10;
    let order = "recommended";
    let mode = "practice";
    let feedback = "instant";
    let record = true;
    if (preset === "today") {
      const rec = E.recommendedPlan(E.ui.homeBudget || (E.state.plan ? E.state.plan.budget : 45), E.state.goal.bankId);
      qids = rec.qids;
      count = rec.qids.length || 10;
    } else if (preset === "due" || preset === "wrong" || preset === "weak") {
      const sets = E.reviewSets();
      const list = sets[preset] || [];
      qids = list.slice(0, 20).map(function (q) { return q.id; });
      count = qids.length || 10;
      bankId = "all";
    } else if (preset === "sequential") {
      const seq = E.seqInfo(bankId);
      qids = seq.list.slice(0, 10).map(function (q) { return q.id; });
      count = qids.length || 10;
      order = "sequential";
    } else if (preset === "recite") {
      mode = "recite";
      count = 10;
      qids = null;
    } else if (preset === "report" && opts.items) {
      qids = opts.items.map(function (i) { return i.qid; });
      count = qids.length;
    }
    if (opts.qids) { qids = opts.qids.slice(); count = qids.length; bankId = opts.bankId || bankId; }
    if (opts.planTaskId) { /* retained via opts */ }
    return {
      preset: preset,
      bankId: bankId,
      qids: qids,
      count: Math.max(1, count || 10),
      type: "all",
      difficulty: "all",
      chapter: "all",
      order: order,
      mode: mode,
      feedback: feedback,
      timed: false,
      minutes: 15,
      record: record,
      planTaskId: opts.planTaskId || null,
      snapshotItems: opts.items || null,
      locked: Boolean(qids)
    };
  }

  function openSetup(preset, opts) {
    const cfg = defaultPresetConfig(preset, opts);
    E.ui._setup = { cfg: cfg, dirty: false, items: opts && opts.items ? opts.items : null };
    if (preset === "report") {
      startPracticeFromItems(cfg, opts.items, "报告失分训练");
      return;
    }
    const bankOptions = E.state.banks.map(function (b) {
      return '<option value="' + b.id + '"' + (cfg.bankId === b.id ? " selected" : "") + ">" + E.esc(b.name) + "</option>";
    }).join("");
    const presets = [["today", "今日推荐"], ["due", "到期"], ["wrong", "错题"], ["weak", "薄弱"], ["sequential", "顺序通刷"], ["recite", "背题"], ["custom", "自由组题"]];
    E.showModalContent({
      title: "组题与作答方式",
      sub: "范围、题型、数量、反馈、计时与记录策略在这里一次确认；入口明确时可直接开始。",
      size: "wide",
      body:
        '<div class="setup-section"><div class="sec-label"><span>学习预设</span><span>改变预设会重置范围</span></div><div class="preset-rail">' +
          presets.map(function (p) { return '<button class="chip" data-setup-preset="' + p[0] + '" aria-pressed="' + (preset === p[0]) + '">' + p[1] + "</button>"; }).join("") + "</div></div>" +
        '<div class="setup-section"><div class="sec-label"><span>范围</span><span id="setupPoolNote">按当前题库与筛选取题</span></div>' +
          '<div class="setup-grid">' +
            '<label class="field"><span class="field-label">题库</span><select class="select" id="setupBank">' + (preset === "due" || preset === "wrong" || preset === "weak" ? '<option value="all">全部题库（复习集合）</option>' : "") + bankOptions + "</select></label>" +
            '<label class="field"><span class="field-label">章节</span><select class="select" id="setupChapter"><option value="all">全部章节</option></select></label>' +
            '<label class="field"><span class="field-label">题型</span><select class="select" id="setupType"><option value="all">全部题型</option><option value="single">单选</option><option value="multiple">多选</option><option value="judge">判断</option></select></label>' +
            '<label class="field"><span class="field-label">难度</span><select class="select" id="setupDifficulty"><option value="all">全部难度</option><option value="简单">简单</option><option value="中等">中等</option><option value="较难">较难</option></select></label>' +
            '<label class="field"><span class="field-label">数量</span><select class="select" id="setupCount">' + Array.from(new Set([5, 10, 15, 20, 30, Math.max(1, Math.min(50, cfg.count))])).sort(function (a, b) { return a - b; }).map(function (n) { return '<option value="' + n + '"' + (n === cfg.count ? " selected" : "") + ">" + n + " 题</option>"; }).join("") + "</select></label>" +
            '<label class="field"><span class="field-label">顺序</span><select class="select" id="setupOrder"><option value="recommended">到期 → 错题 → 薄弱 → 新题</option><option value="sequential">题库顺序</option><option value="random">随机</option></select></label>' +
          "</div></div>" +
        '<div class="setup-section"><div class="sec-label"><span>作答方式</span><span>单选/判断可点选即判</span></div>' +
          '<div class="setup-grid">' +
            '<div class="field"><span class="field-label">模式</span><div class="seg" role="group" aria-label="作答模式"><button data-setup-mode="practice" aria-pressed="' + (cfg.mode === "practice") + '">独立作答</button><button data-setup-mode="recite" aria-pressed="' + (cfg.mode === "recite") + '">快速背题</button></div></div>' +
            '<div class="field"><span class="field-label">反馈</span><div class="seg" role="group" aria-label="反馈方式"><button data-setup-feedback="instant" aria-pressed="true">即时反馈</button><button data-setup-feedback="delayed" aria-pressed="false">延迟反馈</button></div></div>' +
          "</div>" +
          '<label class="switch-row"><span><span class="t">限时练习</span><span class="s">限时按本次活动的真实用时计算，退出会暂停</span></span><button class="switch" id="setupTimed" role="switch" aria-checked="false" aria-label="限时练习"></button></label>' +
          '<div class="row" id="setupMinutesRow" hidden><span class="tiny muted">限时</span><select class="select" id="setupMinutes" style="width:120px"><option value="10">10 分钟</option><option value="15" selected>15 分钟</option><option value="20">20 分钟</option><option value="30">30 分钟</option></select></div>' +
          '<label class="switch-row"><span><span class="t">计入学习记录</span><span class="s">关闭为临时测试：不写错题、不建卡、不计正确率</span></span><button class="switch" id="setupRecord" role="switch" aria-checked="true" aria-label="计入学习记录"></button></label>' +
        "</div>" +
        '<div class="scope-summary" id="setupSummary"></div>' +
        '<div class="tiny muted" style="margin-top:8px">调整范围后会按“到期 → 错题 → 薄弱 → 未覆盖”的优先级重新取题，不会悄悄丢失推荐语义。</div>',
      footer: '<div class="grow"><span class="tiny muted" id="setupModeNote">组卷后题目内容冻结，编辑题库不影响本次判分。</span></div>' +
        '<button class="btn btn-secondary" data-close>取消</button><button class="btn btn-primary" data-act="setup-start">开始</button>',
      onMount: function (node) {
        function cfgNow() { return E.ui._setup.cfg; }
        function refreshChapters() {
          const bankId = node.querySelector("#setupBank").value;
          const chapterSel = node.querySelector("#setupChapter");
          const bank = E.bankById(bankId);
          chapterSel.innerHTML = '<option value="all">全部章节</option>' + (bank ? bank.chapters.map(function (c) { return '<option value="' + c.id + '">' + E.esc(c.name) + "</option>"; }).join("") : "");
          chapterSel.value = "all";
        }
        function readControls(dirty) {
          const c = cfgNow();
          const bankVal = node.querySelector("#setupBank").value;
          c.bankId = bankVal;
          c.chapter = node.querySelector("#setupChapter").value;
          c.type = node.querySelector("#setupType").value;
          c.difficulty = node.querySelector("#setupDifficulty").value;
          c.count = Number(node.querySelector("#setupCount").value);
          c.order = node.querySelector("#setupOrder").value;
          c.timed = node.querySelector("#setupTimed").getAttribute("aria-checked") === "true";
          c.minutes = Number(node.querySelector("#setupMinutes").value);
          c.record = node.querySelector("#setupRecord").getAttribute("aria-checked") === "true";
          if (dirty) { c.locked = false; c.qids = null; }
          paintSummary();
        }
        function pool() {
          const c = cfgNow();
          let list = E.state.questions.filter(function (q) {
            if (E.isExcluded(q)) return false;
            if (c.bankId !== "all" && q.bankId !== c.bankId) return false;
            if (c.chapter !== "all" && q.chapterId !== c.chapter) return false;
            if (c.type !== "all" && q.type !== c.type) return false;
            if (c.difficulty !== "all" && q.difficulty !== c.difficulty) return false;
            return true;
          });
          if (c.order === "sequential") list.sort(function (a, b) { return Number(a.id.slice(1)) - Number(b.id.slice(1)); });
          else if (c.order === "random") list = E.shuffle(list);
          else {
            list.sort(function (a, b) {
              const ra = E.isDue(a) ? 0 : E.isWrong(a) ? 1 : E.isWeak(a) ? 2 : E.everAttempted(a) ? 4 : 3;
              const rb = E.isDue(b) ? 0 : E.isWrong(b) ? 1 : E.isWeak(b) ? 2 : E.everAttempted(b) ? 4 : 3;
              return ra - rb;
            });
          }
          return list;
        }
        function selection() {
          const c = cfgNow();
          if (c.locked && c.qids) return c.qids.slice(0, c.count);
          return pool().slice(0, c.count).map(function (q) { return q.id; });
        }
        function paintSummary() {
          const c = cfgNow();
          node.querySelector("#setupChapter").closest(".field").style.display = c.bankId === "all" ? "none" : "";
          node.querySelector("#setupMinutesRow").hidden = !c.timed;
          const ids = selection();
          const s = E.ui._setup;
          const items = (s.items && c.preset === "report") ? s.items.slice(0, c.count) : ids.map(function (id) { return E.qById(id); }).filter(Boolean);
          const reasons = { due: 0, wrong: 0, weak: 0, new: 0 };
          items.forEach(function (q) {
            if (E.isDue(q)) reasons.due += 1;
            else if (E.isWrong(q)) reasons.wrong += 1;
            else if (E.isWeak(q)) reasons.weak += 1;
            else if (!E.everAttempted(q)) reasons.new += 1;
          });
          node.querySelector("#setupSummary").innerHTML =
            "<span>共 <b>" + items.length + "</b> 题</span><span>到期 <b>" + reasons.due + "</b></span><span>错题 <b>" + reasons.wrong + "</b></span>" +
            "<span>薄弱 <b>" + reasons.weak + "</b></span><span>新题 <b>" + reasons.new + "</b></span>" +
            "<span>" + (c.record ? "计入学习记录" : "临时测试 · 不记录") + "</span>" +
            "<span>" + (c.mode === "recite" ? "仅阅读" : c.feedback === "instant" ? "即时反馈" : "延迟反馈") + "</span>";
          node.querySelector("#setupPoolNote").textContent = "范围内共 " + (c.bankId === "all" ? E.state.questions.filter(function (q) { return !E.isExcluded(q); }).length : E.state.questions.filter(function (q) { return q.bankId === c.bankId && !E.isExcluded(q); }).length) + " 题";
          node.querySelector("#setupModeNote").textContent = c.mode === "recite" ? "快速背题只记录阅读进度，不产生独立作答证据。" : "组卷后题目内容冻结，编辑题库不影响本次判分。";
        }
        node.querySelectorAll("[data-setup-preset]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const next = defaultPresetConfig(btn.dataset.setupPreset, {});
            E.ui._setup.cfg = next;
            E.closeModal();
            setTimeout(function () { openSetup(btn.dataset.setupPreset, {}); }, 20);
          });
        });
        node.querySelectorAll("[data-setup-mode]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            cfgNow().mode = btn.dataset.setupMode;
            node.querySelectorAll("[data-setup-mode]").forEach(function (el) { el.setAttribute("aria-pressed", String(el.dataset.setupMode === cfgNow().mode)); });
            paintSummary();
          });
        });
        node.querySelectorAll("[data-setup-feedback]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            cfgNow().feedback = btn.dataset.setupFeedback;
            node.querySelectorAll("[data-setup-feedback]").forEach(function (el) { el.setAttribute("aria-pressed", String(el.dataset.setupFeedback === cfgNow().feedback)); });
            paintSummary();
          });
        });
        node.querySelector("#setupTimed").addEventListener("click", function () {
          const next = this.getAttribute("aria-checked") !== "true";
          this.setAttribute("aria-checked", String(next));
          readControls(false);
        });
        node.querySelector("#setupRecord").addEventListener("click", function () {
          const next = this.getAttribute("aria-checked") !== "true";
          this.setAttribute("aria-checked", String(next));
          readControls(false);
        });
        node.querySelector("#setupBank").addEventListener("change", function () { refreshChapters(); readControls(true); });
        ["#setupChapter", "#setupType", "#setupDifficulty", "#setupCount", "#setupOrder", "#setupMinutes"].forEach(function (sel) {
          node.querySelector(sel).addEventListener("change", function () { readControls(true); });
        });
        refreshChapters();
        if (cfg.bankId !== "all") node.querySelector("#setupBank").value = cfg.bankId;
        node.querySelector("#setupCount").value = String(cfg.count);
        node.querySelector("#setupTimed").setAttribute("aria-checked", String(cfg.timed));
        node.querySelector("#setupRecord").setAttribute("aria-checked", String(cfg.record));
        paintSummary();
        E.ui._setup.paint = paintSummary;
        E.ui._setup.selection = selection;
      }
    });
  }

  function startPracticeFromItems(cfg, items, title) {
    const mapped = (items || []).map(function (item) {
      if (item.options && item.answer) return itemFromSnapshot(item);
      return null;
    }).filter(Boolean);
    if (!mapped.length) { E.showToast("没有可练习的题目"); return; }
    startPractice({
      preset: cfg.preset || "custom",
      bankId: cfg.bankId || E.state.goal.bankId,
      items: mapped,
      mode: cfg.mode || "practice",
      feedback: cfg.feedback || "instant",
      timed: false,
      record: cfg.record !== false,
      title: title || "专项练习",
      planTaskId: cfg.planTaskId || null
    });
  }

  function startFromSetup() {
    const s = E.ui._setup;
    if (!s) return;
    const cfg = s.cfg;
    const ids = s.selection ? s.selection() : (cfg.qids || []).slice(0, cfg.count);
    if (!ids.length) { E.showToast("当前范围没有可用题目，请调整筛选"); return; }
    const items = ids.map(function (id) {
      const q = E.qById(id);
      return q ? itemFromQuestion(q) : null;
    }).filter(Boolean);
    if (cfg.mode === "recite") {
      E.closeModal();
      startPractice({
        preset: cfg.preset, bankId: cfg.bankId === "all" ? E.state.goal.bankId : cfg.bankId,
        items: items, mode: "recite", feedback: "instant", timed: false,
        record: false, title: "快速背题 · " + items.length + " 题", planTaskId: cfg.planTaskId
      });
      return;
    }
    E.closeModal();
    startPractice({
      preset: cfg.preset,
      bankId: cfg.bankId === "all" ? E.state.goal.bankId : cfg.bankId,
      items: items,
      mode: "practice",
      feedback: cfg.feedback,
      timed: cfg.timed,
      minutes: cfg.minutes,
      record: cfg.record,
      title: (E.PRESET_LABEL[cfg.preset] || "练习") + " · " + items.length + " 题" + (cfg.record ? "" : " · 临时"),
      planTaskId: cfg.planTaskId
    });
  }

  /* --------------------------------------------------------------- presets */
  function startPreset(preset, opts) {
    opts = opts || {};
    if (preset === "recite") { openSetup("recite", opts); return; }
    if (preset === "custom") { openSetup("custom", opts); return; }
    if (preset === "today") {
      const rec = E.recommendedPlan(E.ui.homeBudget || (E.state.plan ? E.state.plan.budget : 45), E.state.goal.bankId);
      const qids = opts.count ? rec.qids.slice(0, opts.count) : rec.qids;
      if (!qids.length) { E.showToast("当前没有可推荐的题目"); return; }
      const items = qids.map(function (id) { return itemFromQuestion(E.qById(id)); });
      startPractice({ preset: "today", bankId: E.state.goal.bankId, items: items, mode: "practice", feedback: "instant", record: true, title: "今日推荐 · " + items.length + " 题", planTaskId: opts.planTaskId });
      return;
    }
    if (preset === "sequential") {
      const seq = E.seqInfo(E.state.goal.bankId);
      if (!seq.list.length) { E.showToast("本题库已按顺序完成一轮"); return; }
      const items = seq.list.slice(0, opts.count || 10).map(function (q) { return itemFromQuestion(q); });
      startPractice({ preset: "sequential", bankId: E.state.goal.bankId, items: items, mode: "practice", feedback: "instant", record: true, title: "顺序通刷 · " + items.length + " 题", planTaskId: opts.planTaskId });
      return;
    }
    if (preset === "due" || preset === "wrong" || preset === "weak") {
      const sets = E.reviewSets();
      const list = (sets[preset] || []).slice(0, opts.count || 20);
      if (!list.length) { E.showToast("这个集合现在是空的"); return; }
      const items = list.map(function (q) { return itemFromQuestion(q); });
      startPractice({ preset: preset, bankId: E.state.goal.bankId, items: items, mode: "practice", feedback: "instant", record: true, title: (E.PRESET_LABEL[preset] || "复习") + " · " + items.length + " 题", planTaskId: opts.planTaskId });
      return;
    }
    openSetup(preset, opts);
  }

  function startSingle(qid) {
    const q = E.qById(qid);
    if (!q) return;
    startPractice({ preset: "single", bankId: q.bankId, items: [itemFromQuestion(q)], mode: "practice", feedback: "instant", record: true, title: "单题练习" });
  }

  function startChapter(bankId, chapterId) {
    const list = E.state.questions.filter(function (q) { return q.bankId === bankId && q.chapterId === chapterId && !E.isExcluded(q); });
    if (!list.length) { E.showToast("该章节没有可用题目"); return; }
    const sorted = list.slice().sort(function (a, b) {
      const ra = E.isDue(a) ? 0 : E.isWrong(a) ? 1 : E.isWeak(a) ? 2 : E.everAttempted(a) ? 4 : 3;
      const rb = E.isDue(b) ? 0 : E.isWrong(b) ? 1 : E.isWeak(b) ? 2 : E.everAttempted(b) ? 4 : 3;
      return ra - rb;
    });
    const items = sorted.slice(0, 10).map(function (q) { return itemFromQuestion(q); });
    const chapter = E.bankById(bankId).chapters.find(function (c) { return c.id === chapterId; });
    startPractice({ preset: "custom", bankId: bankId, items: items, mode: "practice", feedback: "instant", record: true, title: "章节专项 · " + (chapter ? chapter.name : "") + " · " + items.length + " 题" });
  }

  /* ------------------------------------------------------------- exit logic */
  function exitPractice() {
    const s = current();
    if (!s) return;
    if (s.kind === "mock") { exitMock(); return; }
    E.showModalContent({
      title: "退出本次练习？",
      sub: s.mode === "recite" ? "阅读进度会保留，可稍后继续。" : "退出会暂停计时；已提交的作答已保存，未提交的选择也会保留。",
      size: "narrow",
      body: '<div class="scope-summary"><span>进度 <b>' + s.index + " / " + s.items.length + "</b></span><span>已提交 <b>" + s.items.filter(function (i) { return i.submitted; }).length + "</b></span><span>" + (s.record ? "计入学习记录" : "临时测试") + "</span></div>" +
        (s.record ? "" : '<div class="inline-warn" style="margin-top:12px">' + E.icon("alert") + "<span>临时测试目前未写入任何作答记录，退出后本次进度仍可恢复。</span></div>"),
      footer: '<button class="btn btn-ghost" data-close>继续作答</button><div class="grow"></div>' +
        '<button class="btn btn-secondary" data-act="exit-discard">放弃本次</button>' +
        '<button class="btn btn-primary" data-act="exit-save">暂存并退出</button>'
    });
  }

  function exitMock() {
    E.showModalContent({
      title: "退出模考？",
      sub: "限时考试按绝对截止时间计算，退出后不会暂停。",
      size: "narrow",
      body: '<div class="scope-summary"><span>已答 <b>' + E.activeMock().items.filter(function (i) { return i.chosen && i.chosen.length; }).length + "</b></span><span>剩余 <b>" + Math.max(0, Math.round((E.activeMock().deadline - Date.now()) / 60000)) + " 分钟</b></span></div>" +
        '<div class="inline-warn" style="margin-top:12px">' + E.icon("clock") + "<span>退出后倒计时继续。到期再次进入将自动收卷。</span></div>",
      footer: '<button class="btn btn-secondary" data-act="exit-save-mock">退出但保留考试</button><div class="grow"></div><button class="btn btn-primary" data-close>继续作答</button>'
    });
  }

  /* ------------------------------------------------------------ global actions */
  function toastInfo(text) { E.showToast(text); }

  function handleAction(action, el) {
    const id = el.dataset.id;
    switch (action) {
      case "collapse": {
        const app = document.getElementById("app");
        app.classList.toggle("is-collapsed");
        break;
      }
      case "open-settings": E.openSettings(); break;
      case "open-search": E.openSearch(); break;
      case "nav": E.navigate(el.dataset.id); break;
      case "start-today": startPreset("today"); break;
      case "open-setup": openSetup("custom"); break;
      case "resume-session": resumeSession(id); break;
      case "discard-session": discardSession(id); break;
      case "confirm-discard": {
        const s = E.sessionById(id);
        if (s && s.kind === "mock") { E.state.sessions.mock = null; E.closeModal(); E.saveNow(); E.navigate("mock"); E.showToast("已放弃模考"); break; }
        E.removePracticeSession(id);
        E.closeModal(); E.saveNow(); E.renderView(); E.showToast("已放弃会话");
        break;
      }
      case "quick": {
        const kind = el.dataset.id;
        if (kind === "recite") openSetup("recite");
        else startPreset(kind);
        break;
      }
      case "seq-continue": startPreset("sequential"); break;
      case "seq-reset":
        E.showModalContent({
          title: "重新开始顺序通刷？",
          sub: "只重置顺序进度，不删除任何作答历史。",
          size: "narrow",
          body: '<div class="tiny muted">重置后从本题库第一题重新推进；已作答记录、错题与卡片不受影响。</div>',
          footer: '<button class="btn btn-secondary" data-close>取消</button><div class="grow"></div><button class="btn btn-primary" data-act="seq-reset-confirm">重新开始</button>'
        });
        break;
      case "seq-reset-confirm":
        E.resetSequential(E.state.goal.bankId); E.closeModal(); E.renderView(); E.showToast("顺序进度已重置，历史保留");
        break;
      case "plan-toggle":
        E.togglePlan(); E.renderView(); break;
      case "open-mock": E.navigate("mock"); break;
      case "report": E.ui.reportId = id; E.navigate("report"); break;
      case "chapter-practice": startChapter(el.dataset.bank, el.dataset.chapter); break;
      case "practice-one": startSingle(id); break;
      case "toggle-weak": {
        const r = E.rec(id);
        if (r.weak) { delete r.weak; delete r.weakAt; E.showToast("已取消薄弱标记"); }
        else { r.weak = true; r.weakAt = E.TODAY; if (!r.card) { r.card = { stability: 1, due: E.shift(1), reps: 0, lapses: 0, lastRating: "again" }; } E.showToast("已标记薄弱并进入复习"); }
        E.saveNow(); E.renderView();
        break;
      }
      case "exclude": {
        const r = E.rec(id);
        r.excluded = true; r.excludedAt = E.TODAY;
        E.saveNow(); E.renderView(); E.showToast("已排除，历史与卡片仍保留");
        break;
      }
      case "restore": {
        const r = E.rec(id);
        delete r.excluded; delete r.excludedAt;
        E.saveNow(); E.renderView(); E.showToast("已恢复到练习");
        break;
      }
      case "review-start": {
        const tab = el.dataset.preset;
        if (tab === "excluded") {
          const list = E.reviewSets().excluded.slice(0, 20);
          E.showModalContent({
            title: "恢复并练习排除题？",
            sub: "排除不删除历史；恢复后重新进入正常练习与统计。",
            size: "narrow",
            body: '<div class="tiny muted">将恢复当前列表前 ' + list.length + " 道题，并开始练习。</div>",
            footer: '<button class="btn btn-secondary" data-close>取消</button><div class="grow"></div><button class="btn btn-primary" data-act="restore-and-start">恢复并开始</button>'
          });
          E.ui._restoreList = list;
        } else {
          startPreset(tab);
        }
        break;
      }
      case "restore-and-start": {
        const list = E.ui._restoreList || [];
        list.forEach(function (q) { delete E.rec(q.id).excluded; delete E.rec(q.id).excludedAt; });
        E.closeModal(); E.saveNow();
        if (list.length) startPractice({ preset: "custom", bankId: E.state.goal.bankId, items: list.map(itemFromQuestion), mode: "practice", feedback: "instant", record: true, title: "恢复并练习 · " + list.length + " 题" });
        break;
      }
      case "review-selected-practice": {
        const list = Array.from(E.ui.reviewSel).map(function (qid) { return E.qById(qid); }).filter(Boolean);
        if (!list.length) { E.showToast("先勾选题目"); break; }
        E.ui.reviewSel.clear();
        startPractice({ preset: "custom", bankId: E.state.goal.bankId, items: list.map(itemFromQuestion), mode: "practice", feedback: "instant", record: true, title: "自选复习 · " + list.length + " 题" });
        break;
      }
      case "review-bulk-clear": {
        E.ui.reviewSel.forEach(function (qid) { const r = E.rec(qid); r.wrong = false; r.wrongStreak = 2; });
        const n = E.ui.reviewSel.size; E.ui.reviewSel.clear(); E.saveNow(); E.renderView(); E.showToast("已清空所选 " + n + " 道错题标记，历史保留");
        break;
      }
      case "review-bulk-exclude": {
        E.ui.reviewSel.forEach(function (qid) { const r = E.rec(qid); r.excluded = true; r.excludedAt = E.TODAY; });
        const n = E.ui.reviewSel.size; E.ui.reviewSel.clear(); E.saveNow(); E.renderView(); E.showToast("已排除所选 " + n + " 道题，历史保留");
        break;
      }
      case "review-clear-selection": E.ui.reviewSel.clear(); E.renderView(); break;
      case "review-toggle": {
        if (E.ui.reviewOpen.has(id)) E.ui.reviewOpen.delete(id); else E.ui.reviewOpen.add(id);
        E.renderView();
        break;
      }
      case "mock-start": openMockConfig(el.dataset.paper); break;
      case "mock-confirm-start": {
        const recordBtn = document.getElementById("mockRecord");
        const record = recordBtn ? recordBtn.getAttribute("aria-checked") === "true" : false;
        E.closeModal();
        startMock(el.dataset.paper, el.dataset.planTask || null, record);
        break;
      }
      case "resume-mock": resumeMock(); break;
      case "abandon-mock": abandonMock(); break;
      case "mock-abandon-confirm": {
        E.state.sessions.mock = null; E.closeModal(); E.saveNow();
        E.ui.runnerSessionId = null; closeRunner(); E.navigate("mock"); E.showToast("已放弃模考，未生成报告");
        break;
      }
      case "exit-save-mock": E.closeModal(); E.ui.runnerSessionId = null; closeRunner(); E.navigate("mock"); E.showToast("考试仍在进行，倒计时未暂停"); break;
      case "exit-save": {
        const s = current(); if (s) pauseTimer(s);
        E.closeModal(); E.ui.runnerSessionId = null; closeRunner(); E.saveNow(); E.navigate("home"); E.showToast("已暂存，可在首页继续");
        break;
      }
      case "exit-discard": {
        const s = current();
        E.closeModal();
        if (s) {
          pauseTimer(s);
          E.removePracticeSession(s.id);
        }
        E.ui.runnerSessionId = null; closeRunner(); E.saveNow(); E.navigate("home"); E.showToast("已放弃会话，已提交记录仍保留");
        break;
      }
      case "report-item": {
        const key = el.dataset.key;
        if (!E.ui.reportOpen) E.ui.reportOpen = new Set();
        if (E.ui.reportOpen.has(key)) E.ui.reportOpen.delete(key); else E.ui.reportOpen.add(key);
        E.renderView();
        break;
      }
      case "report-expand-all": {
        const rec = E.state.mockHistory.find(function (m) { return m.id === E.ui.reportId; }) || E.state.mockHistory[0];
        if (!rec) break;
        if (E.ui.reportOpen && E.ui.reportOpen.size) E.ui.reportOpen.clear();
        else { E.ui.reportOpen = new Set(rec.items.map(function (i, idx) { return i.qid + "-" + idx; })); }
        E.renderView();
        break;
      }
      case "report-fix": case "report-fix-wrong": case "report-fix-unanswered": {
        const rec = E.state.mockHistory.find(function (m) { return m.id === el.dataset.id; });
        if (!rec) break;
        let items = rec.items;
        if (action === "report-fix-wrong") items = items.filter(function (i) { return i.chosen && i.chosen.length && !i.correct; });
        if (action === "report-fix-unanswered") items = items.filter(function (i) { return !i.chosen || !i.chosen.length; });
        if (!items.length) { E.showToast("这个范围没有题目"); break; }
        startPracticeFromItems({ preset: "report", bankId: rec.bankId, mode: "practice", feedback: "instant", record: true }, items, "报告失分训练 · " + items.length + " 题");
        break;
      }
      case "report-retry-same": {
        const rec = E.state.mockHistory.find(function (m) { return m.id === el.dataset.id; });
        E.closeModal();
        startMockFromRecord(rec);
        break;
      }
      case "quality-check": E.qualityCheck(); break;
      case "quality-locate": {
        const q = E.qById(id);
        E.closeModal();
        if (q) { E.ui.bankId = q.bankId; E.ui.bankChapter = "all"; E.ui.bankSelected = q.id; E.ui.bankTab = "questions"; E.ui.bankMobileDetail = true; E.navigate("bank"); }
        break;
      }
      case "new-question": E.questionEditor(null, null); break;
      case "open-import": E.openImport(); break;
      case "edit-question": E.questionEditor(id, null); break;
      case "edit-draft": {
        const d = E.state.drafts.find(function (x) { return x.id === id; });
        if (d) E.questionEditor(null, d);
        break;
      }
      case "delete-draft":
        E.state.drafts = E.state.drafts.filter(function (d) { return d.id !== id; });
        E.saveNow(); E.renderBank(); E.showToast("草稿已删除");
        break;
      case "save-question": E.saveQuestion(document.getElementById("modal"), id || "", el.dataset.draft || ""); break;
      case "save-draft": E.saveDraft(document.getElementById("modal"), id || "", el.dataset.draft || ""); break;
      case "restore-version": {
        const q = E.qById(id);
        const version = Number(el.dataset.version);
        const entry = (E.state.versions[id] || []).find(function (v) { return v.version === version; });
        if (!q || !entry) break;
        E.state.versions[id].push({ version: q.version, date: E.TODAY, stem: q.stem, options: q.options, answer: q.answer.slice(), explanation: q.explanation, note: "恢复前版本" });
        q.stem = entry.stem; q.options = entry.options; q.answer = entry.answer.slice(); q.explanation = entry.explanation; q.version += 1;
        E.saveNow(); E.closeModal(); E.renderBank(); E.showToast("已恢复旧版本内容并生成 v" + q.version);
        break;
      }
      case "import-parse": {
        const node = E.ui._import && E.ui._import.node;
        if (!node) break;
        const text = node.querySelector("#importText").value.trim();
        if (!text) { E.showToast("先粘贴题目文本"); break; }
        const bankId = node.querySelector("#importBank").value;
        E.ui._import.parsed = E.parseImport(text, bankId);
        E.renderImportPreview(node);
        break;
      }
      case "import-confirm": E.confirmImport(); break;
      case "invite-info": toastInfo("邀请与账户属于正式产品能力，原型不发送真实邀请"); break;
      case "ai-info": toastInfo("AI 增强未配置模型；核心刷题、复习与模考零模型调用"); break;
      case "profile-due": startPreset("due"); break;
      case "profile-chapter": startChapter(el.dataset.bank, el.dataset.chapter); break;
      case "profile-uncovered": {
        const list = E.nextUncovered(10);
        if (!list.length) { E.showToast("题库已全部覆盖"); break; }
        startPractice({ preset: "custom", bankId: list[0].bankId, items: list.map(itemFromQuestion), mode: "practice", feedback: "instant", record: true, title: "补覆盖 · " + list.length + " 题" });
        break;
      }
      case "profile-weak": startPreset("weak"); break;
      case "profile-mock": E.navigate("mock"); break;
      case "plan-create": {
        E.state.plan = { start: E.TODAY, budget: E.ui.planBudget || 60, paused: false, days: [] };
        E.ensurePlan();
        E.saveNow(); E.renderPlan(); E.showToast("学习计划已生成，可随时暂停或调整");
        break;
      }
      case "plan-reset": {
        E.resetPlanFuture(); E.renderPlan(); E.showToast("已按当前证据重排剩余任务，历史保留");
        break;
      }
      case "task-start": {
        const task = E.findTask(id);
        if (!task) break;
        if (task.preset === "mock") { openMockConfig("fixed", task.id); break; }
        startPreset(task.preset, { planTaskId: task.id, count: task.count });
        break;
      }
      case "task-toggle": {
        const task = E.findTask(id);
        if (!task) break;
        if (task.status === "done") {
          task.status = "todo"; task.sessionId = null;
          E.saveNow(); E.renderPlan(); E.showToast("已撤销完成状态");
        } else {
          E.showModalContent({
            title: "手动标记完成？",
            sub: "这个任务还没有关联的作答会话。",
            size: "narrow",
            body: '<div class="inline-warn">' + E.icon("alert") + "<span>手动完成只改变计划状态，不会写入作答记录、正确率或复习证据。建议从“开始”进入真实练习，完成后自动抵扣。</span></div>",
            footer: '<button class="btn btn-secondary" data-close>取消</button><div class="grow"></div><button class="btn btn-primary" data-act="task-toggle-confirm" data-id="' + id + '">仍标记完成</button>'
          });
        }
        break;
      }
      case "task-toggle-confirm": {
        const task = E.findTask(id);
        if (task) { task.status = "done"; task.sessionId = null; }
        E.closeModal(); E.saveNow(); E.renderPlan(); E.showToast("已手动标记完成，未写入学习记录");
        break;
      }
      case "task-skip": {
        const task = E.findTask(id);
        if (!task) break;
        if (task.status === "done") { task.status = "todo"; task.sessionId = null; }
        else E.skipTask(id);
        E.saveNow(); E.renderPlan(); break;
      }
      case "conflict-resume": {
        E.closeModal();
        const sid = el.dataset.id;
        resumeSession(sid);
        break;
      }
      case "conflict-new": {
        const cfg = E.ui._pendingConfig;
        E.closeModal();
        if (cfg) { cfg.force = true; startPractice(cfg); }
        break;
      }
      case "runner-exit": exitPractice(); break;
      case "runner-help":
        E.showModalContent({
          title: "键盘操作",
          size: "narrow",
          body: '<div class="keymap"><div><span class="kbd">1–4</span> 选择选项</div><div><span class="kbd">Enter</span> 提交 / 下一题</div><div><span class="kbd">← →</span> 切题</div><div><span class="kbd">F</span> 标记题目（模考）</div><div><span class="kbd">Esc</span> 退出当前界面</div></div>',
          footer: '<button class="btn btn-primary" data-close>知道了</button>'
        });
        break;
      case "runner-submit": submitCurrent(); break;
      case "runner-next": nextPractice(); break;
      case "runner-prev": prevPractice(); break;
      case "runner-skip": skipCurrent(); break;
      case "runner-flag": flagCurrent(); break;
      case "practice-option": selectOption(el.dataset.key); break;
      case "rate": {
        const s = current();
        if (!s) break;
        const item = s.items[s.index];
        if (!item || !item.submitted) break;
        E.rateCard(item.qid, el.dataset.rating);
        item.rated = el.dataset.rating;
        E.saveNow(); renderRunner();
        break;
      }
      case "runner-weak": {
        const s = current();
        if (!s) break;
        const item = s.items[s.index];
        const r = E.rec(item.qid);
        if (r.weak) { delete r.weak; delete r.weakAt; E.showToast("已取消薄弱标记"); }
        else { r.weak = true; r.weakAt = E.TODAY; E.showToast("已标记薄弱"); }
        E.saveNow(); renderRunner();
        break;
      }
      case "recite-next": reciteNext(); break;
      case "recite-prev": recitePrev(); break;
      case "recite-skip": reciteSkip(); break;
      case "summary-home": clearSummary(); E.navigate("home"); break;
      case "summary-done": {
        const s = E.ui.summarySession;
        clearSummary();
        E.navigate(s && s.mode === "recite" ? "bank" : "home");
        break;
      }
      case "summary-retry-wrong": {
        const s = E.ui.summarySession;
        if (!s) break;
        const wrong = s.items.filter(function (i) { return i.submitted && !i.correct; });
        clearSummary();
        if (wrong.length) startPractice({ preset: "wrong", bankId: s.bankId, items: wrong.map(itemFromQuestion), mode: "practice", feedback: "instant", record: true, title: "错题再练 · " + wrong.length + " 题" });
        break;
      }
      case "mock-option": mockSelect(el.dataset.key); break;
      case "mock-prev": mockGo(E.activeMock().index - 1); break;
      case "mock-next": mockGo(E.activeMock().index + 1); break;
      case "mock-card": mockGo(Number(el.dataset.index)); break;
      case "mock-flag": {
        const s = E.activeMock();
        if (!s) break;
        s.items[s.index].flagged = !s.items[s.index].flagged;
        E.save(); renderRunner(); break;
      }
      case "mock-submit": submitMock(); break;
      case "mock-submit-confirm": E.closeModal(); finishMock(false); break;
      case "mock-exit": exitMock(); break;
      case "setup-start": startFromSetup(); break;
      default: break;
    }
    if (action.indexOf("settings-") === 0) { /* handled in modal */ }
  }

  /* ---------------------------------------------------------------- keyboard */
  function isTyping(target) {
    return target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
  }

  function onKeydown(event) {
    const s = current();
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault(); E.openSearch(); return;
    }
    if (event.key === "Escape") {
      const modal = document.getElementById("modal");
      if (modal.open) { return; }
      if (s) { event.preventDefault(); exitPractice(); return; }
      return;
    }
    if (!s || isTyping(event.target) || document.getElementById("modal").open) return;
    const item = s.items[s.index];
    if (!item) return;
    if (/^[1-6]$/.test(event.key)) {
      const idx = Number(event.key) - 1;
      if (item.options[idx]) {
        event.preventDefault();
        if (s.kind === "mock") mockSelect(item.options[idx].key);
        else if (s.mode === "practice") selectOption(item.options[idx].key);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (s.kind === "mock") {
        if (s.index < s.items.length - 1) mockGo(s.index + 1); else submitMock();
      } else if (s.mode === "recite") reciteNext();
      else if (item.submitted) nextPractice();
      else if (item.chosen.length) submitCurrent();
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (s.kind === "mock") mockGo(s.index + 1);
      else if (s.mode === "recite") reciteNext();
      else nextPractice();
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (s.kind === "mock") mockGo(s.index - 1);
      else if (s.mode === "recite") recitePrev();
      else prevPractice();
      return;
    }
    if ((event.key === "f" || event.key === "F") && s.kind === "mock") {
      event.preventDefault();
      s.items[s.index].flagged = !s.items[s.index].flagged;
      E.save(); renderRunner();
    }
  }

  /* ------------------------------------------------------------------- init */
  function init() {
    E.applySettings();
    if (window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      if (mq.addEventListener) mq.addEventListener("change", function () { if (E.state.settings.mode === "system") E.applySettings(); });
    }
    const active = E.activeMock();
    if (active && Date.now() >= active.deadline) {
      finishingMock = true;
      finishMock(true);
    } else {
      E.navigate("home");
    }
    document.addEventListener("click", function (event) {
      const close = event.target.closest("[data-close]");
      if (close) { event.preventDefault(); E.closeModal(); return; }
      const nav = event.target.closest("[data-nav]");
      if (nav) {
        event.preventDefault();
        E.navigate(nav.dataset.nav);
        return;
      }
      const actionEl = event.target.closest("[data-act]");
      if (actionEl) {
        if (actionEl.disabled) return;
        event.preventDefault();
        handleAction(actionEl.dataset.act, actionEl);
      }
    });
    document.addEventListener("keydown", onKeydown);
    document.addEventListener("keydown", function (event) {
      if ((event.key === "Enter" || event.key === " ") && event.target.matches && event.target.matches("[data-act][role=button]")) {
        event.preventDefault();
        event.target.click();
      }
    });
    window.addEventListener("pageshow", function () {
      const s = current();
      if (s && s.kind === "practice" && !s.finished && !runner.hidden) resumeTimer(s);
    });
    window.addEventListener("pagehide", function () {
      const s = current();
      if (s && s.kind === "practice" && !s.finished) pauseTimer(s);
      E.saveNow();
    });
    const modal = document.getElementById("modal");
    modal.addEventListener("click", function (event) {
      if (event.target === modal) E.closeModal();
    });
    modal.addEventListener("cancel", function (event) { event.preventDefault(); E.closeModal(); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  E.openSetup = openSetup;
  E.openMockConfig = openMockConfig;
  E.startPreset = startPreset;
  E.startSingle = startSingle;
  E.startPractice = startPractice;
  E.resumeMock = resumeMock;
  E.renderRunner = renderRunner;
  E.finishMock = finishMock;
})();
