/* ==========================================================================
   EasyExam 产品原型 · 共享状态与业务规则层（v6）
   --------------------------------------------------------------------------
   统一数据源与 P1 语义收敛：
     1. 设备偏好（eeDevice.v1：主题/配色/密度/语言/分页）与账户状态隔离（eeStore.v6）；
     2. 账户隔离：会话、复习队列、错题、薄弱、斩杀、报告、笔记、导入任务/草稿、
        学习计划、账户偏好均按当前登录用户隔离；切换账户不泄露他人学习记录；
     3. 题目身份：稳定 questionId + bankId + version；跨库会话与报告逐题保留真实 bankId；
     4. CR-05 / CR-09 / CR-11 / CR-12 / CR-14 / CR-27 / CR-31 唯一规则实现；
     5. 真实规模种子数据：250+ 题目、多层章节、共有/只读/空库/归档/无权限库、
        交叠复习集、多会话、100 题历史报告与版本变更快照。
   ========================================================================== */
(function () {
  var KEY = 'eeStore.v6';
  var DEVICE_KEY = 'eeDevice.v1';
  var VERSION = 6;

  /* ---------------- 工具 ---------------- */
  function uid(p) {
    return (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function datePlusDays(n) {
    var d = new Date();
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function today() { return datePlusDays(0); }
  function nowTime() {
    var d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function nowStamp() { return today() + ' ' + nowTime(); }
  function normStem(s) {
    return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase();
  }
  function normRole(r) {
    if (!r) return 'MEMBER';
    return r === 'VIEWER' ? 'MEMBER' : r;
  }

  /* ---------------- 设备偏好（本机，不随账号切换丢失） ---------------- */
  function defaultDevice() {
    return {
      theme: 'light',
      palette: 'editorial',
      density: 'cozy',
      lang: 'zh',
      pageSize: 20
    };
  }
  function loadDevice() {
    try {
      var raw = localStorage.getItem(DEVICE_KEY);
      if (!raw) return defaultDevice();
      var d = JSON.parse(raw);
      return Object.assign(defaultDevice(), d || {});
    } catch (e) { return defaultDevice(); }
  }
  function saveDevice(dev) {
    try { localStorage.setItem(DEVICE_KEY, JSON.stringify(dev)); } catch (e) {}
  }

  /* ---------------- 真实规模题库种子 ---------------- */
  var RK_CORE = [
    { id: '3F9A1C02', stem: '每周一学校开展直播课程，在直播中实时回复学生问题属于（ ）', type: '单选题', difficulty: '基础', chapter: '项目管理 / 沟通管理', tags: ['沟通', '高频'], opts: [['A', '互动沟通'], ['B', '推式沟通'], ['C', '拉式沟通'], ['D', '公众沟通']], ans: 'A', exp: '直播中实时回应提问是双向、即时的信息交换，属于互动沟通。' },
    { id: '7B21E4D9', stem: 'OSI 的（ ）不适合提供相应的安全服务。', type: '单选题', difficulty: '进阶', chapter: '信息安全 / 网络安全', tags: ['OSI', '安全'], opts: [['A', '传输层'], ['B', '会话层'], ['C', '网络层'], ['D', '应用层']], ans: 'B', exp: '传输层、网络层与应用层可提供安全服务；会话层仅负责会话控制与同步，不适合提供安全服务。' },
    { id: 'A05C8F31', stem: '以下不属于“临时性”的是（ ）', type: '单选题', difficulty: '基础', chapter: '项目管理 / 项目管理基础', tags: ['项目特征'], opts: [['A', '临时性并不意味着持续时间短'], ['B', '临时性具有明确起止时间'], ['C', '可交付成果在项目结束后依然存在'], ['D', '结束阶段']], ans: 'D', exp: '“结束阶段”是项目生命周期阶段名称，不属于临时性特征。' },
    { id: 'E4D72B60', stem: '（ ）按照业务功能聚合性进行应用规划，建设与应用组件对应的应用系统，满足不同业务条线的需求。', type: '单选题', difficulty: '困难', chapter: '信息化与架构', tags: ['应用规划', '新题'], opts: [['A', '功能专业化原则'], ['B', '技术中立原则'], ['C', '融合基础设施原则'], ['D', '数据集中原则']], ans: 'A', exp: '按业务功能聚合性进行应用规划，体现功能专业化与组件化思路。' },
    { id: 'q_rk_05', stem: '关于范围基准，以下说法不正确的是（ ）。', type: '单选题', difficulty: '进阶', chapter: '项目管理 / 范围管理', tags: ['范围基准', '高频'], opts: [['A', '包括经批准的范围说明书'], ['B', '包括 WBS 与 WBS 词典'], ['C', '包括工作包与控制账户'], ['D', '范围基准是制定预算的输出']], ans: 'D', exp: '范围基准是创建 WBS 的输出，不是制定预算的输出。' },
    { id: 'q_rk_06', stem: '（ ）属于融合基础设施。', type: '单选题', difficulty: '基础', chapter: '信息化与架构', tags: ['新基建'], opts: [['A', '科教基础设施'], ['B', '智能交通基础设施'], ['C', '新技术基础设施'], ['D', '算力基础设施']], ans: 'B', exp: '智能交通、智慧能源等深度应用互联网与大数据的传统设施升级属于融合基础设施。' },
    { id: 'q_rk_07', stem: '让（ ）干系人积极参与，确保成功。（ ）干系人知晓但抵制。', type: '单选题', difficulty: '进阶', chapter: '项目管理 / 沟通管理', tags: ['干系人'], opts: [['A', '不了解型，中立型'], ['B', '支持型，抵制型'], ['C', '中立型，支持型'], ['D', '领导型，抵制型']], ans: 'D', exp: '干系人参与度评估矩阵中，领导型积极参与促成成功，抵制型知晓项目但反对变更。' },
    { id: 'q_rk_08', stem: '当出现异常时软件需要有持续提供服务的能力，属于（ ）。', type: '单选题', difficulty: '进阶', chapter: '信息安全 / 应用安全', tags: ['软件架构', '韧性'], opts: [['A', '韧性'], ['B', '弹性'], ['C', '架构持续演进'], ['D', '服务化']], ans: 'A', exp: '系统在异常和故障下仍能持续提供核心服务的能力称为韧性。' },
    { id: 'q_rk_09', stem: '以下属于项目临时性特征的有（ ）。', type: '多选题', difficulty: '进阶', chapter: '项目管理 / 项目管理基础', tags: ['项目特征', '多选'], opts: [['A', '有明确的开始时间和结束时间'], ['B', '可交付成果在项目结束后依然存在'], ['C', '结束阶段'], ['D', '每个项目都有独特成果']], ans: ['A', 'B', 'D'], exp: '项目具有明确的起止时间、独特性，成果在项目结束后仍可长期存在。' },
    { id: 'q_rk_10', stem: '关于项目沟通管理，下列说法正确的有（ ）。', type: '多选题', difficulty: '困难', chapter: '项目管理 / 沟通管理', tags: ['沟通', '多选'], opts: [['A', '沟通管理计划描述干系人信息需求与分发方式'], ['B', '会议管理属于管理沟通过程的工具'], ['C', '所有沟通均采用交互式沟通模型'], ['D', '沟通需求分析用于确定干系人的信息需求']], ans: ['A', 'B', 'D'], exp: '沟通模型包括交互式、推式与拉式，不能一概而论。' },
    { id: 'q_rk_11', stem: '监控各项性能参数是否保持在预期控制区间内，最适合使用的质量工具是（ ）。', type: '单选题', difficulty: '基础', chapter: '项目管理 / 进度管理', tags: ['质量工具'], opts: [['A', '控制图'], ['B', '散点图'], ['C', '因果图'], ['D', '流程图']], ans: 'A', exp: '控制图用于确定过程是否稳定、性能参数是否处于可接受控制界限内。' },
    { id: 'q_rk_12', stem: '在信息系统工程中，以下关于挣值分析（EVM）的说法正确的是（ ）。', type: '判断题', difficulty: '基础', chapter: '项目管理 / 成本管理', tags: ['挣值', '判断'], opts: [['对', '正确'], ['错', '错误']], ans: '对', exp: '当 CPI < 1 且 SPI < 1 时，项目处于成本超支且进度滞后状态。' },
    { id: 'q_rk_13', stem: '项目范围说明书中记录了产品范围描述、验收标准、可交付成果和（ ）。', type: '填空题', difficulty: '进阶', chapter: '项目管理 / 范围管理', tags: ['范围说明书'], opts: [], ans: '项目的除外责任', exp: '范围说明书包含产品范围、验收标准、可交付成果及项目的除外责任。' },
    { id: 'q_rk_14', stem: '简述变更控制委员会（CCB）在项目配置与变更管理中的主要职责。', type: '主观题', difficulty: '困难', chapter: '配置与变更', tags: ['CCB', '案例'], opts: [], ans: '审查、评估并批准或否决配置与基准变更请求，确保变更对范围、进度、成本和质量的影响受控，并通知干系人。', points: '1. 审查评估变更影响；2. 批准或否决变更；3. 记录决策并通知干系人。', exp: 'CCB 是正式负责审查、评价、批准、推迟或否决项目基准变更的团体。' }
  ];

  var RK_TOPICS = [
    ['项目管理 / 范围管理', ['WBS 分解', '确认范围', '控制范围', '需求跟踪矩阵', '范围蔓延防护'], ['范围', 'WBS']],
    ['项目管理 / 进度管理', ['关键路径法（CPM）', '总浮动时间与自由浮动时间', '赶工与快速跟进', '三点估算（PERT）', '资源平衡'], ['进度', 'CPM']],
    ['项目管理 / 成本管理', ['挣值 EV 与计划值 PV', '成本绩效指数 CPI', '完工尚需估算 ETC', '应急储备与管理储备', '全生命周期成本'], ['成本', '挣值']],
    ['项目管理 / 沟通管理', ['沟通渠道数计算 N(N-1)/2', '干系人参与度矩阵', '推式与拉式沟通', '冲突解决五种策略', '项目绩效报告'], ['沟通', '干系人']],
    ['项目管理 / 风险管理', ['SWOT 分析', '概率和影响矩阵', '消极风险应对策略', '积极风险应对策略', '储备分析与审计'], ['风险']],
    ['信息安全 / 网络安全', ['OSI 安全体系架构', 'IPSec 与 SSL/TLS', '防火墙包过滤与状态检测', '入侵检测 IDS/IPS', '零信任接入模型'], ['安全', '网络']],
    ['信息安全 / 应用安全', ['RBAC 权限控制', '数字签名与非对称加密', 'SQL 注入与 XSS 防护', '等级保护 2.0 要求', '容灾备份 RPO/RTO'], ['安全', '加密']],
    ['信息化与架构', ['微服务与领域驱动设计', '新基建三大体系', '数据治理与数据清洗', '云原生与容器编排', '企业架构 TOGAF'], ['架构', '信息化']],
    ['配置与变更', ['配置库（开发库/受控库/产品库）', '基线建立与版本冻结', '变更申请与影响分析', '配置审计（功能与物理）', '变更关闭与回顾'], ['配置', '变更']],
    ['法律法规', ['招投标法评标时限', '政府采购竞争性谈判', '软件著作权保护期限', '网络安全法数据本地化', '合同违约与不可抗力'], ['法规']]
  ];

  function buildSeedQuestions() {
    var qs = [];
    // 1. b_acc: 16 题（保留原有 4 道稳定 ID + 覆盖全部 5 种题型 + 1 道跨库重复题干）
    RK_CORE.slice(0, 4).forEach(function (c, i) {
      qs.push({
        id: c.id, bankId: 'b_acc', stem: c.stem, type: c.type, difficulty: c.difficulty,
        chapter: c.chapter.split(' / ').pop(), version: i === 3 ? 'v2' : 'v1',
        updatedAt: '2026-11-2' + (4 - i), archived: false, tags: c.tags.slice(),
        options: c.opts, answer: c.ans, explain: c.exp, points: c.points || '',
        noteRefs: i === 1 ? ['n1'] : (i === 0 ? ['n4'] : [])
      });
    });
    for (var a = 4; a < 16; a++) {
      var src = RK_CORE[a % RK_CORE.length];
      var qidA = 'q_acc_' + String(a + 1).padStart(2, '0');
      var stemA = a < RK_CORE.length ? src.stem : ('【验收补充 ' + (a + 1) + '】' + src.stem);
      qs.push({
        id: qidA, bankId: 'b_acc', stem: stemA, type: src.type, difficulty: src.difficulty,
        chapter: src.chapter.split(' / ').pop(), version: 'v1', updatedAt: '2026-11-19',
        archived: a === 15, tags: src.tags.slice(), options: src.opts, answer: src.ans,
        explain: src.exp, points: src.points || '', noteRefs: []
      });
    }

    // 2. b_rk: 120 题（真题 + 章节树全覆盖，用于真实分页/筛选/100 题模考）
    for (var i = 0; i < 120; i++) {
      if (i < RK_CORE.length) {
        var c = RK_CORE[i];
        qs.push({
          id: i === 0 ? 'q_rk_01' : i === 1 ? 'q_rk_02' : i === 2 ? 'q_rk_03' : i === 3 ? 'q_rk_04' : c.id,
          bankId: 'b_rk', stem: c.stem, type: c.type, difficulty: c.difficulty,
          chapter: c.chapter, version: i % 5 === 1 ? 'v2' : 'v1',
          updatedAt: '2026-11-' + String(24 - (i % 18)).padStart(2, '0'),
          archived: false, tags: c.tags.slice(), options: c.opts, answer: c.ans,
          explain: c.exp, points: c.points || '', noteRefs: i === 4 ? ['n3'] : []
        });
      } else {
        var tSpec = RK_TOPICS[i % RK_TOPICS.length];
        var subTopic = tSpec[1][Math.floor(i / RK_TOPICS.length) % tSpec[1].length];
        var numLabel = i + 1;
        var types = ['单选题', '单选题', '单选题', '多选题', '判断题', '填空题', '主观题'];
        var tp = types[i % types.length];
        var diffs = ['基础', '进阶', '困难'];
        var diff = diffs[i % diffs.length];
        var opts = [], ans = 'A', pts = '';
        if (tp === '单选题') {
          opts = [
            ['A', subTopic + '的核心规范与实施边界'],
            ['B', '跳过评审直接变更项目基准'],
            ['C', '仅在项目收尾阶段执行一次检查'],
            ['D', '由外部干系人替代项目经理签署']
          ];
          ans = ['A', 'B', 'C', 'D'][i % 4];
          if (ans !== 'A') {
            var tmp = opts[0][1]; opts[0][1] = opts[i % 4][1]; opts[i % 4][1] = tmp;
          }
        } else if (tp === '多选题') {
          opts = [
            ['A', '符合 ' + subTopic + ' 标准输入要求'],
            ['B', '建立可追溯的记录与审批基准'],
            ['C', '忽略干系人沟通与变更记录'],
            ['D', '定期开展状态核查与偏差分析']
          ];
          ans = ['A', 'B', 'D'];
        } else if (tp === '判断题') {
          opts = [['对', '正确'], ['错', '错误']];
          ans = i % 2 === 0 ? '对' : '错';
        } else if (tp === '填空题') {
          ans = subTopic;
        } else {
          ans = '结合项目实际情况说明' + subTopic + '的输入、工具技术与输出控制要点。';
          pts = '1. 明确前提条件；2. 说明执行步骤；3. 给出验收标准。';
        }
        qs.push({
          id: 'q_rk_' + String(numLabel).padStart(3, '0'),
          bankId: 'b_rk',
          stem: '第 ' + numLabel + ' 题：在系统集成项目管理实践中，关于「' + subTopic + '」的说法' + (tp === '判断题' ? '是否准确' : '最恰当的是') + '（ ）',
          type: tp, difficulty: diff, chapter: tSpec[0], version: 'v1',
          updatedAt: '2026-11-' + String(24 - (i % 20)).padStart(2, '0'),
          archived: false, tags: tSpec[2].slice(), options: opts, answer: ans,
          explain: '考点聚焦「' + subTopic + '」（所属章节：' + tSpec[0] + '），需依据标准流程判定影响与控制动作。',
          points: pts, noteRefs: []
        });
      }
    }

    // 3. b_sh: 36 题（共享题库 · 当前用户为 MEMBER 成员身份：可学不可改）
    var SH_CHAPS = ['网络协议', '路由与交换', '网络安全'];
    var SH_TOPICS = [
      ['TCP 三次握手与四次挥手', 'UDP 无连接传输特征', 'HTTP/2 多路复用', 'DNS 递归与迭代查询'],
      ['OSPF 链路状态路由', 'BGP 自治系统间选路', 'VLAN Trunk 802.1Q', 'STP 生成树防环'],
      ['ACL 访问控制列表匹配', 'NAT 地址转换类型', 'ARP 欺骗防护机制', 'TLS 1.3 密钥协商']
    ];
    for (var s = 0; s < 36; s++) {
      var ci = s % 3;
      var tpName = SH_TOPICS[ci][Math.floor(s / 3) % 4];
      var isMulti = s % 5 === 4;
      qs.push({
        id: 'q_sh_' + String(s + 1).padStart(2, '0'),
        bankId: 'b_sh',
        stem: s === 0
          ? 'OSI 的（ ）不适合提供相应的安全服务。'
          : ('网络技术第 ' + (s + 1) + ' 题：关于「' + tpName + '」的核心机制，下列描述' + (isMulti ? '正确的有' : '正确的是') + '（ ）'),
        type: isMulti ? '多选题' : '单选题',
        difficulty: ['基础', '进阶', '困难'][s % 3],
        chapter: SH_CHAPS[ci],
        version: 'v1',
        updatedAt: '2026-11-' + String(18 - (s % 12)).padStart(2, '0'),
        archived: false,
        tags: [SH_CHAPS[ci], '网络'],
        options: s === 0
          ? [['A', '传输层'], ['B', '会话层'], ['C', '网络层'], ['D', '应用层']]
          : (isMulti
            ? [['A', tpName + ' 遵循 RFC 规范定义'], ['B', '报文头部携带校验或控制标识'], ['C', '完全不需要状态检查'], ['D', '需与上下层协议协同工作']]
            : [['A', tpName + ' 的标准工作方式'], ['B', '仅工作在物理层比特流'], ['C', '不区分源目端口与地址'], ['D', '禁止任何重传或校验机制']]),
        answer: s === 0 ? 'B' : (isMulti ? ['A', 'B', 'D'] : 'A'),
        explain: s === 0
          ? '会话层仅负责会话控制与同步，不提供安全服务。'
          : ('「' + tpName + '」属于 ' + SH_CHAPS[ci] + ' 模块的核心考点。'),
        points: '', noteRefs: s === 1 ? ['n2'] : []
      });
    }

    // 4. b_en: 50 题（英语词汇）
    var EN_WORDS = [
      ['resilience', '韧性；恢复力'], ['mitigate', '减轻；缓和'], ['stakeholder', '干系人；利益相关方'],
      ['feasibility', '可行性'], ['deliverable', '可交付成果'], ['baseline', '基准；基线'],
      ['procurement', '采购'], ['compliance', '合规性'], ['threshold', '阈值；临界点'],
      ['redundancy', '冗余；备份'], ['escalate', '升级上报'], ['allocate', '分配；分派'],
      ['consensus', '共识'], ['deviation', '偏差'], ['iteration', '迭代'],
      ['latency', '延迟'], ['throughput', '吞吐量'], ['confidentiality', '机密性'],
      ['integrity', '完整性'], ['availability', '可用性'], ['authentication', '身份认证'],
      ['authorization', '授权'], ['encryption', '加密'], ['vulnerability', '脆弱性；漏洞'],
      ['audit', '审计']
    ];
    var EN_CHAPS = ['高频动词', '学术词汇', '阅读搭配'];
    for (var e = 0; e < 50; e++) {
      var w = EN_WORDS[e % EN_WORDS.length];
      var wNext = EN_WORDS[(e + 3) % EN_WORDS.length];
      var w2 = EN_WORDS[(e + 7) % EN_WORDS.length];
      var w3 = EN_WORDS[(e + 11) % EN_WORDS.length];
      qs.push({
        id: 'q_en_' + String(e + 1).padStart(2, '0'),
        bankId: 'b_en',
        stem: '词汇第 ' + (e + 1) + ' 题：Select the most accurate Chinese meaning for "' + w[0] + '"' + (e >= 25 ? ' (in technical reading context)' : '') + ':',
        type: '单选题',
        difficulty: e < 20 ? '基础' : (e < 38 ? '进阶' : '困难'),
        chapter: EN_CHAPS[e % 3],
        version: 'v1',
        updatedAt: '2026-11-22',
        archived: false,
        tags: ['英语', EN_CHAPS[e % 3]],
        options: [['A', w[1]], ['B', wNext[1]], ['C', w2[1]], ['D', w3[1]]],
        answer: 'A',
        explain: '"' + w[0] + '" 在技术与项目管理语境中意为「' + w[1] + '」。',
        points: '', noteRefs: []
      });
    }

    // 5. b_old: 12 题（已归档题库）
    for (var o = 0; o < 12; o++) {
      qs.push({
        id: 'q_old_' + String(o + 1).padStart(2, '0'),
        bankId: 'b_old',
        stem: '旧版大纲归档题 ' + (o + 1) + '：信息系统项目早期瀑布模型阶段划分顺序为（ ）。',
        type: '单选题', difficulty: '基础', chapter: '旧版基础', version: 'v1',
        updatedAt: '2026-10-30', archived: false, tags: ['旧版'],
        options: [['A', '需求→设计→编码→测试'], ['B', '编码→测试→需求'], ['C', '运维→设计→立项'], ['D', '验收→开发→规划']],
        answer: 'A', explain: '瀑布模型按需求分析、设计、实现、测试、维护顺序推进。', points: '', noteRefs: []
      });
    }

    // 6. b_priv: 18 题（无访问权题库：accept_admin 不是成员）
    for (var p = 0; p < 18; p++) {
      qs.push({
        id: 'q_priv_' + String(p + 1).padStart(2, '0'),
        bankId: 'b_priv',
        stem: '内部教研题 ' + (p + 1) + '：尚未公开的命题样题。',
        type: '单选题', difficulty: '困难', chapter: '内部样题', version: 'v1',
        updatedAt: '2026-11-20', archived: false, tags: ['内部'],
        options: [['A', '选项 A'], ['B', '选项 B'], ['C', '选项 C'], ['D', '选项 D']],
        answer: 'A', explain: '内部教研解析。', points: '', noteRefs: []
      });
    }

    return qs;
  }

  function buildLargeReportItems() {
    // 100 题模拟报告样本（含版本变动、部分正确、主观题未判分、未答）
    var items = [];
    for (var i = 0; i < 100; i++) {
      var topic = RK_TOPICS[i % RK_TOPICS.length];
      var tp = i % 10 === 9 ? '主观题' : (i % 5 === 4 ? '多选题' : '单选题');
      var corr = 'CORRECT', ratio = 1, mine = 'A', ans = 'A', subj = false;
      if (tp === '主观题') {
        subj = true;
        corr = i === 99 ? 'BLANK' : 'UNGRADED';
        ratio = null;
        mine = i === 99 ? '未作答' : '按照基准审查与变更影响评估流程执行。';
        ans = '说明审查、评估、批准与通知要点。';
      } else if (tp === '多选题') {
        ans = 'A · B · D';
        if (i % 3 === 0) { corr = 'PARTIAL'; ratio = 0.5; mine = 'A · B'; }
        else if (i % 7 === 0) { corr = 'INCORRECT'; ratio = 0; mine = 'C'; }
        else { mine = 'A · B · D'; }
      } else {
        if (i % 6 === 0) { corr = 'INCORRECT'; ratio = 0; mine = 'B'; }
        else if (i % 17 === 0) { corr = 'BLANK'; ratio = null; mine = '未作答'; }
      }
      var hasVerChange = (i === 1 || i === 12);
      items.push({
        qid: 'q_rk_' + String(i + 1).padStart(3, '0'),
        bankId: 'b_rk',
        type: tp,
        chapter: topic[0],
        tags: topic[2].slice(),
        subjective: subj,
        multi: tp === '多选题',
        answered: corr !== 'BLANK',
        score: subj ? 0 : (tp === '多选题' ? 2 : 1),
        ratio: ratio,
        correctness: corr,
        stem: '第 ' + (i + 1) + ' 题：在系统集成项目管理实践中，关于「' + topic[1][0] + '」的说法最恰当的是（ ）',
        mine: mine,
        answer: ans,
        missed: corr === 'PARTIAL' ? ['D'] : [],
        explain: '考点聚焦「' + topic[1][0] + '」（所属章节：' + topic[0] + '）。',
        rating: corr === 'INCORRECT' ? '重来' : (corr === 'CORRECT' ? '良好' : null),
        ratingDue: corr === 'INCORRECT' ? '明天' : (corr === 'CORRECT' ? '7 天后' : null),
        ver: 'v1',
        verAt: '2026-11-10 08:30',
        cur: hasVerChange ? 'v2' : 'v1',
        curAt: hasVerChange ? '2026-11-23 14:20' : null,
        curNote: hasVerChange ? '订正了选项描述与官方解析。' : null
      });
    }
    return items;
  }

  function defaultAccountPrefs() {
    return {
      practiceTimer: false,
      judgeMode: 'submit',    // submit | instant
      aiMode: 'default',      // default | custom | off
      aiEnabled: true,
      aiProvider: 'openai',
      aiBase: '',
      aiModel: '',
      aiKey: '',
      online: true,
      netBase: '',
      netKey: ''
    };
  }

  function emptyAccountBucket() {
    return {
      prefs: defaultAccountPrefs(),
      sessions: [],
      reports: [],
      reviewQueue: [],
      notes: [],
      importJobs: [],
      drafts: [],
      aiDrafts: [],
      studyPlan: {
        dailyTarget: 15,
        days: [true, true, true, true, true, false, false],
        deferred: 0,
        completedIds: []
      },
      examProfiles: []
    };
  }

  function buildAdminBucket() {
    var r1Items = [
      { qid: '3F9A1C02', bankId: 'b_rk', type: '单选题', chapter: '项目管理 / 沟通管理', tags: ['沟通'], answered: true, score: 2, ratio: 1, correctness: 'CORRECT',
        stem: '每周一学校开展直播课程，在直播中实时回复学生问题属于（ ）',
        mine: 'A', answer: 'A', explain: '直播中实时回复学生问题，信息双向即时交换，属于互动沟通。',
        rating: '良好', ratingDue: '12 月 4 日', ver: 'v1', verAt: '2026-11-10 08:30' },
      { qid: '7B21E4D9', bankId: 'b_rk', type: '单选题', chapter: '信息安全 / 网络安全', tags: ['OSI', '安全'], answered: true, score: 2, ratio: 1, correctness: 'CORRECT',
        stem: 'OSI 的（ ）不适合提供相应的安全服务。',
        mine: 'B', answer: 'B', explain: '传输层、网络层、应用层都可以提供相应安全服务，会话层不适合。',
        rating: '一般', ratingDue: '11 月 30 日', ver: 'v1', verAt: '2026-11-12 10:05', cur: 'v2', curAt: '2026-11-23 11:00', curNote: '补充了会话层边界说明。' },
      { qid: 'A05C8F31', bankId: 'b_rk', type: '单选题', chapter: '项目管理 / 项目管理基础', tags: ['项目特征'], answered: true, score: 2, ratio: 1, correctness: 'CORRECT',
        stem: '以下不属于“临时性”的是（ ）',
        mine: 'D', answer: 'D', explain: '“结束阶段”是项目阶段名称，不属于临时性这一特征。',
        rating: '良好', ratingDue: '12 月 6 日', ver: 'v1', verAt: '2026-11-10 08:30' },
      { qid: 'E4D72B60', bankId: 'b_rk', type: '单选题', chapter: '信息化与架构', tags: ['应用规划'], answered: true, score: 2, ratio: 0, correctness: 'INCORRECT',
        stem: '（ ）按照业务功能聚合性进行应用规划，建设与应用组件对应的应用系统。',
        mine: 'B', answer: 'A', explain: '按业务功能聚合性进行应用规划，体现的是功能专业化原则。',
        rating: '重来', ratingDue: '11 月 27 日', ver: 'v1', verAt: '2026-11-10 08:30' },
      { qid: 'q_rk_09', bankId: 'b_rk', type: '多选题', chapter: '项目管理 / 项目管理基础', tags: ['项目特征'], answered: true, score: 3, ratio: 1, correctness: 'CORRECT', multi: true,
        stem: '以下属于项目临时性特征的有（ ）。',
        mine: 'A · B · D', answer: 'A · B · D',
        explain: '临时性的特征是：有明确的开始时间和结束时间、可交付成果在项目结束后依然存在、独特性；「结束阶段」是阶段名称，不属于特征。',
        rating: '一般', ratingDue: '12 月 1 日', ver: 'v2', verAt: '2026-11-15 19:02' },
      { qid: 'q_rk_10', bankId: 'b_rk', type: '多选题', chapter: '项目管理 / 沟通管理', tags: ['沟通'], answered: false, score: 3, ratio: null, correctness: 'BLANK', multi: true,
        stem: '关于项目沟通管理，下列说法正确的有（ ）。',
        mine: '未作答', answer: 'A · B · D',
        explain: '沟通管理计划描述干系人的信息需求与分发方式；会议管理属于执行沟通；沟通需求分析是规划沟通的输入。',
        rating: null, ver: 'v3', verAt: '2026-11-18 09:24' }
    ];
    var r2Items = buildLargeReportItems();
    var r3Items = [
      { qid: 'q_sh_01', bankId: 'b_sh', type: '单选题', chapter: '网络协议', tags: ['网络'], answered: true, score: 2, ratio: 0, correctness: 'INCORRECT',
        stem: 'OSI 的（ ）不适合提供相应的安全服务。', mine: 'C', answer: 'B', explain: '会话层负责对话控制与同步，不适合提供安全服务。', ver: 'v1', verAt: '2026-11-18 10:00' },
      { qid: 'q_sh_02', bankId: 'b_sh', type: '单选题', chapter: '网络安全', tags: ['网络'], answered: true, score: 2, ratio: 1, correctness: 'CORRECT',
        stem: '网络技术第 2 题：关于「UDP 无连接传输特征」的核心机制，下列描述正确的是（ ）', mine: 'A', answer: 'A', explain: 'UDP 提供无连接、低开销的数据报服务。', ver: 'v1', verAt: '2026-11-18 10:00' },
      { qid: 'q_sh_03', bankId: 'b_sh', type: '单选题', chapter: '路由与交换', tags: ['网络'], answered: true, score: 2, ratio: 0, correctness: 'INCORRECT',
        stem: '网络技术第 3 题：关于「OSPF 链路状态路由」的核心机制，下列描述正确的是（ ）', mine: 'D', answer: 'A', explain: 'OSPF 基于链路状态与 Dijkstra 最短路径算法计算路由。', ver: 'v1', verAt: '2026-11-18 10:00' }
    ];

    return {
      prefs: defaultAccountPrefs(),
      sessions: [
        {
          id: 's1', kind: 'practice', bankId: 'b_rk', bankIds: ['b_rk'], mode: '顺序练习', total: 10, done: 3,
          answers: { 0: 'A', 1: 'B', 2: 'D' }, selections: {}, ratings: {}, flags: {}, index: 3, elapsed: 145,
          rowIds: ['q_rk_01', 'q_rk_02', 'q_rk_03', 'q_rk_04', 'q_rk_05', 'q_rk_06', 'q_rk_07', 'q_rk_08', 'q_rk_09', 'q_rk_10'],
          params: { count: 10, type: '不限', tag: '不限', scope: '全部题目', mode: '顺序练习' },
          blueprint: null, origin: { page: 'home', href: 'home.html', label: '今天页' },
          startedAt: today() + ' 09:10', updatedAt: today() + ' 09:14'
        }
      ],
      reports: [
        {
          id: 'r1', kind: 'exam', bankId: 'b_rk', title: '模考 · 系统集成项目管理工程师',
          at: datePlusDays(-2) + ' 09:40', score: 9, full: 14, rate: 64, accObj: 80, answered: 5, objTotal: 6, total: 6, correct: 4, ungraded: 0,
          minutes: 96, wall: 101, via: 'manual', items: r1Items
        },
        {
          id: 'r2', kind: 'exam', bankId: 'b_rk', title: '百题全真模拟卷 · 考前冲刺',
          at: datePlusDays(-5) + ' 14:20', score: 71, full: 109, rate: 65, accObj: 74, answered: 95, objTotal: 90, total: 100, correct: 62, partial: 10, wrong: 18, ungraded: 9, unanswered: 1,
          minutes: 112, wall: 115, via: 'manual', items: r2Items
        },
        {
          id: 'r3', kind: 'practice', bankId: 'b_sh', title: '共享题库专项 · 网络技术',
          at: datePlusDays(-1) + ' 20:15', score: 2, full: 6, rate: 33, accObj: 33, answered: 3, objTotal: 3, total: 3, correct: 1, ungraded: 0,
          minutes: 6, wall: 6, via: 'manual', items: r3Items
        }
      ],
      reviewQueue: [
        // 含相同稳定度、跨库同名章节、只读共享库（可学习）、已斩杀保留原状态、未来7天分布
        { id: 'rq1', qid: '7B21E4D9', bankId: 'b_acc', stem: 'OSI 的（ ）不适合提供相应的安全服务。', reasons: ['due', 'mistakes'], due_at: datePlusDays(-1) + ' 08:00', stability: 2.4, mistake_count: 2, consecutive_correct: 0, killed_at: null, chapter: '信息安全' },
        { id: 'rq2', qid: 'q_rk_05', bankId: 'b_rk', stem: '关于范围基准，以下说法不正确的是（ ）。', reasons: ['weak', 'mistakes'], due_at: datePlusDays(0) + ' 08:00', stability: 1.2, mistake_count: 1, consecutive_correct: 0, killed_at: null, chapter: '项目管理 / 范围管理' },
        { id: 'rq3', qid: 'q_rk_06', bankId: 'b_rk', stem: '（ ）属于融合基础设施。', reasons: ['due', 'mistakes'], due_at: datePlusDays(-1) + ' 08:00', stability: 3.1, mistake_count: 1, consecutive_correct: 0, killed_at: datePlusDays(-2) + ' 21:00', chapter: '信息化与架构' },
        { id: 'rq4', qid: 'q_rk_07', bankId: 'b_rk', stem: '让（ ）干系人积极参与，确保成功。（ ）干系人知晓但抵制。', reasons: ['weak'], due_at: datePlusDays(2) + ' 08:00', stability: 0.9, mistake_count: 0, consecutive_correct: 0, killed_at: null, chapter: '项目管理 / 沟通管理' },
        { id: 'rq5', qid: 'q_rk_08', bankId: 'b_rk', stem: '当出现异常时软件需要有持续提供服务的能力，属于（ ）。', reasons: ['due'], due_at: datePlusDays(-1) + ' 08:00', stability: 2.0, mistake_count: 0, consecutive_correct: 0, killed_at: null, chapter: '信息安全 / 应用安全' },
        { id: 'rq6', qid: 'q_rk_10', bankId: 'b_rk', stem: '关于项目沟通管理，下列说法正确的有（ ）。', reasons: ['due', 'weak', 'mistakes'], due_at: datePlusDays(0) + ' 08:00', stability: 1.2, mistake_count: 3, consecutive_correct: 0, killed_at: null, chapter: '项目管理 / 沟通管理' },
        { id: 'rq7', qid: 'A05C8F31', bankId: 'b_acc', stem: '以下不属于“临时性”的是（ ）', reasons: ['due', 'weak'], due_at: datePlusDays(0) + ' 07:00', stability: 0.9, mistake_count: 0, consecutive_correct: 0, killed_at: null, chapter: '项目管理基础' },
        { id: 'rq8', qid: 'q_en_01', bankId: 'b_en', stem: '词汇第 1 题：Select the most accurate Chinese meaning for "resilience":', reasons: ['due'], due_at: datePlusDays(0) + ' 09:00', stability: 2.6, mistake_count: 0, consecutive_correct: 0, killed_at: null, chapter: '高频动词' },
        { id: 'rq9', qid: 'q_sh_01', bankId: 'b_sh', stem: 'OSI 的（ ）不适合提供相应的安全服务。', reasons: ['due', 'mistakes'], due_at: datePlusDays(0) + ' 08:00', stability: 1.5, mistake_count: 1, consecutive_correct: 0, killed_at: null, chapter: '网络协议' },
        { id: 'rq10', qid: 'q_sh_03', bankId: 'b_sh', stem: '网络技术第 3 题：关于「OSPF 链路状态路由」的核心机制，下列描述正确的是（ ）', reasons: ['mistakes'], due_at: datePlusDays(1) + ' 08:00', stability: 1.8, mistake_count: 2, consecutive_correct: 1, killed_at: null, chapter: '路由与交换' },
        { id: 'rq11', qid: 'q_rk_11', bankId: 'b_rk', stem: '监控各项性能参数是否保持在预期控制区间内，最适合使用的质量工具是（ ）。', reasons: ['due', 'consolidated'], due_at: datePlusDays(3) + ' 08:00', stability: 4.2, mistake_count: 1, consecutive_correct: 2, killed_at: null, chapter: '项目管理 / 进度管理' },
        { id: 'rq12', qid: 'q_priv_01', bankId: 'b_priv', stem: '内部教研题 1：尚未公开的命题样题。', reasons: ['due', 'mistakes'], due_at: datePlusDays(-1) + ' 08:00', stability: 1.1, mistake_count: 1, consecutive_correct: 0, killed_at: null, chapter: '内部样题' }
      ],
      notes: [
        { id: 'n1', title: 'OSI 安全服务归类：传输层、网络层、应用层可提供，会话层不适合', bankId: 'b_acc', tags: ['笔记', '安全'], kind: 'note', starred: true, updatedAt: '2026-11-24', body: '会话层仅负责会话控制与同步，不定义安全服务；网络安全主要在网络层（IPSec）、传输层（TLS）和应用层实现。' },
        { id: 'n2', title: '子网划分的快速算法：借一位翻一倍，/25 起可用 1/2/4/8 递增', bankId: 'b_sh', tags: ['知识口诀', '网络'], kind: 'knowledge', starred: false, updatedAt: '2026-11-23', body: '子网掩码每向右借 1 位，子网数量乘以 2，主机块大小除以 2。记忆常用块大小：/25=128，/26=64，/27=32，/28=16。' },
        { id: 'n3', title: '挣值分析的记忆顺序：先 PV→EV→AC，再算 SV/CV/SPI/CPI', bankId: 'b_rk', tags: ['知识口诀', '成本'], kind: 'knowledge', starred: true, updatedAt: '2026-11-22', body: 'SV = EV - PV（进度偏差）；CV = EV - AC（成本偏差）。大于 0 或指数大于 1 为好，小于 0 或指数小于 1 为超支或滞后。' },
        { id: 'n4', title: '范围基准是规划的输出，不是制定预算的输出', bankId: 'b_acc', tags: ['错题小结', '范围'], kind: 'summary', starred: false, updatedAt: '2026-11-21', body: '范围基准由范围说明书、WBS 和 WBS 词典组成，在「创建 WBS」过程输出，不要和成本基准混淆。' },
        { id: 'n5', title: '十大管理域口诀：整合先行，范围跟进，进度管工期，成本看挣值', bankId: 'b_rk', tags: ['知识口诀', '口诀'], kind: 'knowledge', starred: false, updatedAt: '2026-11-20', body: '整合、范围、进度、成本、质量、资源、沟通、风险、采购、干系人。' },
        { id: 'n6', title: '案例题答题模板：先找问题，再给措施，最后写依据', bankId: 'b_rk', tags: ['错题小结', '案例'], kind: 'summary', starred: false, updatedAt: '2026-11-19', body: '作答案例分析题时按「问题定性 + 对应纠正措施 + 规范依据」三段作答，避免只写泛泛结论。' }
      ],
      importJobs: [
        { id: 'j1', bankId: 'b_acc', file: '软考真题整理.csv', status: 'done', strategy: 'skip', total: 12, written: 10, skipped: 2, merged: 0, at: '2026-11-23 21:14' },
        { id: 'j2', bankId: 'b_rk', file: '历年真题汇总.md', status: 'done', strategy: 'merge', total: 30, written: 28, skipped: 0, merged: 2, at: '2026-11-20 10:02' }
      ],
      drafts: [
        { id: 'd1', bankId: 'b_acc', file: '章节练习第二批.csv', format: 'csv', step: 2, sourceType: 'paste',
          rawText: '题干,题型,选项A,选项B,选项C,选项D,答案,章节,难度,解析\n项目章程由谁发布？,单选题,项目经理,项目发起人,职能经理,团队成员,B,项目管理基础,基础,项目章程由项目发起人或授权者发布。\n需求跟踪矩阵用于连接需求与可交付成果。,判断题,正确,错误,,,对,范围管理,基础,需求跟踪矩阵确保每项需求具有商业价值。',
          mapping: { stem: '题干', type: '题型', answer: '答案', chapter: '章节', difficulty: '难度', explain: '解析' },
          items: null, dupDecisions: {}, updatedAt: '2026-11-24 09:31', at: '2026-11-24 09:31' },
        { id: 'd2', bankId: 'b_rk', file: '案例分析整理.json', format: 'json', step: 1, sourceType: 'file',
          rawText: '[{"stem":"风险审计主要检查风险应对措施的有效性。","type":"判断题","answer":"对","chapter":"项目管理 / 风险管理","difficulty":"基础","explain":"风险审计用于评估风险应对过程及应对措施的有效性。"}]',
          mapping: {}, items: null, dupDecisions: {}, updatedAt: '2026-11-22 16:40', at: '2026-11-22 16:40' }
      ],
      aiDrafts: [
        { id: 'aid1', bankId: 'b_rk', sourceQid: '3F9A1C02', stem: '项目例会中通过邮件向全体干系人定期发送周报属于（ ）。', type: '单选题', difficulty: '基础', chapter: '项目管理 / 沟通管理',
          options: [['A', '互动沟通'], ['B', '推式沟通'], ['C', '拉式沟通'], ['D', '非正式沟通']], answer: 'B',
          explain: '将信息发送给特定需要接收信息的接收方属于推式沟通。', status: 'DRAFT', at: '2026-11-25 14:10' },
        { id: 'aid2', bankId: 'b_acc', sourceQid: '7B21E4D9', stem: '以下（ ）协议工作在传输层并提供端到端的加密安全服务。', type: '单选题', difficulty: '进阶', chapter: '信息安全',
          options: [['A', 'HTTP'], ['B', 'TLS'], ['C', 'ARP'], ['D', 'ICMP']], answer: 'B',
          explain: 'TLS 工作在传输层之上、应用层之下，为通信提供机密性与完整性保障。', status: 'DRAFT', at: '2026-11-24 18:45' }
      ],
      studyPlan: {
        dailyTarget: 15,
        days: [true, true, true, true, true, true, false],
        deferred: 0,
        completedIds: []
      },
      examProfiles: []
    };
  }

  /* ---------------- 完整种子 ---------------- */
  function seed() {
    var qs = buildSeedQuestions();
    var countByBank = {};
    qs.forEach(function (q) {
      if (!q.archived) countByBank[q.bankId] = (countByBank[q.bankId] || 0) + 1;
    });

    var banks = [
      { id: 'b_acc', name: '验收题库 1794570360969', category: '软考', desc: '全题型验收样本（单选/多选/判断/填空/主观）', owner: 'accept_admin_1794570360969', count: countByBank.b_acc || 0, archived: false, shared: false, role: 'OWNER', updatedAt: '2026-11-24', lastStudiedAt: today() + ' 09:14', chapters: ['沟通管理', '信息安全', '项目管理基础', '范围管理', '成本管理'], tags: ['沟通', 'OSI', '安全', '项目特征', '新题'] },
      { id: 'b_rk', name: '软考真题库 1794570360969', category: '软考', desc: '系统集成项目管理工程师历年真题（含多级章节）', owner: 'accept_admin_1794570360969', count: countByBank.b_rk || 0, archived: false, shared: false, role: 'OWNER', updatedAt: '2026-11-25', lastStudiedAt: today() + ' 09:10', chapters: ['项目管理 / 范围管理', '项目管理 / 进度管理', '项目管理 / 成本管理', '项目管理 / 沟通管理', '项目管理 / 风险管理', '项目管理 / 项目管理基础', '信息安全 / 网络安全', '信息安全 / 应用安全', '信息化与架构', '配置与变更', '法律法规'], tags: ['高频', '沟通', '范围', '进度', '成本', '风险', '安全', '架构', '配置', '法规'] },
      { id: 'b_sh', name: '共享题库 网络技术', category: '共享', desc: '他人共享题库（你在本库为成员，可练习与复习，不可修改题库内容）', owner: 'editor_lin', count: countByBank.b_sh || 0, archived: false, shared: true, role: 'MEMBER', readonly: true, updatedAt: '2026-11-18', lastStudiedAt: datePlusDays(-1) + ' 20:15', chapters: ['网络协议', '路由与交换', '网络安全'], tags: ['网络', '网络协议', '路由与交换', '网络安全'] },
      { id: 'b_en', name: '英语词汇 · 每日 50 词', category: '英语', desc: '技术英语核心词汇与阅读搭配', owner: 'accept_admin_1794570360969', count: countByBank.b_en || 0, archived: false, shared: false, role: 'OWNER', updatedAt: '2026-11-22', lastStudiedAt: datePlusDays(-3) + ' 18:00', chapters: ['高频动词', '学术词汇', '阅读搭配'], tags: ['英语', '高频动词', '学术词汇'] },
      { id: 'b_empty', name: '新建空白题库', category: '默认分类', desc: '用于新建题库或导入题目（当前暂无题目）', owner: 'accept_admin_1794570360969', count: 0, archived: false, shared: false, role: 'OWNER', updatedAt: '2026-11-26', lastStudiedAt: '', chapters: [], tags: [] },
      { id: 'b_old', name: '旧题库 1794570360969', category: '默认分类', desc: '已归档历史大纲题库', owner: 'accept_admin_1794570360969', count: countByBank.b_old || 0, archived: true, shared: false, role: 'OWNER', updatedAt: '2026-10-30', lastStudiedAt: '2026-10-30 12:00', chapters: ['旧版基础'], tags: ['旧版'] },
      { id: 'b_priv', name: '内部教研题库（未加入）', category: '内部', desc: '仅限指定成员访问', owner: 'editor_lin', count: countByBank.b_priv || 0, archived: false, shared: true, role: null, readonly: true, updatedAt: '2026-11-20', lastStudiedAt: '', chapters: ['内部样题'], tags: ['内部'] }
    ];

    var adminBucket = buildAdminBucket();
    var editorBucket = emptyAccountBucket();
    editorBucket.notes = [
      { id: 'n_ed_1', title: '网络技术出题规范', bankId: 'b_sh', tags: ['笔记'], kind: 'note', starred: true, updatedAt: '2026-11-21', body: '共享题库由 editor_lin 维护，所有成员可自行练习并沉淀私人学习记录。' }
    ];

    return {
      version: VERSION,
      session: { loggedIn: true, user: 'accept_admin_1794570360969' },
      roleOverride: null,          // 仅 ?spec=1 演示角色切换用
      instanceRoleOverride: null,  // 仅 ?spec=1 演示实例角色切换用
      users: [
        { username: 'accept_admin_1794570360969', instanceRole: 'admin', status: 'active', pendingPwd: false, createdAt: '2026-10-01 09:00', lastActive: today() + ' 09:15' },
        { username: 'editor_lin', instanceRole: 'user', status: 'active', pendingPwd: false, createdAt: '2026-10-12 14:20', lastActive: datePlusDays(-1) + ' 17:40' },
        { username: 'reviewer_02', instanceRole: 'user', status: 'active', pendingPwd: false, createdAt: '2026-10-18 11:05', lastActive: datePlusDays(-2) + ' 20:10' },
        { username: 'student_wu', instanceRole: 'user', status: 'active', pendingPwd: false, createdAt: '2026-11-02 19:30', lastActive: datePlusDays(-4) + ' 08:50' },
        { username: 'accept_tester_1794570360969', instanceRole: 'user', status: 'disabled', pendingPwd: false, createdAt: '2026-10-25 16:00', lastActive: '2026-11-10 11:20' },
        { username: 'temp_user_01', instanceRole: 'user', status: 'active', pendingPwd: true, createdAt: '2026-11-20 09:12', lastActive: '2026-11-20 09:15' }
      ],
      instanceDefaults: {
        allowRegistration: true,
        aiProvider: 'openai',
        aiBase: 'https://llm.internal.easyexam.local/v1',
        aiModel: 'gpt-4o-mini',
        aiKeySet: true,
        netProvider: 'open-websearch',
        netBase: 'https://search.internal.easyexam.local'
      },
      banks: banks,
      questions: qs,
      members: [
        { id: 'b_acc', list: [
          { user: 'accept_admin_1794570360969', role: 'OWNER' },
          { user: 'editor_lin', role: 'EDITOR' },
          { user: 'reviewer_02', role: 'MEMBER' }
        ] },
        { id: 'b_rk', list: [
          { user: 'accept_admin_1794570360969', role: 'OWNER' },
          { user: 'editor_lin', role: 'EDITOR' }
        ] },
        { id: 'b_sh', list: [
          { user: 'editor_lin', role: 'OWNER' },
          { user: 'accept_admin_1794570360969', role: 'MEMBER' },
          { user: 'reviewer_02', role: 'MEMBER' }
        ] },
        { id: 'b_en', list: [
          { user: 'accept_admin_1794570360969', role: 'OWNER' }
        ] },
        { id: 'b_priv', list: [
          { user: 'editor_lin', role: 'OWNER' },
          { user: 'student_wu', role: 'MEMBER' }
        ] }
      ],
      accounts: {
        'accept_admin_1794570360969': adminBucket,
        'editor_lin': editorBucket
      },
      views: {}
    };
  }

  /* ---------------- 存取与账户投影 ---------------- */
  var device = loadDevice();
  var state = load();
  var listeners = [];

  function ensureAccount(username) {
    var u = username || (state.session && state.session.user) || 'accept_admin_1794570360969';
    if (!state.accounts) state.accounts = {};
    if (!state.accounts[u]) state.accounts[u] = emptyAccountBucket();
    var b = state.accounts[u];
    if (!b.prefs) b.prefs = defaultAccountPrefs();
    if (!Array.isArray(b.sessions)) b.sessions = [];
    if (!Array.isArray(b.reports)) b.reports = [];
    if (!Array.isArray(b.reviewQueue)) b.reviewQueue = [];
    if (!Array.isArray(b.notes)) b.notes = [];
    if (!Array.isArray(b.importJobs)) b.importJobs = [];
    if (!Array.isArray(b.drafts)) b.drafts = [];
    if (!Array.isArray(b.aiDrafts)) b.aiDrafts = [];
    if (!b.studyPlan) b.studyPlan = emptyAccountBucket().studyPlan;
    if (!Array.isArray(b.examProfiles)) b.examProfiles = [];
    return b;
  }

  function currentUserRecord() {
    var u = state.session && state.session.user;
    if (!u || !state.users) return null;
    for (var i = 0; i < state.users.length; i++) {
      if (state.users[i].username === u) return state.users[i];
    }
    return null;
  }

  function syncSettingsFacade() {
    var acct = ensureAccount();
    state.settings = Object.assign({}, device, acct.prefs);
    state.sessions = acct.sessions;
    state.reports = acct.reports;
    state.reviewQueue = acct.reviewQueue;
    state.notes = acct.notes;
    state.importJobs = acct.importJobs;
    state.drafts = acct.drafts;
    state.aiDrafts = acct.aiDrafts;
    var rec = currentUserRecord();
    state.instanceRole = state.instanceRoleOverride || (rec ? rec.instanceRole : 'user');
    state.role = state.roleOverride || 'OWNER';
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return seed();
      var s = JSON.parse(raw);
      if (!s || s.version !== VERSION) return seed();
      return s;
    } catch (e) { return seed(); }
  }

  syncSettingsFacade();

  function persist() {
    try {
      syncSettingsFacade();
      localStorage.setItem(KEY, JSON.stringify(state));
      saveDevice(device);
    } catch (e) {}
  }

  function notify(evt) {
    persist();
    listeners.forEach(function (fn) { try { fn(state, evt || {}); } catch (e) {} });
  }
  function commit(evt) { notify(evt || {}); }

  function findBank(id) {
    for (var i = 0; i < state.banks.length; i++) if (state.banks[i].id === id) return state.banks[i];
    return null;
  }

  function recountBank(bankId) {
    var b = findBank(bankId);
    if (!b) return;
    b.count = state.questions.filter(function (q) { return q.bankId === bankId && !q.archived; }).length;
  }

  /* ---------------- 权限与访问权（CR-05 / CR-11 / CR-12） ---------------- */
  function membersOf(bankId) {
    for (var i = 0; i < state.members.length; i++) {
      if (state.members[i].id === bankId) return state.members[i].list;
    }
    return [];
  }

  function hasBankAccess(bankId) {
    var b = findBank(bankId);
    if (!b) return false;
    var u = state.session && state.session.user;
    if (!b.shared && (!b.owner || b.owner === u)) return true;
    if (b.owner === u) return true;
    var list = membersOf(bankId);
    for (var i = 0; i < list.length; i++) {
      if (list[i].user === u) return true;
    }
    return false;
  }

  function bankRole(bankId) {
    if (state.roleOverride) return normRole(state.roleOverride);
    var b = findBank(bankId);
    if (!b) return null;
    var u = state.session && state.session.user;
    if (b.owner === u) return 'OWNER';
    var list = membersOf(bankId);
    for (var i = 0; i < list.length; i++) {
      if (list[i].user === u) return normRole(list[i].role);
    }
    if (!b.shared) return normRole(b.role || 'OWNER');
    return null;
  }

  function bankReachable(bankId) {
    var b = findBank(bankId);
    return !!b && !b.archived && hasBankAccess(bankId);
  }

  /* ---------------- 复习集合判定（CR-05 · 全产品唯一） ---------------- */
  function reviewDueAt(row) {
    var d = new Date(String((row && row.due_at) || '').replace(' ', 'T'));
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  function reviewKilled(row) {
    return !!row && (!!row.killed_at || (row.reasons || []).indexOf('killed') > -1);
  }
  function questionAlive(row) {
    if (!row) return false;
    if (row.qid) {
      var q = api.question(row.qid);
      if (q) return !q.archived && q.bankId === row.bankId;
    }
    var qb = state.questions.filter(function (x) {
      return x.bankId === row.bankId && normStem(x.stem) === normStem(row.stem);
    })[0];
    return qb ? !qb.archived : true;
  }

  /* ---------------- 模式归一化（CR-14） ---------------- */
  var MODE_MAP = {
    'PRACTICE': 'PRACTICE',
    '顺序练习': 'PRACTICE',
    '随机练习': 'PRACTICE',
    '普通练习': 'PRACTICE',
    '新题练习': 'PRACTICE',
    '薄弱专项': 'PRACTICE',
    '薄弱': 'PRACTICE',
    '专项练习': 'PRACTICE',
    'MISTAKE': 'MISTAKE',
    '错题重做': 'MISTAKE',
    '错题': 'MISTAKE',
    'FSRS': 'FSRS',
    '到期复习': 'FSRS',
    '待复习': 'FSRS',
    'ELIMINATION': 'ELIMINATION',
    '查漏补缺': 'ELIMINATION',
    '斩杀查漏': 'ELIMINATION',
    'EXAM': 'EXAM',
    '模考': 'EXAM',
    '快速模考': 'EXAM',
    '蓝图模考': 'EXAM'
  };
  function canonMode(m) {
    var k = String(m || '顺序练习').trim();
    return MODE_MAP[k] || 'PRACTICE';
  }

  /* ---------------- 设备与外观应用 ---------------- */
  function applySettings() {
    var html = document.documentElement;
    var theme = device.theme === 'system'
      ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : device.theme;
    html.setAttribute('data-theme', theme || 'light');
    html.setAttribute('data-theme-palette', device.palette || 'editorial');
    if (device.density === 'compact') html.setAttribute('data-density', 'compact');
    else html.removeAttribute('data-density');
    html.setAttribute('lang', device.lang === 'en' ? 'en' : 'zh-CN');
  }

  /* ---------------- 对外 API ---------------- */
  var DEVICE_KEYS = { theme: 1, palette: 1, density: 1, lang: 1, pageSize: 1 };

  var api = {
    VERSION: VERSION,
    esc: esc,
    uid: uid,
    normStem: normStem,
    canonMode: canonMode,
    datePlusDays: datePlusDays,
    today: today,
    nowStamp: nowStamp,

    get: function () { syncSettingsFacade(); return state; },
    device: function () { return device; },
    settings: function () { syncSettingsFacade(); return state.settings; },
    accountPrefs: function () { return ensureAccount().prefs; },
    instanceDefaults: function () { return state.instanceDefaults; },
    role: function (bankId) { return bankId ? bankRole(bankId) : normRole(state.roleOverride || 'OWNER'); },
    bankRole: bankRole,
    hasBankAccess: hasBankAccess,
    user: function () { return state.session.user; },
    isLoggedIn: function () { return !!state.session.loggedIn; },
    subscribe: function (fn) {
      listeners.push(fn);
      return function () { listeners = listeners.filter(function (x) { return x !== fn; }); };
    },

    setSetting: function (k, v) {
      if (DEVICE_KEYS[k]) {
        device[k] = v;
        applySettings();
      } else {
        ensureAccount().prefs[k] = v;
      }
      syncSettingsFacade();
      commit({ type: 'settings', key: k });
    },
    patchAccountPrefs: function (patch) {
      var prefs = ensureAccount().prefs;
      Object.keys(patch || {}).forEach(function (k) {
        if (!DEVICE_KEYS[k]) prefs[k] = patch[k];
      });
      syncSettingsFacade();
      commit({ type: 'settings', key: 'prefs' });
    },
    applySettings: applySettings,

    setRole: function (r) {
      state.roleOverride = r ? normRole(r) : null;
      syncSettingsFacade();
      commit({ type: 'role' });
    },
    setInstanceRole: function (r) {
      state.instanceRoleOverride = r ? (r === 'admin' ? 'admin' : 'user') : null;
      syncSettingsFacade();
      commit({ type: 'instanceRole' });
    },
    isInstanceAdmin: function () {
      if (state.instanceRoleOverride) return state.instanceRoleOverride === 'admin';
      var rec = currentUserRecord();
      return rec ? rec.instanceRole === 'admin' : false;
    },
    instanceRole: function () {
      return api.isInstanceAdmin() ? 'admin' : 'user';
    },

    /* ---- 登录与账户隔离 ---- */
    login: function (user) {
      var u = (user || '').trim() || state.session.user;
      var rec = null;
      for (var i = 0; i < state.users.length; i++) {
        if (state.users[i].username === u) rec = state.users[i];
      }
      if (!rec) {
        rec = {
          username: u,
          instanceRole: state.users.length === 0 ? 'admin' : 'user',
          status: 'active',
          pendingPwd: false,
          createdAt: nowStamp(),
          lastActive: nowStamp()
        };
        state.users.push(rec);
      } else {
        if (rec.status === 'disabled') return { ok: false, reason: 'disabled' };
        rec.lastActive = nowStamp();
      }
      state.session.loggedIn = true;
      state.session.user = u;
      state.roleOverride = null;
      state.instanceRoleOverride = null;
      ensureAccount(u);
      syncSettingsFacade();
      commit({ type: 'login', user: u });
      return { ok: true, user: u, pendingPwd: !!rec.pendingPwd };
    },
    logout: function () {
      state.session.loggedIn = false;
      commit({ type: 'logout' });
    },

    /* ---- 实例用户与设置 ---- */
    users: function () { return state.users; },
    updateUser: function (username, patch) {
      var rec = null;
      for (var i = 0; i < state.users.length; i++) {
        if (state.users[i].username === username) rec = state.users[i];
      }
      if (!rec) return null;
      Object.keys(patch || {}).forEach(function (k) { rec[k] = patch[k]; });
      syncSettingsFacade();
      commit({ type: 'user:update', username: username });
      return rec;
    },
    setAllowRegistration: function (allow) {
      state.instanceDefaults.allowRegistration = !!allow;
      try { localStorage.setItem('eeInstance.allowRegistration', allow ? '1' : '0'); } catch (e) {}
      commit({ type: 'instance:reg', allow: !!allow });
    },
    allowRegistration: function () {
      try {
        var v = localStorage.getItem('eeInstance.allowRegistration');
        if (v === '0') return false;
        if (v === '1') return true;
      } catch (e) {}
      return state.instanceDefaults.allowRegistration !== false;
    },

    /* ---- 题库 ---- */
    banks: function (opts) {
      opts = opts || {};
      var u = state.session.user;
      return state.banks.filter(function (b) {
        if (!opts.includeInaccessible && !hasBankAccess(b.id)) return false;
        if (opts.archived === false && b.archived) return false;
        if (opts.archived === true && !b.archived) return false;
        if (opts.shared === false && (b.shared && b.owner !== u)) return false;
        return true;
      }).map(function (b) {
        recountBank(b.id);
        return Object.assign({}, b, { role: bankRole(b.id) || normRole(b.role) });
      });
    },
    bank: function (id) {
      var b = findBank(id);
      if (!b) return null;
      recountBank(id);
      return b;
    },
    bankName: function (id) {
      if (id === 'multi') return '跨库综合';
      var b = findBank(id);
      return b ? b.name : '未知题库';
    },
    addBank: function (data) {
      var u = state.session.user;
      var b = {
        id: uid('b'), name: (data.name || '').trim(), category: (data.category || '默认分类').trim(),
        desc: (data.desc || '').trim(), owner: u, count: 0, archived: false, shared: false,
        role: 'OWNER', updatedAt: today(), lastStudiedAt: '', chapters: [], tags: []
      };
      state.banks.unshift(b);
      state.members.push({ id: b.id, list: [{ user: u, role: 'OWNER' }] });
      commit({ type: 'bank:add', id: b.id });
      return b;
    },
    updateBank: function (id, patch) {
      var b = findBank(id); if (!b) return null;
      Object.keys(patch).forEach(function (k) { b[k] = patch[k]; });
      b.updatedAt = today();
      commit({ type: 'bank:update', id: id });
      return b;
    },
    archiveBank: function (id) { return api.updateBank(id, { archived: true }); },
    restoreBank: function (id) { return api.updateBank(id, { archived: false }); },
    removeBank: function (id) {
      state.banks = state.banks.filter(function (b) { return b.id !== id; });
      state.questions = state.questions.filter(function (q) { return q.bankId !== id; });
      state.members = state.members.filter(function (m) { return m.id !== id; });
      Object.keys(state.accounts).forEach(function (u) {
        state.accounts[u].notes = (state.accounts[u].notes || []).filter(function (n) { return n.bankId !== id; });
      });
      syncSettingsFacade();
      commit({ type: 'bank:remove', id: id });
    },
    touchBankStudied: function (bankId) {
      var b = findBank(bankId);
      if (b) { b.lastStudiedAt = nowStamp(); commit({ type: 'bank:studied', id: bankId }); }
    },

    /* ---- 题目 ---- */
    questions: function (bankId, opts) {
      opts = opts || {};
      return state.questions.filter(function (q) {
        if (bankId && q.bankId !== bankId) return false;
        if (!bankId && opts.accessibleOnly && !bankReachable(q.bankId)) return false;
        if (opts.archived === false && q.archived) return false;
        if (opts.archived === true && !q.archived) return false;
        return true;
      });
    },
    accessibleQuestions: function (bankId, opts) {
      opts = opts || {};
      var killedMap = {};
      if (!opts.includeKilled) {
        ensureAccount().reviewQueue.forEach(function (r) {
          if (reviewKilled(r)) {
            if (r.qid) killedMap[r.qid] = true;
            killedMap[r.bankId + '::' + normStem(r.stem)] = true;
          }
        });
      }
      return state.questions.filter(function (q) {
        if (bankId && q.bankId !== bankId) return false;
        if (!bankReachable(q.bankId)) return false;
        if (q.archived) return false;
        if (!opts.includeKilled && (killedMap[q.id] || killedMap[q.bankId + '::' + normStem(q.stem)])) return false;
        return true;
      });
    },
    isQuestionKilled: function (q) {
      if (!q) return false;
      var rq = ensureAccount().reviewQueue;
      for (var i = 0; i < rq.length; i++) {
        var r = rq[i];
        if (!reviewKilled(r)) continue;
        if (r.qid && r.qid === q.id) return true;
        if (r.bankId === q.bankId && normStem(r.stem) === normStem(q.stem)) return true;
      }
      return false;
    },
    question: function (id) {
      for (var i = 0; i < state.questions.length; i++) if (state.questions[i].id === id) return state.questions[i];
      return null;
    },
    questionByStem: function (stem, bankId) {
      var k = normStem(stem);
      for (var i = 0; i < state.questions.length; i++) {
        var q = state.questions[i];
        if (bankId && q.bankId !== bankId) continue;
        if (normStem(q.stem) === k) return q;
      }
      return null;
    },
    addQuestion: function (data) {
      var q = {
        id: data.id || uid('q'),
        bankId: data.bankId,
        stem: (data.stem || '').trim(),
        type: data.type || '单选题',
        difficulty: data.difficulty || '基础',
        chapter: data.chapter || '未分章',
        version: data.version || 'v1',
        verAt: data.verAt || nowStamp(),
        updatedAt: today(),
        archived: !!data.archived,
        tags: Array.isArray(data.tags) ? data.tags.slice() : [],
        options: Array.isArray(data.options) ? data.options.map(function (o) { return o.slice(); }) : [],
        answer: data.answer != null ? data.answer : '',
        explain: data.explain || '',
        points: data.points || '',
        noteRefs: Array.isArray(data.noteRefs) ? data.noteRefs.slice() : [],
        versions: Array.isArray(data.versions) ? data.versions.slice() : []
      };
      state.questions.push(q);
      recountBank(q.bankId);
      var b = findBank(q.bankId);
      if (b) b.updatedAt = today();
      commit({ type: 'question:add', id: q.id });
      return q;
    },
    updateQuestion: function (id, patch) {
      var q = api.question(id); if (!q) return null;
      var oldBank = q.bankId;
      var versionChanged = patch.version != null && patch.version !== q.version;
      Object.keys(patch).forEach(function (k) { q[k] = patch[k]; });
      /* 版本号变了就是这个内容版本被保存的时间，报告里「判分版本 vN · 某时保存」由此而来。 */
      if (versionChanged) q.verAt = nowStamp();
      q.updatedAt = today();
      recountBank(oldBank);
      if (q.bankId !== oldBank) recountBank(q.bankId);
      commit({ type: 'question:update', id: id });
      return q;
    },
    archiveQuestions: function (ids) {
      var touched = {};
      ids.forEach(function (id) { var q = api.question(id); if (q) { q.archived = true; touched[q.bankId] = 1; } });
      Object.keys(touched).forEach(recountBank);
      commit({ type: 'question:archive', ids: ids });
    },
    restoreQuestions: function (ids) {
      var touched = {};
      ids.forEach(function (id) { var q = api.question(id); if (q) { q.archived = false; touched[q.bankId] = 1; } });
      Object.keys(touched).forEach(recountBank);
      commit({ type: 'question:restore', ids: ids });
    },
    removeQuestions: function (ids) {
      var touched = {};
      state.questions = state.questions.filter(function (q) {
        if (ids.indexOf(q.id) >= 0) { touched[q.bankId] = 1; return false; }
        return true;
      });
      Object.keys(touched).forEach(recountBank);
      commit({ type: 'question:remove', ids: ids });
    },
    bulkSetChapter: function (ids, chapter) {
      ids.forEach(function (id) { var q = api.question(id); if (q) q.chapter = chapter; });
      commit({ type: 'question:chapter', ids: ids });
    },

    /* ---- 笔记 ---- */
    notes: function (bankId) {
      return ensureAccount().notes.filter(function (n) { return !bankId || n.bankId === bankId; });
    },
    note: function (id) {
      var list = ensureAccount().notes;
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    },
    addNote: function (data) {
      var list = ensureAccount().notes;
      var n = {
        id: uid('n'), title: (data.title || '').trim(), bankId: data.bankId || 'b_acc',
        tags: data.tags || ['笔记'], kind: data.kind || 'note', starred: !!data.starred,
        updatedAt: today(), body: data.body || '', file: data.file || '', qid: data.qid || '', kp: data.kp || []
      };
      list.unshift(n);
      syncSettingsFacade();
      commit({ type: 'note:add', id: n.id });
      return n;
    },
    updateNote: function (id, patch) {
      var n = api.note(id); if (!n) return null;
      Object.keys(patch).forEach(function (k) { n[k] = patch[k]; });
      n.updatedAt = today();
      commit({ type: 'note:update', id: id });
      return n;
    },
    removeNote: function (id) {
      var acct = ensureAccount();
      acct.notes = acct.notes.filter(function (n) { return n.id !== id; });
      syncSettingsFacade();
      commit({ type: 'note:remove', id: id });
    },

    /* ---- 导入与草稿 ---- */
    importJobs: function (bankId) {
      return ensureAccount().importJobs.filter(function (j) { return !bankId || j.bankId === bankId; });
    },
    addImportJob: function (job) {
      var list = ensureAccount().importJobs;
      var j = Object.assign({ id: uid('j'), at: nowStamp() }, job);
      list.unshift(j);
      syncSettingsFacade();
      commit({ type: 'import:add', id: j.id });
      return j;
    },
    /* 写入导入结果：契约由导入页给出（新增 / 覆盖 / 补齐 三份清单 + 跳过数），
       旧的单清单写法（items + strategy）仍然接受，二者不会同时出现。
       返回 { added, updated, skipped, failed, job, firstStem }——导入结果页直接读这几个字段。 */
    applyImport: function (job) {
      var added = 0, updated = 0, skipped = 0, failed = [];
      var firstStem = null;

      function blank(it) {
        return !it || !String(it.stem || '').trim();
      }
      function bumpVersion(q, note) {
        var curV = q.version || 'v1';
        var nextV = 'v' + ((parseInt(curV.replace(/\D/g, ''), 10) || 1) + 1);
        q.versions = q.versions || [];
        q.versions.unshift({
          v: curV, at: nowStamp(), by: state.session.user, note: note,
          snap: { stem: q.stem, type: q.type, difficulty: q.difficulty, chapter: q.chapter,
                  opts: q.options, answer: q.answer, explain: q.explain }
        });
        return nextV;
      }
      function write(it) {
        var q = api.addQuestion({
          bankId: job.bankId, stem: it.stem, type: it.type || '单选题',
          difficulty: it.difficulty || '基础', chapter: it.chapter || '未分章',
          options: it.options || [], answer: it.answer || '', explain: it.explain || '',
          tags: it.tags || [], verAt: nowStamp()
        });
        if (!firstStem) firstStem = it.stem;
        return q;
      }
      function findExisting(it) {
        return state.questions.filter(function (q) {
          return q.bankId === job.bankId && !q.archived && normStem(q.stem) === normStem(it.stem);
        })[0];
      }
      function overwrite(it) {
        var ex = findExisting(it);
        if (!ex) { write(it); added++; return; }
        api.updateQuestion(ex.id, {
          type: it.type || ex.type,
          difficulty: it.difficulty || ex.difficulty,
          chapter: it.chapter || ex.chapter,
          options: it.options || ex.options,
          answer: it.answer != null && it.answer !== '' ? it.answer : ex.answer,
          explain: it.explain || ex.explain,
          tags: it.tags && it.tags.length ? it.tags : ex.tags,
          version: bumpVersion(ex, '导入覆盖前版本')
        });
        updated++;
      }
      /* 补齐：只填空字段，已有的内容一律不动，版本号因此也不升。 */
      function merge(it) {
        var ex = findExisting(it);
        if (!ex) { write(it); added++; return; }
        var patch = {};
        if (!String(ex.answer || '').trim() && it.answer) patch.answer = it.answer;
        if (!String(ex.explain || '').trim() && it.explain) patch.explain = it.explain;
        if ((!ex.options || !ex.options.length) && it.options && it.options.length) patch.options = it.options;
        if (!String(ex.chapter || '').trim() && it.chapter) patch.chapter = it.chapter;
        if (!String(ex.difficulty || '').trim() && it.difficulty) patch.difficulty = it.difficulty;
        if (!(ex.tags || []).length && it.tags && it.tags.length) patch.tags = it.tags;
        if (!Object.keys(patch).length) { skipped++; return; }
        api.updateQuestion(ex.id, patch);
        updated++;
      }

      /* 三份清单的两种写法都接受：新契约 createList / overwriteList / mergeList，
         早期契约 items(=新增) + overwriteItems + mergeItems。归一化后只走一条路径。 */
      var createList = job.createList || job.items || [];
      var overwriteList = job.overwriteList || job.overwriteItems || [];
      var mergeList = job.mergeList || job.mergeItems || [];
      var hasLists = !!(job.createList || job.overwriteList || job.mergeList ||
                        job.overwriteItems || job.mergeItems);
      if (hasLists) {
        createList.forEach(function (it, i) {
          if (blank(it)) { failed.push({ index: i + 1, stem: '(空题干)', reason: '题干为空' }); return; }
          write(it); added++;
        });
        overwriteList.forEach(function (row) { overwrite(row && row.item ? row.item : row); });
        mergeList.forEach(function (row) { merge(row && row.item ? row.item : row); });
        skipped += Number(job.skipped) || 0;
      } else {
        (job.items || []).forEach(function (it, idx) {
          if (blank(it)) { failed.push({ index: idx + 1, stem: '(空题干)', reason: '题干为空' }); return; }
          var ex = findExisting(it);
          if (ex) {
            var strat = (job.dupDecisions && job.dupDecisions[idx]) || job.strategy || 'skip';
            if (strat === 'skip') { skipped++; return; }
            if (strat === 'merge') { merge(it); return; }
            overwrite(it); return;
          }
          write(it); added++;
        });
      }

      var record = api.addImportJob({
        bankId: job.bankId, file: job.file || '手工导入',
        status: failed.length && !added && !updated ? 'failed' : 'done',
        strategy: job.dupStrategy || job.strategy || 'skip',
        total: createList.length + overwriteList.length + mergeList.length + skipped,
        written: added, skipped: skipped, merged: updated, failed: failed
      });
      return { added: added, updated: updated, skipped: skipped, failed: failed, job: record, firstStem: firstStem };
    },
    drafts: function (bankId) {
      return ensureAccount().drafts.filter(function (d) { return !bankId || d.bankId === bankId; });
    },
    addDraft: function (d) {
      var list = ensureAccount().drafts;
      var id = d.id || uid('d');
      var existing = null;
      for (var i = 0; i < list.length; i++) if (list[i].id === id) existing = list[i];
      if (existing) {
        Object.assign(existing, d, { updatedAt: nowStamp(), at: nowStamp() });
        commit({ type: 'draft:update', id: id });
        return existing;
      }
      var draft = Object.assign({ id: id, updatedAt: nowStamp(), at: nowStamp() }, d);
      list.unshift(draft);
      syncSettingsFacade();
      commit({ type: 'draft:add', id: draft.id });
      return draft;
    },
    removeDraft: function (id) {
      var acct = ensureAccount();
      acct.drafts = acct.drafts.filter(function (d) { return d.id !== id; });
      syncSettingsFacade();
      commit({ type: 'draft:remove', id: id });
    },
    aiDrafts: function (bankId) {
      return ensureAccount().aiDrafts.filter(function (d) { return (!bankId || d.bankId === bankId) && d.status === 'DRAFT'; });
    },
    acceptAiDraft: function (id) {
      var acct = ensureAccount();
      var d = acct.aiDrafts.filter(function (x) { return x.id === id; })[0];
      if (!d || d.status !== 'DRAFT') return null;
      var q = api.addQuestion({
        bankId: d.bankId, stem: d.stem, type: d.type, difficulty: d.difficulty,
        chapter: d.chapter, options: d.options, answer: d.answer, explain: d.explain, tags: ['AI变式']
      });
      d.status = 'ACCEPTED';
      commit({ type: 'aidraft:accept', id: id, qid: q.id });
      return q;
    },
    discardAiDraft: function (id) {
      var acct = ensureAccount();
      var d = acct.aiDrafts.filter(function (x) { return x.id === id; })[0];
      if (!d) return;
      d.status = 'DISCARDED';
      commit({ type: 'aidraft:discard', id: id });
    },

    /* ---- 学习会话（CR-14 按标准 mode 冲突） ---- */
    sessions: function (kind) {
      return ensureAccount().sessions.filter(function (s) { return !kind || s.kind === kind; });
    },
    activeSession: function (kind, bankId) {
      var list = api.sessions(kind).filter(function (s) {
        return !bankId || s.bankId === bankId;
      });
      return list.length ? list[list.length - 1] : null;
    },
    sessionConflicts: function (ctx) {
      var q = ctx || {};
      var rawMode = q.mode || (q.get && q.get('mode')) || (q.kind === 'exam' ? '模考' : '顺序练习');
      var target = canonMode(rawMode);
      return ensureAccount().sessions.filter(function (s) {
        var sm = canonMode(s.mode || (s.kind === 'exam' ? '模考' : '顺序练习'));
        return sm === target;
      });
    },
    startSession: function (data) {
      var payload = Object.assign({}, data || {});
      var conflicts = api.sessionConflicts(payload);
      if (conflicts.length && !payload.replace) {
        return { ok: false, conflicts: conflicts, reason: 'conflict' };
      }
      if (payload.replace) {
        conflicts.forEach(function (s) { api.finishSession(s.id); });
        delete payload.replace;
      }
      var acct = ensureAccount();
      var s = Object.assign({
        id: uid('s'), kind: 'practice', done: 0,
        answers: {}, selections: {}, ratings: {}, flags: {}, index: 0, elapsed: 0,
        rowIds: [], itemRefs: [], total: 0, params: {}, blueprint: null,
        origin: { page: '', href: '', label: '' },
        startedAt: nowTime(), updatedAt: nowTime()
      }, payload);
      s.ok = true;
      acct.sessions.push(s);
      if (s.bankId && s.bankId !== 'multi') api.touchBankStudied(s.bankId);
      syncSettingsFacade();
      commit({ type: 'session:start', id: s.id });
      return s;
    },
    updateSession: function (id, patch) {
      var list = ensureAccount().sessions;
      var s = null;
      for (var i = 0; i < list.length; i++) if (list[i].id === id) s = list[i];
      if (!s) return null;
      Object.keys(patch).forEach(function (k) { s[k] = patch[k]; });
      s.updatedAt = nowTime();
      commit({ type: 'session:update', id: id });
      return s;
    },
    finishSession: function (id, report) {
      var acct = ensureAccount();
      var s = null;
      for (var i = 0; i < acct.sessions.length; i++) if (acct.sessions[i].id === id) s = acct.sessions[i];
      if (!s) return null;
      acct.sessions = acct.sessions.filter(function (x) { return x.id !== id; });
      if (report) {
        var r = Object.assign({ id: uid('r'), at: nowStamp(), kind: s.kind, bankId: s.bankId }, report);
        acct.reports.unshift(r);
        if (s.bankId && s.bankId !== 'multi') api.touchBankStudied(s.bankId);
      }
      syncSettingsFacade();
      commit({ type: 'session:finish', id: id });
      return s;
    },
    reports: function (kind) {
      return ensureAccount().reports.filter(function (r) { return !kind || r.kind === kind; });
    },
    report: function (id) {
      var list = ensureAccount().reports;
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    },

    /* ---- 复习队列（CR-05 / CR-09 / CR-29） ---- */
    reviewQueue: function (bankId, reason) {
      return ensureAccount().reviewQueue.filter(function (r) {
        if (bankId && r.bankId !== bankId) return false;
        if (reason && reason !== 'all' && (r.reasons || []).indexOf(reason) < 0) return false;
        return true;
      });
    },
    reviewDueAt: reviewDueAt,
    reviewDue: function (row) { return reviewDueAt(row) != null && reviewDueAt(row) <= Date.now(); },
    reviewKilled: reviewKilled,
    reviewReachable: bankReachable,
    executableReview: function (bankId) {
      return ensureAccount().reviewQueue.filter(function (r) {
        if (reviewKilled(r)) return false;
        if (bankId && r.bankId !== bankId) return false;
        if (reviewDueAt(r) == null || reviewDueAt(r) > Date.now()) return false;
        return bankReachable(r.bankId) && questionAlive(r);
      });
    },
    scheduledReview: function (bankId) {
      return ensureAccount().reviewQueue.filter(function (r) {
        if (reviewKilled(r)) return false;
        if (bankId && r.bankId !== bankId) return false;
        if (reviewDueAt(r) == null) return false;
        return reviewDueAt(r) > Date.now() && bankReachable(r.bankId) && questionAlive(r);
      });
    },
    /* 错题 / 薄弱 / 斩杀三组的唯一口径：对应原因 ∧ 未斩杀 ∧ 题库仍有访问权 ∧ 题目还在。
       侧栏、今天页、复习页、学习档案、导入/设置/实例外壳都读这一份，
       不再各写一段内联 filter——它们此前对「失去访问权的题库」判断不一致，
       计数比列表多一条。 */
    mistakes: function (bankId) { return api.reviewByReason('mistakes', bankId); },
    weak: function (bankId) { return api.reviewByReason('weak', bankId); },
    killed: function (bankId) {
      return ensureAccount().reviewQueue.filter(function (r) {
        if (bankId && r.bankId !== bankId) return false;
        return reviewKilled(r) && bankReachable(r.bankId);
      });
    },
    reviewByReason: function (reason, bankId) {
      return ensureAccount().reviewQueue.filter(function (r) {
        if (reviewKilled(r)) return false;
        if ((r.reasons || []).indexOf(reason) < 0) return false;
        if (bankId && r.bankId !== bankId) return false;
        return bankReachable(r.bankId) && questionAlive(r);
      });
    },
    blockedReview: function (bankId) {
      return ensureAccount().reviewQueue.filter(function (r) {
        if (reviewKilled(r)) return false;
        if (bankId && r.bankId !== bankId) return false;
        return !bankReachable(r.bankId) || !questionAlive(r);
      });
    },
    reviewRow: function (id) {
      var list = ensureAccount().reviewQueue;
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    },
    /* 斩杀：仅暂停个人学习资格，绝不销毁 reasons / mistake_count / due_at */
    killRow: function (id) {
      var r = api.reviewRow(id);
      if (!r) return null;
      if (r.killed_at) return { row: r, changed: false };
      r.killed_at = nowStamp();
      r.reasons = (r.reasons || []).filter(function (x) { return x !== 'killed'; });
      commit({ type: 'review:kill', id: id });
      return { row: r, changed: true };
    },
    /* 恢复：仅解除斩杀标记，保留原有 reasons / mistake_count / 调度；决不凭空加 'weak' */
    restoreRow: function (id) {
      var r = api.reviewRow(id);
      if (!r) return null;
      var wasKilled = reviewKilled(r);
      r.killed_at = null;
      r.reasons = (r.reasons || []).filter(function (x) { return x !== 'killed'; });
      if (!r.reasons.length && r.due_at) r.reasons.push('due');
      commit({ type: 'review:restore', id: id });
      return { row: r, changed: wasKilled };
    },
    /* 清除薄弱：只删 'weak'，保留错题/到期 */
    clearWeak: function (id) {
      var acct = ensureAccount();
      var r = api.reviewRow(id);
      if (!r) return null;
      r.reasons = (r.reasons || []).filter(function (x) { return x !== 'weak'; });
      if (!r.reasons.length && !r.last_review_at && !r.mistake_count && !r.killed_at) {
        acct.reviewQueue = acct.reviewQueue.filter(function (x) { return x.id !== id; });
        syncSettingsFacade();
      }
      commit({ type: 'review:clearWeak', id: id });
      return r;
    },
    reflowRow: function (id, rating, opts) {
      opts = opts || {};
      var r = api.reviewRow(id); if (!r) return null;
      if (opts.wrong) {
        if ((r.reasons || []).indexOf('mistakes') < 0) r.reasons.push('mistakes');
        r.reasons = r.reasons.filter(function (x) { return x !== 'consolidated'; });
        r.mistake_count = (r.mistake_count || 0) + 1;
        r.consecutive_correct = 0;
        if (reviewKilled(r) && opts.autoRestore) {
          r.killed_at = null;
          r.reasons = r.reasons.filter(function (x) { return x !== 'killed'; });
        }
      } else if (opts.correct && (r.reasons || []).indexOf('mistakes') >= 0) {
        r.consecutive_correct = (r.consecutive_correct || 0) + 1;
        if (r.consecutive_correct >= 2) {
          r.reasons = r.reasons.filter(function (x) { return x !== 'mistakes'; });
          if (r.reasons.indexOf('consolidated') < 0) r.reasons.push('consolidated');
        }
      }
      r.last_review_at = nowStamp();
      r.stability = { 1: 1.2, 2: 1.8, 3: 2.4, 4: 3.1 }[rating] || 1.2;
      var base = { 1: 0.5, 2: 1.2, 3: 2.6, 4: 5.0 }[rating];
      var days = Math.max(1, Math.round((base == null ? 1 : base) * r.stability));
      r.due_at = datePlusDays(days) + ' 08:00';
      commit({ type: 'review:reflow', id: id });
      return r;
    },
    updateReviewRow: function (id, patch) {
      var r = api.reviewRow(id); if (!r) return null;
      Object.keys(patch).forEach(function (k) { r[k] = patch[k]; });
      commit({ type: 'review:update', id: id });
      return r;
    },
    rowForStem: function (bankId, stem, questionId) {
      var list = ensureAccount().reviewQueue;
      if (questionId) {
        for (var i = 0; i < list.length; i++) {
          if (list[i].qid === questionId && (!bankId || list[i].bankId === bankId)) return list[i];
        }
      }
      var k = normStem(stem);
      for (var j = 0; j < list.length; j++) {
        var r = list[j];
        if (bankId && r.bankId !== bankId) continue;
        if (normStem(r.stem) === k) return r;
      }
      return null;
    },
    recordOutcome: function (bankId, stem, kind, questionId, opts) {
      opts = opts || {};
      if (!stem && !questionId) return null;
      var qObj = questionId ? api.question(questionId) : api.questionByStem(stem, bankId);
      var realBankId = (qObj && qObj.bankId) || bankId || 'b_acc';
      var realStem = (qObj && qObj.stem) || stem || '';
      var acct = ensureAccount();
      var r = api.rowForStem(realBankId, realStem, qObj ? qObj.id : questionId);
      var created = false;
      if (!r) {
        if (kind === 'correct') return null; // 首次即答对且无卡，按 BR-218 不建卡
        r = {
          id: uid('rq'), qid: qObj ? qObj.id : (questionId || null),
          bankId: realBankId, stem: realStem, chapter: (qObj && qObj.chapter) || '未分章',
          reasons: [], due_at: kind === 'weak' ? nowStamp() : (datePlusDays(1) + ' 08:00'),
          stability: kind === 'mistake' ? 1.2 : 0.9,
          mistake_count: 0, consecutive_correct: 0, killed_at: null, last_review_at: null
        };
        acct.reviewQueue.push(r);
        syncSettingsFacade();
        created = true;
      }
      if (!Array.isArray(r.reasons)) r.reasons = [];
      if (kind === 'mistake') {
        if (r.reasons.indexOf('mistakes') < 0) r.reasons.push('mistakes');
        r.reasons = r.reasons.filter(function (x) { return x !== 'consolidated'; });
        r.mistake_count = (r.mistake_count || 0) + 1;
        r.consecutive_correct = 0;
        r.stability = 1.2;
        r.due_at = datePlusDays(1) + ' 08:00';
        if (reviewKilled(r) && opts.autoRestore) {
          r.killed_at = null;
          r.reasons = r.reasons.filter(function (x) { return x !== 'killed'; });
        }
      } else if (kind === 'weak') {
        if (r.reasons.indexOf('weak') < 0) r.reasons.push('weak');
      } else if (kind === 'correct') {
        if (r.reasons.indexOf('mistakes') >= 0) {
          r.consecutive_correct = (r.consecutive_correct || 0) + 1;
          if (r.consecutive_correct >= 2) {
            r.reasons = r.reasons.filter(function (x) { return x !== 'mistakes'; });
            if (r.reasons.indexOf('consolidated') < 0) r.reasons.push('consolidated');
          }
        }
        r.last_review_at = nowStamp();
        r.stability = Math.min(8, (r.stability || 1.2) * 1.4);
        r.due_at = datePlusDays(Math.max(2, Math.round(r.stability))) + ' 08:00';
      }
      commit({ type: created ? 'review:create' : 'review:' + kind, id: r.id });
      return r;
    },

    /* ---- 学习计划与推荐 ---- */
    studyPlan: function () { return ensureAccount().studyPlan; },
    updateStudyPlan: function (patch) {
      var p = ensureAccount().studyPlan;
      Object.keys(patch || {}).forEach(function (k) { p[k] = patch[k]; });
      commit({ type: 'plan:update' });
      return p;
    },
    seenQuestionIds: function (bankId) {
      var seen = {};
      ensureAccount().reports.forEach(function (rep) {
        (rep.items || []).forEach(function (it) {
          if (bankId && it.bankId !== bankId) return;
          if (it.answered && it.qid) seen[it.qid] = true;
        });
      });
      ensureAccount().reviewQueue.forEach(function (r) {
        if (bankId && r.bankId !== bankId) return;
        if (r.qid) seen[r.qid] = true;
      });
      return seen;
    },
    recommendPool: function (opts) {
      opts = opts || {};
      var pool = api.accessibleQuestions(opts.bankId || null);
      if (opts.type && opts.type !== '全部题型' && opts.type !== '不限') {
        pool = pool.filter(function (q) { return q.type === opts.type; });
      }
      if (opts.difficulty && opts.difficulty !== '不限') {
        pool = pool.filter(function (q) { return q.difficulty === opts.difficulty; });
      }
      if (opts.chapter && opts.chapter !== '全部章节') {
        pool = pool.filter(function (q) { return (q.chapter || '未分章') === opts.chapter || (q.chapter || '').indexOf(opts.chapter) === 0; });
      }
      if (opts.tag && opts.tag !== '不限' && opts.tag !== '全部标签') {
        pool = pool.filter(function (q) { return (q.tags || []).indexOf(opts.tag) >= 0; });
      }
      var seen = api.seenQuestionIds(opts.bankId || null);
      if (opts.scope === 'unseen') {
        pool = pool.filter(function (q) { return !seen[q.id]; });
      }
      if (opts.limit && opts.limit > 0) pool = pool.slice(0, opts.limit);
      return pool;
    },

    /* ---- 成员 ---- */
    members: membersOf,
    addMember: function (bankId, user, role) {
      var entry = null;
      for (var i = 0; i < state.members.length; i++) if (state.members[i].id === bankId) entry = state.members[i];
      if (!entry) { entry = { id: bankId, list: [] }; state.members.push(entry); }
      if (entry.list.some(function (m) { return m.user === user; })) return { ok: false, reason: 'exists' };
      entry.list.push({ user: user, role: normRole(role || 'MEMBER') });
      commit({ type: 'member:add', bankId: bankId });
      return { ok: true };
    },
    removeMember: function (bankId, user) {
      for (var i = 0; i < state.members.length; i++) {
        if (state.members[i].id === bankId) {
          state.members[i].list = state.members[i].list.filter(function (m) { return m.user !== user; });
        }
      }
      commit({ type: 'member:remove', bankId: bankId });
    },

    /* ---- 权限（CR-12 两向规则 · 支持库级与全局） ---- */
    canInBank: function (bankId, action) {
      if (action === 'instance.manage') return api.isInstanceAdmin();
      var r = bankId ? bankRole(bankId) : api.role();
      if (!r) return false;
      var table = {
        'bank.create': ['OWNER', 'EDITOR', 'MEMBER'],
        'bank.edit': ['OWNER', 'EDITOR'],
        'bank.archive': ['OWNER', 'EDITOR'],
        'bank.delete': ['OWNER'],
        'bank.settings': ['OWNER'],
        'bank.import': ['OWNER', 'EDITOR'],
        'question.create': ['OWNER', 'EDITOR'],
        'question.edit': ['OWNER', 'EDITOR'],
        'question.archive': ['OWNER', 'EDITOR'],
        'member.manage': ['OWNER'],
        'note.create': ['OWNER', 'EDITOR', 'MEMBER'],
        'note.edit': ['OWNER', 'EDITOR', 'MEMBER'],
        'learn': ['OWNER', 'EDITOR', 'MEMBER']
      };
      var allow = table[action];
      return !allow || allow.indexOf(r) >= 0;
    },
    can: function (action, bankId) { return api.canInBank(bankId, action); },
    relevantInBank: function (bankId, action) {
      if (action === 'instance.manage') return api.isInstanceAdmin();
      var r = bankId ? bankRole(bankId) : api.role();
      if (!r) return false;
      if (action === 'bank.archive' || action === 'bank.delete' || action === 'bank.settings') {
        return r === 'OWNER' || r === 'EDITOR';
      }
      return true;
    },
    relevant: function (action, bankId) { return api.relevantInBank(bankId, action); },
    denyReason: function (action, bankId) {
      if (api.canInBank(bankId, action)) return '';
      if (action === 'instance.manage') return '只有实例管理员可以管理实例；实例管理员身份不会自动给你任何题库的访问权';
      var r = bankId ? bankRole(bankId) : api.role();
      if (!r) return '你不是这个题库的成员，没有访问权限';
      if (action === 'member.manage') return '只有所有者可以管理成员';
      if (action === 'bank.create') return '当前角色不能新建题库';
      if (action === 'bank.edit') return '你是成员，可以浏览与练习，不能修改题库资料';
      if (action === 'question.edit') return '你是成员，可以浏览、练习与复习，不能修改题目';
      if (action === 'question.create' || action === 'question.archive') return '你是成员，可以浏览与练习，不能新增或归档题目';
      if (action === 'bank.archive' || action === 'bank.delete') return '只有所有者或编辑者可以归档题库；删除空库仅限所有者';
      if (action === 'bank.settings') return '只有所有者可以修改题库设置';
      if (action === 'bank.import') return '你是成员，不能向该题库导入题目';
      return '当前角色没有该操作权限';
    },

    /* ---- 视图状态：按页面+作用域+当前账户隔离 ---- */
    view: {
      key: function (page, scope, userId) {
        var parts = [page || 'page'];
        var segs = Array.isArray(scope) ? scope : [scope];
        for (var i = 0; i < segs.length; i++) {
          if (segs[i] != null && segs[i] !== '') parts.push(String(segs[i]));
        }
        parts.push(userId || state.session.user || 'anon');
        return parts.join(':');
      },
      save: function (page, patch) {
        state.views[page] = Object.assign({}, state.views[page], patch);
        persist();
      },
      load: function (page) { return state.views[page] || {}; },
      clear: function (page) { delete state.views[page]; persist(); }
    },

    /* ---- 清除当前账户学习记录（不影响题库与他人数据） ---- */
    purgePersonalStudy: function () {
      var acct = ensureAccount();
      acct.sessions = [];
      acct.reports = [];
      acct.reviewQueue = [];
      acct.studyPlan.completedIds = [];
      syncSettingsFacade();
      commit({ type: 'study:purge' });
    },

    /* ---- 演示数据重置 ---- */
    reset: function () {
      state = seed();
      device = defaultDevice();
      try { sessionStorage.removeItem('ee-import-wizard-v1'); } catch (e) {}
      try { localStorage.removeItem('eeInstance.allowRegistration'); } catch (e) {}
      syncSettingsFacade();
      applySettings();
      commit({ type: 'reset' });
    }
  };

  window.addEventListener('storage', function (e) {
    if (e.key === DEVICE_KEY && e.newValue) {
      try { device = Object.assign(defaultDevice(), JSON.parse(e.newValue)); applySettings(); } catch (err) {}
    }
    if (e.key !== KEY || !e.newValue) return;
    try {
      state = JSON.parse(e.newValue);
      syncSettingsFacade();
      applySettings();
      listeners.forEach(function (fn) { try { fn(state, { type: 'external' }); } catch (err) {} });
    } catch (err) {}
  });

  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var onSys = function () {
      if (device.theme !== 'system') return;
      applySettings();
      listeners.forEach(function (fn) { try { fn(state, { type: 'theme' }); } catch (err) {} });
    };
    if (mq.addEventListener) mq.addEventListener('change', onSys);
    else if (mq.addListener) mq.addListener(onSys);
  }

  window.eeStore = api;
  applySettings();
})();
