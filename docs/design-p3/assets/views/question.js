/* 题目页：题干/选项/答案/解析/标签/关联资料/上次作答/版本历史。
   编辑在这里就地完成；复制、版本预览、Markdown 导出都是真实动作，不用成功提示代替。 */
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
    var s = S.state[q.id];
    var notes = S.notes.filter(function (n) { return n.qid === q.id; });
    var canEdit = EE.canEdit(b);

    return '<header class="page-head"><div>' +
      '<p class="page-eyebrow">' + EE.esc(b.name) + ' / ' + EE.esc(q.chapter) + ' · 第 ' + q.version + ' 版</p>' +
      '<h1 class="page-title" style="font-size:var(--fs-xl);line-height:1.6;max-width:46ch">' + EE.esc(q.stem) + '</h1>' +
      '<div class="od-cluster" style="margin-top:10px"><span class="tag plain">' + C.typeLabel(q.type) + '</span>' +
        '<span class="tag plain">难度 ' + EE.esc(q.level) + '</span>' +
        q.tags.map(function (t) { return '<span class="tag plain">#' + EE.esc(t) + '</span>'; }).join('') +
        C.stateTags(q) + '</div></div>' +
      '<div class="page-actions">' +
        (EE.practiceable(q) ? '<button class="btn" type="button" id="q-practice">做这道</button>'
          : s.excluded ? '<button class="btn" type="button" id="q-practice">专项练这道（已排除）</button>' : '<button class="btn" type="button" disabled>已归档，不能练</button>') +
        (canEdit ? '<button class="btn btn-primary" type="button" id="q-edit">编辑</button>' : '') +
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
              '<div class="od-row"><span style="color:var(--ink-3);width:80px">薄弱</span><span>' + (s.weak ? '已标记（不会改变卡片到期日）' : '未标记') + '</span></div>' +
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
    var s = S.state[q.id];

    var prac = root.querySelector('#q-practice');
    if (prac) prac.onclick = function () {
      C.startSession({ qids: [q.id], mode: s.excluded ? 'ELIMINATION' : 'PRACTICE', title: (s.excluded ? '专项 · ' : '单题 · ') + b.name });
    };
    var ed = root.querySelector('#q-edit');
    if (ed) ed.onclick = function () { EE.nav('#/banks/' + b.id + '/q/' + q.id + '?edit=1'); };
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
      if (EE.canEdit(b)) items.push({ label: q.archived ? '取消归档' : '归档此题', icon: 'archive', onClick: function () { q.archived = !q.archived; EE.toast(q.archived ? '已归档' : '已恢复'); EE.render(); } });
      items.push({ sep: true });
      items.push({ label: '写一条笔记', icon: 'note', onClick: function () { root.querySelector('#q-addnote').click(); } });
      EE.openMenu(menu, items);
    };
    var hist = root.querySelector('#q-hist');
    if (hist) hist.onclick = function () {
      var list = S.versions[q.id] || [];
      EE.openDrawer({ title: '版本历史 · 当前第 ' + q.version + ' 版',
        body: '<div class="list">' +
          '<div class="list-row static"><div class="list-main"><span class="list-title">第 ' + q.version + ' 版 · 当前</span>' +
            '<span class="list-meta">' + EE.esc(q.stem) + '</span><span class="list-meta">答案 ' + EE.esc(q.answer == null ? '—' : q.answer) + '</span></div></div>' +
          (list.length ? list.map(function (v) {
            return '<div class="list-row static"><div class="list-main"><span class="list-title">第 ' + v.version + ' 版</span>' +
              '<span class="list-meta">' + EE.fmtAt(v.at) + ' · 答案 ' + EE.esc(v.answer == null ? '—' : v.answer) + '</span></div>' +
              '<div class="list-side"><button class="btn btn-sm" type="button" data-view="' + v.version + '">预览</button></div></div>';
          }).join('') : '<p class="hint" style="margin-top:8px">还没有历史版本。编辑题干、选项、答案或解析会在这里留下旧版本。</p>') +
        '</div>' });
      var dr = document.getElementById('ee-drawer');
      dr.querySelectorAll('[data-view]').forEach(function (x) { x.onclick = function () {
        var v = list.find(function (w) { return w.version === +x.dataset.view; });
        if (!v) return;
        EE.openDialog({ title: '第 ' + v.version + ' 版的内容', wide: true,
          body: '<p class="hint" style="margin-top:0">' + EE.fmtAt(v.at) + ' 保存的题目内容。历史报告里的判分按这个版本解释。</p>' +
            '<h3 class="q-stem" style="font-size:var(--fs-lg)">' + EE.esc(v.stem) + '</h3>' +
            (v.options && v.options.length ? C.optionList(v, null, { reveal: true, disabled: true }) : '') +
            C.answerLines(v, null) + C.explanation(v),
          foot: '<button class="btn" type="button" data-close>关闭</button>' });
      }; });
    };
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

    /* ?edit=1 直接把编辑抽屉打开，不再跳回列表让用户自己再找。
       保存或取消后回到不带 edit 参数的地址，避免重绘又把它打开。 */
    if (ctx.query.edit && EE.canEdit(b)) {
      var clean = '#/banks/' + b.id + '/q/' + q.id;
      openEditor(b, q, function () { EE.nav(clean); }, false, function () { EE.nav(clean); });
    }
    var aiChat = root.querySelector('[data-ai-chat]');
    if (aiChat) aiChat.onclick = function () { EE.toast('AI 追问需要先配置模型；当前未配置，不发起请求'); };
  }
};

/* 复制为新题：真的在本题库创建一个可编辑的副本并打开它 */
function copyQuestion(b, q) {
  var nid = 'q' + Date.now();
  S.questions.push({
    id: nid, bank: b.id, chapter: q.chapter, type: q.type, stem: q.stem + '（副本）',
    options: q.options.slice(), answer: q.answer, explanation: q.explanation, tags: q.tags.slice(),
    difficulty: q.difficulty, level: q.level, version: 1, archived: false, order: S.questions.length
  });
  S.state[nid] = { attempts: 0, lastAnswer: null, lastCorrect: null, mistakes: 0, consecutive: 0, cleared: true, weak: false, card: null, lastAt: null, excluded: false, cause: null, history: [] };
  EE.toast('已复制为新题，接着改内容');
  EE.nav('#/banks/' + b.id + '/q/' + nid + '?edit=1');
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
  a.download = EE.esc(q.id) + '.md';
  document.body.appendChild(a); a.click(); a.remove();
  EE.toast('已导出 Markdown 文件');
}

/* 题目编辑：按题型分化表单；选项与答案一致性校验；未保存时关闭有保护。
   编辑内容变化会留下旧版本快照，历史报告不被改题影响。 */
function openEditor(b, q, after, isNew, onCancel) {
  var draft = q ? {
    stem: q.stem, options: (q.options || []).slice(), answer: q.answer, explanation: q.explanation,
    chapter: q.chapter, level: q.level, tags: q.tags.join(' '), type: q.type, points: q.points || 1
  } : { stem: '', options: ['', '', '', ''], answer: '', explanation: '', chapter: '', level: '基础', tags: '', type: 'SINGLE', points: 1 };
  var dirty = false;

  function optionRows() {
    if (draft.type === 'FILL' || draft.type === 'ESSAY') {
      return '<div class="field"><label class="label" for="eq-ans">参考答案</label><textarea class="textarea" id="eq-ans" style="min-height:64px">' + EE.esc(draft.answer == null ? '' : draft.answer) + '</textarea></div>';
    }
    if (draft.type === 'JUDGE') {
      return '<div class="field"><span class="label">正确项</span><div class="od-cluster" id="eq-judge">' +
        ['正确', '错误'].map(function (t, i) { var k = String.fromCharCode(65 + i); return '<button class="chip' + (draft.answer === k ? ' is-on' : '') + '" type="button" data-ans="' + k + '">' + k + ' · ' + t + '</button>'; }).join('') + '</div></div>';
    }
    var fill = draft.options.map(function (o, i) { return { k: String.fromCharCode(65 + i), text: o }; }).filter(function (o) { return o.text.trim(); });
    var multi = draft.type === 'MULTI';
    return '<div class="field"><label class="label">选项（填满即为有效选项）</label>' +
      draft.options.map(function (o, i) {
        var k = String.fromCharCode(65 + i);
        var checked = multi ? String(draft.answer || '').indexOf(k) >= 0 : draft.answer === k;
        return '<div class="od-row"><span class="mono" style="width:20px">' + k + '</span>' +
          '<input class="input" data-opt-i="' + i + '" value="' + EE.esc(o) + '">' +
          '<input type="' + (multi ? 'checkbox' : 'radio') + '" name="eq-correct" data-correct="' + k + '"' + (checked ? ' checked' : '') + ' aria-label="第 ' + k + ' 项为正确答案"></div>';
      }).join('') +
      (fill.length < 2 ? '<span class="field-err" id="eq-opt-err">至少要有 2 个填了内容的选项</span>' : '') +
      '</div>';
  }

  function body() {
    return '<div class="od-stack" style="--gap:16px">' +
      '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
        '<div class="field"><label class="label" for="eq-type">题型</label><select class="select" id="eq-type">' +
          ['SINGLE', 'MULTI', 'JUDGE', 'FILL', 'ESSAY'].map(function (t) { return '<option value="' + t + '"' + (draft.type === t ? ' selected' : '') + '>' + C.typeLabel(t) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label class="label" for="eq-points">分值</label><input class="input" id="eq-points" type="number" min="0.5" step="0.5" value="' + (draft.points || 1) + '"></div>' +
      '</div>' +
      '<div class="field"><label class="label" for="eq-stem">题干<span class="req">*</span></label><textarea class="textarea" id="eq-stem">' + EE.esc(draft.stem) + '</textarea></div>' +
      optionRows() +
      '<div class="field"><label class="label" for="eq-expl">官方解析</label><textarea class="textarea" id="eq-expl">' + EE.esc(draft.explanation) + '</textarea></div>' +
      '<div class="od-grid" style="--od-cols:2;--od-gap:12px">' +
        '<div class="field"><label class="label" for="eq-ch">章节</label><input class="input" id="eq-ch" value="' + EE.esc(draft.chapter) + '" list="eq-ch-list">' +
          '<datalist id="eq-ch-list">' + EE.chapterRows(b).map(function (c) { return '<option value="' + EE.esc(c.name) + '">'; }).join('') + '</datalist></div>' +
        '<div class="field"><label class="label" for="eq-level">难度</label><select class="select" id="eq-level">' + ['基础', '进阶', '困难'].map(function (l) { return '<option' + (draft.level === l ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select></div>' +
      '</div>' +
      '<div class="field"><label class="label" for="eq-tags">标签</label><input class="input" id="eq-tags" value="' + EE.esc(draft.tags) + '" placeholder="用空格分隔"><span class="hint">改标签不会生成题目新版本。</span></div>' +
    '</div>';
  }

  EE.openDrawer({
    title: isNew ? '新建题目' : '编辑题目',
    body: body(),
    foot: '<button class="btn" type="button" id="eq-cancel">取消</button><div class="od-spacer"></div><button class="btn btn-primary" type="button" id="eq-save">' + (isNew ? '创建' : '保存') + '</button>',
    onMount: function (dr) { wire(dr); }
  });

  function wire(dr) {
    function collect() {
      var stem = dr.querySelector('#eq-stem'); if (stem) draft.stem = stem.value;
      var expl = dr.querySelector('#eq-expl'); if (expl) draft.explanation = expl.value;
      var ch = dr.querySelector('#eq-ch'); if (ch) draft.chapter = ch.value;
      var lv = dr.querySelector('#eq-level'); if (lv) draft.level = lv.value;
      var tg = dr.querySelector('#eq-tags'); if (tg) draft.tags = tg.value;
      var pts = dr.querySelector('#eq-points'); if (pts) draft.points = Math.max(0.5, +pts.value || 1);
      var ans = dr.querySelector('#eq-ans'); if (ans) draft.answer = ans.value;
      dr.querySelectorAll('[data-opt-i]').forEach(function (inp) { draft.options[+inp.dataset.optI] = inp.value; });
      if (draft.type === 'MULTI') {
        draft.answer = Array.prototype.map.call(dr.querySelectorAll('[data-correct]:checked'), function (c) { return c.dataset.correct; }).sort().join('');
      } else if (draft.type === 'SINGLE') {
        var c = dr.querySelector('[data-correct]:checked'); draft.answer = c ? c.dataset.correct : '';
      }
    }
    function rerender() { collect(); dr.querySelector('.drawer-body').innerHTML = body(); wire(dr); }
    dr.querySelectorAll('input,textarea,select').forEach(function (el) {
      el.oninput = function () { dirty = true; };
      el.onchange = function () { dirty = true; if (el.id === 'eq-type') { collect(); draft.type = el.value; rerender(); } };
    });
    dr.querySelectorAll('[data-ans]').forEach(function (c) { c.onclick = function () { dirty = true; draft.answer = c.dataset.ans; rerender(); }; });
    dr.querySelectorAll('.chip[data-ans]').forEach(function (c) {});
    dr.querySelector('#eq-cancel').onclick = function () {
      if (dirty) EE.confirmDialog({ title: '放弃未保存的修改？', body: '关闭后这些改动不会保留。', confirm: '放弃', danger: true, onConfirm: function () { EE.closeDrawer(); if (onCancel) onCancel(); } });
      else { EE.closeDrawer(); if (onCancel) onCancel(); }
    };
    dr.querySelector('#eq-save').onclick = function () {
      collect();
      var stem = draft.stem.trim();
      if (!stem) { EE.toast('题干不能为空'); return; }
      if (draft.type === 'SINGLE' || draft.type === 'MULTI') {
        var opts = draft.options.filter(function (o) { return o.trim(); });
        if (opts.length < 2) { EE.toast('选择式题目至少要有 2 个有效选项'); return; }
        if (!draft.answer) { EE.toast('先勾选正确答案'); return; }
        if (draft.type === 'MULTI' && draft.answer.length < 2) { EE.toast('多选题至少要勾选 2 个正确项'); return; }
        draft.options = opts;
      }
      if ((draft.type === 'FILL' || draft.type === 'ESSAY') && !String(draft.answer || '').trim()) { EE.toast('填写参考答案'); return; }
      if (isNew) {
        var nid = 'q' + Date.now();
        S.questions.push({
          id: nid, bank: b.id, chapter: draft.chapter || '未分类', type: draft.type, stem: stem,
          options: draft.type === 'SINGLE' || draft.type === 'MULTI' ? draft.options : (draft.type === 'JUDGE' ? ['正确', '错误'] : []),
          answer: draft.answer, explanation: draft.explanation, tags: draft.tags.split(/\s+/).filter(Boolean),
          difficulty: 1, level: draft.level, version: 1, archived: false, order: S.questions.length, points: draft.points
        });
        S.state[nid] = { attempts: 0, lastAnswer: null, lastCorrect: null, mistakes: 0, consecutive: 0, cleared: true, weak: false, card: null, lastAt: null, excluded: false, cause: null, history: [] };
        if (draft.chapter && !S.chapters.some(function (c) { return c.bank === b.id && c.name === draft.chapter; })) S.chapters.push({ id: 'ch' + Date.now(), bank: b.id, name: draft.chapter });
        EE.closeDrawer(); EE.toast('已创建题目'); if (after) after(); return;
      }
      var contentChanged = q.stem !== stem || q.explanation !== draft.explanation || String(q.answer) !== String(draft.answer) || JSON.stringify(q.options || []) !== JSON.stringify(draft.options);
      if (contentChanged) EE.recordVersion(q);
      q.stem = stem; q.explanation = draft.explanation; q.chapter = draft.chapter; q.level = draft.level;
      q.tags = draft.tags.split(/\s+/).filter(Boolean); q.answer = draft.answer; q.type = draft.type; q.points = draft.points;
      if (q.type === 'SINGLE' || q.type === 'MULTI') q.options = draft.options;
      else if (q.type === 'JUDGE') q.options = ['正确', '错误'];
      else q.options = [];
      if (contentChanged) q.version += 1;
      EE.closeDrawer(); EE.toast('已保存' + (contentChanged ? '（新版本 v' + q.version + '）' : '')); if (after) after();
    };
  }
}
/* 工作区「新建题目」直接打开同一个编辑器，不经过不存在的题目链接 */
EE.openQuestionEditor = function (bank, after) {
  openEditor(bank, null, after || function () { EE.render(); }, true);
};
})(window);
