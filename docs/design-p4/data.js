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
  const SOURCE = "演示题库 · 2026";

  /* 内置示意图使用内联 SVG，不请求外部图片；用于验证图片题与长材料的阅读形态。 */
  function diagram(kind) {
    const accent = "#2c6c68";
    const ink = "#2b2723";
    const paper = "#f7f4ec";
    const grid = "#d9d2c2";
    let body = "";
    if (kind === "edge") {
      body =
        '<rect x="40" y="40" width="560" height="280" fill="' + paper + '" stroke="' + grid + '"/>' +
        '<rect x="90" y="210" width="460" height="26" fill="' + ink + '"/>' +
        '<rect x="90" y="236" width="460" height="54" fill="#e6dfcf" stroke="' + grid + '"/>' +
        '<path d="M110 210V120M510 210V120M110 120h400" stroke="' + accent + '" stroke-width="8" fill="none"/>' +
        '<path d="M110 160h400M110 190h400" stroke="' + accent + '" stroke-width="4" fill="none" opacity=".55"/>' +
        '<path d="M90 236v54h460v-54" fill="none" stroke="' + ink + '" stroke-width="3"/>' +
        '<text x="320" y="100" text-anchor="middle" font-family="sans-serif" font-size="20" fill="' + ink + '">临边作业面 · 防护栏杆</text>' +
        '<text x="320" y="330" text-anchor="middle" font-family="sans-serif" font-size="17" fill="' + accent + '">上杆高度 ≥ 1.2 m · 挡脚板 ≥ 180 mm</text>';
    } else if (kind === "hole") {
      body =
        '<rect x="40" y="40" width="560" height="280" fill="' + paper + '" stroke="' + grid + '"/>' +
        '<rect x="70" y="90" width="500" height="190" fill="#e6dfcf" stroke="' + ink + '" stroke-width="3"/>' +
        '<rect x="240" y="150" width="160" height="90" fill="' + paper + '" stroke="' + accent + '" stroke-width="6"/>' +
        '<path d="M240 150h160M240 240h160" stroke="' + ink + '" stroke-width="3" stroke-dasharray="8 6"/>' +
        '<text x="320" y="205" text-anchor="middle" font-family="sans-serif" font-size="19" fill="' + ink + '">洞口</text>' +
        '<text x="320" y="320" text-anchor="middle" font-family="sans-serif" font-size="17" fill="' + accent + '">盖板须固定 · 能承受预期荷载 · 设警示</text>';
    } else {
      body =
        '<rect x="40" y="40" width="560" height="280" fill="' + paper + '" stroke="' + grid + '"/>' +
        '<path d="M100 260 320 70 540 260z" fill="#e6dfcf" stroke="' + ink + '" stroke-width="4"/>' +
        '<circle cx="320" cy="70" r="16" fill="' + accent + '"/>' +
        '<path d="M320 70v190" stroke="' + accent + '" stroke-width="6" stroke-dasharray="10 8"/>' +
        '<text x="320" y="300" text-anchor="middle" font-family="sans-serif" font-size="18" fill="' + ink + '">安全绳应高挂低用</text>';
    }
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360" role="img">' + body + "</svg>";
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  const BANKS = [
    {
      id: "b-gaochu",
      name: "高处作业 · 安全技术理论",
      short: "高处作业",
      description: "特种作业操作证理论演示题库，覆盖分级、防护、临边洞口与应急处置。",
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
      description: "低压电工作业理论演示题库，覆盖触电急救、电气防火、安全用具与配电线路。",
      chapters: [
        { id: "dy-shock", name: "触电与急救" },
        { id: "dy-fire", name: "电气防火与设备" },
        { id: "dy-safe", name: "安全用具与操作" },
        { id: "dy-line", name: "低压配电与线路" }
      ]
    },
    {
      id: "b-general",
      name: "安全生产通用知识",
      short: "安全通用",
      description: "安全生产法规、风险辨识与现场急救的通用演示题库。",
      chapters: [
        { id: "ge-law", name: "法规与责任" },
        { id: "ge-risk", name: "风险辨识与作业许可" },
        { id: "ge-firstaid", name: "应急与事故处理" }
      ]
    }
  ];

  // [id, chapterId, type, difficulty, stem, options, answer, explanation]
  const RAW = [
    ["q1", "gc-base", "single", "简单", "高处作业是指在坠落高度基准面（　）及以上、有可能发生坠落的高处进行的作业。", ["1.5 m", "2 m", "3 m", "5 m"], ["B"], "依据高处作业分级标准，凡在坠落高度基准面 2 m 及以上有可能坠落的高处进行的作业，均称为高处作业。"],
    ["q2", "gc-base", "single", "较难", "作业高度为 25 m 的高处作业，属于（　）高处作业。", ["一级", "二级", "三级", "四级"], ["C"], "2 m 至 5 m 为一级，5 m 以上至 15 m 为二级，15 m 以上至 30 m 为三级，30 m 以上为四级。"],
    ["q3", "gc-base", "single", "中等", "作业高度为 12 m 的高处作业，属于（　）高处作业。", ["一级", "二级", "三级", "四级"], ["B"], "12 m 处于 5 m 以上至 15 m 区间，属于二级高处作业。"],
    ["q4", "gc-base", "single", "中等", "坠落高度基准面是指从作业位置到（　）的垂直距离所确定的平面。", ["作业平台面", "最低坠落着落点", "脚手架横杆", "建筑物屋顶"], ["B"], "坠落高度基准面取作业位置下方最低坠落着落点所在的水平面，而不是作业平台本身。"],
    ["q5", "gc-base", "judge", "简单", "高处作业前应进行安全技术交底，作业人员应清楚作业内容、风险与防护措施。", ["正确", "错误"], ["A"], "安全技术交底是作业前确认风险与措施的必要环节，未交底不得作业。"],
    ["q6", "gc-base", "multiple", "中等", "高处作业分级通常综合考虑的因素包括（　）。", ["作业高度", "作业环境", "坠落风险程度", "作业人员年龄"], ["A", "B", "C"], "高处作业分级依据高度、环境与坠落风险，年龄不是分级依据。"],
    ["q7", "gc-base", "judge", "中等", "交叉作业时，上下两层可以同时作业，只要作业人员佩戴安全带即可。", ["正确", "错误"], ["B"], "交叉作业应设置隔离防护或错开作业时间，佩戴安全带不能替代隔离措施。"],
    ["q8", "gc-base", "single", "简单", "高处作业人员应定期进行（　），不适合高处作业者不得上岗。", ["体重测量", "健康检查", "视力美容", "体能比赛"], ["B"], "高处作业对平衡、视力、心血管等有要求，应按规定进行健康检查。"],
    ["q9", "gc-base", "judge", "简单", "雷雨、大雪、大雾等恶劣天气时，应停止露天高处作业。", ["正确", "错误"], ["A"], "恶劣天气会显著增加坠落与雷击风险，应停止露天高处作业并撤离。"],
    ["q10", "gc-base", "single", "中等", "夜间进行高处作业时，作业场所应具备（　）。", ["足够照明", "音乐播放", "手机信号", "临时座椅"], ["A"], "夜间作业必须有足够照明，并保证通道、作业面与警示标识清晰可见。"],
    ["q11", "gc-base", "single", "中等", "高处作业平台的施工荷载应（　）。", ["随意堆放", "不超过设计允许值", "集中在边缘", "由作业人员估算"], ["B"], "作业平台不得超载，材料与人员荷载应控制在设计允许范围内。"],
    ["q12", "gc-base", "judge", "中等", "洞口盖板只要放上去即可，不必固定，也不必设置警示标识。", ["正确", "错误"], ["B"], "洞口盖板应固定牢靠，能承受预期荷载，并设置明显警示标识。"],
    ["q13", "gc-base", "multiple", "中等", "高处作业前应确认的现场条件包括（　）。", ["作业面与通道", "防护设施", "天气与风力", "个人手机电量"], ["A", "B", "C"], "作业面、通道、防护设施与天气条件都属于作业前必须确认的内容。"],
    ["q14", "gc-base", "single", "简单", "高处作业安全标志应设置在（　）。", ["隐蔽角落", "作业区域入口及危险部位", "办公室内", "个人工具袋"], ["B"], "警示标志应设置在作业区域入口和危险部位，确保人员进入前可见。"],
    ["q15", "gc-base", "judge", "中等", "作业高度虽然不高，但下方存在尖锐物或机械设备时，坠落风险仍然需要评估。", ["正确", "错误"], ["A"], "坠落风险不仅取决于高度，还与着落面状况和下方环境有关。"],
    ["q16", "gc-ppe", "single", "简单", "安全带应遵循（　）的使用原则，才能在坠落时减小冲击。", ["低挂高用", "高挂低用", "水平悬挂", "挂在移动构件上"], ["B"], "安全带应高挂低用，挂点高于腰部并固定在牢固结构上，低挂高用会加大坠落距离。"],
    ["q17", "gc-ppe", "single", "简单", "安全带的正确挂点是（　）。", ["可能移动的构件", "牢固可靠的结构件", "临时拉扯的绳索", "防护栏杆扶手"], ["B"], "安全带应挂在牢固可靠的结构件或专设挂点上，不能挂在移动或可能失效的构件上。"],
    ["q18", "gc-ppe", "judge", "简单", "安全帽受到严重冲击后，只要外观完好就可以继续使用。", ["正确", "错误"], ["B"], "受过严重冲击的安全帽内部结构可能已损伤，即使外观完好也应报废更换。"],
    ["q19", "gc-ppe", "judge", "简单", "佩戴安全帽时应系紧下颏带，防止作业中安全帽脱落。", ["正确", "错误"], ["A"], "不系下颏带时安全帽容易在碰撞或低头时脱落，失去防护作用。"],
    ["q20", "gc-ppe", "multiple", "简单", "高处作业的“三宝”包括（　）。", ["安全帽", "安全带", "安全网", "防滑手套"], ["A", "B", "C"], "安全“三宝”指安全帽、安全带、安全网，分别承担头部、坠落与平面防护。"],
    ["q21", "gc-ppe", "judge", "简单", "高处作业人员可以穿硬底鞋或拖鞋作业。", ["正确", "错误"], ["B"], "高处作业应穿防滑鞋，禁止穿硬底鞋、拖鞋等易滑倒的鞋类。"],
    ["q22", "gc-ppe", "single", "简单", "安全带使用前，首先应检查（　）。", ["外观、部件与标签是否完好有效", "生产厂家的广告语", "颜色是否流行", "价格是否合理"], ["A"], "使用前应检查织带、卡扣、挂钩及标签，确认无破损、变形并在有效期内。"],
    ["q23", "gc-ppe", "single", "中等", "安全带上的缓冲器主要作用是（　）。", ["减小坠落时的冲击力", "增加佩戴重量", "方便悬挂工具", "替代安全绳"], ["A"], "缓冲器在坠落时通过可控变形吸收能量，降低人体受到的冲击力。"],
    ["q24", "gc-ppe", "multiple", "中等", "安全网使用前应检查（　）。", ["网绳有无破损", "系挂点是否牢固", "网内有无杂物", "网的颜色是否时尚"], ["A", "B", "C"], "安全网应检查网体完好、系挂牢固并清理网内杂物，颜色不属于安全技术条件。"],
    ["q25", "gc-ppe", "single", "中等", "安全帽的下颏带应（　）。", ["保持松弛", "系紧并贴合", "剪掉不用", "挂在帽檐上"], ["B"], "下颏带应系紧，使安全帽在受到冲击时不致脱落。"],
    ["q26", "gc-ppe", "judge", "中等", "绝缘手套可以代替普通防护手套用于所有高处作业。", ["正确", "错误"], ["B"], "防护用品应按作业风险选择，绝缘手套用于电气防护，不能替代防滑、防割等专用手套。"],
    ["q27", "gc-ppe", "single", "简单", "高处作业时，工具应（　）。", ["随手放在栏杆上", "装入工具袋或采取防坠系挂", "上下抛掷传递", "放在脚手架边缘"], ["B"], "工具应装入工具袋或采取可靠的防坠系挂措施，严禁放置在临边或抛掷传递。"],
    ["q28", "gc-ppe", "judge", "简单", "安全网可以随意用铁丝绑扎在脚手架外侧，不必考虑系挂点强度。", ["正确", "错误"], ["B"], "安全网系挂点应具有足够强度，系挂方式应符合规范，否则无法承受坠落冲击。"],
    ["q29", "gc-ppe", "multiple", "中等", "个体防护用品选择应考虑（　）。", ["作业风险类型", "产品有效期", "佩戴舒适与贴合", "外观是否流行"], ["A", "B", "C"], "防护用品应按风险选择，确认有效期，并保证佩戴贴合、不影响作业。"],
    ["q30", "gc-ppe", "single", "中等", "发现安全带织带出现割伤、烧灼或严重磨损时，应（　）。", ["继续使用", "打结后使用", "立即停止使用并更换", "用胶带缠绕"], ["C"], "织带损伤会显著降低强度，应立即停用更换，不得修补后继续使用。"],
    ["q31", "gc-edge", "single", "中等", "临边作业的防护栏杆上杆高度一般不应低于（　）。", ["0.8 m", "1.0 m", "1.2 m", "1.5 m"], ["C"], "临边防护栏杆上杆高度一般不低于 1.2 m，并应设置中杆与挡脚板。"],
    ["q32", "gc-edge", "multiple", "中等", "临边防护栏杆通常应包括（　）。", ["上杆", "中杆", "挡脚板", "装饰灯带"], ["A", "B", "C"], "防护栏杆由上下横杆、立柱与挡脚板组成，形成连续防护。"],
    ["q33", "gc-edge", "judge", "简单", "临边防护栏杆可以随意拆除，作业完成后再恢复。", ["正确", "错误"], ["B"], "防护栏杆不得擅自拆除，确需临时拆除时应采取替代防护并在作业后立即恢复。"],
    ["q34", "gc-edge", "single", "中等", "电梯井口应设置（　）。", ["临时座椅", "高度不低于 1.2 m 的防护门或栏杆", "单根警戒绳", "仅张贴告示"], ["B"], "电梯井口应设置定型化防护门或防护栏杆，并固定牢靠、设置警示。"],
    ["q35", "gc-edge", "judge", "中等", "洞口盖板应能承受预期荷载，并采取防止移位的固定措施。", ["正确", "错误"], ["A"], "盖板不仅要覆盖洞口，还应具备承载能力并固定，防止人员踩踏时移位。"],
    ["q36", "gc-edge", "single", "简单", "临边作业是指作业面边缘（　）时进行的作业。", ["有可靠防护", "无可靠防护", "有照明", "有监护人"], ["B"], "临边作业的关键特征是在作业面边缘无可靠防护设施的情况下作业。"],
    ["q37", "gc-edge", "single", "简单", "洞口作业是指作业面有（　）时进行的作业。", ["积水", "孔洞或缺口", "照明", "围挡"], ["B"], "洞口作业指在孔、洞、缺口等部位附近进行的作业，存在人员或物料坠落风险。"],
    ["q38", "gc-edge", "multiple", "中等", "屋面作业的防护措施可以包括（　）。", ["临边防护栏杆", "安全网", "安全带与生命线", "取消所有通道"], ["A", "B", "C"], "屋面作业应设置临边防护、安全网或生命线等可靠防坠措施。"],
    ["q39", "gc-edge", "judge", "简单", "脚手架作业层应满铺脚手板，并设置防护栏杆和挡脚板。", ["正确", "错误"], ["A"], "作业层满铺、铺稳脚手板，并设置防护栏杆与挡脚板，可防止人员和物料坠落。"],
    ["q40", "gc-edge", "single", "中等", "脚手架剪刀撑的主要作用是（　）。", ["增加整体稳定性", "方便悬挂广告", "替代连墙件", "装饰脚手架"], ["A"], "剪刀撑与连墙件共同保证脚手架的整体稳定，防止侧向失稳。"],
    ["q41", "gc-edge", "single", "中等", "脚手架连墙件的作用是（　）。", ["将脚手架与建筑结构可靠连接", "悬挂工具", "增加踏板宽度", "代替安全网"], ["A"], "连墙件把脚手架与主体结构连接，承受风荷载与侧向力，是稳定性的关键。"],
    ["q42", "gc-edge", "judge", "中等", "密目式安全网可以完全替代临边防护栏杆。", ["正确", "错误"], ["B"], "安全网与防护栏杆作用不同，安全网不能替代栏杆的阻挡与警示作用。"],
    ["q43", "gc-edge", "single", "较难", "临边防护栏杆的挡脚板高度一般不小于（　）。", ["80 mm", "120 mm", "180 mm", "300 mm"], ["C"], "挡脚板通常不小于 180 mm，用于防止工具、材料从边缘滑落。"],
    ["q44", "gc-edge", "multiple", "中等", "洞口防护可以根据洞口尺寸采用（　）。", ["牢固盖板", "防护栏杆", "安全平网", "仅放一块木板不固定"], ["A", "B", "C"], "洞口防护可采用盖板、栏杆或安全网，但都必须牢固可靠；未固定的木板不合格。"],
    ["q45", "gc-edge", "judge", "中等", "拆除脚手架应自上而下逐层进行，不得上下同时拆除。", ["正确", "错误"], ["A"], "脚手架拆除应自上而下逐层进行，连墙件随脚手架逐层拆除，严禁上下同时作业。"],
    ["q46", "gc-emergency", "single", "简单", "遇有（　）级及以上大风时，应停止露天高处作业。", ["四级", "五级", "六级", "八级"], ["C"], "六级及以上大风会显著影响人员平衡与构件稳定，应停止露天高处作业。"],
    ["q47", "gc-emergency", "judge", "简单", "高处作业工具可以用抛掷方式上下传递，以提高效率。", ["正确", "错误"], ["B"], "严禁抛掷工具和材料，应使用工具袋、绳索等可靠方式传递。"],
    ["q48", "gc-emergency", "single", "中等", "发现有人高处坠落受伤，现场人员首先应当（　）。", ["立即搬动伤者送医", "拨打急救电话，保护现场，不随意搬动伤者", "给伤者喂水", "扶伤者站立行走"], ["B"], "高处坠落可能造成脊柱、颅脑损伤，应呼叫急救、保护现场并避免随意搬动。"],
    ["q49", "gc-emergency", "single", "简单", "医疗急救电话是（　）。", ["110", "119", "120", "122"], ["C"], "医疗急救拨打 120；火警 119，匪警 110，交通事故 122。"],
    ["q50", "gc-emergency", "judge", "中等", "发现有人中暑，应迅速将其移到阴凉通风处并补充水分。", ["正确", "错误"], ["A"], "中暑急救应先脱离高温环境、降温并补充水分，严重时立即送医。"],
    ["q51", "gc-emergency", "multiple", "中等", "高处坠落事故现场处置应注意（　）。", ["保护现场", "避免二次伤害", "及时报警与呼救", "随意移动伤者"], ["A", "B", "C"], "现场应保护、呼救并避免二次伤害，不能随意搬动疑似脊柱损伤的伤者。"],
    ["q52", "gc-emergency", "single", "中等", "作业现场发生火情时，应首先（　）。", ["乘坐电梯逃生", "判断火情并报警，按疏散路线撤离", "返回取工具", "躲在角落"], ["B"], "应先报警并按疏散路线撤离，不能乘坐电梯或返回危险区域。"],
    ["q53", "gc-emergency", "judge", "简单", "发生生产安全事故后，现场人员应及时报告，不得隐瞒不报。", ["正确", "错误"], ["A"], "事故报告是法定义务，隐瞒、迟报、漏报都可能延误救援并承担责任。"],
    ["q54", "gc-emergency", "single", "中等", "成人心肺复苏时，胸外按压的位置应在（　）。", ["胸骨下半部", "左侧肋骨", "腹部", "颈部"], ["A"], "成人胸外按压位置为胸骨下半部，按压深度与频率应符合急救规范。"],
    ["q55", "gc-emergency", "single", "中等", "对四肢大出血伤者，现场可优先采用（　）。", ["直接加压包扎止血", "热敷", "饮酒", "剧烈活动"], ["A"], "直接加压包扎是常用的现场止血方法，必要时使用止血带并记录时间。"],
    ["q56", "gc-emergency", "judge", "中等", "怀疑伤者骨折时，应就地固定后再搬运，避免骨折端移动造成二次损伤。", ["正确", "错误"], ["A"], "骨折应先固定后搬运，减少疼痛与血管神经损伤风险。"],
    ["q57", "gc-emergency", "multiple", "中等", "高处作业应急预案应包括（　）。", ["报警与联络方式", "现场处置与疏散", "救援设备与人员", "隐瞒事故流程"], ["A", "B", "C"], "预案应覆盖报警、处置、疏散与救援资源，隐瞒事故不是预案内容。"],
    ["q58", "gc-emergency", "single", "简单", "作业现场发生触电事故时，首先应（　）。", ["直接用手拉开伤者", "切断电源或用绝缘物使伤者脱离电源", "给伤者喝水", "等待伤者自行恢复"], ["B"], "触电急救首先使伤者脱离电源，未断电前不得直接接触伤者。"],
    ["q59", "gc-emergency", "judge", "中等", "急救时应先判断现场环境是否安全，再接近伤者。", ["正确", "错误"], ["A"], "现场环境不安全时施救者也可能受伤，应先排除或控制风险。"],
    ["q60", "gc-emergency", "single", "中等", "事故现场设置警戒的主要目的是（　）。", ["防止无关人员进入造成二次伤害", "方便拍照", "增加现场人气", "遮挡阳光"], ["A"], "警戒隔离可防止无关人员进入危险区域，保护现场并避免二次伤害。"],

    ["q61", "dy-shock", "single", "中等", "人体触电时，危险性最大的电流路径是（　）。", ["左手到右手", "左手到脚", "右手到脚", "脚到脚"], ["B"], "左手到脚的电流路径经过心脏，最容易引起心室颤动，危险性最大。"],
    ["q62", "dy-shock", "judge", "简单", "发现有人触电，应首先切断电源或用绝缘物使触电者脱离电源。", ["正确", "错误"], ["A"], "触电急救的首要步骤是使触电者尽快脱离电源，未脱离前不得直接接触。"],
    ["q63", "dy-shock", "single", "简单", "低压验电器一般用于检验（　）V 以下的电压。", ["220", "380", "500", "1000"], ["C"], "低压验电器适用于 500 V 以下电压检验，使用前应确认完好并在检验有效期内。"],
    ["q64", "dy-shock", "single", "中等", "用于人身保护的漏电保护器，其额定漏电动作电流一般不大于（　）mA。", ["10", "30", "50", "100"], ["B"], "人身保护用漏电保护器额定漏电动作电流一般不大于 30 mA，动作时间不大于 0.1 s。"],
    ["q65", "dy-shock", "single", "简单", "保护接地线应采用（　）颜色的导线。", ["红色", "黄绿双色", "蓝色", "黑色"], ["B"], "保护接地线采用黄绿双色标识，便于识别并防止误接。"],
    ["q66", "dy-shock", "judge", "简单", "绝缘手套使用前应进行外观检查和充气检漏。", ["正确", "错误"], ["A"], "绝缘手套使用前应检查破损、老化并充气检漏，确认无漏气。"],
    ["q67", "dy-shock", "single", "中等", "安全电压中，一般环境下的安全特低电压上限为（　）V。", ["12", "24", "36", "50"], ["C"], "一般场所安全特低电压常用 36 V；潮湿、狭窄等特殊场所应更低。"],
    ["q68", "dy-shock", "judge", "中等", "跨步电压触电时，应双脚并拢或单脚跳离危险区域。", ["正确", "错误"], ["A"], "跨步电压区域应尽量减小两脚间电位差，双脚并拢或单脚跳离。"],
    ["q69", "dy-shock", "multiple", "中等", "触电急救的正确做法包括（　）。", ["迅速脱离电源", "呼叫急救", "检查呼吸与心跳", "直接注射药物"], ["A", "B", "C"], "脱离电源、呼救、评估生命体征是现场急救要点，用药应由专业人员实施。"],
    ["q70", "dy-shock", "single", "中等", "电流对人体伤害程度与（　）有关。", ["电流大小与持续时间", "设备颜色", "导线长度", "开关品牌"], ["A"], "伤害程度主要取决于电流大小、持续时间、路径与人体状态。"],
    ["q71", "dy-shock", "judge", "简单", "更换熔断器时，可以带电操作。", ["正确", "错误"], ["B"], "更换熔断器应断电并验电，确认无电后操作，严禁带电更换。"],
    ["q72", "dy-shock", "single", "简单", "发现有人触电且呼吸心跳停止，应立即（　）。", ["进行心肺复苏并呼叫急救", "等待家属", "喂水", "扶起行走"], ["A"], "呼吸心跳停止时应立即心肺复苏并呼叫急救，争取黄金抢救时间。"],
    ["q73", "dy-shock", "judge", "中等", "救护触电者时，救护人员应站在干燥绝缘物上并避免直接接触伤者裸露皮肤。", ["正确", "错误"], ["A"], "未确认断电时，救护人员需采取绝缘措施，防止自身触电。"],
    ["q74", "dy-shock", "single", "中等", "人体电阻在（　）时通常明显下降，触电危险增大。", ["皮肤干燥", "皮肤潮湿或破损", "穿着棉衣", "站在木板上"], ["B"], "皮肤潮湿、破损会显著降低人体电阻，使通过人体的电流增大。"],
    ["q75", "dy-fire", "multiple", "中等", "发生电气火灾时，正确的处置方式包括（　）。", ["先切断电源", "使用干粉灭火器灭火", "直接用水扑救带电设备", "火势较大时拨打 119"], ["A", "B", "D"], "电气火灾应先断电，使用不导电灭火剂并及时报警；带电时直接用水扑救有触电危险。"],
    ["q76", "dy-fire", "single", "中等", "扑救带电设备火灾时，不宜使用（　）。", ["干粉灭火器", "二氧化碳灭火器", "水", "断电后的水"], ["C"], "未断电时水导电，不能直接用于带电设备灭火。"],
    ["q77", "dy-fire", "judge", "简单", "配电室应保持通道畅通，并配备适用的消防器材。", ["正确", "错误"], ["A"], "配电室应保持通道畅通、通风良好，并按规定配置消防器材。"],
    ["q78", "dy-fire", "single", "中等", "短路保护的主要作用是（　）。", ["在短路时迅速切断电路", "增加线路电压", "美化配电箱", "延长导线寿命"], ["A"], "短路保护在发生短路时快速切断故障电流，防止导线过热引发火灾。"],
    ["q79", "dy-fire", "single", "中等", "过载保护的主要作用是（　）。", ["防止线路长期超负荷运行", "提高供电电压", "增加用电设备", "替代接地保护"], ["A"], "过载保护在线路电流超过允许值时切断或限制电流，防止绝缘老化起火。"],
    ["q80", "dy-fire", "judge", "中等", "临时用电线路可以随意拖拉在地面，只要不被踩到即可。", ["正确", "错误"], ["B"], "临时线路应规范敷设，避免机械损伤、积水浸泡和绊倒风险，不能随意拖地。"],
    ["q81", "dy-fire", "single", "中等", "电气设备接地的主要目的是（　）。", ["降低漏电时外壳对地电压", "增加设备功率", "提高照明亮度", "减少电费"], ["A"], "保护接地可在设备漏电时降低外壳对地电压，配合保护装置切断电源。"],
    ["q82", "dy-fire", "multiple", "中等", "引发电气火灾的常见原因包括（　）。", ["短路", "过载", "接触不良", "设备清洁"], ["A", "B", "C"], "短路、过载、接触不良都可能产生高温或电弧，是电气火灾的常见原因。"],
    ["q83", "dy-fire", "single", "中等", "电缆穿越墙体或楼板时，应采取（　）措施。", ["防火封堵", "装饰涂色", "增加长度", "悬挂标识"], ["A"], "电缆穿越孔洞应进行防火封堵，防止火灾沿孔洞蔓延。"],
    ["q84", "dy-fire", "judge", "简单", "发现电气设备冒烟起火，应立即用水浇灭。", ["正确", "错误"], ["B"], "应先断电并使用适用灭火器材，未断电时用水可能触电。"],
    ["q85", "dy-fire", "single", "中等", "配电箱内导线接头松动，可能造成（　）。", ["接触电阻增大、发热", "电压自动升高", "电费降低", "设备更安静"], ["A"], "接头松动会使接触电阻增大，局部发热甚至产生电弧，引发火灾。"],
    ["q86", "dy-fire", "judge", "中等", "静电也可能引发火灾爆炸，在易燃易爆场所应采取防静电措施。", ["正确", "错误"], ["A"], "静电放电可能点燃可燃气体或粉尘，应通过接地、增湿等措施防范。"],
    ["q87", "dy-safe", "single", "简单", "使用验电器前，应先在（　）上验证验电器是否完好。", ["有电部位", "绝缘物体", "金属地面", "水面"], ["A"], "验电前应在确认有电的部位验证验电器功能，防止因验电器失效误判。"],
    ["q88", "dy-safe", "judge", "中等", "万用表测量电压时，应选择电压档并将表笔并联到被测电路两端。", ["正确", "错误"], ["A"], "测电压用电压档、表笔并联；测电流用电流档、表笔串联，档位错误可能损坏仪表。"],
    ["q89", "dy-safe", "single", "中等", "钳形电流表测量电流时，应（　）。", ["将被测导线单根夹入钳口", "同时夹入两根导线", "断开电路后测量", "接触裸露导体"], ["A"], "钳形表应夹单根导线，夹多根时电流相量和可能为零，读数失真。"],
    ["q90", "dy-safe", "multiple", "中等", "停电检修时应采取的安全措施包括（　）。", ["停电", "验电", "装设接地线", "悬挂标示牌"], ["A", "B", "C", "D"], "停电、验电、装设接地线、悬挂标示牌与装设遮栏是保证检修安全的基本措施。"],
    ["q91", "dy-safe", "judge", "简单", "检修设备时，可以在开关处挂“禁止合闸，有人工作”标示牌。", ["正确", "错误"], ["A"], "悬挂标示牌可防止他人误合闸，是停电检修的重要安全措施。"],
    ["q92", "dy-safe", "single", "中等", "低压带电作业时，应（　）。", ["设专人监护并采取绝缘防护", "单独一人快速操作", "不戴手套", "站在潮湿地面"], ["A"], "带电作业风险高，应设专人监护、使用绝缘工具与防护用品，并保持安全距离。"],
    ["q93", "dy-safe", "single", "中等", "绝缘工具使用前应检查（　）。", ["绝缘层有无破损、受潮", "手柄颜色", "品牌知名度", "价格高低"], ["A"], "绝缘工具应确认绝缘层完好、干燥并在检验有效期内。"],
    ["q94", "dy-safe", "judge", "中等", "安全标示牌可以随意移动或取下，只要工作完成后恢复即可。", ["正确", "错误"], ["B"], "标示牌与遮栏不得擅自移动，应由工作负责人按程序统一变更。"],
    ["q95", "dy-safe", "single", "中等", "在潮湿场所使用手持电动工具时，应优先选用（　）工具。", ["Ⅲ类或带漏电保护的Ⅱ类", "Ⅰ类无接地", "自制改装", "无铭牌"], ["A"], "潮湿场所应选用安全特低电压工具或带漏电保护的Ⅱ类工具，并做好接地。"],
    ["q96", "dy-safe", "multiple", "中等", "电气作业人员应具备（　）。", ["相应资格与培训", "安全用具使用能力", "应急处置知识", "隐瞒事故经验"], ["A", "B", "C"], "电气作业人员需持证或经培训合格，掌握安全用具与应急处置。"],
    ["q97", "dy-safe", "judge", "简单", "电气检修工作可以由一人独立完成，不需要工作票和监护。", ["正确", "错误"], ["B"], "按规定需要工作票和监护的电气作业，不得单人无票操作。"],
    ["q98", "dy-safe", "single", "中等", "绝缘靴的主要作用是（　）。", ["防止接触电压和跨步电压伤害", "防滑美观", "增加身高", "替代安全带"], ["A"], "绝缘靴用于电气作业时隔离人体与地面，降低接触电压和跨步电压风险。"],
    ["q99", "dy-line", "single", "中等", "单相三孔插座接线中，保护接地线应接在（　）。", ["L 孔", "N 孔", "PE 孔", "任意孔"], ["C"], "三孔插座中 PE 为保护接地，L 为相线，N 为零线，不能混接。"],
    ["q100", "dy-line", "judge", "中等", "照明开关应控制相线，不能只控制零线。", ["正确", "错误"], ["A"], "开关控制相线可在断开时使灯具不带电，只控制零线仍有触电风险。"],
    ["q101", "dy-line", "single", "中等", "铜导线与铝导线连接时，应采取（　）措施。", ["防止电化学腐蚀的过渡连接", "直接缠绕", "用胶带简单包扎", "浸水连接"], ["A"], "铜铝直接连接易发生电化学腐蚀，应使用过渡接头或专用连接件。"],
    ["q102", "dy-line", "judge", "简单", "导线截面应根据负荷电流、敷设方式和允许电压损失选择。", ["正确", "错误"], ["A"], "导线选择需满足载流量、机械强度、电压损失与保护配合要求。"],
    ["q103", "dy-line", "single", "中等", "漏电保护器安装后，应（　）。", ["按试验按钮检查动作", "拆除接地线", "短接进出线", "长期不测试"], ["A"], "漏电保护器应定期按试验按钮检查动作是否可靠，失效应及时更换。"],
    ["q104", "dy-line", "multiple", "中等", "低压配电线路的基本保护包括（　）。", ["短路保护", "过载保护", "接地或接零保护", "装饰保护"], ["A", "B", "C"], "短路、过载与接地保护是低压配电线路的基本安全保护。"],
    ["q105", "dy-line", "single", "中等", "测量线路绝缘电阻前，应（　）。", ["切断电源并放电", "保持带电", "用手触摸导体", "短接线路"], ["A"], "测量绝缘电阻必须断电、验电并放电，防止损坏仪表和触电。"],
    ["q106", "dy-line", "judge", "中等", "临时线路可以长期作为正式线路使用，不必拆除。", ["正确", "错误"], ["B"], "临时线路应按期限使用，工程结束应及时拆除，不能长期替代正式线路。"],
    ["q107", "dy-line", "single", "中等", "配电箱应设置（　），以便故障时能迅速切断电源。", ["总开关与保护装置", "装饰画", "储物格", "广告牌"], ["A"], "配电箱应配置总开关和短路、过载、漏电等保护装置，并标识清晰。"],
    ["q108", "dy-line", "judge", "简单", "插座回路与照明回路宜分开设置，便于检修和故障隔离。", ["正确", "错误"], ["A"], "分回路设置可减小故障范围，便于检修与负荷管理。"],
    ["q109", "ge-law", "single", "简单", "安全生产工作的方针是（　）。", ["安全第一、预防为主、综合治理", "生产第一、安全第二", "效率优先、兼顾安全", "事后处理为主"], ["A"], "安全生产法明确“安全第一、预防为主、综合治理”的方针。"],
    ["q110", "ge-law", "judge", "简单", "生产经营单位应建立全员安全生产责任制。", ["正确", "错误"], ["A"], "全员安全生产责任制明确各岗位责任，是安全生产管理的基础制度。"],
    ["q111", "ge-law", "single", "中等", "从业人员上岗前应接受（　）。", ["安全生产教育和培训", "产品推销培训", "个人理财培训", "广告设计培训"], ["A"], "未经安全生产教育和培训合格的从业人员，不得上岗作业。"],
    ["q112", "ge-law", "judge", "中等", "特种作业人员只要技术熟练，可以不取得特种作业操作证。", ["正确", "错误"], ["B"], "特种作业人员必须经专门培训并取得相应资格，方可上岗作业。"],
    ["q113", "ge-law", "single", "中等", "生产安全事故发生后，现场人员应（　）。", ["立即报告并组织救援", "先隐瞒再说", "等待上级发现", "破坏现场"], ["A"], "事故报告应及时、准确，不得迟报、漏报、谎报或瞒报。"],
    ["q114", "ge-law", "multiple", "中等", "从业人员在安全生产方面的权利包括（　）。", ["知情权", "建议权", "拒绝违章指挥权", "隐瞒隐患权"], ["A", "B", "C"], "从业人员享有知情、建议、批评检举、拒绝违章指挥和紧急避险等权利。"],
    ["q115", "ge-law", "single", "简单", "劳动防护用品应由（　）提供。", ["生产经营单位", "从业人员自行购买", "客户", "供应商自愿赠送"], ["A"], "生产经营单位应为从业人员免费提供符合标准的劳动防护用品。"],
    ["q116", "ge-law", "single", "中等", "“三违”通常指（　）。", ["违章指挥、违章作业、违反劳动纪律", "迟到、早退、旷工", "超产、超员、超速", "漏报、迟报、瞒报"], ["A"], "反“三违”是现场安全管理的重要内容，指违章指挥、违章作业和违反劳动纪律。"],
    ["q117", "ge-law", "multiple", "中等", "事故处理“四不放过”包括（　）。", ["原因未查清不放过", "责任未落实不放过", "整改措施未落实不放过", "事故未保密不放过"], ["A", "B", "C"], "四不放过还包括有关人员未受到教育不放过，不包含“保密”。"],
    ["q118", "ge-law", "judge", "中等", "生产经营单位应制定生产安全事故应急救援预案并组织演练。", ["正确", "错误"], ["A"], "应急预案与演练可提高事故处置能力，是法定安全管理要求。"],
    ["q119", "ge-law", "single", "中等", "安全生产投入应当（　）。", ["纳入年度预算并保证有效实施", "能省则省", "全部用于广告", "由员工分摊"], ["A"], "安全生产投入应纳入预算，专款专用，保障安全条件。"],
    ["q120", "ge-risk", "single", "中等", "危险源辨识的首要步骤是（　）。", ["识别作业活动与设备中的危险因素", "先购买保险", "先处罚责任人", "先对外宣传"], ["A"], "危险源辨识应覆盖作业活动、设备设施、环境与人员行为，找出可能造成伤害的因素。"],
    ["q121", "ge-risk", "multiple", "中等", "风险评价通常考虑（　）。", ["事故发生可能性", "后果严重程度", "暴露频率", "企业 logo 颜色"], ["A", "B", "C"], "风险评价综合考虑可能性、后果与暴露情况，外观不属于评价因素。"],
    ["q122", "ge-risk", "judge", "简单", "高风险作业应办理作业许可，并落实监护与防护措施。", ["正确", "错误"], ["A"], "作业许可用于确认风险控制措施已落实，高风险作业不得无票作业。"],
    ["q123", "ge-risk", "single", "中等", "动火作业前应（　）。", ["办理动火许可并清理可燃物", "直接点火", "关闭消防设施", "隐瞒作业"], ["A"], "动火作业需审批、清理可燃物、配置灭火器材并设监护人。"],
    ["q124", "ge-risk", "judge", "中等", "有限空间作业应先通风、检测，确认合格后再进入。", ["正确", "错误"], ["A"], "有限空间作业必须遵循先通风、再检测、后作业的原则，并设监护。"],
    ["q125", "ge-risk", "multiple", "中等", "高处作业许可应确认（　）。", ["作业范围与时间", "防护措施", "作业人员资格", "天气情况"], ["A", "B", "C", "D"], "高处作业许可需确认范围、时间、人员资格、防护措施与环境条件。"],
    ["q126", "ge-risk", "single", "中等", "临时用电应（　）。", ["办理审批并由专业人员安装", "随意接线", "使用破损电缆", "绕过漏电保护"], ["A"], "临时用电应经审批，由持证人员按规范安装，并配置漏电保护。"],
    ["q127", "ge-risk", "judge", "简单", "作业前安全交底只需口头说一下，不必记录。", ["正确", "错误"], ["B"], "安全交底应使作业人员明确风险与措施，并按规定留存记录。"],
    ["q128", "ge-risk", "single", "中等", "作业条件发生变更时，应（　）。", ["重新评估风险并调整措施", "按原方案继续", "忽略变更", "加快进度"], ["A"], "变更可能引入新风险，应重新评估并更新作业许可与防护措施。"],
    ["q129", "ge-risk", "single", "较难", "风险控制的优先顺序是（　）。", ["消除、替代、工程控制、管理控制、个体防护", "个体防护优先", "管理控制优先", "只靠培训"], ["A"], "风险控制应优先从源头消除或替代，其次工程措施，最后才是个体防护。"],
    ["q130", "ge-risk", "multiple", "中等", "隐患排查应关注（　）。", ["设备设施缺陷", "人员违章行为", "环境不良因素", "管理制度落实情况"], ["A", "B", "C", "D"], "隐患排查应覆盖设备、行为、环境与管理四个层面。"],
    ["q131", "ge-firstaid", "single", "中等", "成人心肺复苏胸外按压频率应为每分钟（　）次。", ["60 至 80", "100 至 120", "140 至 160", "越多越好"], ["B"], "成人心肺复苏胸外按压频率为 100 至 120 次/分，按压深度 5 至 6 cm。"],
    ["q132", "ge-firstaid", "judge", "中等", "气道异物梗阻且患者无法咳嗽时，可采用海姆立克急救法。", ["正确", "错误"], ["A"], "完全梗阻时应立即采用腹部冲击等方法解除梗阻，并呼叫急救。"],
    ["q133", "ge-firstaid", "single", "中等", "轻度烧伤现场处理应首先（　）。", ["用流动冷水冲洗降温", "涂抹牙膏", "刺破水泡", "包扎过紧"], ["A"], "烧伤应先用流动冷水持续冲洗降温，不要涂抹不明物质或刺破水泡。"],
    ["q134", "ge-firstaid", "multiple", "中等", "中暑的现场处置包括（　）。", ["转移至阴凉通风处", "降温", "补充水分", "继续高温作业"], ["A", "B", "C"], "中暑应迅速脱离高温环境、降温补液，严重者立即送医。"],
    ["q135", "ge-firstaid", "judge", "简单", "对疑似脊柱损伤者，应保持其体位稳定，避免随意搬动。", ["正确", "错误"], ["A"], "脊柱损伤搬运不当可能造成瘫痪，应固定并等待专业救援。"],
    ["q136", "ge-firstaid", "single", "中等", "发现伤者大量出血时，应优先（　）。", ["止血并呼叫急救", "让伤者走动", "喂食", "热敷"], ["A"], "大出血可迅速危及生命，应优先加压止血并呼叫急救。"],
    ["q137", "ge-firstaid", "single", "中等", "触电者脱离电源后无呼吸无心跳，应（　）。", ["立即心肺复苏", "等待苏醒", "喂水", "扶坐休息"], ["A"], "无呼吸无心跳应立即进行心肺复苏，并尽快使用自动体外除颤器。"],
    ["q138", "ge-firstaid", "judge", "中等", "化学品溅入眼睛后，应立即用大量清水持续冲洗并就医。", ["正确", "错误"], ["A"], "化学灼伤应就地用大量清水冲洗至少 15 分钟，并尽快就医。"],
    ["q139", "ge-firstaid", "multiple", "中等", "报警时应说明（　）。", ["事故地点", "事故类型与伤情", "联系方式", "个人收入"], ["A", "B", "C"], "报警应说明地点、事故类型、伤情与联系方式，便于救援力量准确出动。"],
    ["q140", "ge-firstaid", "judge", "简单", "事故现场在救援的同时应尽量保护，便于后续调查。", ["正确", "错误"], ["A"], "在不妨碍救援的前提下保护现场，有助于事故调查与原因分析。"],
    ["q141", "ge-firstaid", "single", "中等", "生产安全事故报告的内容一般不包括（　）。", ["事故发生时间与地点", "事故简要经过", "已经采取的措施", "与事故无关的个人隐私"], ["D"], "事故报告应包括时间、地点、经过、伤亡、措施等，不应涉及无关个人隐私。"],

    ["q142", "gc-edge", "single", "中等", "如图所示，该临边防护缺少的关键部件是（　）。", ["上杆", "中杆与挡脚板", "警示标识", "立杆"], ["B"], "图中只有上杆与立杆，缺少中杆和挡脚板；挡脚板用于防止工具与材料从边缘滑落。"],
    ["q143", "gc-ppe", "multiple", "较难", "根据上述材料，下列哪些做法符合安全带使用要求（　）。", ["高挂低用", "挂在牢固结构件上", "挂在移动构件上", "使用前检查织带与卡扣"], ["A", "B", "D"], "材料强调挂点牢固、高挂低用与使用前检查；移动构件不能作为挂点。"],
    ["q144", "gc-emergency", "subjective", "中等", "简述发现有人高处坠落后，现场人员从发现到移交急救的全过程处置要点。", [], [], "参考要点：1）先判断现场是否安全，排除二次坠落与触电风险；2）立即拨打 120 并说明地点、伤情与联系方式；3）不随意搬动伤者，怀疑脊柱或颅脑损伤时保持体位稳定；4）有大出血时先加压止血，呼吸心跳停止时立即心肺复苏；5）设置警戒、保护现场，等待专业救援并交接伤情与已采取措施。"],
    ["q145", "dy-fire", "single", "中等", "某配电箱内导线接头长期松动，最可能直接导致的后果是（　）。", ["接触电阻增大并局部发热", "线路电压自动升高", "用电负荷自动下降", "漏电保护器自动复位"], ["A"], "接头松动会使接触电阻显著增大。电流通过时产生热量，严重时出现电弧，可能引燃周围可燃物。这类隐患在初期往往没有明显外观变化，只有红外测温或定期紧固才能发现，因此配电箱应按规定周期检查接头紧固情况，并保持箱内清洁、通风与标识清晰。若已经出现焦糊气味、变色或异常温升，应立即断电检查，不得仅做表面处理。"]
  ];

  /* 扩展字段：图片题、长材料题、主观题、稳定顺序。数据与渲染分离，便于正式实现时替换为后端字段。 */
  const EXTRA = {
    q61: { tags: ["触电", "电流路径"] },
    q123: { tags: ["动火作业", "作业许可"] },
    q131: { tags: ["心肺复苏", "现场急救"] },
    q142: { tags: ["临边防护", "防护栏杆"], images: [{ src: diagram("edge"), alt: "临边作业面防护栏杆示意图：只有上杆和立杆，缺少中杆与挡脚板" }] },
    q143: {
      tags: ["安全带", "个体防护"],
      material: "某 220 kV 变电站扩建工程要求高处作业人员使用全身式安全带。班前会上，工作负责人说明当天作业内容包括 8 m 平台组塔、临边材料转运和脚手架拆除。检查发现：作业人员甲的安全带织带有一处明显割伤，未做处理；作业人员乙把挂点选在脚手架的移动横杆上；作业人员丙在 8 m 平台作业，挂点位于腰部以上，并在使用前逐项检查了织带、卡扣和缓冲包。现场风速为 4 级，天气晴，地面设置了警戒区，但警戒区边缘堆放了待转运的钢管。作业过程中，一名材料员为图方便从警戒区外侧穿过，被现场安全员劝离。",
      images: [{ src: diagram("ppe"), alt: "安全带高挂低用示意图：挂点高于腰部并固定在牢固结构上" }]
    },
    q144: { tags: ["应急处置", "高处坠落"], subjective: true, rubric: ["现场安全判断", "呼救与报警", "避免二次损伤", "止血与心肺复苏", "警戒与交接"] },
    q145: { tags: ["电气火灾", "配电箱"], longExplanation: true }
  };

  function buildQuestions() {
    return RAW.map(function (row) {
      const id = row[0], bankId = row[0].indexOf("q") === 0 ? "" : "";
      const chapterId = row[1], type = row[2], difficulty = row[3], stem = row[4], texts = row[5], answer = row[6], explanation = row[7];
      let bank = "b-general";
      if (chapterId.indexOf("gc-") === 0) bank = "b-gaochu";
      else if (chapterId.indexOf("dy-") === 0) bank = "b-dianya";
      const extra = EXTRA[id] || {};
      return Object.assign({
        id: id,
        bankId: bank || bankId,
        chapterId: chapterId,
        type: type,
        difficulty: difficulty,
        stem: stem,
        options: texts.map(function (text, index) { return { key: "ABCD"[index], text: text }; }),
        answer: answer,
        explanation: explanation || "",
        source: SOURCE,
        version: 1,
        order: Number(id.slice(1))
      }, extra);
    });
  }

  const QUESTIONS = buildQuestions();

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

  function daysAgo(n) { return shift(-n); }
  function attempt(n, correct, elapsed, mode) {
    return { at: Date.now() - n * 86400000, date: daysAgo(n), correct: correct, chosen: correct ? [] : ["A"], elapsed: elapsed || 42, mode: mode || "practice", sessionId: "seed" };
  }

  function seedRecords() {
    const r = {};
    function put(qid, data) { r[qid] = data; }
    put("q1", { attempts: [attempt(8, true, 38), attempt(4, true, 31), attempt(1, true, 29)], card: { stability: 5, due: shift(4), reps: 3, lapses: 0, lastRating: "good" } });
    put("q2", { attempts: [attempt(6, false, 74), attempt(2, true, 61)], everWrong: true, wrong: true, wrongStreak: 1, card: { stability: 1.4, due: shift(1), reps: 1, lapses: 1, lastRating: "good" } });
    put("q3", { attempts: [attempt(7, false, 66), attempt(3, false, 58)], everWrong: true, wrong: true, wrongStreak: 0, card: { stability: 1, due: shift(-1), reps: 0, lapses: 2, lastRating: "again" } });
    put("q4", { attempts: [attempt(2, true, 44)], card: { stability: 2, due: shift(0), reps: 1, lapses: 0, lastRating: "good" } });
    put("q5", { attempts: [attempt(5, false, 51)], weak: true, weakAt: daysAgo(5), everWrong: true, card: { stability: 1, due: shift(2), reps: 0, lapses: 1, lastRating: "again" } });
    put("q6", { attempts: [attempt(6, false, 39), attempt(2, false, 47)], everWrong: true, wrong: true, wrongStreak: 0, card: { stability: 1, due: shift(0), reps: 0, lapses: 2, lastRating: "again" } });
    put("q7", { excluded: true, excludedAt: daysAgo(3), attempts: [attempt(9, false, 62)] });
    put("q8", { attempts: [attempt(3, true, 33)], card: { stability: 2, due: shift(1), reps: 1, lapses: 0, lastRating: "good" } });
    put("q9", { attempts: [attempt(4, false, 48)], weak: true, weakAt: daysAgo(4), everWrong: true });
    put("q10", { attempts: [attempt(5, false, 72), attempt(1, false, 65)], everWrong: true, wrong: true, wrongStreak: 0, card: { stability: 1, due: shift(1), reps: 0, lapses: 2, lastRating: "again" } });
    put("q11", { attempts: [attempt(6, true, 41)], card: { stability: 3, due: shift(2), reps: 1, lapses: 0, lastRating: "good" } });
    put("q12", { card: { stability: 1, due: shift(0), reps: 0, lapses: 0, lastRating: "good" } });
    put("q13", { attempts: [attempt(7, true, 46)], card: { stability: 2, due: shift(3), reps: 1, lapses: 0, lastRating: "good" } });
    put("q15", { attempts: [attempt(8, true, 36)], card: { stability: 4, due: shift(5), reps: 2, lapses: 0, lastRating: "good" } });
    put("q17", { attempts: [attempt(9, true, 40)], card: { stability: 3, due: shift(4), reps: 1, lapses: 0, lastRating: "good" } });
    put("q19", { attempts: [attempt(4, false, 55)], everWrong: true, wrong: true, wrongStreak: 0, card: { stability: 1, due: shift(0), reps: 0, lapses: 1, lastRating: "again" } });
    put("q20", { attempts: [attempt(3, false, 69)], weak: true, weakAt: daysAgo(3), everWrong: true });
    put("q21", { excluded: true, excludedAt: daysAgo(2), attempts: [attempt(6, false, 44)] });
    put("q22", { attempts: [attempt(5, false, 58), attempt(2, true, 49)], everWrong: true, wrong: true, wrongStreak: 1, card: { stability: 1.6, due: shift(1), reps: 1, lapses: 1, lastRating: "good" } });
    put("q23", { attempts: [attempt(10, true, 35)], card: { stability: 4, due: shift(6), reps: 1, lapses: 0, lastRating: "good" } });
    put("q25", { attempts: [attempt(6, true, 37)], card: { stability: 3, due: shift(2), reps: 1, lapses: 0, lastRating: "good" } });
    put("q28", { attempts: [attempt(7, false, 61)], everWrong: true, wrong: true, wrongStreak: 0, card: { stability: 1, due: shift(1), reps: 0, lapses: 1, lastRating: "again" } });
    put("q31", { attempts: [attempt(4, true, 43)], card: { stability: 2, due: shift(1), reps: 1, lapses: 0, lastRating: "good" } });
    put("q34", { attempts: [attempt(3, false, 57)], everWrong: true, wrong: true, wrongStreak: 0, card: { stability: 1, due: shift(0), reps: 0, lapses: 1, lastRating: "again" } });
    put("q40", { attempts: [attempt(8, true, 39)], card: { stability: 4, due: shift(4), reps: 1, lapses: 0, lastRating: "good" } });
    put("q45", { attempts: [attempt(5, true, 47)], card: { stability: 3, due: shift(2), reps: 1, lapses: 0, lastRating: "good" } });
    put("q52", { attempts: [attempt(6, false, 63)], weak: true, weakAt: daysAgo(6), everWrong: true });
    put("q61", { attempts: [attempt(9, true, 34)], card: { stability: 4, due: shift(5), reps: 1, lapses: 0, lastRating: "good" } });
    put("q62", { attempts: [attempt(7, true, 30)], card: { stability: 5, due: shift(6), reps: 1, lapses: 0, lastRating: "good" } });
    put("q65", { attempts: [attempt(5, false, 52)], everWrong: true, wrong: true, wrongStreak: 0, card: { stability: 1, due: shift(0), reps: 0, lapses: 1, lastRating: "again" } });
    put("q70", { attempts: [attempt(4, true, 45)], card: { stability: 2, due: shift(2), reps: 1, lapses: 0, lastRating: "good" } });
    put("q75", { attempts: [attempt(6, false, 76), attempt(2, true, 64)], everWrong: true, wrong: true, wrongStreak: 1, card: { stability: 1.5, due: shift(1), reps: 1, lapses: 1, lastRating: "good" } });
    put("q88", { attempts: [attempt(8, true, 42)], card: { stability: 3, due: shift(3), reps: 1, lapses: 0, lastRating: "good" } });
    put("q99", { attempts: [attempt(7, true, 48)], card: { stability: 3, due: shift(4), reps: 1, lapses: 0, lastRating: "good" } });
    put("q109", { attempts: [attempt(10, true, 28)], card: { stability: 5, due: shift(6), reps: 1, lapses: 0, lastRating: "good" } });
    put("q120", { attempts: [attempt(5, false, 59)], weak: true, weakAt: daysAgo(5), everWrong: true });
    put("q131", { attempts: [attempt(3, true, 32)], card: { stability: 2, due: shift(1), reps: 1, lapses: 0, lastRating: "good" } });
    return r;
  }

  function snapshotOf(q) {
    const bank = BANKS.find(function (b) { return b.id === q.bankId; });
    const chapter = bank ? bank.chapters.find(function (c) { return c.id === q.chapterId; }) : null;
    return {
      qid: q.id,
      bankId: q.bankId,
      bankKey: q.bankId,
      chapterId: q.chapterId,
      stem: q.stem,
      type: q.type,
      subtype: q.subtype || (q.type === "fill" ? "fill" : (q.type === "essay" || q.type === "subjective" ? "essay" : null)),
      options: q.options.map(function (o) { return { key: o.key, text: o.text }; }),
      answer: q.answer.slice(),
      explanation: q.explanation,
      chapter: chapter ? chapter.name : "",
      chapterLabel: chapter && bank ? bank.short + " · " + chapter.name : (chapter ? chapter.name : ""),
      bank: bank ? bank.short : "",
      bankName: bank ? bank.name : "",
      source: q.source,
      version: q.version,
      difficulty: q.difficulty,
      order: q.order,
      material: q.material || "",
      images: (q.images || []).map(function (img) { return { src: img.src, alt: img.alt }; }),
      subjective: Boolean(q.subjective) || q.type === "subjective" || q.type === "essay" || q.type === "fill",
      rubric: (q.rubric || []).slice()
    };
  }

  function makeMock(id, dayOffset, correctTarget, title) {
    const picks = QUESTIONS.slice(0, 20);
    const items = picks.map(function (q, index) {
      const unanswered = index >= 18;
      const correct = !unanswered && index < correctTarget;
      const chosen = unanswered ? null : correct ? q.answer.slice() : [q.options.filter(function (o) { return !q.answer.includes(o.key); })[0].key];
      return {
        qid: q.id,
        bankId: q.bankId,
        chapterId: q.chapterId,
        stem: q.stem,
        type: q.type,
        options: q.options.map(function (o) { return { key: o.key, text: o.text }; }),
        answer: q.answer.slice(),
        explanation: q.explanation,
        chapter: (function () {
          const bank = BANKS.find(function (b) { return b.id === q.bankId; });
          const chapter = bank.chapters.find(function (c) { return c.id === q.chapterId; });
          return chapter ? chapter.name : "";
        })(),
        bank: (function () {
          const bank = BANKS.find(function (b) { return b.id === q.bankId; });
          return bank ? bank.short : "";
        })(),
        source: q.source,
        version: q.version,
        difficulty: q.difficulty,
        material: q.material || "",
        images: (q.images || []).map(function (img) { return { src: img.src, alt: img.alt }; }),
        chosen: chosen,
        correct: correct,
        answered: !unanswered,
        spent: unanswered ? 0 : 40 + index
      };
    });
    const sections = {};
    items.forEach(function (item) {
      if (!sections[item.chapter]) sections[item.chapter] = { name: item.chapter, count: 0, correct: 0 };
      sections[item.chapter].count += 1;
      if (item.correct) sections[item.chapter].correct += 1;
    });
    const correctCount = items.filter(function (item) { return item.correct; }).length;
    const answeredCount = items.filter(function (item) { return item.chosen; }).length;
    return {
      id: id,
      title: title,
      date: shift(dayOffset),
      score: Math.round((correctCount / items.length) * 100),
      total: 100,
      pass: 70,
      target: 80,
      answeredCount: answeredCount,
      correctCount: correctCount,
      unanswered: items.length - answeredCount,
      accuracy: answeredCount ? Math.round((correctCount / answeredCount) * 100) : 0,
      durationSec: 18 * 60 + Math.abs(dayOffset) * 9,
      finishMode: "手动交卷",
      recorded: false,
      bankId: "b-gaochu",
      sections: Object.keys(sections).map(function (key) { return sections[key]; }),
      items: items,
      snapshotFrozen: true
    };
  }

  function seedState() {
    const records = seedRecords();
    return {
      version: 2,
      settings: { theme: "editorial", mode: "system", density: "comfortable", timer: true, instantJudge: false },
      goal: {
        name: "高处作业理论 · 特种作业操作证",
        date: shift(6),
        pass: 70,
        target: 80,
        enabled: true,
        scopeType: "bank",
        bankIds: ["b-gaochu"],
        bankId: "b-gaochu",
        chapterId: "all",
        rules: "单选 1 分 · 多选精确集合 · 判断 1 分"
      },
      banks: JSON.parse(JSON.stringify(BANKS)),
      questions: QUESTIONS,
      records: records,
      notes: {
        q5: "交叉作业先看隔离，再看个人防护；安全带不是隔离措施的替代。",
        q75: "电气火灾：先断电，再用干粉或二氧化碳，带电严禁用水。"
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
      plan: null,
      sessions: { practice: [], mock: null },
      mockHistory: [makeMock("mock-seed-1", -2, 15, "高处作业 · 模拟卷 A"), makeMock("mock-seed-2", -9, 13, "高处作业 · 模拟卷 B")],
      practiceHistory: [],
      seq: { "b-gaochu": { completed: ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10", "q11", "q12", "q13", "q14", "q15"], cursor: 15 } },
      aiConfigured: false,
      dataNote: "内置 145 道演示题，覆盖三套题库；不是真实考试原题。"
    };
  }

  window.EasyExamData = {
    BANKS: BANKS,
    QUESTIONS: QUESTIONS,
    DRAFTS: DRAFTS,
    TODAY: TODAY,
    seedState: seedState,
    snapshotOf: snapshotOf
  };
})();
