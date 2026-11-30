/* 题目页：题干/选项/答案/解析/标签/关联资料/上次作答/版本历史。
   编辑与新建共用同一个编辑器；选项可增删排序，答案随选项同步调整。 */
(function (global) {
'use strict';
var EE = global.EE, S = EE.S, C = EE.C;
var V = EE.views;

V.question = {
  render: function (ctx) {
    var b = EE.bank(ctx.segs[1]);
    var q = EE.q(ctx.segs[3]);
    if (!b || !q || q.bank !== b.id) {
      return '<div class="empty">' + EE.icon('alert-triangle') +
        '<h3 class="empty-title">这道题不在这个题库里</h3>' +
        '<p class="empty-desc">链接可能已过期，或题目已被移动到别的题库。</p>' +
        '<div class="empty-actions"><a class="btn btn-primary" href="#/banks/' + (b ? b.id : '') + '">去题目列表</a>' +
        '<a class="btn" href="#/banks">返回题库列表</a></div></div>';
    }
    if (!EE.canAccess(b)) {
      return '<div class="empty">' + EE.icon('lock') + '<h3 class="empty-title">你没有访问这个题库的权限</h3>' +
        '<p class="empty-desc">题目的内容不对外展示。你的个人学习记录不受影响。</p>' +
        '<div class="empty-actions"><a class="btn btn-primary" href="#/banks">回到题库列表</a></div></div>';
    }
    var s = EE.stateFor(q.id);
    var notes = S.notes.filter(function (n) { return n.qid === q.id; });
    var canEdit = EE.canEdit(b);

    return '<header class="page-head"><div>' +
      '<p class="page-eyebrow">' + EE.esc(b.name) + ' / ' + EE.esc(q.chapter) + ' · 第 ' + q.version + ' 版</p>' +
      '<h1 class="page-title" style="font-size:var(--fs-xl);line-height:1.6;max-width:46ch">' + EE.esc(q.stem) + '</h1>' +
      '<div class="od-cluster" style="margin-top:10px"><span class="tag plain">' + C.typeLabel(q.type) + '</span>' +
        '<span class="tag plain">难度 ' + EE.esc(q.level) + '</span>' +
        q.tags.map(function (t) { return '<span class="tag plain">#' + EE.esc(t) + '</span>'; }).join('') +
        C.stateTags(q) + (q.archived ? ' <span class="tag warn">已归档</span>' : '') + '</div></div>' +
      '<div class="page-actions">' +
        (q.archived
          ? '<button class="btn" type="button" id="q-restore">恢复题目</button>'
          : EE.practiceable(q) ? '<button class="btn" type="button" id="q-practice">做这道</button>'
          : s.excluded ? '<button class="btn" type="button" id="q-practice">专项练这道（已排除）</button>' : '<button class="btn" type="button" disabled>当前不能练</button>') +
        (canEdit && !q.archived ? '<button class="btn btn-primary" type="button" id="q-edit">编辑</button>' : '') +
        '<button class="icon-btn" type="button" id="q-menu" aria-label="更多">' + EE.icon('more') + '</button>' +
      '</div></header>' +

      '<div class="od-grid" style="--od-cols:2;--od-gap:40px;margin-top:24px">' +
        '<div>' +
          (q.options && q.options.length ? C.optionList(q, null, { reveal: true, disabled: true }) : '') +
          '<div style="margin-top:20px">' + C.answerLines(q, s.lastAnswer) + '</div>' +
          '<div style="margin-top:20px">' + C.explanation(q) + '</div>' +
          '<div style="margin-top:20px">' + C.aiBlock(q) + '</div>' +
        '</div>' +
        '<aside class="od-stack" style="--gap:24px">' +
          '<section><h2 class="section-title" style="font-size:var(--fs-lg)">学习状态</h2>' +
            '<div class="od-stack" style="--gap:8px;margin-top:10px;font-size:var(--fs-sm)">' +
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">作答次数</span><span class="mono">' + s.attempts + '</span></div>' +
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">错题</span><span>' + (s.mistakes ? (s.cleared ? '已清除（' + s.mistakes + ' 次答错）' : '未清除 · 再答对 ' + EE.clearsIn(q.id) + ' 次') : '从未答错') + '</span></div>' +
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">下次复习</span><span>' + (s.card ? (EE.isDue(q.id) ? '已到期' : EE.rel(s.card.dueAt)) : '未进入复习计划') + '</span></div>' +
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">薄弱</span><span>' + (s.weak ? '已标记（不会改变已有卡片到期日）' : '未标记') + '</span></div>' +
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">状态</span><span>' + (s.excluded ? '已排除' : q.archived ? '已归档' : '正常参与练习') + '</span></div>' +
            '</div>' +
            '<div class="od-cluster" style="margin-top:12px">' +
              '<button class="btn btn-sm" type="button" id="q-weak">' + (s.weak ? '取消薄弱' : '标记薄弱') + '</button>' +
              '<button class="btn btn-sm" type="button" id="q-excl">' + (s.excluded ? '恢复练习' : '不再练此题') + '</button>' +
            '</div></section>' +
          '<section><h2 class="section-title" style="font-size:var(--fs-lg)">版本</h2>' +
            '<p class="hint" style="margin-top:8px">当前是第 ' + q.version + ' 版。' + (s.attempts ? '你的历史作答按当时版本判分，不会随后续修改变化。' : '') + '</p>' +
            '<button class="btn btn-sm" style="margin-top:8px" type="button" id="q-hist">查看版本历史（' + (1 + (S.versions[q.id] || []).length) + '）</button></section>' +
          '<section><h2 class="section-title" style="font-size:var(--fs-lg)">关联资料</h2>' +
            (notes.length ? '<div class="list" style="margin-top:8px">' + notes.map(function (n) {
              return '<a class="list-row" href="#/notes/' + n.id + '"><span class="list-main"><span class="list-title" style="font-weight:400">' + EE.esc(n.title) + '</span><span class="list-meta">' + n.type + '</span></span></a>';
            }).join('') + '</div>' : '<p class="hint" style="margin-top:8px">还没有关联的笔记。</p>') +
            '<button class="btn btn-sm" style="margin-top:8px" type="button" id="q-addnote">写一条笔记</button></section>' +
        '</aside>' +
      '</div>';
  },
  mount: function (root, ctx) {
    var b = EE.bank(ctx.segs[1]), q = EE.q(ctx.segs[3]);
    if (!b || !q || q.bank !== b.id || !EE.canAccess(b)) return;
    var s = EE.stateFor(q.id);
    if (C.bindAI) C.bindAI(root, q);

    var prac = root.querySelector('#q-practice');
    if (prac) prac.onclick = function () {
      C.startSession({ qids: [q.id], mode: s.excluded ? 'ELIMINATION' : 'PRACTICE', title: (s.excluded ? '专项 · ' : '单题 · ') + b.name });
    };
    var restore = root.querySelector('#q-restore');
    if (restore) restore.onclick = function () { q.archived = false; EE.logBank(b, '恢复题目', q.id); EE.toast('已恢复'); EE.render(); };
    var ed = root.querySelector('#q-edit');
    if (ed) ed.onclick = function () {
      if (q.archived) { EE.toast('归档题目需要先恢复再编辑'); return; }
      EE.openQuestionEditorFor(b, q, function () { EE.render(); });
    };
    var weak = root.querySelector('#q-weak');
    if (weak) weak.onclick = function () {
      var on = EE.toggleWeak(q.id);
      EE.toast(on ? '已标记薄弱，已建卡，' + EE.rel(S.state[q.id].card.dueAt) + '起进入待复习' : '已取消薄弱；已有卡片的复习照常进行');
      EE.render();
    };
    var excl = root.querySelector('#q-excl');
    if (excl) excl.onclick = function () {
      if (s.excluded) { EE.setExcluded(q.id, false); EE.toast('已恢复练习'); EE.render(); return; }
      EE.confirmDialog({ title: '不再练习这道题？', body: '它会离开推荐与复习队列，学习记录保留。之后可以在「复习 · 已排除」恢复。', confirm: '不再练习', danger: true,
        onConfirm: function () { EE.setExcluded(q.id, true); EE.toast('已排除'); EE.render(); } });
    };
    var menu = root.querySelector('#q-menu');
    if (menu) menu.onclick = function () {
      var items = [{ label: '复制为新题', icon: 'copy', onClick: function () { copyQuestion(b, q); } }];
      items.push({ label: '导出为 Markdown', icon: 'export', onClick: function () { exportMarkdown(q); } });
      if (EE.canEdit(b) && !q.archived) items.push({ label: '编辑题目', icon: 'edit', onClick: function () { EE.openQuestionEditorFor(b, q, function () { EE.render(); }); } });
      if (EE.canEdit(b)) items.push({ label: q.archived ? '取消归档' : '归档此题', icon: 'archive', onClick: function () { q.archived = !q.archived; EE.logBank(b, q.archived ? '归档题目' : '恢复题目', q.id); EE.toast(q.archived ? '已归档' : '已恢复'); EE.render(); } });
      items.push({ sep: true });
      items.push({ label: '写一条笔记', icon: 'note', onClick: function () { root.querySelector('#q-addnote').click(); } });
      EE.openMenu(menu, items);
    };
    var hist = root.querySelector('#q-hist');
    if (hist) hist.onclick = function () { C.openVersions(b, q, function () { EE.render(); }); };
    var add = root.querySelector('#q-addnote');
    if (add) add.onclick = function () {
      EE.openDialog({ title: '写一条笔记', eyebrow: '关联到这道题',
        body: '<div class="od-stack" style="--gap:14px"><div class="field"><label class="label" for="nn-t">标题</label><input class="input" id="nn-t" placeholder="一句话记住什么"></div>' +
          '<div class="field"><label class="label" for="nn-b">正文</label><textarea class="textarea" id="nn-b" placeholder="写下你的理解"></textarea></div></div>',
        foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="nn-go">保存</button>',
        onMount: function (d) { d.querySelector('#nn-go').onclick = function () {
          var t = d.querySelector('#nn-t').value.trim(); if (!t) { EE.toast('写个标题'); return; }
          S.notes.unshift({ id: 'n' + Date.now(), type: '笔记', title: t, body: d.querySelector('#nn-b').value, bank: b.id, qid: q.id, date: '今天', starred: false });
          EE.closeDialog(); EE.toast('已保存，并关联到这道题'); EE.render();
        }; } });
    };

    if (ctx.query.edit && EE.canEdit(b) && !q.archived) {
      var clean = '#/banks/' + b.id + '/q/' + q.id;
      openEditor(b, q, function () { EE.nav(clean); }, false, function () { EE.nav(clean); });
    }
  }
};

/* 复制为新题：目标题库必须是本人有编辑权的；只读源库可以复制到自己的库 */
function copyQuestion(b, q) {
  var targets = S.banks.filter(function (x) { return !x.archived && EE.canEdit(x); });
  if (!targets.length) { EE.toast('你没有可编辑的题库，不能复制'); return; }
  EE.openDialog({ title: '复制为新题', eyebrow: '源题不变，目标库产生新题',
    body: '<div class="field"><label class="label" for="cp-t">目标题库</label><select class="select" id="cp-t">' +
      targets.map(function (x) { return '<option value="' + x.id + '"' + (x.id === b.id ? ' selected' : '') + '>' + EE.esc(x.name) + '</option>'; }).join('') +
      '</select><span class="hint">复制产生新的题目身份，不合并原题的个人作答历史。</span></div>',
    foot: '<button class="btn" type="button" data-close>取消</button><button class="btn btn-primary" type="button" id="cp-go">复制</button>',
    onMount: function (d) { d.querySelector('#cp-go').onclick = function () {
      var tid = d.querySelector('#cp-t').value, tb = EE.bank(tid);
      if (!tb || !EE.canEdit(tb)) { EE.toast('目标题库不可编辑'); return; }
      var nid = 'q' + Date.now();
      EE.addQuestion({
        id: nid, bank: tid, chapter: q.chapter, type: q.type, stem: q.stem + '（副本）',
        options: (q.options || []).slice(), answer: q.answer, explanation: q.explanation, tags: (q.tags || []).slice(),
        difficulty: q.difficulty, level: q.level, version: 1, archived: false, order: S.questions.length
      });
      EE.logBank(tb, '复制题目', '从 ' + b.name + ' 复制 ' + q.id + ' 为新题 ' + nid);
      EE.closeDialog(); EE.toast('已复制为新题');
      EE.nav('#/banks/' + tid + '/q/' + nid + '?edit=1');
    }; } });
}

/* 导出为 Markdown：真的下载一个 .md 文件 */
function exportMarkdown(q) {
  var body = '# ' + q.stem + '\n\n' +
    (q.options || []).map(function (o, i) { return '- ' + String.fromCharCode(65 + i) + '. ' + o; }).join('\n') + '\n\n' +
    '- 正确答案：' + (q.answer == null ? '—' : q.answer) + '\n' +
    '- 题型：' + C.typeLabel(q.type) + ' · 章节：' + q.chapter + ' · 难度：' + q.level + '\n' +
    '- 标签：' + q.tags.join(' ') + '\n\n' +
    '## 解析\n\n' + q.explanation + '\n';
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'text/markdown;charset=utf-8' }));
  a.download = q.id + '.md';
  document.body.appendChild(a); a.click(); a.remove();
  EE.toast('已导出 Markdown 文件');
}

/* 题目编辑：唯一编辑器。选项可增删排序，答案随选项重排；所有关闭路径共享未保存判断。 */
function openEditor(b, q, after, isNew, onCancel) {
  if (q && q.archived) { EE.toast('归档题目需要先恢复再编辑'); return; }
  var draft = q ? {
    stem: q.stem, options: (q.options || []).slice(), answer: q.answer, explanation: q.explanation,
    chapter: q.chapter, level: q.level, tags: q.tags.join(' '), type: q.type
  } : { stem: '', options: ['', '', '', ''], answer: '', explanation: '', chapter: '', level: '基础', tags: '', type: 'SINGLE' };
  if (draft.type === 'JUDGE' && (!draft.options || draft.options.length !== 2)) draft.options = ['正确', '错误'];
  var dirty = false;
  var finished = false;

  function letters() { return draft.options.map(function (_, i) { return String.fromCharCode(65 + i); }); }
  function answerSet() {
    if (draft.type === 'MULTI') return String(draft.answer || '').split('').filter(Boolean);
    return draft.answer ? [draft.answer] : [];
  }
  function remapAnswer(mapFn) {
    if (draft.type === 'JUDGE') return;
    if (draft.type === 'MULTI') {
      draft.answer = answerSet().map(mapFn).filter(Boolean).sort().join('');
    } else if (draft.type === 'SINGLE') {
      var a = answerSet()[0];
      draft.answer = a ? (mapFn(a) || '') : '';
    }
  }

  function optionRows() {
    if (draft.type === 'FILL' || draft.type === 'ESSAY') {
      return '<div class="field"><label class="label" for="eq-ans">参考答案</label><textarea class="textarea" id="eq-ans" style="min-height:64px">' + EE.esc(draft.answer == null ? '' : draft.answer) + '</textarea></div>';
    }
    if (draft.type === 'JUDGE') {
      return '<div class="field"><span class="label">正确项</span><div class="od-cluster" id="eq-judge">' +
        ['正确', '错误'].map(function (t, i) { var k = String.fromCharCode(65 + i); return '<button class="chip' + (draft.answer === k ? ' is-on' : '') + '" type="button" data-ans="' + k + '">' + k + ' · ' + t + '</button>'; }).join('') + '</div></div>';
    }
    var multi = draft.type === 'MULTI';
    return '<div class="field"><span class="label">选项（至少 2 个非空；可增删、上下移动）</span>' +
      '<div class="od-stack" style="--gap:8px">' + draft.options.map(function (o, i) {
        var k = String.fromCharCode(65 + i);
        var checked = multi ? String(draft.answer || '').indexOf(k) >= 0 : draft.answer === k;
        return '<div class="od-row" style="gap:6px;align-items:center"><span class="mono" style="width:18px">' + k + '</span>' +
          '<input class="input" data-opt-i="' + i + '" value="' + EE.esc(o) + '" placeholder="选项 ' + k + '">' +
          '<input type="' + (multi ? 'checkbox' : 'radio') + '" name="eq-correct" data-correct="' + k + '"' + (checked ? ' checked' : '') + ' aria-label="第 ' + k + ' 项为正确答案">' +
          '<button class="icon-btn sm" type="button" data-opt-up="' + i + '" aria-label="上移"' + (i === 0 ? ' disabled' : '') + '>' + EE.icon('chevron-up') + '</button>' +
          '<button class="icon-btn sm" type="button" data-opt-down="' + i + '" aria-label="下移"' + (i === draft.options.length - 1 ? ' disabled' : '') + '>' + EE.icon('chevron-down') + '</button>' +
          '<button class="icon-btn sm" type="button" data-opt-del="' + i + '" aria-label="删除选项"' + (draft.options.length <= 2 ? ' disabled' : '') + '>' + EE.icon('trash') + '</button></div>';
      }).join('') + '</div>' +
      '<button class="btn btn-sm" type="button" id="eq-add-opt" style="align-self:flex-start;margin-top:6px"' + (draft.options.length >= 8 ? ' disabled' : '') + '>+ 添加选项</button>' +
      '</div>';
  }

  function body() {
    return '<div class="od-stack" style="--gap:16px">' +
      '<div class="field"><label class="label" for="eq-type">题型</label><select class="select" id="eq-type">' +
        ['SINGLE', 'MULTI', 'JUDGE', 'FILL', 'ESSAY'].map(function (t) { return '<option value="' + t + '"' + (draft.type === t ? ' selected' : '') + '>' + C.typeLabel(t) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label class="label" for="eq-stem">题干<span class="req">*</span></label><textarea class="textarea" id="eq-stem">' + EE.esc(draft.stem) + '</textarea></div>' +
      optionRows() +
      '<div class="field"><label class="label" for="eq-expl">官方解析</label><textarea class="textarea" id="eq-expl">' + EE.esc(draft.explanation) + '</textarea></div>' +
      '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
        '<div class="field"><label class="label" for="eq-ch">章节</label><input class="input" id="eq-ch" value="' + EE.esc(draft.chapter) + '" list="eq-ch-list">' +
          '<datalist id="eq-ch-list">' + EE.chapterRows(b).map(function (c) { return '<option value="' + EE.esc(c.name) + '">'; }).join('') + '</datalist></div>' +
        '<div class="field"><label class="label" for="eq-level">难度</label><select class="select" id="eq-level">' + ['基础', '进阶', '困难'].map(function (l) { return '<option' + (draft.level === l ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select></div>' +
      '</div>' +
      '<div class="field"><label class="label" for="eq-tags">标签</label><input class="input" id="eq-tags" value="' + EE.esc(draft.tags) + '" placeholder="用空格分隔"><span class="hint">改标签不会生成题目新版本；题型、题干、选项、答案、解析会。</span></div>' +
    '</div>';
  }

  function collect(dr) {
    var stem = dr.querySelector('#eq-stem'); if (stem) draft.stem = stem.value;
    var expl = dr.querySelector('#eq-expl'); if (expl) draft.explanation = expl.value;
    var ch = dr.querySelector('#eq-ch'); if (ch) draft.chapter = ch.value;
    var lv = dr.querySelector('#eq-level'); if (lv) draft.level = lv.value;
    var tg = dr.querySelector('#eq-tags'); if (tg) draft.tags = tg.value;
    var ans = dr.querySelector('#eq-ans'); if (ans) draft.answer = ans.value;
    dr.querySelectorAll('[data-opt-i]').forEach(function (inp) { draft.options[+inp.dataset.optI] = inp.value; });
    if (draft.type === 'MULTI') {
      draft.answer = Array.prototype.map.call(dr.querySelectorAll('[data-correct]:checked'), function (c) { return c.dataset.correct; }).sort().join('');
    } else if (draft.type === 'SINGLE') {
      var c = dr.querySelector('[data-correct]:checked'); draft.answer = c ? c.dataset.correct : '';
    }
  }

  function paint(dr, resetFocus) {
    dr.querySelector('.drawer-body').innerHTML = body();
    wire(dr);
  }

  function changeType(next) {
    var prev = draft.type;
    draft.type = next;
    if (next === 'JUDGE') {
      draft.options = ['正确', '错误'];
      if (['A', 'B'].indexOf(String(draft.answer)) < 0) draft.answer = '';
    } else if (next === 'SINGLE' || next === 'MULTI') {
      if (prev === 'JUDGE') { draft.options = ['正确', '错误']; }
      if (!draft.options || draft.options.length < 2) draft.options = ['', '', '', ''];
      if (!/^[A-H]+$/.test(String(draft.answer || ''))) draft.answer = '';
      if (next === 'SINGLE' && String(draft.answer || '').length > 1) draft.answer = '';
    } else {
      if (prev === 'SINGLE' || prev === 'MULTI') {
        var idx = String(draft.answer || '').charCodeAt(0) - 65;
        draft.answer = draft.options[idx] || '';
      } else if (prev === 'JUDGE') {
        draft.answer = '';
      }
      draft.options = [];
    }
  }

  function wire(dr) {
    dr.querySelectorAll('input,textarea,select').forEach(function (el) {
      el.oninput = function () { dirty = true; };
      el.onchange = function () {
        dirty = true;
        if (el.id === 'eq-type') { collect(dr); var next = el.value; changeType(next); paint(dr); }
      };
    });
    dr.querySelectorAll('[data-ans]').forEach(function (c) {
      c.onclick = function () { dirty = true; collect(dr); draft.answer = c.dataset.ans; paint(dr); };
    });
    var add = dr.querySelector('#eq-add-opt');
    if (add) add.onclick = function () { dirty = true; collect(dr); if (draft.options.length < 8) draft.options.push(''); paint(dr); };
    dr.querySelectorAll('[data-opt-del]').forEach(function (btn) {
      btn.onclick = function () {
        dirty = true; collect(dr);
        var i = +btn.dataset.optDel;
        if (draft.options.length <= 2) { EE.toast('至少保留两个选项行'); return; }
        draft.options.splice(i, 1);
        remapAnswer(function (k) {
          var idx = k.charCodeAt(0) - 65;
          if (idx === i) return '';
          if (idx > i) return String.fromCharCode(64 + idx);
          return k;
        });
        paint(dr);
      };
    });
    dr.querySelectorAll('[data-opt-up]').forEach(function (btn) {
      btn.onclick = function () {
        var i = +btn.dataset.optUp; if (i <= 0) return;
        dirty = true; collect(dr);
        swap(i, i - 1); paint(dr);
      };
    });
    dr.querySelectorAll('[data-opt-down]').forEach(function (btn) {
      btn.onclick = function () {
        var i = +btn.dataset.optDown; if (i >= draft.options.length - 1) return;
        dirty = true; collect(dr);
        swap(i, i + 1); paint(dr);
      };
    });
    function swap(i, j) {
      var t = draft.options[i]; draft.options[i] = draft.options[j]; draft.options[j] = t;
      remapAnswer(function (k) {
        var idx = k.charCodeAt(0) - 65;
        if (idx === i) return String.fromCharCode(65 + j);
        if (idx === j) return String.fromCharCode(65 + i);
        return k;
      });
    }
    dr.querySelector('#eq-cancel').onclick = function () { EE.closeDrawer(); };
    dr.querySelector('#eq-save').onclick = save;
  }

  function compact() {
    if (draft.type !== 'SINGLE' && draft.type !== 'MULTI') return { changed: false };
    var old = draft.options.slice();
    var kept = [];
    var map = {};
    old.forEach(function (o, i) {
      if (String(o).trim()) { map[i] = kept.length; kept.push(String(o).trim()); }
    });
    var changed = kept.length !== old.length;
    if (changed) {
      draft.answer = answerSet().map(function (k) {
        var idx = k.charCodeAt(0) - 65;
        return map[idx] != null ? String.fromCharCode(65 + map[idx]) : '';
      }).filter(Boolean).sort().join('');
      draft.options = kept;
    }
    return { changed: changed };
  }

  function validate() {
    var stem = String(draft.stem || '').trim();
    if (!stem) return '题干不能为空';
    if (draft.type === 'SINGLE' || draft.type === 'MULTI') {
      var valid = draft.options.filter(function (o) { return String(o).trim(); });
      if (valid.length < 2) return '选择式题目至少要有 2 个有效选项';
      var ans = answerSet();
      if (!ans.length) return '先勾选正确答案';
      for (var i = 0; i < ans.length; i++) {
        var idx = ans[i].charCodeAt(0) - 65;
        if (idx < 0 || idx >= draft.options.length || !String(draft.options[idx]).trim()) return '正确答案指向了空选项，请重新选择';
      }
      if (draft.type === 'MULTI' && ans.length < 2) return '多选题至少要勾选 2 个正确项';
    }
    if (draft.type === 'JUDGE' && ['A', 'B'].indexOf(String(draft.answer)) < 0) return '判断题必须选择「正确」或「错误」';
    if ((draft.type === 'FILL' || draft.type === 'ESSAY') && !String(draft.answer || '').trim()) return '填写参考答案';
    return '';
  }

  function save() {
    var dr = document.getElementById('ee-drawer');
    collect(dr);
    if (draft.type !== 'SINGLE' && draft.type !== 'MULTI' && draft.type !== 'JUDGE') {
      if ((draft.type === 'FILL' || draft.type === 'ESSAY') && Array.isArray(draft.answer)) draft.answer = draft.answer.join('');
    }
    var err = validate();
    if (err) { EE.toast(err); return; }
    var compacted = compact();
    if (compacted.changed) EE.toast('已清理空选项，并同步调整了正确答案字母');
    var stem = String(draft.stem).trim();
    var tags = draft.tags.split(/\s+/).filter(Boolean);
    if (isNew) {
      var nid = 'q' + Date.now();
      EE.addQuestion({
        id: nid, bank: b.id, chapter: draft.chapter || '未分类', type: draft.type, stem: stem,
        options: (draft.type === 'SINGLE' || draft.type === 'MULTI') ? draft.options.slice() : (draft.type === 'JUDGE' ? ['正确', '错误'] : []),
        answer: draft.answer, explanation: draft.explanation, tags: tags,
        difficulty: 1, level: draft.level, version: 1, archived: false, order: S.questions.length
      });
      if (draft.chapter && !S.chapters.some(function (c) { return c.bank === b.id && c.name === draft.chapter; })) {
        S.chapters.push({ id: 'ch' + Date.now(), bank: b.id, name: draft.chapter, parentId: null, order: S.chapters.filter(function (c) { return c.bank === b.id; }).length });
      }
      EE.logBank(b, '新建题目', nid + ' · ' + stem.slice(0, 24));
      finished = true; dirty = false; EE.forceCloseDrawer(); EE.toast('已创建题目'); if (after) after(); return;
    }
    if (!q) return;
    var contentChanged = q.type !== draft.type || q.stem !== stem || String(q.answer == null ? '' : q.answer) !== String(draft.answer == null ? '' : draft.answer) ||
      q.explanation !== draft.explanation || JSON.stringify(q.options || []) !== JSON.stringify(draft.options);
    if (contentChanged) EE.recordVersion(q);
    q.stem = stem; q.explanation = draft.explanation; q.chapter = draft.chapter || '未分类'; q.level = draft.level;
    q.tags = tags; q.answer = draft.answer; q.type = draft.type;
    if (q.type === 'SINGLE' || q.type === 'MULTI') q.options = draft.options.slice();
    else if (q.type === 'JUDGE') q.options = ['正确', '错误'];
    else q.options = [];
    if (contentChanged) q.version += 1;
    EE.logBank(b, '编辑题目', q.id + (contentChanged ? ' → 第 ' + q.version + ' 版' : '（仅元信息）'));
    finished = true; dirty = false; EE.forceCloseDrawer();
    EE.toast('已保存' + (contentChanged ? '（新版本 v' + q.version + '）' : ''));
    if (after) after();
  }

  function guard() {
    if (!dirty || finished) return true;
    EE.confirmDialog({ title: '放弃未保存的修改？', body: '关闭后这些改动不会保留。', confirm: '放弃', danger: true,
      onConfirm: function () { finished = true; dirty = false; EE.forceCloseDrawer(); if (onCancel) onCancel(); } });
    return false;
  }

  EE.openDrawer({
    title: isNew ? '新建题目' : '编辑题目',
    body: body(),
    foot: '<button class="btn" type="button" id="eq-cancel">取消</button><div class="od-spacer"></div><button class="btn btn-primary" type="button" id="eq-save">' + (isNew ? '创建' : '保存') + '</button>',
    guard: guard,
    isDirty: function () { return dirty && !finished; },
    onMount: function (dr) { wire(dr); }
  });
}

/* 工作区与题目页共用的入口 */
EE.openQuestionEditor = function (bank, after) {
  openEditor(bank, null, after || function () { EE.render(); }, true);
};
EE.openQuestionEditorFor = function (bank, question, after) {
  openEditor(bank, question, after || function () { EE.render(); }, false);
};
})(window);
