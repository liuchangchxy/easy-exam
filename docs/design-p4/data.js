(function () {
  "use strict";

  function pad(n) { return String(n).padStart(2, "0"); }
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function shift(n) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + n);
    return iso(d);
  }
  const TODAY = shift(0);

  const BANKS = [
    {
      id: "b-gaochu",
      name: "高处作业 · 安全技术理论",
      short: "高处作业",
      description: "特种作业操作证理论固定题库，原型内置 16 道示例题。",
      chapters: [
        { id: "gc-base", name: "作业基础与分级" },
        { id: "gc-ppe", name: "个体防护用品" },
        { id: "gc-edge", name: "临边与洞口防护" },
        { id: "gc-emergency", name: "工具与应急处置" }
      ]
    },
    {
      id: "b-dianya",
      name: "低压电工作业 · 理论",
      short: "低压电工",
      description: "低压电工作业理论示例题库，原型内置 8 道示例题。",
      chapters: [
        { id: "dy-shock", name: "触电与急救" },
        { id: "dy-fire", name: "电气防火与设备" }
      ]
    }
  ];

  const QUESTIONS = [
    {
      id: "q1", bankId: "b-gaochu", chapterId: "gc-base", type: "single",
      stem: "高处作业是指在坠落高度基准面（　）及以上、有可能发生坠落的高处进行的作业。",
      options: [
        { key: "A", text: "1.5 m" },
        { key: "B", text: "2 m" },
        { key: "C", text: "3 m" },
        { key: "D", text: "5 m" }
      ],
      answer: ["B"], explanation: "依据高处作业分级标准，凡在坠落高度基准面 2 m 及以上有可能坠落的高处进行的作业，均称为高处作业。",
      difficulty: "简单", source: "演示题库 · 2026", version: 2
    },
    {
      id: "q2", bankId: "b-gaochu", chapterId: "gc-ppe", type: "single",
      stem: "安全带应遵循（　）的使用原则，才能在坠落时把冲击力分散到人体受力较强的部位。",
      options: [
        { key: "A", text: "低挂高用" },
        { key: "B", text: "高挂低用" },
        { key: "C", text: "水平悬挂" },
        { key: "D", text: "挂在移动构件上" }
      ],
      answer: ["B"], explanation: "安全带应高挂低用，挂点应高于腰部并固定在牢固结构上。低挂高用会加大坠落距离和冲击力，增加伤害风险。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q3", bankId: "b-gaochu", chapterId: "gc-edge", type: "judge",
      stem: "临边作业的防护栏杆上杆高度一般不应低于 1.2 m。",
      options: [{ key: "A", text: "正确" }, { key: "B", text: "错误" }],
      answer: ["A"], explanation: "临边防护栏杆通常要求上杆高度不低于 1.2 m，并设置中杆与挡脚板，形成可靠的防护体系。",
      difficulty: "中等", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q4", bankId: "b-gaochu", chapterId: "gc-base", type: "single",
      stem: "使用单梯登高作业时，梯子与地面的夹角宜保持在（　）左右。",
      options: [
        { key: "A", text: "45°" },
        { key: "B", text: "60°" },
        { key: "C", text: "75°" },
        { key: "D", text: "90°" }
      ],
      answer: ["C"], explanation: "梯子与地面夹角以 75°±5° 为宜。夹角过小易滑移，过大则重心不稳，均会增加倾覆风险。",
      difficulty: "中等", source: "演示题库 · 2026", version: 3
    },
    {
      id: "q5", bankId: "b-gaochu", chapterId: "gc-edge", type: "multiple",
      stem: "高处作业开始前，应检查确认的内容包括（　）。",
      options: [
        { key: "A", text: "安全带、安全帽等防护用品" },
        { key: "B", text: "作业平台、护栏与脚手架的稳定性" },
        { key: "C", text: "天气、风力与作业面环境" },
        { key: "D", text: "个人手机的剩余电量" }
      ],
      answer: ["A", "B", "C"], explanation: "作业前应确认个体防护用品、作业平台与防护设施、天气环境等关键条件。手机电量不属于安全技术检查项。",
      difficulty: "中等", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q6", bankId: "b-gaochu", chapterId: "gc-edge", type: "single",
      stem: "遇有（　）级及以上大风时，应停止露天高处作业。",
      options: [
        { key: "A", text: "四级" },
        { key: "B", text: "五级" },
        { key: "C", text: "六级" },
        { key: "D", text: "八级" }
      ],
      answer: ["C"], explanation: "六级及以上大风会显著影响人员平衡和构件稳定，应停止露天高处作业。雷雨、大雪、大雾等恶劣天气同样应停止作业。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q7", bankId: "b-gaochu", chapterId: "gc-ppe", type: "judge",
      stem: "安全帽受到严重冲击后，只要外观完好就可以继续使用。",
      options: [{ key: "A", text: "正确" }, { key: "B", text: "错误" }],
      answer: ["B"], explanation: "安全帽受过严重冲击后，内部结构可能已经损伤，即使外观完好也应报废更换，不能继续使用。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q8", bankId: "b-gaochu", chapterId: "gc-ppe", type: "single",
      stem: "安全带使用前，首先应检查（　）。",
      options: [
        { key: "A", text: "外观、部件与标签是否完好有效" },
        { key: "B", text: "生产厂家的广告语" },
        { key: "C", text: "颜色是否流行" },
        { key: "D", text: "价格是否合理" }
      ],
      answer: ["A"], explanation: "使用前应检查安全带的外观、织带、卡扣、挂钩及标签，确认无破损、变形并在有效期内。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q9", bankId: "b-gaochu", chapterId: "gc-base", type: "multiple",
      stem: "下列情形中，属于高处作业的有（　）。",
      options: [
        { key: "A", text: "在 2 m 高脚手架上作业" },
        { key: "B", text: "在 3 m 高屋面上作业" },
        { key: "C", text: "在 1 m 高梯子上作业" },
        { key: "D", text: "在 2.5 m 高临边处作业" }
      ],
      answer: ["A", "B", "D"], explanation: "高处作业的判定基准是坠落高度 2 m 及以上且存在坠落可能。1 m 高梯上作业不满足高度基准。",
      difficulty: "中等", source: "演示题库 · 2026", version: 2
    },
    {
      id: "q10", bankId: "b-gaochu", chapterId: "gc-emergency", type: "single",
      stem: "高处作业使用的工具应当（　）。",
      options: [
        { key: "A", text: "随手放在栏杆上" },
        { key: "B", text: "装入工具袋或采取防坠系挂" },
        { key: "C", text: "上下抛掷传递" },
        { key: "D", text: "放在脚手架边缘" }
      ],
      answer: ["B"], explanation: "工具应装入工具袋或采取可靠的防坠系挂措施，严禁抛掷传递或放置在临边、脚手架边缘。",
      difficulty: "未知", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q11", bankId: "b-gaochu", chapterId: "gc-edge", type: "judge",
      stem: "雨天、雪天进行高处作业时，必须采取可靠的防滑、防寒和防冻措施。",
      options: [{ key: "A", text: "正确" }, { key: "B", text: "错误" }],
      answer: ["A"], explanation: "雨雪天气作业面湿滑，必须采取防滑、防寒、防冻措施；恶劣天气达到停止作业条件时应停止作业。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q12", bankId: "b-gaochu", chapterId: "gc-ppe", type: "single",
      stem: "安全带的正确挂点是（　）。",
      options: [
        { key: "A", text: "可能移动的构件" },
        { key: "B", text: "牢固可靠的结构件" },
        { key: "C", text: "临时拉扯的绳索" },
        { key: "D", text: "防护栏杆扶手" }
      ],
      answer: ["B"], explanation: "安全带应挂在牢固可靠的结构件或专设挂点上，不能挂在移动、不牢固或可能失效的构件上。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q13", bankId: "b-gaochu", chapterId: "gc-ppe", type: "multiple",
      stem: "高处作业的“三宝”包括（　）。",
      options: [
        { key: "A", text: "安全帽" },
        { key: "B", text: "安全带" },
        { key: "C", text: "安全网" },
        { key: "D", text: "防滑手套" }
      ],
      answer: ["A", "B", "C"], explanation: "建筑施工安全“三宝”指安全帽、安全带、安全网。它们分别承担头部保护、坠落防护和平面防护。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q14", bankId: "b-gaochu", chapterId: "gc-base", type: "single",
      stem: "作业高度为 25 m 的高处作业，属于（　）高处作业。",
      options: [
        { key: "A", text: "一级" },
        { key: "B", text: "二级" },
        { key: "C", text: "三级" },
        { key: "D", text: "四级" }
      ],
      answer: ["C"], explanation: "高处作业按高度分为四级：2 m 至 5 m 为一级，5 m 以上至 15 m 为二级，15 m 以上至 30 m 为三级，30 m 以上为四级。",
      difficulty: "较难", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q15", bankId: "b-gaochu", chapterId: "gc-ppe", type: "judge",
      stem: "高处作业人员可以穿硬底鞋或拖鞋作业。",
      options: [{ key: "A", text: "正确" }, { key: "B", text: "错误" }],
      answer: ["B"], explanation: "高处作业人员应穿防滑鞋，禁止穿硬底鞋、拖鞋等易滑倒的鞋类，避免在作业面失稳滑倒。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q16", bankId: "b-gaochu", chapterId: "gc-emergency", type: "single",
      stem: "发现有人高处坠落受伤，现场人员首先应当（　）。",
      options: [
        { key: "A", text: "立即搬动伤者送医" },
        { key: "B", text: "拨打急救电话，保护现场，不随意搬动伤者" },
        { key: "C", text: "给伤者喂水" },
        { key: "D", text: "扶伤者站立行走" }
      ],
      answer: ["B"], explanation: "高处坠落可能造成脊柱、颅脑等损伤，应拨打急救电话、保护现场并避免随意搬动伤者，防止二次伤害。",
      difficulty: "中等", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q17", bankId: "b-dianya", chapterId: "dy-shock", type: "single",
      stem: "人体触电时，危险性最大的电流路径是（　）。",
      options: [
        { key: "A", text: "左手到右手" },
        { key: "B", text: "左手到脚" },
        { key: "C", text: "右手到脚" },
        { key: "D", text: "脚到脚" }
      ],
      answer: ["B"], explanation: "左手到脚的电流路径经过心脏，最容易引起心室颤动，因此危险性最大。",
      difficulty: "中等", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q18", bankId: "b-dianya", chapterId: "dy-shock", type: "judge",
      stem: "发现有人触电，应首先切断电源或用绝缘物使触电者脱离电源。",
      options: [{ key: "A", text: "正确" }, { key: "B", text: "错误" }],
      answer: ["A"], explanation: "触电急救的首要步骤是使触电者尽快脱离电源；在未脱离电源前，救护人员不得直接接触触电者。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q19", bankId: "b-dianya", chapterId: "dy-fire", type: "single",
      stem: "低压验电器一般用于检验（　）V 以下的电压。",
      options: [
        { key: "A", text: "220" },
        { key: "B", text: "380" },
        { key: "C", text: "500" },
        { key: "D", text: "1000" }
      ],
      answer: ["C"], explanation: "低压验电器适用于 500 V 以下电压的检验。使用前应确认验电器完好并在有效检验期内。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q20", bankId: "b-dianya", chapterId: "dy-fire", type: "multiple",
      stem: "发生电气火灾时，正确的处置方式包括（　）。",
      options: [
        { key: "A", text: "先切断电源" },
        { key: "B", text: "使用干粉灭火器灭火" },
        { key: "C", text: "直接用水扑救带电设备" },
        { key: "D", text: "火势较大时拨打 119" }
      ],
      answer: ["A", "B", "D"], explanation: "电气火灾应先断电，使用干粉等不导电灭火剂，并及时报警。带电情况下直接用水扑救存在触电危险。",
      difficulty: "未知", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q21", bankId: "b-dianya", chapterId: "dy-shock", type: "judge",
      stem: "更换熔断器时，可以带电操作。",
      options: [{ key: "A", text: "正确" }, { key: "B", text: "错误" }],
      answer: ["B"], explanation: "更换熔断器应断电并验电，确认无电后再操作，严禁带电更换，避免触电和电弧伤害。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q22", bankId: "b-dianya", chapterId: "dy-fire", type: "single",
      stem: "用于人身保护的漏电保护器，其额定漏电动作电流一般不大于（　）mA。",
      options: [
        { key: "A", text: "10" },
        { key: "B", text: "30" },
        { key: "C", text: "50" },
        { key: "D", text: "100" }
      ],
      answer: ["B"], explanation: "用于人身保护的漏电保护器，额定漏电动作电流一般不大于 30 mA，动作时间不大于 0.1 s。",
      difficulty: "中等", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q23", bankId: "b-dianya", chapterId: "dy-fire", type: "single",
      stem: "保护接地线应采用（　）颜色的导线。",
      options: [
        { key: "A", text: "红色" },
        { key: "B", text: "黄绿双色" },
        { key: "C", text: "蓝色" },
        { key: "D", text: "黑色" }
      ],
      answer: ["B"], explanation: "保护接地线应采用黄绿双色标识，便于在安装和检修中快速识别，防止误接。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    },
    {
      id: "q24", bankId: "b-dianya", chapterId: "dy-shock", type: "judge",
      stem: "绝缘手套使用前应进行外观检查和充气检漏。",
      options: [{ key: "A", text: "正确" }, { key: "B", text: "错误" }],
      answer: ["A"], explanation: "绝缘手套使用前应检查外观有无破损、老化，并进行充气检漏，确认无漏气后方可使用。",
      difficulty: "简单", source: "演示题库 · 2026", version: 1
    }
  ];

  const DRAFTS = [
    {
      id: "d1",
      stem: "高处作业中，安全带的正确系挂方式是（　）。",
      options: [
        { key: "A", text: "挂在工作面下方的构件上" },
        { key: "B", text: "挂在牢固结构上并保持高挂低用" },
        { key: "C", text: "挂在脚手架横杆的活动端" },
        { key: "D", text: "挂在随身工具袋上" }
      ],
      answer: ["B"],
      explanation: "安全带应挂在牢固可靠的结构件或专设挂点上，并保持高挂低用。",
      type: "single", chapterId: "gc-ppe", difficulty: "简单"
    },
    {
      id: "d2",
      stem: "脚手架作业层应满铺脚手板，并设置防护栏杆和挡脚板。",
      options: [{ key: "A", text: "正确" }, { key: "B", text: "错误" }],
      answer: ["A"],
      explanation: "脚手架作业层应满铺、铺稳脚手板，设置防护栏杆与挡脚板，防止人员和物料坠落。",
      type: "judge", chapterId: "gc-edge", difficulty: "简单"
    },
    {
      id: "d3",
      stem: "雷雨天气时，可以在露天金属脚手架上继续作业，只要佩戴安全带即可。",
      options: [{ key: "A", text: "正确" }, { key: "B", text: "错误" }],
      answer: ["B"],
      explanation: "雷雨天气应停止露天高处作业并撤离至安全区域，佩戴安全带不能消除雷击风险。",
      type: "judge", chapterId: "gc-base", difficulty: "中等"
    }
  ];

  function buildAttempt(id, offset, correctTarget, unansweredCount, title) {
    const qids = QUESTIONS.slice(0, 20).map(function (q) { return q.id; });
    const unanswered = qids.slice(qids.length - unansweredCount);
    let correctQids = qids.filter(function (_, i) { return i % 4 !== 1; });
    if (correctQids.length > correctTarget) correctQids = correctQids.slice(0, correctTarget);
    while (correctQids.length < correctTarget) {
      const next = qids.find(function (qid) { return !correctQids.includes(qid) && !unanswered.includes(qid); });
      if (!next) break;
      correctQids.push(next);
    }
    const chosen = {};
    const items = qids.map(function (qid) {
      const q = QUESTIONS.find(function (item) { return item.id === qid; });
      const bank = BANKS.find(function (item) { return item.id === q.bankId; });
      const chapter = bank.chapters.find(function (item) { return item.id === q.chapterId; });
      let pick = null;
      if (!unanswered.includes(qid)) {
        pick = correctQids.includes(qid)
          ? q.answer.slice()
          : [q.options.find(function (o) { return !q.answer.includes(o.key); }).key];
        chosen[qid] = pick;
      }
      return {
        qid: qid, stem: q.stem, type: q.type, chapter: chapter.name,
        answer: q.answer.slice(), chosen: pick, correct: Boolean(pick && correctQids.includes(qid))
      };
    });
    const answered = items.filter(function (item) { return item.chosen; }).length;
    const correct = items.filter(function (item) { return item.correct; }).length;
    const sections = {};
    items.forEach(function (item) {
      const key = item.chapter;
      if (!sections[key]) sections[key] = { name: key, count: 0, correct: 0 };
      sections[key].count += 1;
      if (item.correct) sections[key].correct += 1;
    });
    return {
      id: id,
      title: title,
      date: shift(offset),
      score: Math.round((correct / items.length) * 100),
      pass: 70,
      total: 100,
      answeredCount: answered,
      correctCount: correct,
      unanswered: unansweredCount,
      accuracy: Math.round((correct / answered) * 100),
      durationSec: 18 * 60 + offset * 12,
      finishMode: "到期自动收卷",
      recorded: false,
      sections: Object.keys(sections).map(function (k) { return sections[k]; }),
      items: items,
      chosen: chosen
    };
  }

  const PLAN_DAYS = [
    {
      date: shift(0),
      tasks: [
        { id: "pt-0-1", type: "到期复习", title: "到期复习 · 6 题", desc: "按真实到期队列巩固，不推迟", count: 6, minutes: 10, preset: "due", done: true, skipped: false },
        { id: "pt-0-2", type: "薄弱突破", title: "薄弱突破 · 多选题", desc: "聚焦漏选与绝对化表述", count: 5, minutes: 12, preset: "weak", done: true, skipped: false },
        { id: "pt-0-3", type: "顺序通刷", title: "顺序通刷 · 新题 8 题", desc: "按题库真实顺序推进", count: 8, minutes: 16, preset: "sequential", done: false, skipped: false },
        { id: "pt-0-4", type: "限时小测", title: "限时小测 · 10 题", desc: "训练答题速度与稳定性", count: 10, minutes: 10, preset: "timed", done: false, skipped: false }
      ]
    },
    {
      date: shift(1),
      tasks: [
        { id: "pt-1-1", type: "到期复习", title: "到期复习 · 预计 8 题", desc: "到期量随前一日作答更新", count: 8, minutes: 12, preset: "due", done: false, skipped: false },
        { id: "pt-1-2", type: "专项训练", title: "临边防护专项 · 6 题", desc: "针对当前正确率最低章节", count: 6, minutes: 12, preset: "weak", done: false, skipped: false },
        { id: "pt-1-3", type: "独立模考", title: "模拟卷 A · 20 题", desc: "限时 20 分钟，独立作答", count: 20, minutes: 20, preset: "mock", done: false, skipped: false }
      ]
    },
    {
      date: shift(2),
      tasks: [
        { id: "pt-2-1", type: "到期复习", title: "到期复习 · 预计 6 题", desc: "保持到期队列清空", count: 6, minutes: 10, preset: "due", done: false, skipped: false },
        { id: "pt-2-2", type: "顺序通刷", title: "顺序通刷 · 新题 10 题", desc: "扩大题库覆盖", count: 10, minutes: 18, preset: "sequential", done: false, skipped: false }
      ]
    },
    {
      date: shift(3),
      tasks: [
        { id: "pt-3-1", type: "错题攻克", title: "错题攻克 · 全部错题", desc: "重做后清除已掌握的错题", count: 5, minutes: 12, preset: "wrong", done: false, skipped: false },
        { id: "pt-3-2", type: "限时小测", title: "限时小测 · 10 题", desc: "控制单题用时", count: 10, minutes: 10, preset: "timed", done: false, skipped: false }
      ]
    },
    {
      date: shift(4),
      tasks: [
        { id: "pt-4-1", type: "到期复习", title: "到期复习 · 预计 8 题", desc: "配合考试日期调整", count: 8, minutes: 12, preset: "due", done: false, skipped: false },
        { id: "pt-4-2", type: "独立模考", title: "模拟卷 A · 20 题", desc: "检验独立成绩", count: 20, minutes: 20, preset: "mock", done: false, skipped: false }
      ]
    },
    {
      date: shift(5),
      tasks: [
        { id: "pt-5-1", type: "高频易错", title: "考前易错速记 · 12 题", desc: "只看高频失分点", count: 12, minutes: 15, preset: "wrong", done: false, skipped: false },
        { id: "pt-5-2", type: "到期复习", title: "到期复习 · 预计 5 题", desc: "维持状态", count: 5, minutes: 8, preset: "due", done: false, skipped: false }
      ]
    },
    {
      date: shift(6),
      tasks: [
        { id: "pt-6-1", type: "状态维持", title: "考试日 · 只看错题与笔记", desc: "不安排新题，不做长模考", count: 8, minutes: 10, preset: "wrong", done: false, skipped: false }
      ]
    }
  ];

  const HISTORY = [
    { date: shift(-8), accuracy: 62, count: 18, minutes: 32 },
    { date: shift(-6), accuracy: 66, count: 20, minutes: 30 },
    { date: shift(-4), accuracy: 71, count: 16, minutes: 26 },
    { date: shift(-3), accuracy: 68, count: 22, minutes: 35 },
    { date: shift(-1), accuracy: 74, count: 14, minutes: 24 },
    { date: shift(0), accuracy: 78, count: 8, minutes: 16 }
  ];

  const MOCK_HISTORY = [
    buildAttempt("mock-seed-1", -2, 15, 1, "高处作业 · 模拟卷 A"),
    buildAttempt("mock-seed-2", -9, 13, 2, "高处作业 · 模拟卷 A")
  ];

  function seedState() {
    return {
      settings: {
        theme: "editorial",
        mode: "system",
        density: "comfortable",
        timer: true,
        instantJudge: false
      },
      goal: {
        name: "高处作业理论 · 特种作业操作证",
        date: shift(6),
        pass: 70,
        target: 80
      },
      banks: JSON.parse(JSON.stringify(BANKS)),
      questions: JSON.parse(JSON.stringify(QUESTIONS)),
      records: {
        q1: { answered: true, correct: true, attempts: 1, due: shift(-1) },
        q2: { answered: true, correct: true, attempts: 2, due: shift(0) },
        q3: { answered: true, correct: false, attempts: 2, wrong: true, due: shift(1) },
        q4: { answered: true, correct: true, attempts: 1, due: shift(0) },
        q5: { weak: true, attempts: 1 },
        q6: { answered: true, correct: false, attempts: 2, wrong: true, due: shift(0) },
        q7: { excluded: true, excludedAt: shift(-3) },
        q8: { answered: true, correct: true, attempts: 1, due: shift(0) },
        q9: { weak: true },
        q10: { answered: true, correct: false, attempts: 1, wrong: true, due: shift(1) },
        q11: { answered: true, correct: true, attempts: 1 },
        q12: { due: shift(0) },
        q13: { answered: true, correct: true, attempts: 1 },
        q14: {},
        q15: { answered: true, correct: true, attempts: 1 },
        q16: {},
        q17: { answered: true, correct: true, attempts: 1 },
        q18: { answered: true, correct: true, attempts: 1 },
        q19: { answered: true, correct: false, attempts: 1, wrong: true, due: shift(0) },
        q20: { weak: true },
        q21: { excluded: true, excludedAt: shift(-2) },
        q22: { answered: true, correct: false, attempts: 2, wrong: true, due: shift(1) },
        q23: { answered: true, correct: true, attempts: 1 },
        q24: {}
      },
      notes: {
        q5: "多选题先排除绝对化、无关项，再核对是否问“包括”。"
      },
      drafts: JSON.parse(JSON.stringify(DRAFTS)),
      importHistory: [
        { id: "imp-seed", title: "高处作业_补充题.json", count: 12, date: shift(-4), status: "已入库" }
      ],
      members: [
        { id: "m1", name: "林澈", account: "linche@instance.local", role: "owner" },
        { id: "m2", name: "周敏", account: "zhoumin@instance.local", role: "editor" },
        { id: "m3", name: "陈一帆", account: "chenyf@instance.local", role: "viewer" }
      ],
      activity: {
        todayCount: 8,
        todayCorrect: 6,
        minutes: 26,
        streak: 5,
        history: JSON.parse(JSON.stringify(HISTORY))
      },
      plan: { start: shift(0), budget: 90, days: JSON.parse(JSON.stringify(PLAN_DAYS)) },
      sessions: { practice: null, mock: null },
      mockHistory: JSON.parse(JSON.stringify(MOCK_HISTORY)),
      aiConfigured: false
    };
  }

  window.EasyExamData = {
    BANKS: BANKS,
    QUESTIONS: QUESTIONS,
    DRAFTS: DRAFTS,
    TODAY: TODAY,
    seedState: seedState
  };
})();
