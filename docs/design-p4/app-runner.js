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
    if (s.questionStartedAt) {
      s.qElapsed = (s.qElapsed || 0) + (Date.now() - s.questionStartedAt);
      s.questionStartedAt = null;
    }
  }
  function resumeTimer(s) {
    if (!s || s.kind === "mock" || s.finished) return;
    if (!s.activeStartedAt) s.activeStartedAt = Date.now();
    if (!s.questionStartedAt) s.questionStartedAt = Date.now();
  }
  function questionSeconds(s) {
    return Math.max(0, Math.round(((s.qElapsed || 0) + (s.questionStartedAt ? Date.now() - s.questionStartedAt : 0)) / 1000));
  }
  function resetQuestionClock(s) {
    s.qElapsed = 0;
    s.questionStartedAt = Date.now();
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
  function scopeSignature(cfg) {
    const ids = (cfg.items || []).map(function (item) { return item.qid; }).slice().sort().join(",");
    return [cfg.preset || "custom", cfg.bankId || "", cfg.mode || "practice",
      cfg.feedback || "instant", cfg.record === false ? "temp" : "record",
      cfg.planTaskId || "", ids].join("|");
  }

  function conflictFor(cfg) {
    const key = scopeSignature(cfg);
    return E.practiceSessions().find(function (s) {
      if (s.scopeKey) return s.scopeKey === key;
      return s.preset === cfg.preset && s.bankId === cfg.bankId && s.mode === cfg.mode && s.feedback === cfg.feedback;
    });
  }

  function startPractice(cfg) {
    if (!cfg.items || !cfg.items.length) { E.showToast("当前范围没有可用题目"); return; }
    const existing = cfg.force ? null : conflictFor(cfg);
    if (existing) {
      E.showModalContent({
        title: "继续上次，还是重新开始？",
        sub: "同一范围、同一作答方式还有未完成进度。",
        size: "narrow",
        body: '<div class="conflict-box"><div class="t">' + E.esc(E.PRESET_LABEL[existing.preset] || "练习") + " · " + existing.index + " / " + existing.items.length + " 题</div>" +
          '<div class="s">' + (existing.recorded ? "计入学习记录" : "本次不计入学习记录") + " · 已提交 " + existing.items.filter(function (i) { return i.submitted; }).length + " 题</div></div>",
        footer: '<button class="btn btn-ghost" data-close>取消</button><div class="grow"></div>' +
          '<button class="btn btn-secondary" data-act="conflict-new" data-id="' + existing.id + '">放弃旧进度，重新开始</button>' +
          '<button class="btn btn-primary" data-act="conflict-resume" data-id="' + existing.id + '">继续上次</button>'
      });
      E.ui._pendingConfig = cfg;
      E.ui._conflictSessionId = existing.id;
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
      qElapsed: 0,
      activeStartedAt: Date.now(),
      activeAccum: 0,
      feedback: cfg.feedback || "instant",
      timed: Boolean(cfg.timed),
      limitSec: cfg.timed ? (cfg.minutes || 15) * 60 : 0,
      record: cfg.record !== false,
      recorded: cfg.record !== false,
      scopeKey: scopeSignature(cfg),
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
      title: "放弃这次练习？",
      sub: s.recorded ? "已提交的作答会保留，没提交的进度会丢失。" : "这次不计入学习记录，可以放心放弃。",
      size: "narrow",
      body: '<div class="tiny muted">只会清掉这次没做完的进度，已经产生的作答记录不会删除。</div>',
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
    const reading = (E.state.settings && E.state.settings.reading) || { size: "m", leading: "normal", measure: "normal" };
    runner.dataset.readSize = reading.size || "m";
    runner.dataset.readLeading = reading.leading || "normal";
    runner.dataset.readMeasure = reading.measure || "normal";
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
    const note = E.state.notes[item.qid] || "";
    const cause = E.rec(item.qid).cause || "";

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
          '<div class="source"><span>' + E.esc(item.source) + "</span><span>第 " + item.version + " 版</span><span>" + E.esc(item.bank) + "</span></div></div>" +
        '<div class="feedback-tools">' +
          '<button class="tool-chip" data-act="runner-weak" aria-pressed="' + E.isWeak(E.qById(item.qid)) + '">' + E.icon("flag") + (E.isWeak(E.qById(item.qid)) ? "已标薄弱" : "标记薄弱") + "</button>" +
          '<button class="tool-chip" data-act="runner-note" data-id="' + item.qid + '">' + E.icon("note") + (note ? "笔记 · 已记" : "写笔记") + "</button>" +
          '<button class="tool-chip" data-act="runner-more" data-id="' + item.qid + '">' + E.icon("more") + "更多" + "</button>" +
          (cause ? '<span class="tiny muted">错因 · ' + E.esc(cause) + "</span>" : "") +
          (card ? '<span class="tiny muted">下次复习 ' + E.cnDate(card.due) + " · 约 " + (card.interval || Math.max(1, E.dayDiff(card.due))) + " 天后</span>" : '<span class="tiny muted">' + (item.correct ? "首次独立答对且无薄弱标记 · 不进复习" : "已加入错题复习") + "</span>") +
        "</div>" +
        (note ? '<div class="note-area tiny">' + E.icon("note") + " " + E.esc(note) + "</div>" : "") +
        (card && s.record ? '<div class="rating-row"><span class="tiny muted">这次回忆有多难？修改评级只修正本题，不会重复计一次复习。</span>' +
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
          '<button class="icon-btn" data-act="reader-prefs" aria-label="阅读设置" title="阅读设置">' + E.icon("eye") + "</button>" +
          '<button class="icon-btn" data-act="runner-help" aria-label="键盘帮助" title="键盘帮助">' + E.icon("keyboard") + "</button></div></header>" +
      '<div class="runner-body"><div class="runner-inner"><div class="q-meta">' +
        '<span class="badge">' + E.TYPE_LABEL[item.type] + '</span><span class="badge">' + E.esc(item.difficulty) + '</span><span class="badge">' + E.esc(item.chapter) + "</span>" +
        '<span class="qno">' + (s.feedback === "delayed" ? "延迟反馈" : "即时反馈") + " · " + (s.record ? "计入学习记录" : "临时测试 · 不计入") + "</span></div>" +
        '<h1 class="q-stem">' + E.esc(item.stem) + "</h1>" +
        '<div class="q-sub"><span>' + E.esc(item.bank) + '</span><span>' + E.esc(item.source) + '</span><span>第 ' + item.version + " 版</span>" +
          (item.type === "multiple" ? '<span class="warn">多选需精确匹配，少选/多选均不得分</span>' : "") + "</div>" +
        '<div class="q-options">' + options + "</div>" + feedback + "</div></div>" +
      '<footer class="runner-foot"><div class="runner-foot-inner">' +
        '<button class="btn btn-ghost btn-sm" data-act="runner-prev"' + (s.index === 0 ? " disabled" : "") + ">" + E.icon("arrow-left", "icon-sm") + "上一题</button>" +
        (!submitted ? '<button class="link-btn" data-act="runner-skip">跳过本题</button>' : "") +
        '<span class="hint"><span class="kbd">1–4</span> 选项 <span class="kbd">Enter</span> ' + (submitted ? "下一题" : "提交") + "</span>" +
        '<span class="spacer"></span><div class="f-actions">' +
          '<button class="tool-chip" data-act="runner-card" title="答题卡" aria-label="答题卡">' + E.icon("list") + "答题卡</button>" +
          '<button class="tool-chip" data-act="runner-note" data-id="' + item.qid + '" title="笔记" aria-label="笔记">' + E.icon("note") + (note ? "笔记" : "笔记") + "</button>" +
          '<button class="tool-chip" data-act="runner-flag" aria-pressed="' + item.flagged + '" title="标记" aria-label="标记">' + E.icon("flag") + (item.flagged ? "已标记" : "标记") + "</button>" +
          (!submitted ? '<button class="btn btn-primary" data-act="runner-submit"' + (chosen.length ? "" : " disabled") + ">" + (s.feedback === "delayed" ? "提交并下一题" : "提交答案") + "</button>"
            : '<button class="btn btn-primary" data-act="runner-next">' + (isLast ? "完成练习" : "下一题") + "</button>") +
        "</div></div></footer>";
  }

  function openReaderPrefs() {
    const rd = (E.state.settings && E.state.settings.reading) || { size: "m", leading: "normal", measure: "normal" };
    const groups = [
      { key: "size", label: "字号", note: "长题干和解析会一起缩放。", opts: [["s", "小"], ["m", "标准"], ["l", "大"]] },
      { key: "leading", label: "行距", note: "材料题和长解析更需要行距。", opts: [["tight", "紧凑"], ["normal", "标准"], ["loose", "宽松"]] },
      { key: "measure", label: "阅读宽度", note: "宽屏时限制行宽，避免一行太长。", opts: [["narrow", "窄"], ["normal", "标准"], ["wide", "宽"]] }
    ];
    E.showModalContent({
      title: "阅读设置",
      sub: "只影响答题和背题界面，立即生效并保存在本机。",
      size: "narrow",
      body: groups.map(function (g) {
        return '<div class="field"><div class="row" style="justify-content:space-between"><span class="field-label">' + g.label + '</span><span class="tiny muted">' + g.note + "</span></div>" +
          '<div class="seg" role="group" aria-label="' + g.label + '">' + g.opts.map(function (o) {
            return '<button data-act="reader-pref" data-key="' + g.key + '" data-value="' + o[0] + '" aria-pressed="' + (rd[g.key] === o[0]) + '">' + o[1] + "</button>";
          }).join("") + "</div></div>";
      }).join(""),
      footer: '<button class="btn btn-ghost" data-act="reader-pref-reset">恢复默认</button><div class="grow"></div><button class="btn btn-primary" data-close>完成</button>'
    });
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
    item.skipped = false;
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
    item.elapsed = Math.max(1, questionSeconds(s));
    s.qElapsed = 0;
    s.questionStartedAt = Date.now();
    item.correct = sameSet(item.chosen, item.answer);
    item.submitted = true;
    item.skipped = false;
    if (s.record && s.mode === "practice") {
      const at = E.recordAttempt(item.qid, item.correct, {
        chosen: item.chosen.slice(),
        elapsed: item.elapsed,
        mode: "practice",
        sessionId: s.id
      });
      item.attemptId = at ? at.id : null;
      item.rated = null;
    }
    E.saveNow();
    if (s.feedback === "delayed") {
      E.showToast("已提交，完成练习后统一复盘");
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
    resetQuestionClock(s);
    E.save();
    renderRunner();
  }

  function prevPractice() {
    const s = current();
    if (!s || s.index === 0) return;
    s.index -= 1;
    resetQuestionClock(s);
    E.save();
    renderRunner();
  }

  function skipCurrent() {
    const s = current();
    if (!s) return;
    const item = s.items[s.index];
    if (item.submitted) return;
    item.skipped = true;
    item.elapsed = Math.max(1, questionSeconds(s));
    E.saveNow();
    if (s.index >= s.items.length - 1) finishPractice(false);
    else { s.index += 1; resetQuestionClock(s); E.save(); renderRunner(); }
  }

  function flagCurrent() {
    const s = current();
    if (!s) return;
    const item = s.items[s.index];
    item.flagged = !item.flagged;
    E.save();
    renderRunner();
  }

  function openMoreActions(qid) {
    const q = E.qById(qid);
    if (!q) return;
    const r = E.rec(qid);
    E.showModalContent({
      title: "更多操作",
      sub: "只作用于本题；本轮题目内容仍按开题时的版本显示。",
      size: "narrow",
      body: '<div class="more-actions">' +
        (r.cause ? "" : '<button class="more-row" data-act="runner-cause" data-id="' + qid + '"><span class="t">记录错因</span><span class="s">概念不清、审题偏差、记忆混淆或粗心</span></button>') +
        (r.cause ? '<button class="more-row" data-act="runner-cause" data-id="' + qid + '"><span class="t">修改错因</span><span class="s">当前：' + E.esc(r.cause) + "</span></button>" : "") +
        '<button class="more-row" data-act="runner-exclude" data-id="' + qid + '"><span class="t">' + (E.isExcluded(q) ? "恢复本题" : "排除本题") + '</span><span class="s">' + (E.isExcluded(q) ? "重新加入练习和复习" : "不再出现在新练习和复习中，历史保留") + "</span></button>" +
        '<button class="more-row" data-act="runner-edit" data-id="' + qid + '"><span class="t">编辑题目</span><span class="s">修正题干、选项或答案；下一轮生效</span></button>' +
        '<button class="more-row" data-act="runner-ai"><span class="t">AI 讲解</span><span class="s">当前未接入，暂不可用</span></button>' +
        "</div>",
      footer: '<button class="btn btn-secondary" data-close>关闭</button>'
    });
  }

  function openCausePicker(qid) {
    const r = E.rec(qid);
    const causes = ["概念不清", "审题偏差", "记忆混淆", "粗心"];
    E.showModalContent({
      title: "这题错在哪",
      sub: "错因只保存在本机，用来复盘；不改变判分与复习安排。",
      size: "narrow",
      body: '<div class="cause-grid">' + causes.map(function (c) {
        return '<button class="cause-chip" data-act="runner-cause-set" data-id="' + qid + '" data-cause="' + c + '" aria-pressed="' + (r.cause === c) + '">' + c + "</button>";
      }).join("") + "</div>" +
        (r.cause ? '<button class="link-btn" style="margin-top:12px" data-act="runner-cause-clear" data-id="' + qid + '">清除错因</button>' : ""),
      footer: '<button class="btn btn-secondary" data-close>取消</button>'
    });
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
    if (s.record && submitted.length) {
      E.state.practiceHistory.unshift({
        id: s.id,
        title: s.title,
        date: (function (t) { const d = new Date(t); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })(s.startedAt),
        total: submitted.length,
        correct: correct,
        answered: submitted.length,
        durationSec: s.durationSec,
        recorded: true,
        preset: s.preset,
        bankId: s.bankId || null,
        planTaskId: s.planTaskId || null,
        items: s.items.map(function (i) {
          return {
            qid: i.qid,
            type: i.type,
            chapter: i.chapter,
            stem: i.stem,
            options: i.options,
            answer: i.answer.slice(),
            chosen: i.chosen.slice(),
            correct: Boolean(i.correct),
            submitted: Boolean(i.submitted),
            skipped: Boolean(i.skipped),
            flagged: Boolean(i.flagged),
            elapsed: i.elapsed || 0,
            explanation: i.explanation || ""
          };
        })
      });
      if (s.preset === "sequential" && s.bankId) {
        E.markSequentialDone(s.bankId, submitted.map(function (i) { return i.qid; }));
      }
      E.applyLearningToPlan({
        preset: s.preset,
        recorded: true,
        sessionId: s.id,
        taskId: s.planTaskId || null,
        bankId: s.bankId || null,
        count: submitted.length,
        seconds: s.durationSec
      });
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
    const recall = E.state.settings.reciteRecall !== false;
    const revealed = !recall || Boolean(item.revealed);
    const options = item.options.map(function (o) {
      return '<div class="option' + (revealed && item.answer.indexOf(o.key) !== -1 ? " is-correct" : "") + '"><span class="key">' + o.key + "</span><span>" + E.esc(o.text) + "</span>" +
        (revealed && item.answer.indexOf(o.key) !== -1 ? '<span class="mark mark-ok">' + E.icon("check") + "</span>" : "") + "</div>";
    }).join("");
    runner.innerHTML =
      '<header class="runner-head"><button class="exit" data-act="runner-exit">' + E.icon("chevron-left", "icon-sm") + "退出</button>" +
        '<div class="runner-progress"><span class="count"><b>' + (s.index + 1) + "</b> / " + s.items.length + "</span>" +
          '<div class="seg-progress">' + s.items.map(function (it, i) {
            return '<i class="' + (it.readDone ? "is-done" : i === s.index ? "is-now" : "") + '"></i>';
          }).join("") + '</div><span class="count tiny">已读 ' + readCount + "</span></div>" +
        '<div class="r-tools"><div class="seg seg-mini" role="group" aria-label="背题方式">' +
          '<button data-act="recite-mode" data-mode="recall" aria-pressed="' + recall + '">先回忆</button>' +
          '<button data-act="recite-mode" data-mode="read" aria-pressed="' + (!recall) + '">直接看</button></div>' +
          '<button class="icon-btn" data-act="reader-prefs" aria-label="阅读设置" title="阅读设置">' + E.icon("eye") + "</button></div></header>" +
      '<div class="runner-body"><div class="runner-inner"><div class="q-meta">' +
        '<span class="badge">' + E.TYPE_LABEL[item.type] + '</span><span class="badge">' + E.esc(item.chapter) + '</span>' +
        '<span class="qno">只记录读到哪，不算作答成绩</span></div>' +
        '<h1 class="q-stem">' + E.esc(item.stem) + "</h1>" +
        '<div class="q-sub"><span>' + E.esc(item.bank) + '</span><span>' + E.esc(item.source) + '</span><span>第 ' + item.version + " 版</span></div>" +
        '<div class="q-options">' + options + "</div>" +
        (revealed
          ? '<div class="recite-box"><div class="t">标准答案</div><div class="ans">' + item.answer.join("") + "</div>" +
            '<div class="ex">' + (item.explanation ? E.esc(item.explanation) : "（本题缺解析）") + "</div></div>"
          : '<div class="recall-box"><div class="t">先在心里回答，再看答案</div><p>回忆能想起来，比直接读一遍更容易记住。想好后点下面的“查看答案”。</p></div>') +
        "</div></div>" +
      '<footer class="runner-foot"><div class="runner-foot-inner">' +
        '<button class="btn btn-ghost btn-sm" data-act="recite-prev"' + (s.index === 0 ? " disabled" : "") + ">" + E.icon("arrow-left", "icon-sm") + "上一题</button>" +
        '<span class="hint"><span class="kbd">→</span> ' + (revealed ? "标记已读并下一题" : "先看答案") + " · <span class=\"kbd\">←</span> 返回</span>" +
        '<span class="spacer"></span><div class="f-actions">' +
          '<button class="tool-chip" data-act="runner-weak" aria-pressed="' + E.isWeak(E.qById(item.qid)) + '">' + E.icon("flag") + (E.isWeak(E.qById(item.qid)) ? "已标薄弱" : "标记薄弱") + "</button>" +
          '<button class="link-btn" data-act="recite-skip">跳过</button>' +
          (revealed
            ? '<button class="btn btn-primary" data-act="recite-next">' + (isLast ? "标记已读并完成" : "记住了，下一题") + "</button>"
            : '<button class="btn btn-primary" data-act="recite-reveal">查看答案</button>') +
        "</div></div></footer>";
  }

  function reciteNext() {
    const s = current();
    if (!s || s.mode !== "recite") return;
    const item = s.items[s.index];
    const recall = E.state.settings.reciteRecall !== false;
    if (recall && !item.revealed) { E.showToast("先查看标准答案，再确认记住"); return; }
    if (!item.readDone) {
      item.readDone = true;
      E.markRead(item.qid);
    }
    if (s.index >= s.items.length - 1) { finishRecite(); return; }
    s.index += 1;
    E.save();
    renderRunner();
  }

  function reciteReveal() {
    const s = current();
    if (!s || s.mode !== "recite") return;
    const item = s.items[s.index];
    item.revealed = true;
    E.saveNow();
    renderRunner();
  }

  function recitePrev() {
    const s = current();
    if (!s || s.index === 0) return;
    s.index -= 1;
    E.save();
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
    if (!bank) return [];
    const pools = bank.chapters.map(function (c) {
      return E.shuffle(E.state.questions.filter(function (q) {
        return q.bankId === bankId && q.chapterId === c.id && !E.isExcluded(q);
      }));
    });
    const total = pools.reduce(function (sum, pool) { return sum + pool.length; }, 0);
    const chosen = [];
    const seen = new Set();
    pools.forEach(function (pool) {
      const quota = Math.max(pool.length ? 1 : 0, Math.round(count * pool.length / Math.max(1, total)));
      pool.slice(0, quota).forEach(function (q) {
        if (chosen.length < count && !seen.has(q.id)) { chosen.push(q); seen.add(q.id); }
      });
    });
    const rest = E.shuffle(E.state.questions.filter(function (q) {
      return q.bankId === bankId && !E.isExcluded(q) && !seen.has(q.id);
    }));
    for (let i = 0; i < rest.length && chosen.length < count; i += 1) chosen.push(rest[i]);
    return E.shuffle(chosen);
  }

  function paperKind(paper) {
    return paper === "quick" ? "quick" : paper === "retry" ? "retry" : paper === "retry-same" ? "retry-same" : paper === "custom" ? "custom" : "fixed";
  }
  function kindLabel(kind) {
    return { fixed: "全真模拟", quick: "快速测评", retry: "错题再练", "retry-same": "原卷重考", custom: "自定义试卷" }[kind] || "模考";
  }

  function openMockConfig(paper, planTaskId) {
    const active = E.activeMock();
    const goal = E.state.goal;
    const bank = E.bankById(goal.bankId);
    let count = paper === "quick" ? 10 : 20;
    let minutes = paper === "quick" ? 10 : 20;
    let title = paper === "quick" ? "快速测评 · 10 题" : paper === "retry" ? "错题再练 · 独立作答" : "全真模拟 · 20 题";
    let pool = null;
    if (paper === "retry") {
      pool = E.reviewSets().wrong.filter(function (q) { return q.bankId === goal.bankId; }).slice(0, 20);
      count = Math.min(pool.length, 20);
      minutes = Math.max(5, count);
      title = "错题再练 · " + count + " 题";
    }
    const available = E.state.questions.filter(function (q) { return q.bankId === bank.id && !E.isExcluded(q); }).length;
    if (paper === "custom") {
      count = Math.min(20, available);
      minutes = Math.max(5, count);
      title = "自定义试卷";
    }
    if (paper !== "retry" && paper !== "custom" && available < count) {
      E.showModalContent({
        title: "题目数量不足",
        sub: "只从当前目标题库选题。",
        size: "narrow",
        body: '<div class="tiny muted">' + E.esc(bank.name) + " 当前可用 " + available + " 题，本次需要 " + count + " 题。请先补充题目，或改为快速测评。</div>",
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
    if (paper === "custom") {
      if (available < 5) { E.showToast("当前可用题目不足 5 题，无法组自定义试卷"); return; }
      E.showModalContent({
        title: "自定义试卷",
        sub: "从当前目标题库抽题；开考后限时按真实时间计算，退出不暂停。",
        size: "narrow",
        body: '<div class="mock-custom-grid">' +
          '<label class="field"><span class="field-label">题量</span><input class="input" id="mockCustomCount" type="number" min="5" max="' + available + '" step="1" value="' + count + '"><span class="hint">可用 ' + available + ' 题，最少 5 题</span></label>' +
          '<label class="field"><span class="field-label">限时（分钟）</span><input class="input" id="mockCustomMinutes" type="number" min="5" max="180" step="5" value="' + minutes + '"><span class="hint">5–180 分钟，按真实时间倒计时</span></label>' +
          "</div>" +
          '<div class="note" style="margin-top:12px">' + E.icon("alert") + "<span>自定义试卷用于按自己的节奏检验，成绩单独记录，不计入全真趋势；是否加入日常复习由下方开关决定。</span></div>" +
          '<div class="field" style="margin-top:14px"><label class="switch-row"><span><span class="t">同时加入复习</span><span class="s">默认关闭：本次只生成成绩报告，不改动日常复习安排</span></span><button class="switch" id="mockRecord" role="switch" aria-checked="false" aria-label="同时加入复习"></button></label></div>',
        footer: '<div class="grow tiny muted">题量与时长开考后不可更改</div>' +
          '<button class="btn btn-secondary" data-close>取消</button>' +
          '<button class="btn btn-primary" data-act="mock-confirm-start" data-paper="custom">开始考试</button>',
        onMount: function (node) {
          const btn = node.querySelector("#mockRecord");
          btn.addEventListener("click", function () {
            const next = btn.getAttribute("aria-checked") !== "true";
            btn.setAttribute("aria-checked", String(next));
          });
        }
      });
      return;
    }
    E.showModalContent({
      title: "确认开考 · " + title,
      sub: "开考后题目和标准答案按当时的版本保存；限时按真实时间计算，退出不暂停。",
      size: "narrow",
      body: '<div class="scope-summary"><span>题库 <b>' + E.esc(bank.short) + "</b></span><span>题量 <b>" + count + "</b></span><span>限时 <b>" + minutes + " 分钟</b></span><span>及格 <b>" + goal.pass + "</b></span></div>" +
        '<div class="field" style="margin-top:14px"><label class="switch-row"><span><span class="t">同时加入复习</span><span class="s">默认关闭：本次只生成成绩报告，不改动日常复习安排</span></span><button class="switch" id="mockRecord" role="switch" aria-checked="false" aria-label="同时加入复习"></button></label></div>' +
        '<div class="note">' + E.icon("clock") + "<span>开始后倒计时立即生效；刷新或退出后再次进入，剩余时间按真实时间计算。</span></div>",
      footer: '<div class="grow tiny muted">' + (planTaskId ? "完成本卷会自动抵扣计划任务" : "这次成绩会计入报告和模考趋势") + "</div>" +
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

  function startMock(paper, planTaskId, record, custom) {
    const goal = E.state.goal;
    const bankId = goal.bankId;
    let qs;
    let minutes;
    let title;
    const kind = paperKind(paper);
    if (paper === "retry") {
      qs = E.reviewSets().wrong.filter(function (q) { return q.bankId === bankId; }).slice(0, 20);
      minutes = Math.max(5, qs.length);
      title = "错题再练 · " + qs.length + " 题";
    } else if (paper === "quick") {
      qs = pickPaper(bankId, 10);
      minutes = 10;
      title = "快速测评 · " + qs.length + " 题";
    } else if (paper === "custom") {
      const available = E.state.questions.filter(function (q) { return q.bankId === bankId && !E.isExcluded(q); }).length;
      const want = Math.max(5, Math.min(100, Math.round(Number(custom && custom.count) || 20)));
      qs = pickPaper(bankId, Math.min(want, available));
      minutes = Math.max(5, Math.min(180, Math.round(Number(custom && custom.minutes) || qs.length)));
      title = "自定义试卷 · " + qs.length + " 题 · " + minutes + " 分钟";
    } else {
      qs = pickPaper(bankId, 20);
      minutes = 20;
      title = "全真模拟 · " + qs.length + " 题";
    }
    if (!qs.length) { E.showToast("没有可用题目"); return; }
    const items = qs.map(function (q) {
      const s = snapshotOf(q);
      return Object.assign(s, { chosen: [], flagged: false, spent: 0 });
    });
    const s = {
      id: "mock-" + Date.now(),
      kind: "mock",
      paperKind: kind,
      mode: "mock",
      preset: paper,
      title: title,
      bankId: bankId,
      items: items,
      index: 0,
      startedAt: Date.now(),
      itemStartedAt: Date.now(),
      deadline: Date.now() + minutes * 60000,
      durationSec: minutes * 60,
      pass: goal.pass,
      target: goal.target,
      record: Boolean(record),
      countsForTrend: kind === "fixed" || kind === "quick",
      representative: kind === "fixed",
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
        chosen: [], flagged: false, spent: 0
      };
    });
    const limitSec = rec.limitSec || rec.durationSec || Math.max(5, rec.items.length) * 60;
    const s = {
      id: "mock-" + Date.now(),
      kind: "mock", paperKind: "retry-same", mode: "mock", preset: "retry-same",
      title: "原卷重考 · " + rec.title,
      bankId: rec.bankId, items: items, index: 0,
      startedAt: Date.now(), itemStartedAt: Date.now(), deadline: Date.now() + limitSec * 1000,
      durationSec: limitSec, pass: rec.pass, target: rec.target,
      record: false, countsForTrend: false, representative: false,
      planTaskId: null, sourceId: rec.id, finished: false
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

  function ensureMockTime(s) {
    if (!s) return false;
    if (Date.now() >= s.deadline) {
      if (!finishingMock) {
        finishingMock = true;
        finishMock(true);
      }
      return false;
    }
    return true;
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
        '<div class="r-tools"><span class="badge">' + kindLabel(s.paperKind || "fixed") + '</span><span class="timer-pill" id="runnerTimer">' + timerText(s) + "</span></div></header>" +
      '<div class="runner-body"><div class="mock-runner-grid"><div class="runner-inner">' +
        '<div class="q-meta"><span class="badge">' + E.TYPE_LABEL[item.type] + '</span><span class="badge">' + E.esc(item.chapter) + '</span><span class="qno">第 ' + (s.index + 1) + " 题 · 独立作答 · 不显示答案</span></div>" +
        '<h1 class="q-stem">' + E.esc(item.stem) + "</h1>" +
        '<div class="q-sub"><span>' + E.esc(item.bank) + '</span><span>第 ' + item.version + ' 版</span>' + (item.type === "multiple" ? '<span class="warn">多选须与标准答案完全一致</span>' : "") + "</div>" +
        '<div class="q-options">' + options + "</div></div>" +
        '<aside class="mock-card-panel"><div class="section-title">答题卡</div>' +
          '<div class="tiny muted">已答 ' + answered + " · 未答 " + (s.items.length - answered) + " · 标记 " + flagged + "</div>" +
          '<div class="card-grid">' + card + "</div>" +
          '<div class="card-legend"><span class="key"><i style="background:var(--accent)"></i>当前</span><span class="key"><i style="background:var(--surface3)"></i>未答</span><span class="key"><i style="background:var(--surface2)"></i>已答</span><span class="key"><i style="background:var(--flag);border-radius:50%"></i>标记</span></div>' +
          '<button class="btn btn-primary" data-act="mock-submit" style="width:100%;margin-top:16px">交卷</button>' +
          '<div class="tiny muted" style="margin-top:8px">未答题按 0 分计，不算答错。</div>' +
        "</aside></div></div>" +
      '<footer class="runner-foot"><div class="runner-foot-inner">' +
        '<button class="btn btn-ghost btn-sm" data-act="mock-prev"' + (s.index === 0 ? " disabled" : "") + ">" + E.icon("arrow-left", "icon-sm") + "上一题</button>" +
        '<span class="hint"><span class="kbd">1–4</span> 选项 <span class="kbd">← →</span> 切题 <span class="kbd">F</span> 标记</span>' +
        '<span class="spacer"></span><div class="f-actions">' +
          '<button class="tool-chip mock-card-toggle" data-act="mock-card-toggle" title="答题卡" aria-label="答题卡">' + E.icon("list") + "答题卡</button>" +
          '<button class="tool-chip" data-act="mock-flag" aria-pressed="' + item.flagged + '" title="标记" aria-label="标记">' + E.icon("flag") + (item.flagged ? "已标记" : "标记") + "</button>" +
          (s.index < s.items.length - 1 ? '<button class="btn btn-primary" data-act="mock-next">下一题</button>' : '<button class="btn btn-primary" data-act="mock-submit">检查并交卷</button>') +
        "</div></div></footer>";
  }

  function mockSelect(key) {
    const s = E.activeMock();
    if (!s || !ensureMockTime(s)) return;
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
    if (!s || !ensureMockTime(s)) return;
    const currentItem = s.items[s.index];
    if (currentItem && s.itemStartedAt) currentItem.spent = (currentItem.spent || 0) + Math.round((Date.now() - s.itemStartedAt) / 1000);
    s.itemStartedAt = Date.now();
    s.index = Math.max(0, Math.min(s.items.length - 1, index));
    E.save();
    renderRunner();
  }

  function submitMock() {
    const s = E.activeMock();
    if (!s || !ensureMockTime(s)) return;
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
    const durationSec = auto ? Math.min(actual || limit, limit) : Math.min(actual, limit + 5);
    const currentItem = s.items[s.index];
    if (currentItem && s.itemStartedAt) currentItem.spent = (currentItem.spent || 0) + Math.max(0, Math.round((Date.now() - s.itemStartedAt) / 1000));
    const items = s.items.map(function (item) {
      const answered = Boolean(item.chosen && item.chosen.length);
      const correct = answered && sameSet(item.chosen, item.answer);
      return {
        qid: item.qid, stem: item.stem, type: item.type,
        options: item.options.map(function (o) { return { key: o.key, text: o.text }; }),
        answer: item.answer.slice(), explanation: item.explanation,
        chapter: item.chapter, bank: item.bank, source: item.source,
        version: item.version, difficulty: item.difficulty,
        chosen: (item.chosen || []).slice(), correct: correct,
        answered: answered, spent: item.spent || 0
      };
    });
    const correctCount = items.filter(function (i) { return i.correct; }).length;
    const answeredCount = items.filter(function (i) { return i.answered; }).length;
    const sectionsMap = {};
    items.forEach(function (item) {
      if (!sectionsMap[item.chapter]) sectionsMap[item.chapter] = { name: item.chapter, count: 0, correct: 0 };
      sectionsMap[item.chapter].count += 1;
      if (item.correct) sectionsMap[item.chapter].correct += 1;
    });
    const kind = s.paperKind || paperKind(s.preset);
    const record = {
      id: "mock-" + Date.now(),
      title: s.title,
      kind: kind,
      kindLabel: kindLabel(kind),
      countsForTrend: s.countsForTrend !== false,
      representative: Boolean(s.representative),
      sourceId: s.sourceId || null,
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
      limitSec: limit,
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
      items.filter(function (item) { return item.answered; }).forEach(function (item) {
        E.recordAttempt(item.qid, item.correct, {
          chosen: item.chosen,
          elapsed: item.spent || Math.round(durationSec / Math.max(1, answeredCount)),
          mode: "mock",
          sessionId: record.id
        });
      });
    }
    if (s.record && answeredCount) {
      E.applyLearningToPlan({
        preset: kind,
        recorded: true,
        sessionId: record.id,
        taskId: s.planTaskId || null,
        bankId: s.bankId || null,
        count: answeredCount,
        seconds: durationSec
      });
    }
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
      sub: "放弃不会生成报告，也不会计入成绩趋势。",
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
        '<p>' + (isRecite ? "快速背题只记录读到哪，不计入正确率，也不进入复习。" : s.record ? "本次作答已记入学习记录；答错和标记薄弱的题会进入复习。" : "这是临时测试：作答、错题和复习安排都不会改变。") + "</p></div>" +
        (isRecite ? '<div class="segmented-summary"><div class="summary-cell"><b>' + readCount + "</b><span>已读题目</span></div><div class=\"summary-cell\"><b>" + (s.items.length - readCount) + "</b><span>未读</span></div><div class=\"summary-cell\"><b>" + E.minutesText(duration) + "</b><span>阅读用时</span></div></div>"
          : '<div class="segmented-summary"><div class="summary-cell"><b>' + submitted.length + " / " + s.items.length + "</b><span>已提交 / 总题</span></div>" +
            '<div class="summary-cell"><b>' + (submitted.length ? Math.round((correct / submitted.length) * 100) : 0) + "%</b><span>本次正确率</span></div>" +
            '<div class="summary-cell"><b>' + skipped + "</b><span>跳过</span></div>" +
            '<div class="summary-cell"><b>' + E.minutesText(duration) + "</b><span>真实用时</span></div></div>") +
        '<div class="row wrap" style="justify-content:space-between"><span class="tiny muted">' + (s.planTaskId ? "已联动完成计划任务 · " : "") + (s.record ? "题目按开始时的版本保存，之后改题不影响这次结果</span>" : "本次不计入学习记录，题目仍按开始时的版本判分</span>") +
          '<span class="row">' +
          (isRecite
            ? '<button class="btn btn-secondary" data-act="summary-to-practice">改为独立作答这组题</button>'
            : '<button class="btn btn-secondary" data-act="summary-to-recite">把这组题转成背题</button>') +
          '<button class="btn btn-secondary" data-act="summary-home">返回首页</button>' +
          (wrongItems.length ? '<button class="btn btn-secondary" data-act="summary-retry-wrong">再练错题 · ' + wrongItems.length + "</button>" : "") +
          '<button class="btn btn-primary" data-act="summary-done">完成</button></span></div>' +
        '<div class="tiny muted" style="margin-top:6px">' + (isRecite
          ? "改为独立作答会重新计分，并写入学习记录；背题阶段的阅读进度不算成绩。"
          : "转成背题只读题与解析，不写入作答、错题或复习安排。") + "</div>" +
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
      const phaseLock = E.dayDiff(E.state.goal.date) >= 0 && E.dayDiff(E.state.goal.date) <= 7;
      const rec = E.recommendedPlan(E.ui.homeBudget || (E.state.plan ? E.state.plan.budget : 45), E.state.goal.bankId, { noNew: phaseLock });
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
      sub: "先确认范围、题量、反馈和计时；从推荐或复习进入时，范围已经选好。",
      size: "wide",
      body:
        '<div class="setup-section"><div class="sec-label"><span>练习类型</span><span>切换类型会重置范围</span></div><div class="preset-rail">' +
          presets.map(function (p) { return '<button class="chip" data-setup-preset="' + p[0] + '" aria-pressed="' + (preset === p[0]) + '">' + p[1] + "</button>"; }).join("") + "</div></div>" +
        '<div class="setup-section"><div class="sec-label"><span>范围</span><span id="setupPoolNote">按当前题库和筛选选题</span></div>' +
          '<div class="setup-grid">' +
            '<label class="field"><span class="field-label">题库</span><select class="select" id="setupBank">' + (preset === "due" || preset === "wrong" || preset === "weak" ? '<option value="all">全部题库（复习集合）</option>' : "") + bankOptions + "</select></label>" +
            '<label class="field"><span class="field-label">章节</span><select class="select" id="setupChapter"><option value="all">全部章节</option></select></label>' +
            '<label class="field"><span class="field-label">题型</span><select class="select" id="setupType"><option value="all">全部题型</option><option value="single">单选</option><option value="multiple">多选</option><option value="judge">判断</option></select></label>' +
            '<label class="field"><span class="field-label">难度</span><select class="select" id="setupDifficulty"><option value="all">全部难度</option><option value="简单">简单</option><option value="中等">中等</option><option value="较难">较难</option></select></label>' +
            '<label class="field"><span class="field-label">数量</span><select class="select" id="setupCount">' + Array.from(new Set([5, 10, 15, 20, 30, Math.max(1, Math.min(50, cfg.count))])).sort(function (a, b) { return a - b; }).map(function (n) { return '<option value="' + n + '"' + (n === cfg.count ? " selected" : "") + ">" + n + " 题</option>"; }).join("") + "</select></label>" +
            '<label class="field"><span class="field-label">顺序</span><select class="select" id="setupOrder"><option value="recommended">到期 → 错题 → 薄弱 → 新题</option><option value="sequential">题库顺序</option><option value="random">随机</option></select></label>' +
          "</div></div>" +
        '<div class="setup-section"><div class="sec-label"><span>作答方式</span><span>单选和判断可直接点选</span></div>' +
          '<div class="setup-grid">' +
            '<div class="field"><span class="field-label">模式</span><div class="seg" role="group" aria-label="作答模式"><button data-setup-mode="practice" aria-pressed="' + (cfg.mode === "practice") + '">独立作答</button><button data-setup-mode="recite" aria-pressed="' + (cfg.mode === "recite") + '">快速背题</button></div></div>' +
            '<div class="field"><span class="field-label">反馈</span><div class="seg" role="group" aria-label="反馈方式"><button data-setup-feedback="instant" aria-pressed="true">即时反馈</button><button data-setup-feedback="delayed" aria-pressed="false">延迟反馈</button></div></div>' +
          "</div>" +
          '<label class="switch-row"><span><span class="t">限时练习</span><span class="s">只计算实际作答时间，退出会暂停</span></span><button class="switch" id="setupTimed" role="switch" aria-checked="false" aria-label="限时练习"></button></label>' +
          '<div class="row" id="setupMinutesRow" hidden><span class="tiny muted">限时</span><select class="select" id="setupMinutes" style="width:120px"><option value="10">10 分钟</option><option value="15" selected>15 分钟</option><option value="20">20 分钟</option><option value="30">30 分钟</option></select></div>' +
          '<label class="switch-row"><span><span class="t">计入学习记录</span><span class="s">关闭后为临时测试：不记错题、不进入复习、不计正确率</span></span><button class="switch" id="setupRecord" role="switch" aria-checked="true" aria-label="计入学习记录"></button></label>' +
        "</div>" +
        '<div class="scope-summary" id="setupSummary"></div>' +
        '<div class="tiny muted" style="margin-top:8px">调整范围后，会按到期、错题、薄弱、新题的顺序重新选题。</div>',
      footer: '<div class="grow"><span class="tiny muted" id="setupModeNote">开始后题目内容固定，之后改题库不影响本次判分。</span></div>' +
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
        function readControls(dirty, keepLock) {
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
          if (dirty && !keepLock) { c.locked = false; c.qids = null; }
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
          node.querySelector("#setupModeNote").textContent = c.mode === "recite" ? "快速背题只记录读到哪，不计入正确率。" : "开始后题目内容固定，之后改题库不影响本次判分。";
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
        node.querySelector("#setupBank").addEventListener("change", function () { refreshChapters(); readControls(true, false); });
        ["#setupChapter", "#setupType", "#setupDifficulty", "#setupOrder"].forEach(function (sel) {
          node.querySelector(sel).addEventListener("change", function () { readControls(true, false); });
        });
        ["#setupCount", "#setupMinutes"].forEach(function (sel) {
          node.querySelector(sel).addEventListener("change", function () { readControls(true, true); });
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
    if (opts.qids && opts.qids.length) {
      const items = opts.qids.map(function (id) { return E.qById(id); }).filter(Boolean).map(itemFromQuestion);
      if (!items.length) { E.showToast("当前范围没有可用题目"); return; }
      startPractice({
        preset: preset, bankId: opts.bankId || (items[0] && items[0].bankId) || E.state.goal.bankId,
        items: items, mode: "practice", feedback: "instant", record: true,
        title: (E.PRESET_LABEL[preset] || "练习") + " · " + items.length + " 题",
        planTaskId: opts.planTaskId
      });
      return;
    }
    if (preset === "today") {
      const phaseLock = E.dayDiff(E.state.goal.date) >= 0 && E.dayDiff(E.state.goal.date) <= 7;
      const rec = E.recommendedPlan(E.ui.homeBudget || (E.state.plan ? E.state.plan.budget : 45), E.state.goal.bankId, { noNew: phaseLock });
      const qids = opts.count ? rec.qids.slice(0, opts.count) : rec.qids;
      if (!qids.length) { E.showToast("当前没有可推荐的题目"); return; }
      const items = qids.map(function (id) { return itemFromQuestion(E.qById(id)); });
      startPractice({ preset: "today", bankId: E.state.goal.bankId, items: items, mode: "practice", feedback: "instant", record: true, title: "今日推荐 · " + items.length + " 题", planTaskId: opts.planTaskId });
      return;
    }
    if (preset === "sequential") {
      const seq = E.seqInfo(E.state.goal.bankId);
      if (!seq.list.length) { E.showToast("本题库已按顺序完成一轮"); return; }
      const items = seq.list.slice(0, opts.count || Math.min(100, seq.list.length)).map(function (q) { return itemFromQuestion(q); });
      startPractice({ preset: "sequential", bankId: E.state.goal.bankId, items: items, mode: "practice", feedback: "instant", record: true, title: "顺序通刷 · " + items.length + " 题 · 连续", planTaskId: opts.planTaskId });
      return;
    }
    if (preset === "due" || preset === "wrong" || preset === "weak") {
      const goalBank = E.state.goal.bankId;
      const sets = E.reviewSets();
      const list = (sets[preset] || []).filter(function (q) { return q.bankId === goalBank; }).slice(0, opts.count || 20);
      if (!list.length) { E.showToast("这个集合现在是空的"); return; }
      const items = list.map(function (q) { return itemFromQuestion(q); });
      startPractice({ preset: preset, bankId: goalBank, items: items, mode: "practice", feedback: "instant", record: true, title: (E.PRESET_LABEL[preset] || "复习") + " · " + items.length + " 题", planTaskId: opts.planTaskId });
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
        (s.record ? "" : '<div class="inline-warn" style="margin-top:12px">' + E.icon("alert") + "<span>本次不计入学习记录；退出后进度仍会保留。</span></div>"),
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

  function visibleReviewList(tab) {
    const sets = E.reviewSets();
    let list = (sets[tab] || []).slice();
    const query = (E.ui.reviewQuery || "").trim();
    const bankId = E.ui.reviewBank || "all";
    if (query) list = list.filter(function (q) { return q.stem.indexOf(query) !== -1; });
    if (bankId !== "all") list = list.filter(function (q) { return q.bankId === bankId; });
    return list;
  }

  function selectedVisible(tab) {
    const visible = new Set(visibleReviewList(tab).map(function (q) { return q.id; }));
    return Array.from(E.ui.reviewSel).filter(function (id) { return visible.has(id); });
  }

  function handleAction(action, el) {
    const id = el.dataset.id;
    switch (action) {
      case "collapse": {
        const app = document.getElementById("app");
        app.classList.toggle("is-collapsed");
        break;
      }
      case "open-settings": E.openSettings(); break;
      case "edit-goal": E.openGoalEditor(); break;
      case "goal-save": E.saveGoalFromModal(); break;
      case "open-search": E.openSearch(); break;
      case "nav": E.navigate(el.dataset.id); break;
      case "start-today": startPreset("today"); break;
      case "start-today-setup": openSetup("today"); break;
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
          body: '<div class="tiny muted">重置后从本题库第一题重新推进；已作答记录、错题与复习安排不受影响。</div>',
          footer: '<button class="btn btn-secondary" data-close>取消</button><div class="grow"></div><button class="btn btn-primary" data-act="seq-reset-confirm">重新开始</button>'
        });
        break;
      case "seq-reset-confirm":
        E.resetSequential(E.state.goal.bankId); E.closeModal(); E.renderView(); E.showToast("顺序进度已重置，历史保留");
        break;
      case "plan-toggle":
        E.togglePlan(); E.renderView(); break;
      case "open-mock":
        if (el.dataset.paper) openMockConfig(el.dataset.paper);
        else E.navigate("mock");
        break;
      case "report": E.ui.reportId = id; E.navigate("report"); break;
      case "practice-history": {
        const rec = E.state.practiceHistory.find(function (p) { return p.id === id; });
        if (!rec) break;
        if (!rec.items || !rec.items.length) {
          E.showModalContent({
            title: rec.title,
            sub: E.cnDate(rec.date) + " · " + rec.correct + " / " + rec.total + " 题",
            size: "narrow",
            body: '<div class="tiny muted">这次练习没有保存逐题快照，只能看到汇总。之后完成的练习会保留当时的题干、选项和你的答案。</div>',
            footer: '<button class="btn btn-primary" data-close>知道了</button>'
          });
          break;
        }
        const rows = rec.items.filter(function (i) { return i.submitted; }).map(function (item, i) {
          return '<details class="summary-item"><summary><span class="num">' + E.pad(i + 1) + '</span><span class="body"><span class="t">' + E.esc(item.stem) + '</span><span class="s">' +
            (item.correct ? '<span class="ok">正确</span>' : '<span class="bad">错误</span>') + " · 你的答案 " + (item.chosen.length ? item.chosen.join("") : "未答") + " · 正确答案 " + item.answer.join("") +
            "</span></span></summary><div class=\"summary-detail\"><div class=\"options\">" + item.options.map(function (o) {
              return '<div class="opt' + (item.answer.indexOf(o.key) !== -1 ? " is-correct" : "") + '"><b>' + o.key + ".</b> " + E.esc(o.text) + "</div>";
            }).join("") + '</div><div class="explain">' + (item.explanation ? E.esc(item.explanation) : '<span class="warn">当时没有解析。</span>') + "</div></div></details>";
        }).join("");
        E.showModalContent({
          title: rec.title,
          sub: E.cnDate(rec.date) + " · " + rec.correct + " / " + rec.total + " 题 · " + E.minutesText(rec.durationSec) + " · 按当时的题目快照显示",
          size: "wide",
          body: '<div class="summary-review" style="margin:0">' + rows + "</div>",
          footer: '<button class="btn btn-primary" data-close>关闭</button>'
        });
        break;
      }
      case "chapter-practice": startChapter(el.dataset.bank, el.dataset.chapter); break;
      case "practice-one": startSingle(id); break;
      case "toggle-weak": {
        const on = E.toggleWeak(id);
        E.saveNow(); E.renderView();
        E.showToast(on ? "已标记薄弱，并加入复习" : "已取消薄弱标记");
        break;
      }
      case "exclude": {
        const r = E.rec(id);
        r.excluded = true; r.excludedAt = E.TODAY;
        E.saveNow(); E.renderView(); E.showToast("已排除，历史和复习安排仍保留");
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
        const list = visibleReviewList(tab);
        if (!list.length) { E.showToast("当前筛选范围没有题目"); break; }
        if (tab === "excluded") {
          const take = list.slice(0, 20);
          E.showModalContent({
            title: "恢复并练习排除题？",
            sub: "恢复后这些题重新进入正常练习与统计，历史仍然保留。",
            size: "narrow",
            body: '<div class="tiny muted">将恢复当前筛选结果中的前 ' + take.length + " 道题，并开始练习。</div>",
            footer: '<button class="btn btn-secondary" data-close>取消</button><div class="grow"></div><button class="btn btn-primary" data-act="restore-and-start">恢复并开始</button>'
          });
          E.ui._restoreList = take;
        } else {
          const take = list.slice(0, 50);
          startPractice({
            preset: tab,
            bankId: E.ui.reviewBank !== "all" ? E.ui.reviewBank : E.state.goal.bankId,
            items: take.map(itemFromQuestion),
            mode: "practice", feedback: "instant", record: true,
            title: (E.PRESET_LABEL[tab] || "复习") + " · " + take.length + " 题"
          });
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
        const ids = selectedVisible(E.ui.reviewTab);
        const list = ids.map(function (qid) { return E.qById(qid); }).filter(Boolean);
        if (!list.length) { E.showToast("先勾选当前筛选范围内的题目"); break; }
        E.ui.reviewSel.clear();
        startPractice({ preset: "custom", bankId: E.state.goal.bankId, items: list.map(itemFromQuestion), mode: "practice", feedback: "instant", record: true, title: "自选复习 · " + list.length + " 题" });
        break;
      }
      case "review-bulk-clear": {
        const ids = selectedVisible(E.ui.reviewTab);
        ids.forEach(function (qid) { const r = E.rec(qid); r.wrong = false; r.wrongStreak = 2; });
        E.ui.reviewSel.clear(); E.saveNow(); E.renderView();
        E.showToast(ids.length ? "已清空所选 " + ids.length + " 道错题标记，历史保留" : "没有可处理的可见题目");
        break;
      }
      case "review-bulk-exclude": {
        const ids = selectedVisible(E.ui.reviewTab);
        ids.forEach(function (qid) { const r = E.rec(qid); r.excluded = true; r.excludedAt = E.TODAY; });
        E.ui.reviewSel.clear(); E.saveNow(); E.renderView();
        E.showToast(ids.length ? "已排除所选 " + ids.length + " 道题，历史保留" : "没有可处理的可见题目");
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
        if (el.dataset.paper === "custom") {
          const cEl = document.getElementById("mockCustomCount");
          const mEl = document.getElementById("mockCustomMinutes");
          const available = E.state.questions.filter(function (q) {
            return q.bankId === E.state.goal.bankId && !E.isExcluded(q);
          }).length;
          const count = Math.round(Number(cEl && cEl.value));
          const mins = Math.round(Number(mEl && mEl.value));
          if (!(count >= 5) || count > available) { E.showToast("题量需在 5–" + available + " 之间"); return; }
          if (!(mins >= 5) || mins > 180) { E.showToast("限时需在 5–180 分钟之间"); return; }
          E.closeModal();
          startMock("custom", null, record, { count: count, minutes: mins });
          break;
        }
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
        if (action === "report-fix") items = items.filter(function (i) { return !i.correct; });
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
        E.state.versions[id].push({
          version: q.version, date: E.TODAY, stem: q.stem, options: q.options,
          answer: q.answer.slice(), explanation: q.explanation,
          type: q.type, difficulty: q.difficulty, bankId: q.bankId, chapterId: q.chapterId,
          note: "恢复前版本"
        });
        const bankId = entry.bankId && E.bankById(entry.bankId) ? entry.bankId : q.bankId;
        const bank = E.bankById(bankId);
        const chapterId = entry.chapterId && bank.chapters.some(function (c) { return c.id === entry.chapterId; }) ? entry.chapterId : q.chapterId;
        const options = (entry.options || []).map(function (o) { return { key: o.key, text: o.text }; });
        const keys = options.map(function (o) { return o.key; });
        const answer = (entry.answer || []).filter(function (a) { return keys.indexOf(a) !== -1; });
        if (!options.length || !answer.length) { E.showToast("这个旧版本缺少可用的选项或答案，无法恢复"); break; }
        let type = entry.type || q.type;
        if (options.length === 2 && options[0].text === "正确" && options[1].text === "错误") type = "judge";
        else if (answer.length > 1) type = "multiple";
        else if (type === "judge") type = "single";
        q.bankId = bankId; q.chapterId = chapterId;
        q.type = type; q.difficulty = entry.difficulty || q.difficulty;
        q.stem = entry.stem; q.options = options; q.answer = answer; q.explanation = entry.explanation;
        q.version += 1;
        E.saveNow(); E.closeModal(); E.renderBank(); E.showToast("已恢复旧版本并生成第 " + q.version + " 版");
        break;
      }
      case "import-parse": E.parseImportWorkspace(); break;
      case "import-sample": {
        const w = E.ui.importState;
        if (!w) break;
        w.text = E.sampleImport || ""; w.parsed = null;
        E.renderImportWorkspace();
        break;
      }
      case "import-filter": {
        const w = E.ui.importState;
        if (!w) break;
        w.filter = el.dataset.filter === "bad" ? "bad" : "all";
        E.renderImportWorkspace();
        break;
      }
      case "import-batch-diff": {
        const w = E.ui.importState;
        if (!w || !w.parsed) break;
        const sel = document.getElementById("importBatchDiff");
        const diff = sel ? sel.value : "";
        if (!diff) { E.showToast("先选择要设置的难度"); break; }
        w.parsed.forEach(function (p) { if (!p.difficulty) p.difficulty = diff; });
        E.renderImportWorkspace();
        E.showToast("已把本批未标注难度的题设为「" + diff + "」");
        break;
      }
      case "import-confirm": E.confirmImport(); break;
      case "import-fix-parse": {
        const w = E.ui.importState;
        if (!w || !w.parsed) break;
        const index = Number(el.dataset.index);
        const area = document.querySelector('[data-fix-text="' + index + '"]');
        if (!area || !w.parsed[index]) break;
        const reparsed = E.parseImport(area.value.trim(), w.bankId);
        if (!reparsed.length) { E.showToast("这一题还没有内容"); break; }
        const p = reparsed[0];
        p.index = index + 1;
        p.duplicate = E.state.questions.some(function (q) { return q.stem === p.stem; }) ||
          w.parsed.some(function (x, j) { return j !== index && x.stem === p.stem; });
        w.parsed[index] = p;
        E.renderImportWorkspace();
        E.showToast(p.valid ? "这一题已修正" : "仍有需要修正的地方");
        break;
      }
      case "import-practice": {
        const w = E.ui.importState;
        const ids = w && w.result ? w.result.qids : [];
        const items = ids.map(function (qid) { return E.qById(qid); }).filter(Boolean).map(itemFromQuestion);
        if (!items.length) { E.showToast("这批导入题已不可用"); break; }
        startPractice({
          preset: "custom", bankId: w.bankId, items: items, mode: "practice",
          feedback: "instant", record: true, title: "导入后练习 · " + items.length + " 题"
        });
        break;
      }
      case "import-continue-failed": {
        const w = E.ui.importState;
        if (!w || !w.result) break;
        w.text = (w.result.failedRaw || []).join("\n\n");
        w.parsed = null; w.result = null; w.filter = "all";
        E.renderImportWorkspace();
        break;
      }
      case "import-new": {
        const w = E.ui.importState;
        if (!w) break;
        w.text = ""; w.parsed = null; w.result = null; w.filter = "all";
        E.renderImportWorkspace();
        break;
      }
      case "import-resume": {
        const entry = E.state.importHistory.find(function (h) { return h.id === id; });
        if (!entry || !entry.failedRaw || !entry.failedRaw.length) { E.showToast("这次导入没有留下待修正内容"); break; }
        E.openImport({ text: entry.failedRaw.join("\n\n"), bankId: entry.bankId || E.ui.bankId });
        break;
      }
      case "invite-info": toastInfo("邀请暂未开放，成员和角色只保存在本机"); break;
      case "ai-info": toastInfo("AI 讲解暂未开放；刷题、复习和模考都可正常使用。"); break;
      case "profile-due": startPreset("due"); break;
      case "profile-chapter": startChapter(el.dataset.bank, el.dataset.chapter); break;
      case "profile-uncovered": {
        const list = E.nextUncovered(10, E.state.goal.bankId);
        if (!list.length) { E.showToast("目标题库已全部做过"); break; }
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
        E.resetPlanFuture(); E.renderPlan(); E.showToast("已按当前进度重新安排，历史保留");
        break;
      }
      case "task-start": {
        const task = E.findTask(id);
        if (!task) break;
        if (task.status === "skipped") {
          task.status = task.progress && task.progress.count ? "partial" : "todo";
          E.saveNow();
        }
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
            sub: "这个任务还没有从练习中累计进度。",
            size: "narrow",
            body: '<div class="inline-warn">' + E.icon("alert") + "<span>手动完成只改计划状态，不会补上作答记录。建议从“开始”进入练习，做完会自动抵扣。</span></div>",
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
        const oldId = el.dataset.id || E.ui._conflictSessionId;
        E.closeModal();
        if (oldId) E.removePracticeSession(oldId);
        E.ui._conflictSessionId = null;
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
      case "reader-prefs": openReaderPrefs(); break;
      case "reader-pref": {
        const key = el.dataset.key;
        const value = el.dataset.value;
        E.state.settings.reading = E.state.settings.reading || { size: "m", leading: "normal", measure: "normal" };
        E.state.settings.reading[key] = value;
        E.saveNow();
        el.parentNode.querySelectorAll("button[data-act='reader-pref']").forEach(function (btn) {
          btn.setAttribute("aria-pressed", String(btn.dataset.key === key ? btn.dataset.value === value : btn.getAttribute("aria-pressed") === "true"));
        });
        const rd = E.state.settings.reading;
        runner.dataset.readSize = rd.size; runner.dataset.readLeading = rd.leading; runner.dataset.readMeasure = rd.measure;
        break;
      }
      case "reader-pref-reset":
        E.state.settings.reading = { size: "m", leading: "normal", measure: "normal" };
        E.saveNow();
        openReaderPrefs();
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
        const accepted = E.rateCard(item.qid, el.dataset.rating, item.attemptId);
        if (!accepted) { E.showToast("只能为最近一次作答评分，当前复习安排未改动"); break; }
        item.rated = el.dataset.rating;
        E.saveNow(); renderRunner();
        break;
      }
      case "runner-weak": {
        const s = current();
        if (!s) break;
        const item = s.items[s.index];
        if (s.kind === "practice" && s.mode !== "recite" && !s.record) {
          E.showToast("本次不计入学习记录，标记不会保存");
          break;
        }
        const on = E.toggleWeak(item.qid);
        E.saveNow(); renderRunner();
        E.showToast(on ? "已标记薄弱，并加入复习" : "已取消薄弱标记");
        break;
      }
      case "runner-card": {
        const s = current();
        if (!s || s.kind !== "practice") break;
        E.showModalContent({
          title: "答题卡",
          sub: "已提交 " + s.items.filter(function (i) { return i.submitted; }).length + " / " + s.items.length + " 题",
          size: "wide",
          body: '<div class="card-grid practice-cards">' + s.items.map(function (it, i) {
            let cls = "card-jump";
            if (i === s.index) cls += " is-now";
            else if (it.submitted) cls += it.correct ? " is-ans" : " is-bad";
            if (it.flagged) cls += " is-flag";
            return '<button class="' + cls + '" data-act="practice-card" data-index="' + i + '">' + (i + 1) + "</button>";
          }).join("") + "</div>" +
          '<div class="card-legend" style="margin-top:14px"><span class="key"><i style="background:var(--accent)"></i>当前</span><span class="key"><i style="background:var(--surface3)"></i>未答</span><span class="key"><i style="background:var(--ok-soft,var(--surface2))"></i>答对</span><span class="key"><i style="background:var(--bad-soft,var(--surface2))"></i>答错</span><span class="key"><i style="background:var(--flag);border-radius:50%"></i>标记</span></div>',
          footer: '<button class="btn btn-primary" data-close>继续作答</button>'
        });
        break;
      }
      case "practice-card": {
        const s = current();
        if (!s || s.kind !== "practice") break;
        s.index = Math.max(0, Math.min(s.items.length - 1, Number(el.dataset.index)));
        resetQuestionClock(s);
        E.closeModal(); E.saveNow(); renderRunner();
        break;
      }
      case "runner-note": {
        const qid = el.dataset.id;
        const existing = E.state.notes[qid] || "";
        E.showModalContent({
          title: "题目笔记",
          sub: "笔记只保存在本机，不改变答案与复习状态。",
          size: "narrow",
          body: '<div class="field"><textarea class="input" id="noteText" rows="6" placeholder="记下易错点、口诀或自己的理解">' + E.esc(existing) + "</textarea></div>",
          footer: '<button class="btn btn-secondary" data-close>取消</button><div class="grow"></div>' +
            (existing ? '<button class="btn btn-ghost" data-act="note-save" data-id="' + qid + '" data-clear="1">删除笔记</button>' : "") +
            '<button class="btn btn-primary" data-act="note-save" data-id="' + qid + '">保存笔记</button>',
          onMount: function (node) {
            const input = node.querySelector("#noteText");
            setTimeout(function () { input.focus(); }, 30);
          }
        });
        break;
      }
      case "note-save": {
        const qid = el.dataset.id;
        const clear = el.dataset.clear === "1";
        const input = document.getElementById("noteText");
        const value = clear ? "" : (input ? input.value.trim() : "");
        if (value) E.state.notes[qid] = value;
        else delete E.state.notes[qid];
        E.closeModal(); E.saveNow(); renderRunner();
        E.showToast(value ? "笔记已保存" : "笔记已删除");
        break;
      }
      case "runner-more": openMoreActions(el.dataset.id); break;
      case "runner-cause": openCausePicker(el.dataset.id); break;
      case "runner-cause-set": {
        const r = E.rec(el.dataset.id);
        r.cause = el.dataset.cause;
        E.closeModal(); E.saveNow(); renderRunner();
        E.showToast("已记录错因 · " + r.cause);
        break;
      }
      case "runner-cause-clear": {
        const r = E.rec(el.dataset.id);
        delete r.cause;
        E.closeModal(); E.saveNow(); renderRunner();
        E.showToast("已清除错因");
        break;
      }
      case "runner-exclude": {
        const qid = el.dataset.id;
        const r = E.rec(qid);
        if (r.excluded) { delete r.excluded; delete r.excludedAt; }
        else { r.excluded = true; r.excludedAt = E.TODAY; }
        E.closeModal(); E.saveNow(); renderRunner();
        E.showToast(r.excluded ? "已排除本题，历史和已提交作答保留" : "已恢复本题");
        break;
      }
      case "runner-edit": {
        const qid = el.dataset.id;
        E.ui._editFromRunner = qid;
        E.closeModal();
        E.questionEditor(qid, null);
        break;
      }
      case "runner-ai": E.closeModal(); toastInfo("AI 讲解暂未开放；可先写笔记记录自己的理解。"); break;
      case "recite-next": reciteNext(); break;
      case "recite-reveal": reciteReveal(); break;
      case "recite-mode": {
        E.state.settings.reciteRecall = el.dataset.mode !== "read";
        E.saveNow();
        renderRunner();
        E.showToast(E.state.settings.reciteRecall ? "已切换为先回忆再看答案；不入复习、不计正确率" : "已切换为直接看答案；不入复习、不计正确率");
        break;
      }
      case "recite-prev": recitePrev(); break;
      case "recite-skip": reciteSkip(); break;
      case "summary-home": clearSummary(); E.navigate("home"); break;
      case "summary-to-recite": {
        const s = E.ui.summarySession;
        if (!s) break;
        const items = s.items.map(function (item) { return itemFromSnapshot(item); });
        clearSummary();
        startPractice({
          preset: "recite", bankId: s.bankId, items: items, mode: "recite",
          feedback: "instant", record: false, title: "背题 · " + items.length + " 题"
        });
        E.showToast("已转为背题：只记录阅读进度，不计成绩");
        break;
      }
      case "summary-to-practice": {
        const s = E.ui.summarySession;
        if (!s) break;
        const items = s.items.map(function (item) { return itemFromSnapshot(item); });
        clearSummary();
        startPractice({
          preset: "custom", bankId: s.bankId, items: items, mode: "practice",
          feedback: "instant", record: true, title: "独立作答 · " + items.length + " 题"
        });
        E.showToast("已改为独立作答：本次会写入学习记录");
        break;
      }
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
        if (wrong.length) startPractice({ preset: "wrong", bankId: s.bankId, items: wrong.map(itemFromSnapshot), mode: "practice", feedback: "instant", record: true, title: "错题再练 · " + wrong.length + " 题" });
        break;
      }
      case "mock-option": mockSelect(el.dataset.key); break;
      case "mock-prev": mockGo(E.activeMock().index - 1); break;
      case "mock-next": mockGo(E.activeMock().index + 1); break;
      case "mock-card": {
        const grid = document.querySelector(".mock-runner-grid");
        if (grid) grid.classList.remove("show-card");
        mockGo(Number(el.dataset.index));
        break;
      }
      case "mock-card-toggle": {
        const grid = document.querySelector(".mock-runner-grid");
        if (!grid) break;
        grid.classList.toggle("show-card");
        if (grid.classList.contains("show-card")) grid.scrollIntoView({ block: "start", behavior: "smooth" });
        break;
      }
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
