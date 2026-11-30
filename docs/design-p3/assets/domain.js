/* ==========================================================================
   EasyExam · P3 领域层
   全产品只有这一份学习状态机。页面只读这里的派生值，不各自计算——
   P2 出现过的「home / diagnosis / 各页面各写一把尺子」在这里被结构性消除。

   真实 FSRS-5 参数与 next_interval 与正式后端 backend/legacy/services/fsrs.py
   一致，因此界面上出现的「3 天后」是真算出来的，不是文案。

   本轮（Step 4）新增：会话终态（完成/放弃/到点）、逐题版本快照、
   有效草稿判定、按方案计分（部分正确与负分）、到期只看到期卡。
   ========================================================================== */
(function (global) {
'use strict';

/* ---------------------------------------------------------------- FSRS-5 -- */
var W = [0.4, 0.6, 2.4, 5.8, 4.93, 0.94, 0.86, 0.01, 1.49, 0.14, 0.94,
         2.18, 0.05, 0.34, 1.26, 0.29, 2.61, 0, 0, 0, 1.0];
var RETENTION = 0.9;
var DAY = 86400000;

function initStability(r) { return Math.max(W[Math.max(0, Math.min(r - 1, 3))], 0.1); }
function initDifficulty(r) { return Math.min(Math.max(W[4] - Math.exp(W[5] * (r - 1)) + 1, 1), 10); }
function nextDifficulty(d, r) {
  var nd = d + (-W[6] * (r - 3)) * (10 - d) / 9;
  nd = W[7] * initDifficulty(4) + (1 - W[7]) * nd;
  return Math.min(Math.max(nd, 1), 10);
}
function retrievability(t, s) {
  if (s <= 0) return 0;
  var decay = W[20], factor = 9 * decay;
  return Math.pow(1 + t / (factor * s), -decay);
}
function sameDayStability(s) { return s; }
function nextStability(d, s, ret, r) {
  if (r === 1) {
    return Math.max(W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - ret) * W[14]), 0.1);
  }
  var hard = r === 2 ? W[15] : 1, easy = r === 4 ? W[16] : 1;
  return Math.max(s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) *
    (Math.exp((1 - ret) * W[10]) - 1) * hard * easy), 0.1);
}
function nextInterval(s) {
  if (s <= 0) return 1;
  var decay = W[20], factor = 9 * decay;
  return Math.max(1, Math.round(factor * s * (Math.pow(RETENTION, -1 / decay) - 1)));
}
/** 与后端同构的调度：返回 { stability, difficulty, days, dueAt } */
function schedule(rating, card, now) {
  now = now || Date.now();
  var s = card ? card.stability : 0, d = card ? card.difficulty : 5, elapsed = 0;
  if (card && card.lastReviewAt) elapsed = Math.max(0, (now - card.lastReviewAt) / DAY);
  var ns, nd, days;
  if (s <= 0) {
    nd = initDifficulty(rating); ns = initStability(rating);
    days = rating === 1 ? 1 : nextInterval(ns);
  } else {
    nd = nextDifficulty(d, rating);
    var ret = retrievability(elapsed, s);
    ns = elapsed < 1 ? sameDayStability(s) : nextStability(d, s, ret, rating);
    days = rating === 1 ? 1 : nextInterval(ns);
  }
  return { stability: ns, difficulty: nd, days: days, dueAt: now + days * DAY, state: s <= 0 ? (rating === 1 ? 1 : 2) : (rating === 1 ? 3 : 2) };
}

/* ------------------------------------------------------------ 数据模型 --- */
function dayKey(ts) {
  var d = new Date(ts || Date.now());
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

var S = {
  /* 当前登录的示例账号；学习记录与权限都以它为界 */
  currentUserId: 'u1',
  /* 题库 */
  banks: [
    { id: 'b_main', name: '软考真题库', subject: '软考', role: 'OWNER', count: 120, archived: false, category: '软考', updated: '2026-11-29', shared: false, ownerId: 'u1', members: ['u1'] },
    { id: 'b_acc', name: '验收题库', subject: '软考', role: 'OWNER', count: 15, archived: false, category: '软考', updated: '2026-11-28', shared: false, ownerId: 'u1', members: ['u1'] },
    { id: 'b_en', name: '英语词汇 · 每日 50 词', subject: '英语', role: 'OWNER', count: 50, archived: false, category: '英语', updated: '2026-11-26', shared: false, ownerId: 'u1', members: ['u1'] },
    { id: 'b_net', name: '网络技术', subject: '软考', role: 'MEMBER', count: 38, archived: false, category: '软考', updated: '2026-11-24', shared: true, ownerId: 'u2', members: ['u2', 'u1', 'u4'] },
    { id: 'b_new', name: '新建空白题库', subject: '未分类', role: 'OWNER', count: 0, archived: false, category: '未分类', updated: '2026-11-25', shared: false, ownerId: 'u1', members: ['u1'] },
    { id: 'b_arch', name: '旧版题库（已归档）', subject: '软考', role: 'OWNER', count: 24, archived: true, category: '软考', updated: '2026-10-12', shared: false, ownerId: 'u1', members: ['u1'] }
  ],
  /* 题目：stem/options/answer/explanation/stage/tags/chapter */
  questions: [],
  /* 学习状态：key = qid */
  state: {},
  /* 会话：state = active | finished | abandoned */
  sessions: [],
  /* 题目内容版本快照：key = qid, [{ version, at, ...内容 }] */
  versions: {},
  /* 练习历史（只有练习，不含模考） */
  practiceHistory: [],
  /* 资料 */
  notes: [
    { id: 'n1', type: '笔记', title: 'OSI 安全服务归类：传输层、网络层、应用层可提供，会话层不适合', body: '会话层负责建立、管理和终止会话，不提供安全服务。提供安全服务的是传输层（TLS/SSL 在传输层之上）、网络层（IPSec）和应用层（SSH、HTTPS）。', bank: 'b_acc', qid: 'q_osi', date: '2026-11-24', starred: true },
    { id: 'n2', type: '知识口诀', title: '子网划分的快速算法：借一位翻一倍，/25 起可用 1/2/4/8 递增', body: '每借一位主机位，子网数翻倍、每子网可用主机数减半。/25 = 126 台，/26 = 62 台，/27 = 30 台。', bank: 'b_net', qid: null, date: '2026-11-23', starred: false },
    { id: 'n3', type: '知识口诀', title: '挣值分析的记忆顺序：先 PV→EV→AC，再算 SV/CV/SPI/CPI', body: 'PV 计划值、EV 挣值、AC 实际成本。SV=EV-PV（进度偏差）、CV=EV-AC（成本偏差）、SPI=EV/PV、CPI=EV/AC。', bank: 'b_main', qid: null, date: '2026-11-22', starred: false },
    { id: 'n4', type: '错题小结', title: '输出：需求基线化后才可变更控制', body: '范围基准失控的主因往往是没有基线化，变更没有参照，导致范围蔓延。', bank: 'b_main', qid: null, date: '2026-11-21', starred: false },
    { id: 'n5', type: '知识口诀', title: '十大管理域口诀：整合先行，范围跟进，进度管工期，成本看挣值', body: '整合、范围、进度、成本、质量、资源、沟通、风险、采购、干系人。', bank: 'b_main', qid: null, date: '2026-11-20', starred: false },
    { id: 'n6', type: '错题小结', title: '案例题答题模板：先找问题，再给措施，最后写依据', body: '问题定位要引用题干原文；措施要对应问题逐条给；依据写教材或标准条款。', bank: 'b_main', qid: null, date: '2026-11-19', starred: false }
  ],
  /* 模考方案：segments 是真实出卷配额，points 是每题分值 */
  examProfiles: [
    { id: 'p1', name: '系统集成项目管理工程师 · 综合卷', negative: 0.5, floorZero: true, record: true, records: 24, minutes: 120,
      segments: [
        { id: 'sg1', type: 'SINGLE', level: '', chapter: '', count: 6, points: 2 },
        { id: 'sg2', type: 'MULTI', level: '', chapter: '', count: 3, points: 2 },
        { id: 'sg3', type: 'JUDGE', level: '', chapter: '', count: 2, points: 2 },
        { id: 'sg4', type: 'FILL', level: '', chapter: '', count: 1, points: 2 }
      ] },
    { id: 'p2', name: '系统架构设计师 · 选择题专项', negative: 0, floorZero: true, record: true, records: 11, minutes: 30,
      segments: [
        { id: 'sg1', type: 'SINGLE', level: '', chapter: '', count: 8, points: 2 },
        { id: 'sg2', type: 'MULTI', level: '', chapter: '', count: 2, points: 3 }
      ] },
    { id: 'p3', name: '案例分析 · 冲刺卷', negative: 0, floorZero: true, record: true, records: 8, minutes: 60,
      segments: [] }
  ],
  /* 考试历史：at 存 ISO 字符串，显示时才格式化；endedAt 用于筛选 */
  examHistory: [
    { id: 'h1', profile: 'p1', name: '系统集成项目管理工程师 · 综合卷', at: '2026-11-29T08:00', via: '到点自动交卷', mins: 18, score: 12, full: 18, answered: 9, correct: 6, items: 9, record: true },
    { id: 'h2', profile: 'p2', name: '系统架构设计师 · 选择题专项', at: '2026-11-27T15:13', via: '手动交卷', mins: 19, score: 11, full: 20, answered: 9, correct: 5, items: 9, record: true },
    { id: 'h3', profile: 'p1', name: '系统集成项目管理工程师 · 综合卷', at: '2026-11-26T10:26', via: '手动交卷', mins: 20, score: 13, full: 22, answered: 10, correct: 6, items: 10, record: true },
    { id: 'h4', profile: 'p1', name: '系统集成项目管理工程师 · 综合卷', at: '2026-11-24T22:05', via: '手动交卷', mins: 47, score: 11, full: 24, answered: 12, correct: 4, items: 12, record: true },
    { id: 'h5', profile: 'p2', name: '系统架构设计师 · 选择题专项', at: '2026-11-22T12:52', via: '手动交卷', mins: 22, score: 15, full: 26, answered: 13, correct: 5, items: 13, record: true },
    { id: 'h6', profile: 'p3', name: '案例分析 · 冲刺卷', at: '2026-11-20T19:05', via: '手动交卷', mins: 23, score: 12, full: 18, answered: 8, correct: 6, items: 8, record: true },
    { id: 'h7', profile: 'p1', name: '系统集成项目管理工程师 · 综合卷', at: '2026-11-19T14:18', via: '到点自动交卷', mins: 24, score: 11, full: 20, answered: 9, correct: 5, items: 9, record: true }
  ],
  users: [
    { id: 'u1', name: 'accept_admin_1794570360969', role: '管理员', status: '正常', created: '2026-10-28 09:11', banks: 3, active: '3 分钟前' },
    { id: 'u2', name: 'accept_owner_1794570360969', role: '管理员', status: '正常', created: '2026-10-29 08:02', banks: 1, active: '2 小时前' },
    { id: 'u3', name: 'accept_editor_1794570360969', role: '普通用户', status: '正常', created: '2026-11-02 14:22', banks: 2, active: '昨天 21:40' },
    { id: 'u4', name: 'accept_member_1794570360969', role: '普通用户', status: '正常', created: '2026-11-05 08:47', banks: 1, active: '11-24 19:12' },
    { id: 'u5', name: 'accept_tester_1794570360969', role: '普通用户', status: '已禁用', created: '2026-11-07 16:30', banks: 0, active: '11-20 10:05' },
    { id: 'u6', name: 'accept_reviewer_1794570360969', role: '普通用户', status: '正常', created: '2026-11-10 11:05', banks: 1, active: '11-24 08:31' }
  ],
  settings: {
    theme: 'system', palette: 'editorial', density: 'standard', lang: 'zh',
    dailyBudget: 30, newPerDay: 20, aiConfigured: false, aiState: 'unconfigured', aiModel: '', aiBase: '',
    autoRate: true, showTimer: false, keyboard: true, judgeOnSelect: false,
    registrationOpen: true
  },
  chapters: [
    { id: 'ch1', bank: 'b_acc', name: '沟通管理' },
    { id: 'ch2', bank: 'b_acc', name: '网络安全' },
    { id: 'ch3', bank: 'b_acc', name: '项目管理基础' },
    { id: 'ch4', bank: 'b_acc', name: '信息化与架构' },
    { id: 'ch5', bank: 'b_acc', name: '范围管理' },
    { id: 'ch6', bank: 'b_acc', name: '应用安全' },
    { id: 'ch7', bank: 'b_acc', name: '进度管理' },
    { id: 'ch8', bank: 'b_acc', name: '成本管理' },
    { id: 'ch9', bank: 'b_acc', name: '配置与变更' }
  ],
  importJobs: [
    { id: 'j1', bank: 'b_main', source: '软考题库_2026Q3.xlsx', at: '2026-11-18 21:04', total: 240, added: 236, dup: 3, failed: 1, status: '完成' },
    { id: 'j2', bank: 'b_acc', source: '验收题_沟通管理.pdf', at: '2026-11-12 09:31', total: 12, added: 12, dup: 0, failed: 0, status: '完成' }
  ]
};

/* ------------------------------------------------------------- 种子题目 --- */
function seedQuestions() {
  var raw = [
    ['q_osi', 'b_acc', '网络安全', 'SINGLE', 'OSI 的（ ）不适合提供相应的安全服务。',
      ['传输层', '会话层', '网络层', '应用层'], 'B',
      '会话层负责建立、管理与终止会话，不承担安全服务。传输层（TLS/SSL）、网络层（IPSec）、应用层（SSH、HTTPS）都可以提供安全服务。', ['网络安全', 'OSI', '安全'], 2, '进阶'],
    ['q_range', 'b_acc', '范围管理', 'SINGLE', '关于范围基准，以下说法不正确的是（ ）。',
      ['范围基准包含项目范围说明书、WBS 和 WBS 词典', '范围基准一经确定即不可变更', '范围基准是变更控制的参照', '范围基准的变更需要经过变更控制流程'], 'B',
      '范围基准确定后仍可通过正式变更控制流程变更，"不可变更"的说法错误。', ['范围管理', '范围基准', '高频'], 1, '进阶'],
    ['q_comm', 'b_acc', '沟通管理', 'MULTI', '关于项目沟通管理，下列说法正确的有（ ）。',
      ['沟通管理计划需要描述干系人的信息需求', '会议管理是执行沟通的工具之一', '沟通模型只有一种，适用于所有场景', '沟通需求分析是规划沟通的输入'], 'ABD',
      '沟通模型有多种（如基本沟通模型、交互式沟通模型），并不存在唯一适用于所有场景的模型。', ['沟通管理', '沟通', '管理过程'], 3, '困难'],
    ['q_temp', 'b_acc', '项目管理基础', 'SINGLE', '以下不属于"临时性"的是（ ）。',
      ['项目有明确的开始和结束时间', '项目成果在项目结束后通常仍然存在', '项目团队在项目结束后通常解散', '项目的持续时间是确定的'], 'B',
      '"临时性"指项目的一次性、有明确的起点和终点。成果的持久性恰恰与临时性相对。', ['项目管理基础', '项目特征'], 1, '基础'],
    ['q_infra', 'b_acc', '信息化与架构', 'SINGLE', '（ ）属于融合基础设施。',
      ['单独的数据中心', '计算、存储、网络资源统一管理并对外服务的基础设施', '独立的服务器集群', '单一用途的网络设备'], 'B',
      '融合基础设施（Converged Infrastructure）把计算、存储、网络与虚拟化管理统一到一套系统中。', ['信息化与架构', '新基建'], 1, '基础'],
    ['q_stake', 'b_acc', '沟通管理', 'SINGLE', '让（ ）干系人积极参与，确保成功。（ ）干系人知晓但抵制。',
      ['重要；次要', '关键；主要', '主要；次要', '关键；一般'], 'B',
      '关键干系人必须积极参与；主要干系人至少要知晓并不抵制。', ['沟通管理', '干系人'], 2, '进阶'],
    ['q_avail', 'b_acc', '应用安全', 'SINGLE', '当出现异常时软件需要持续提供服务的能力，属于（ ）。',
      ['可维护性', '可用性', '可靠性', '安全性'], 'B',
      '可用性（Availability）指系统在异常或故障时仍能持续提供服务。', ['应用安全', '软件架构', '韧性'], 2, '进阶'],
    ['q_proj', 'b_acc', '项目管理基础', 'MULTI', '以下属于项目临时性特征的有（ ）。',
      ['有明确的起点和终点', '团队在项目结束后解散', '项目成果永远存在', '项目资源投入是渐进的'], 'ABD',
      '"临时性"包含明确的起止时间、团队临时组建、资源投入渐进增加；"成果永远存在"不是临时性特征。', ['项目管理基础', '项目特征', '多选'], 2, '进阶'],
    ['q_cost', 'b_acc', '成本管理', 'SINGLE', '监控各项性能参数是否保持在预期控制区间内，最适合使用的质量工具是（ ）。',
      ['流程图', '控制图', '帕累托图', '散点图'], 'B',
      '控制图用于监控过程是否稳定在控制界限内，超出界限即判定为异常。', ['成本管理', '质量工具'], 1, '基础'],
    ['q_evm', 'b_acc', '成本管理', 'JUDGE', '在信息系统工程中，以下关于挣值分析（EVM）的说法正确的是（ ）。',
      ['SV = EV − PV，为正表示进度提前', 'CV = EV − AC，为正表示成本节约', 'SPI = EV/PV，CPI = EV/AC', '以上都正确'], 'D',
      '以上三条都是挣值分析的标准定义。', ['成本管理', '挣值', '判断'], 1, '基础'],
    ['q_scope', 'b_acc', '范围管理', 'FILL', '项目范围说明书中记录了产品范围描述、验收标准、可交付成果和（ ）。',
      ['项目除外责任'], '项目除外责任',
      '范围说明书包含产品范围描述、验收标准、可交付成果与项目除外责任四部分。', ['范围管理', '范围说明书'], 2, '进阶'],
    ['q_ccb', 'b_acc', '配置与变更', 'ESSAY', '简述变更控制委员会（CCB）在项目配置与变更管理中的主要职责。',
      [], null,
      'CCB 负责审查、评估、批准或否决变更请求，并对变更后的基准进行更新与沟通。它不负责实施变更，也不代替项目经理做技术判断。', ['配置与变更', 'CCB', '案例'], 3, '困难'],
    ['q_week', 'b_acc', '沟通管理', 'SINGLE', '每周一学校开展直播课程，在直播中实时回复学生问题属于（ ）。',
      ['推式沟通', '拉式沟通', '交互式沟通', '非正式沟通'], 'C',
      '实时双向交流属于交互式沟通，是确保信息被正确理解的最有效方式。', ['沟通管理', '沟通', '高频'], 1, '基础'],
    ['q_cm2', 'b_acc', '沟通管理', 'MULTI', '项目沟通管理中，有效的沟通活动包括（ ）。',
      ['识别干系人的信息需求', '确定沟通渠道与频率', '只向高层汇报', '记录并归档沟通结果'], 'ABD',
      '"只向高层汇报"会遗漏关键干系人，不是有效沟通的做法。', ['沟通管理', '沟通'], 2, '进阶'],
    ['q_os2', 'b_acc', '网络安全', 'SINGLE', 'OSI 的（ ）不适合提供相应的安全服务。',
      ['传输层', '网络层', '会话层', '应用层'], 'C',
      '与 q_osi 形近但选项顺序不同，判分必须按本题选项，不能按题干前缀匹配到另一道题。', ['网络安全', 'OSI'], 2, '进阶'],
    /* 主库若干题，供今日队列与新题使用 */
    ['q_m1', 'b_main', '整合管理', 'SINGLE', '项目章程由（ ）批准。',
      ['项目经理', '发起人或高级管理层', 'CCB', '客户'], 'B', '项目章程由项目发起人或组织高级管理层签发，授权项目经理动用组织资源。', ['整合管理', '项目章程'], 1, '基础'],
    ['q_m2', 'b_main', '进度管理', 'SINGLE', '关键路径法是（ ）的工具。',
      ['估算成本', '制定进度计划', '控制质量', '识别风险'], 'B', '关键路径法用于制定进度计划，找出决定项目工期的最长路径。', ['进度管理', '关键路径'], 1, '基础'],
    ['q_m3', 'b_main', '风险管理', 'MULTI', '风险应对策略包括（ ）。',
      ['规避', '转移', '接受', '忽略'], 'ABC', '风险应对策略有规避、转移、减轻、接受，没有"忽略"。', ['风险管理', '应对策略'], 2, '进阶'],
    ['q_m4', 'b_main', '质量管理', 'JUDGE', '质量保证关注过程，质量控制关注结果。',
      ['正确', '错误'], 'A', '质量保证（QA）面向过程，质量控制（QC）面向可交付成果。', ['质量管理', 'QA/QC'], 1, '基础'],
    ['q_m5', 'b_main', '资源管理', 'SINGLE', '责任分配矩阵（RAM）中，RACI 的 A 表示（ ）。',
      ['负责执行', '最终问责', '需要咨询', '需要知会'], 'B', 'RACI 中 A（Accountable）是最终问责人，R（Responsible）是执行人。', ['资源管理', 'RACI'], 1, '基础'],
    ['q_m6', 'b_main', '采购管理', 'SINGLE', '固定总价合同对（ ）最有利。',
      ['买方', '卖方', '双方', '第三方'], 'A', '固定总价合同把超支风险转移给卖方，对买方最有利。', ['采购管理', '合同类型'], 2, '进阶'],
    ['q_m7', 'b_main', '干系人管理', 'SINGLE', '干系人参与计划应在（ ）阶段制定。',
      ['启动', '规划', '执行', '收尾'], 'B', '干系人参与计划属于规划过程组。', ['干系人管理', '参与计划'], 1, '基础'],
    ['q_m8', 'b_main', '整合管理', 'MULTI', '项目收尾包括（ ）。',
      ['移交可交付成果', '归档项目文件', '释放项目资源', '继续追加范围'], 'ABC', '收尾包含移交、归档与释放资源；追加范围属于变更，不是收尾。', ['整合管理', '收尾'], 2, '进阶'],
    ['q_en1', 'b_en', '词汇', 'SINGLE', 'abandon 的意思最接近（ ）。',
      ['放弃', '接受', '获得', '维持'], 'A', 'abandon = 放弃、抛弃。', ['词汇', 'A 开头'], 1, '基础'],
    ['q_en2', 'b_en', '词汇', 'SINGLE', 'benefit 的意思最接近（ ）。',
      ['损害', '益处', '负担', '空缺'], 'B', 'benefit = 益处、好处。', ['词汇', 'B 开头'], 1, '基础'],
    ['q_net1', 'b_net', '网络基础', 'SINGLE', '子网掩码 255.255.255.192 对应（ ）前缀。',
      ['/24', '/25', '/26', '/27'], 'C', '192 = 11000000，借 2 位，/24 + 2 = /26。', ['网络技术', '子网'], 2, '进阶']
  ];
  raw.forEach(function (r, i) {
    S.questions.push({
      id: r[0], bank: r[1], chapter: r[2], type: r[3], stem: r[4],
      options: r[5], answer: r[6], explanation: r[7], tags: r[8],
      difficulty: r[9], level: r[10], version: 1, archived: false, order: i
    });
  });
}

function emptyState() {
  return { attempts: 0, lastAnswer: null, lastCorrect: null, mistakes: 0, consecutive: 0, cleared: true, weak: false, card: null, lastAt: null, excluded: false, cause: null, history: [] };
}

/* --------------------------------------------------------- 学习状态初始化 -- */
function seedState() {
  var now = Date.now();
  S.questions.forEach(function (q) { S.state[q.id] = emptyState(); });
  function st(id) { return S.state[id]; }
  function touch(id, correct, daysAgo, answer) {
    var s = st(id);
    s.attempts += 1; s.lastAnswer = answer; s.lastCorrect = correct; s.lastAt = now - daysAgo * DAY;
    s.history.push({ at: now - daysAgo * DAY, correct: correct, answer: answer });
    if (correct) { s.consecutive += 1; if (s.consecutive >= 2) s.cleared = true; }
    else { s.mistakes += 1; s.consecutive = 0; s.cleared = false; s.cause = '概念欠缺'; }
    var rating = correct ? (s.mistakes > 0 ? 3 : 2) : 1;
    if (!correct || s.mistakes > 0 || s.weak) {
      var res = schedule(rating, s.card, now - daysAgo * DAY);
      s.card = { stability: res.stability, difficulty: res.difficulty, dueAt: res.dueAt, lastReviewAt: now - daysAgo * DAY };
    }
    return s;
  }
  /* 到期的错题（今天要复习） */
  touch('q_osi', false, 9, 'A'); st('q_osi').card.dueAt = now - 2 * DAY; st('q_osi').mistakes = 2; st('q_osi').consecutive = 0;
  touch('q_comm', false, 6, 'ABC'); st('q_comm').card.dueAt = now - 1 * DAY;
  touch('q_temp', false, 5, 'D'); st('q_temp').card.dueAt = now - 3 * DAY;
  touch('q_stake', false, 4, 'D'); st('q_stake').card.dueAt = now - 1 * DAY;
  touch('q_cost', true, 3, 'B'); touch('q_cost', false, 8, 'A'); st('q_cost').card.dueAt = now - 1 * DAY;
  /* 未到期的错题（错题视图里） */
  touch('q_avail', false, 2, 'A'); st('q_avail').card.dueAt = now + 3 * DAY;
  touch('q_proj', false, 1, 'AC'); st('q_proj').card.dueAt = now + 9 * DAY;
  /* 已学好的题（曾错过、已清除，仍在调度） */
  touch('q_week', false, 20, 'A'); touch('q_week', true, 12, 'C'); touch('q_week', true, 5, 'C');
  st('q_week').card.dueAt = now + 6 * DAY; st('q_week').cleared = true;
  touch('q_evm', true, 4, 'D'); st('q_evm').card = null; st('q_evm').cleared = true;
  touch('q_scope', true, 7, '项目除外责任'); st('q_scope').cleared = true;
  /* 薄弱标记 */
  touch('q_cm2', false, 3, 'ABC'); st('q_cm2').weak = true; st('q_cm2').card.dueAt = now + 2 * DAY;
  touch('q_m3', false, 8, 'ABCD'); st('q_m3').weak = true; st('q_m3').card.dueAt = now + 4 * DAY;
  touch('q_os2', false, 2, 'B'); st('q_os2').weak = true; st('q_os2').card.dueAt = now + 9 * DAY;
  /* 已排除 */
  st('q_infra').excluded = true; st('q_m6').excluded = true;
  /* 做对过的新题（无卡） */
  touch('q_m1', true, 10, 'B'); st('q_m1').card = null;
  touch('q_m2', true, 6, 'B'); st('q_m2').card = null;
  touch('q_en1', true, 3, 'A'); st('q_en1').card = null;
  /* 一次未完成的会话：使用与答题器相同的 verdicts 结构 */
  var seedVerdicts = {
    q_m1: { result: { correctness: 'CORRECT', ratio: 1 }, dueAt: null },
    q_m2: { result: { correctness: 'CORRECT', ratio: 1 }, dueAt: null },
    q_m3: { result: { correctness: 'INCORRECT', ratio: 0 }, dueAt: now + DAY }
  };
  S.sessions.push({
    id: 's1', mode: 'PRACTICE', state: 'active', done: false, bank: 'b_main', at: now - 4 * 3600000, startedAt: now - 4 * 3600000,
    title: '练习 · 软考真题库',
    qids: S.questions.filter(function (q) { return q.bank === 'b_main'; }).slice(0, 8).map(function (q) { return q.id; }),
    index: 3, answers: { q_m1: 'B', q_m2: 'B', q_m3: 'ABC' }, verdicts: seedVerdicts,
    snapshot: {}, drafts: {}, record: true, inElimination: false
  });
  /* 已完成的练习历史 */
  S.practiceHistory.push(
    { id: 'ph1', title: '复习 · 到期', bank: 'b_acc', at: now - 1 * DAY, minutes: 12, answered: 8, correct: 6, mode: 'FSRS' },
    { id: 'ph2', title: '练习 · 软考真题库', bank: 'b_main', at: now - 2 * DAY, minutes: 18, answered: 12, correct: 9, mode: 'PRACTICE' },
    { id: 'ph3', title: '今天 · 10 题', bank: 'b_main', at: now - 3 * DAY, minutes: 15, answered: 10, correct: 7, mode: 'PRACTICE' }
  );
}

/* ------------------------------------------------------------- 派生口径 --- */
function q(id) { return S.questions.find(function (x) { return x.id === id; }); }
function st(id) { return S.state[id]; }
function bank(id) { return S.banks.find(function (b) { return b.id === id; }); }
function canAccess(b) { return !!b && (b.role === 'OWNER' || b.role === 'ADMIN' || b.role === 'EDITOR' || b.role === 'MEMBER'); }
function canEdit(b) { return !!b && (b.role === 'OWNER' || b.role === 'ADMIN' || b.role === 'EDITOR'); }
function isOwner(b) { return !!b && (b.role === 'OWNER' || b.role === 'ADMIN'); }
function bankReachable(id) { var b = bank(id); return !!b && !b.archived && canAccess(b); }
function isAlive(x) { return x && !x.archived; }
function currentUser() { return S.users.find(function (u) { return u.id === S.currentUserId; }) || S.users[0]; }

/** 可练：未归档 ∧ 可访问 ∧ 未排除 */
function practiceable(x) { return isAlive(x) && bankReachable(x.bank) && !!(S.state[x.id] && !S.state[x.id].excluded); }

function dueAt(id) { var s = S.state[id]; return s.card ? s.card.dueAt : null; }
function isDue(id) { var d = dueAt(id); return d != null && d <= Date.now(); }

/** 有效作答：空串、全空格、空数组都不算作答 */
function meaningful(ans) {
  if (ans == null) return false;
  if (Array.isArray(ans)) return ans.length > 0;
  return String(ans).trim() !== '';
}

/** 复习四视图的唯一来源。到期只看「有效卡片到期」；薄弱与错题是独立状态。 */
function reviewRows(kind, opts) {
  opts = opts || {};
  if (kind === 'excluded') {
    return S.questions.filter(function (x) {
      if (!isAlive(x) || !bankReachable(x.bank)) return false;
      if (opts.bank && x.bank !== opts.bank) return false;
      return !!S.state[x.id].excluded;
    });
  }
  return S.questions.filter(function (x) {
    if (!practiceable(x)) return false;
    var s = S.state[x.id];
    if (opts.bank && x.bank !== opts.bank) return false;
    if (kind === 'due') return s.card != null && s.card.dueAt <= Date.now();
    if (kind === 'mistakes') return s.mistakes > 0 && !s.cleared;
    if (kind === 'weak') return s.weak;
    return true;
  });
}

/** 今天已经做过的题（只用于避免同一题当天被反复推荐） */
function answeredToday(id) {
  var s = S.state[id];
  if (!s || !s.lastAt) return false;
  return dayKey(s.lastAt) === dayKey();
}
function todayAnsweredCount() {
  var n = 0;
  Object.keys(S.state).forEach(function (id) {
    S.state[id].history.forEach(function (h) { if (dayKey(h.at) === dayKey()) n += 1; });
  });
  return n;
}

/** 今日队列：到期错题 → 到期 → 未到期错题 → 薄弱 → 新题。
    预算扣掉今天已经做完的量；今天做过的非错题不再重复推荐。 */
function todayQueue(budgetMinutes) {
  var list = [], newSeen = 0;
  var settings = S.settings || {};
  var newCap = typeof settings.newPerDay === 'number' ? settings.newPerDay : 20;
  var budget = budgetMinutes == null ? (settings.dailyBudget || 30) : budgetMinutes;
  var doneToday = todayAnsweredCount();
  var perQ = 1.4;
  var remaining = Math.max(0, Math.round(budget / perQ) - doneToday);
  function push(x, reason, rank) {
    if (list.some(function (r) { return r.q.id === x.id; })) return;
    if (reason === '新题') { if (newSeen >= newCap) return; newSeen += 1; }
    list.push({ q: x, reason: reason, rank: rank });
  }
  S.questions.filter(practiceable).forEach(function (x) {
    var s = S.state[x.id];
    if (s.card && s.card.dueAt <= Date.now() && s.mistakes > 0 && !s.cleared) push(x, '到期错题', 0);
  });
  S.questions.filter(practiceable).forEach(function (x) {
    var s = S.state[x.id];
    if (s.card && s.card.dueAt <= Date.now() && !(s.mistakes > 0 && !s.cleared)) push(x, '到期复习', 1);
  });
  S.questions.filter(practiceable).forEach(function (x) {
    var s = S.state[x.id];
    if (s.mistakes > 0 && !s.cleared && !answeredToday(x.id)) push(x, '错题', 2);
  });
  S.questions.filter(practiceable).forEach(function (x) {
    var s = S.state[x.id];
    if (s.weak && !s.card) push(x, '薄弱', 3);
    else if (s.weak && !answeredToday(x.id)) push(x, '薄弱', 3);
  });
  S.questions.filter(practiceable).forEach(function (x) {
    if (S.state[x.id].attempts === 0) push(x, '新题', 4);
  });
  list.sort(function (a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    var da = dueAt(a.q.id) || Infinity, db = dueAt(b.q.id) || Infinity;
    if (da !== db) return da - db;
    return a.q.id < b.q.id ? -1 : 1;
  });
  var all = list.slice();
  var picked = list.slice(0, Math.max(0, remaining));
  return {
    items: picked, all: all, total: all.length, minutes: estimateMinutes(picked),
    doneToday: doneToday, remaining: remaining, budget: budget, plannedMinutes: estimateMinutes(all)
  };
}
function estimateMinutes(items) { return Math.max(0, Math.round(items.length * 1.4)); }

/** 作答：唯一的转换规则 */
function judge(x, answer) {
  var type = x.type;
  if (type === 'MULTI') {
    var want = String(x.answer).split('').sort().join('');
    var got = Array.isArray(answer) ? answer.slice().sort().join('') : String(answer || '').split('').sort().join('');
    if (!got) return { ratio: 0, correctness: 'INCORRECT' };
    if (got === want) return { ratio: 1, correctness: 'CORRECT' };
    var everyPickedRight = got.split('').every(function (c) { return want.indexOf(c) >= 0; });
    if (everyPickedRight && got.length < want.length) return { ratio: 0.5, correctness: 'PARTIAL' };
    return { ratio: 0, correctness: 'INCORRECT' };
  }
  if (type === 'FILL') {
    var w = String(x.answer).replace(/\s+/g, '');
    var g = meaningful(answer) ? String(answer).replace(/\s+/g, '') : '';
    return g && g === w ? { ratio: 1, correctness: 'CORRECT' } : { ratio: 0, correctness: 'INCORRECT' };
  }
  if (type === 'ESSAY') {
    return meaningful(answer) ? { ratio: null, correctness: 'UNGRADED' } : { ratio: 0, correctness: 'INCORRECT' };
  }
  var ok = String(answer) === String(x.answer);
  return { ratio: ok ? 1 : 0, correctness: ok ? 'CORRECT' : 'INCORRECT' };
}

/** 评级：默认按得分推导；关闭自动评级后，答对与部分正确都按「良好」，答错仍是「忘记」。 */
function ratingFrom(r, override) {
  if (override) return override;
  if (r.correctness === 'INCORRECT') return 1;
  if (r.correctness === 'PARTIAL') return S.settings && S.settings.autoRate === false ? 3 : 2;
  return 3;
}

/** 提交一次作答，写回统一状态 */
function submit(x, answer, opts) {
  opts = opts || {};
  var s = S.state[x.id], res = judge(x, answer);
  var prevCard = s.card ? { stability: s.card.stability, difficulty: s.card.difficulty, lastReviewAt: s.card.lastReviewAt } : null;
  var prevLast = s.history.length ? s.history[s.history.length - 1] : null;
  s.attempts += 1; s.lastAnswer = answer; s.lastCorrect = res.correctness === 'CORRECT'; s.lastAt = Date.now();
  s.history.push({ at: Date.now(), correct: res.correctness === 'CORRECT', answer: answer, correctness: res.correctness });
  if (res.correctness === 'CORRECT') { s.consecutive += 1; if (s.consecutive >= 2) s.cleared = true; }
  else if (res.correctness === 'INCORRECT' || res.correctness === 'PARTIAL') {
    s.consecutive = 0; s.mistakes += 1; s.cleared = false;
    if (opts.cause) s.cause = opts.cause;
  }
  var rating = ratingFrom(res, opts.rating);
  var createCard = !!(s.card) || s.weak || res.correctness !== 'CORRECT' || s.mistakes > 0 || opts.forceCard;
  if (createCard && x.type !== 'ESSAY') {
    var out = schedule(rating, prevCard, Date.now());
    s.card = { stability: out.stability, difficulty: out.difficulty, dueAt: out.dueAt, lastReviewAt: Date.now() };
  }
  if (opts.inElimination && res.correctness !== 'INCORRECT' && res.correctness !== 'PARTIAL') s.excluded = false;
  return { result: res, rating: rating, dueAt: s.card ? s.card.dueAt : null, cleared: s.cleared, mistakes: s.mistakes, consecutive: s.consecutive, prevCard: prevCard, hadCard: !!s.card, prevLast: prevLast };
}

/** 手动调整这一次的评级（「太简单」）。不改作答记录，只重算本次间隔。没有卡片时不造假卡片。 */
function rerate(id, rating, prevCard) {
  var s = S.state[id]; if (!s || !s.card) return null;
  if (!prevCard || !prevCard.stability) {
    prevCard = { stability: s.card.stability, difficulty: s.card.difficulty, lastReviewAt: Date.now() };
  }
  var out = schedule(rating, prevCard, Date.now());
  s.card = { stability: out.stability, difficulty: out.difficulty, dueAt: out.dueAt, lastReviewAt: Date.now() };
  return s.card;
}
function toggleWeak(id) {
  var s = S.state[id]; s.weak = !s.weak;
  /* 标薄弱会建卡，但到期时间按真实调度走：新卡 Again = 明天，不谎称「马上到期」 */
  if (s.weak && !s.card) { var o = schedule(1, null); s.card = { stability: o.stability, difficulty: o.difficulty, dueAt: o.dueAt, lastReviewAt: Date.now() }; }
  return s.weak;
}
/** 用户主动把「首次答对、本来不建卡」的题加入复习 */
function forceCard(id, rating) {
  var s = S.state[id]; if (!s) return null;
  if (s.card) return s.card;
  var out = schedule(rating || 3, null, Date.now());
  s.card = { stability: out.stability, difficulty: out.difficulty, dueAt: out.dueAt, lastReviewAt: Date.now() };
  return s.card;
}
function setExcluded(id, v) { S.state[id].excluded = !!v; }

/** 错题「再答对 N 次即清除」 */
function clearsIn(id) { var s = S.state[id]; if (s.mistakes === 0 || s.cleared) return 0; return Math.max(1, 2 - s.consecutive); }

/* -------------------------------------------------------- 题目版本快照 --- */
function snapshotOf(x, points) {
  return {
    id: x.id, version: x.version, type: x.type, stem: x.stem,
    options: (x.options || []).slice(), answer: x.answer, explanation: x.explanation,
    chapter: x.chapter, level: x.level, points: points || 1
  };
}
/** 记录一版内容后再改题：历史作答与报告都按当时版本解释 */
function recordVersion(x, at) {
  if (!S.versions[x.id]) S.versions[x.id] = [];
  S.versions[x.id].unshift(Object.assign(snapshotOf(x), { at: at || Date.now() }));
}

/* ------------------------------------------------------------ 会话生命周期 -- */
function activePractice() {
  return S.sessions.filter(function (s) { return s.mode === 'PRACTICE' && s.state !== 'finished' && s.state !== 'abandoned'; })
    .sort(function (a, b) { return (b.startedAt || 0) - (a.startedAt || 0); })[0] || null;
}
function activeExams() {
  return S.sessions.filter(function (s) { return s.mode === 'EXAM' && (s.state === 'active' || (!s.state && !s.done)); });
}
function sessionById(id) { return S.sessions.find(function (s) { return s.id === id; }); }
function isTerminal(sess) { return !!sess && (sess.state === 'finished' || sess.state === 'abandoned' || sess.done === true); }

/** 新建会话：把没有作答的旧练习标记为放弃，有作答的旧练习保留供恢复 */
function createSession(opts) {
  var prev = activePractice();
  if (prev && prev !== opts.keep && modeIsPractice(opts.mode)) {
    var touched = Object.keys(prev.verdicts || {}).length || Object.keys(prev.drafts || prev.answers || {}).filter(function (k) { return meaningful((prev.drafts || prev.answers)[k]); }).length;
    if (!touched) abandonSession(prev, '被新练习替换');
  }
  var qids = opts.qids.slice();
  var sess = {
    id: (opts.id || (opts.mode === 'EXAM' ? 'ex' : 's') + Date.now() + '_' + Math.floor(Math.random() * 1000)),
    mode: opts.mode || 'PRACTICE', state: 'active', done: false,
    bank: opts.bank || (qids.length ? q(qids[0]).bank : null),
    title: opts.title || '练习',
    qids: qids, index: 0, answers: {}, drafts: {}, verdicts: {}, flags: {},
    startedAt: Date.now(), record: opts.record !== false,
    inElimination: opts.mode === 'ELIMINATION',
    profile: opts.profile || null,
    minutes: opts.minutes || null,
    deadline: opts.deadline || null,
    snapshot: {}
  };
  qids.forEach(function (qid) {
    var x = q(qid); if (!x) return;
    var pts = 1;
    if (opts.profile && opts.profile.segments) {
      var seg = opts.profile.segments.find(function (s) { return s.type === x.type; });
      if (seg && seg.points) pts = seg.points;
    }
    sess.snapshot[qid] = snapshotOf(x, pts);
  });
  S.sessions.unshift(sess);
  return sess;
}
function modeIsPractice(m) { return m !== 'EXAM'; }

/** 练习结算：把有意义的未提交草稿按同一规则入账；空草稿保持未答 */
function settleDrafts(sess) {
  var n = 0;
  sess.qids.forEach(function (qid) {
    if (sess.verdicts[qid]) return;
    var draft = sess.drafts[qid];
    if (!meaningful(draft)) return;
    var x = q(qid); if (!x) return;
    sess.answers[qid] = Array.isArray(draft) ? draft.slice() : draft;
    sess.verdicts[qid] = submit(x, sess.answers[qid], { inElimination: sess.inElimination });
    n += 1;
  });
  return n;
}
function draftCount(sess) {
  return sess.qids.filter(function (qid) { return !sess.verdicts[qid] && meaningful((sess.drafts || {})[qid]); }).length;
}
function answeredCount(sess) {
  var n = 0;
  sess.qids.forEach(function (qid) {
    if (sess.verdicts[qid]) n += 1;
    else if (meaningful((sess.drafts || {})[qid]) || meaningful((sess.answers || {})[qid])) n += 1;
  });
  return n;
}

/** 结束练习：done=true，写入练习历史。终态不可再结算。 */
function finishPractice(sess, how) {
  if (isTerminal(sess)) return false;
  var settled = settleDrafts(sess);
  sess.state = 'finished'; sess.done = true; sess.endedAt = Date.now(); sess.finishReason = how || 'manual';
  var vids = Object.keys(sess.verdicts || {});
  var correct = vids.filter(function (k) { return sess.verdicts[k].result.correctness === 'CORRECT'; }).length;
  S.practiceHistory.unshift({
    id: sess.id, title: sess.title, bank: sess.bank,
    at: sess.endedAt, minutes: Math.max(1, Math.round((sess.endedAt - (sess.startedAt || sess.endedAt)) / 60000)),
    answered: vids.length, correct: correct, mode: sess.mode
  });
  return { settled: settled, answered: vids.length, correct: correct };
}
function abandonPractice(sess) {
  if (isTerminal(sess)) return false;
  var settled = settleDrafts(sess);
  sess.state = 'abandoned'; sess.done = true; sess.endedAt = Date.now(); sess.finishReason = 'abandoned';
  var vids = Object.keys(sess.verdicts || {});
  if (vids.length) {
    var correct = vids.filter(function (k) { return sess.verdicts[k].result.correctness === 'CORRECT'; }).length;
    S.practiceHistory.unshift({
      id: sess.id + '_a', title: sess.title, bank: sess.bank, at: sess.endedAt,
      minutes: Math.max(1, Math.round((sess.endedAt - (sess.startedAt || sess.endedAt)) / 60000)),
      answered: vids.length, correct: correct, mode: sess.mode, abandoned: true
    });
  }
  return { settled: settled };
}

/* ------------------------------------------------------------- 模考口径 --- */
function profilePoints(profile) {
  if (!profile || !profile.segments || !profile.segments.length) return null;
  var total = 0;
  profile.segments.forEach(function (s) { total += (s.count || 0) * (s.points || 1); });
  return total;
}
function profileQuestionCount(profile) {
  if (!profile || !profile.segments) return 0;
  return profile.segments.reduce(function (a, s) { return a + (s.count || 0); }, 0);
}
/** 按方案分段抽题；返回 { qids, short }，short 是配额不足的段说明 */
function buildPaper(profile, bankFilter) {
  var chosen = [], short = [];
  var pool = S.questions.filter(practiceable).filter(function (x) { return !bankFilter || x.bank === bankFilter; });
  (profile.segments || []).forEach(function (seg) {
    var cand = pool.filter(function (x) {
      if (seg.type && x.type !== seg.type) return false;
      if (seg.level && x.level !== seg.level) return false;
      if (seg.chapter && x.chapter !== seg.chapter) return false;
      return chosen.indexOf(x.id) < 0;
    });
    var take = cand.slice().sort(function () { return Math.random() - .5; }).slice(0, seg.count);
    if (take.length < seg.count) short.push({ seg: seg, need: seg.count - take.length });
    take.forEach(function (x) { chosen.push(x.id); });
  });
  return { qids: chosen, short: short };
}

/** 考试结算：按方案的分值、部分正确与负分规则计分；未答客观题按 0 分但仍占满分 */
function scoreExam(sess) {
  var prof = sess.profile || {};
  var neg = typeof prof.negative === 'number' ? prof.negative : 0;
  var snapMap = sess.snapshot || {};
  var full = 0, raw = 0, wrongCnt = 0, correct = 0, answeredObj = 0, ungraded = 0, rows = [];
  sess.qids.forEach(function (qid) {
    var snap = snapMap[qid];
    if (!snap && q(qid)) snap = snapshotOf(q(qid), 1);
    if (!snap) return;
    var pts = snap.points || 1;
    var ans = sess.answers[qid];
    var isObj = snap.type !== 'ESSAY';
    var row = { qid: qid, snap: snap, answer: ans, correct: null, ratio: null, points: 0, full: 0 };
    if (isObj) {
      full += pts; row.full = pts;
      if (!meaningful(ans)) { row.correct = 'BLANK'; }
      else {
        var r = judge(snap, ans);
        row.ratio = r.ratio; row.correct = r.correctness;
        answeredObj += 1;
        if (r.correctness === 'CORRECT') { correct += 1; row.points = pts * (r.ratio || 0); }
        else if (r.correctness === 'PARTIAL') { row.points = pts * (r.ratio || 0); }
        else { wrongCnt += 1; row.points = 0; }
        raw += row.points;
      }
    } else {
      if (meaningful(ans)) { row.correct = 'UNGRADED'; ungraded += 1; }
      else row.correct = 'BLANK';
    }
    rows.push(row);
  });
  raw -= neg * wrongCnt;
  var score = prof.floorZero === false ? raw : Math.max(0, raw);
  return {
    rows: rows, full: full, score: Math.round(score * 10) / 10, raw: Math.round(raw * 10) / 10,
    correct: correct, wrong: wrongCnt, answeredObj: answeredObj, ungraded: ungraded,
    negative: neg, floorZero: prof.floorZero !== false, items: sess.qids.length
  };
}

/** 交卷：只结算一次；不纳入学习记录时仍写考试历史 */
function finishExam(sess, how) {
  if (isTerminal(sess)) return sess.examResult || null;
  /* 草稿就是答案：任何入口交卷都不依赖调用方先搬运 */
  sess.qids.forEach(function (qid) {
    var d = (sess.drafts || {})[qid];
    if (meaningful(d)) sess.answers[qid] = Array.isArray(d) ? d.slice() : d;
  });
  var res = scoreExam(sess);
  if (sess.record) {
    res.rows.forEach(function (row) {
      if (!meaningful(row.answer)) return;
      var x = q(row.qid); if (!x) return;
      var r = judge(x, row.answer);
      if (r.correctness === 'UNGRADED') return;
      submit(x, row.answer, {});
    });
  }
  sess.state = 'finished'; sess.done = true; sess.endedAt = Date.now(); sess.via = how || '手动交卷';
  sess.examResult = res;
  var rec = {
    id: sess.id, profile: sess.profile ? sess.profile.id : '',
    name: String(sess.title).replace(/^模考 · /, ''),
    at: isoLocal(sess.endedAt), via: sess.via,
    mins: Math.max(1, Math.round(((sess.endedAt - (sess.startedAt || sess.endedAt)) / 60000))),
    score: res.score, full: res.full, answered: res.answeredObj,
    correct: res.correct, items: res.items, record: !!sess.record,
    wrong: res.wrong, rows: res.rows.map(function (r) {
      return { qid: r.qid, correct: r.correct, ratio: r.ratio, points: r.points, full: r.full, version: r.snap.version };
    })
  };
  S.examHistory.unshift(rec);
  return res;
}

function isoLocal(ts) {
  var d = new Date(ts);
  function p(n) { return String(n).padStart(2, '0'); }
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function fmtAt(at) {
  if (typeof at === 'number') { var t = new Date(at); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0') + ' ' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'); }
  if (typeof at === 'string') return at.replace('T', ' ');
  return '';
}

function examRate(rec) { return rec.full ? Math.round(rec.score / rec.full * 100) : null; }
function answeredAccuracy(rec) { return rec.answered ? Math.round(rec.correct / rec.answered * 100) : null; }

/* ------------------------------------------------------------- 统计口径 --- */
function summary() {
  var qs = S.questions.filter(practiceable);
  var answered = qs.filter(function (x) { return S.state[x.id].attempts > 0; });
  var totalAttempts = 0, correctAttempts = 0;
  qs.forEach(function (x) {
    var s = S.state[x.id];
    totalAttempts += s.history.length;
    correctAttempts += s.history.filter(function (h) { return h.correct; }).length;
  });
  var mistakesNow = qs.filter(function (x) { var s = S.state[x.id]; return s.mistakes > 0 && !s.cleared; });
  var mistakeEvents = 0;
  qs.forEach(function (x) { mistakeEvents += S.state[x.id].mistakes; });
  return {
    total: qs.length, answered: answered.length,
    coverage: qs.length ? Math.round(answered.length / qs.length * 100) : null,
    attempts: totalAttempts,
    accuracy: totalAttempts ? Math.round(correctAttempts / totalAttempts * 100) : null,
    due: reviewRows('due').length,
    mistakes: mistakesNow.length,
    mistakeEvents: mistakeEvents,
    weak: reviewRows('weak').length,
    excluded: reviewRows('excluded').length
  };
}
function dueByDay(days) {
  var out = [], now = new Date(); now.setHours(0, 0, 0, 0);
  for (var i = 0; i < days; i++) {
    var from = now.getTime() + i * DAY, to = from + DAY;
    var n = S.questions.filter(practiceable).filter(function (x) {
      var d = dueAt(x.id); if (d == null) return false;
      if (i === 0) return d < to;
      return d >= from && d < to;
    }).length;
    out.push({ day: i, date: new Date(from), count: n });
  }
  return out;
}
function bankCounts(b) {
  if (!b) return { count: 0, all: 0, mine: 0, learned: 0, archived: 0 };
  var qs = S.questions.filter(function (x) { return x.bank === b.id; });
  var live = qs.filter(function (x) { return !x.archived; });
  var killed = live.filter(function (x) { return S.state[x.id] && S.state[x.id].excluded; }).length;
  var learned = live.filter(function (x) { return S.state[x.id] && S.state[x.id].attempts > 0; }).length;
  return { count: live.length, all: qs.length, archived: qs.length - live.length, mine: live.length - killed, learned: learned };
}
/** 章节题量按真实题目算；同名章节按题库实体分开 */
function chapterRows(b) {
  var out = {};
  S.questions.filter(function (x) { return x.bank === b.id; }).forEach(function (x) {
    var name = x.chapter || '未分类';
    out[name] = (out[name] || 0) + 1;
  });
  return S.chapters.filter(function (c) { return c.bank === b.id; }).map(function (c, i) {
    return { id: c.id, name: c.name, order: i, count: out[c.name] || 0 };
  }).concat(
    Object.keys(out).filter(function (n) { return !S.chapters.some(function (c) { return c.bank === b.id && c.name === n; }); })
      .map(function (n) { return { id: 'chx_' + b.id + '_' + n, name: n, order: 99, count: out[n], implicit: true }; })
  );
}
function chapterStats() {
  var map = {};
  S.questions.filter(practiceable).forEach(function (x) {
    var s = S.state[x.id];
    if (!s.mistakes && !s.weak) return;
    var k = x.bank + '::' + (x.chapter || '未分类');
    map[k] = map[k] || { name: x.chapter || '未分类', bank: x.bank, bankName: bank(x.bank) ? bank(x.bank).name : '', wrong: 0, weak: 0, total: 0 };
    map[k].total += s.history.length || 0;
    map[k].wrong += (s.mistakes > 0 && !s.cleared) ? 1 : 0;
    if (s.weak) map[k].weak += 1;
  });
  return Object.keys(map).map(function (k) { return map[k]; })
    .sort(function (a, b) { return (b.wrong + b.weak) - (a.wrong + a.weak); });
}

/* ------------------------------------------------------------ 导出/入口 --- */
seedQuestions();
seedState();

global.EE = {
  S: S,
  q: q, st: st, bank: bank, bankReachable: bankReachable, canAccess: canAccess, canEdit: canEdit, isOwner: isOwner,
  practiceable: practiceable, isDue: isDue, dueAt: dueAt, clearsIn: clearsIn, meaningful: meaningful,
  reviewRows: reviewRows, todayQueue: todayQueue, estimateMinutes: estimateMinutes,
  judge: judge, submit: submit, ratingFrom: ratingFrom, rerate: rerate, toggleWeak: toggleWeak, setExcluded: setExcluded, forceCard: forceCard,
  summary: summary, dueByDay: dueByDay, bankCounts: bankCounts, chapterStats: chapterStats, chapterRows: chapterRows,
  examRate: examRate, answeredAccuracy: answeredAccuracy, scoreExam: scoreExam,
  snapshotOf: snapshotOf, recordVersion: recordVersion,
  activePractice: activePractice, activeExams: activeExams, sessionById: sessionById, isTerminal: isTerminal,
  createSession: createSession, settleDrafts: settleDrafts, draftCount: draftCount, answeredCount: answeredCount,
  finishPractice: finishPractice, abandonPractice: abandonPractice, finishExam: finishExam,
  profilePoints: profilePoints, profileQuestionCount: profileQuestionCount, buildPaper: buildPaper,
  currentUser: currentUser, todayAnsweredCount: todayAnsweredCount,
  schedule: schedule, DAY: DAY,
  fmtAt: fmtAt, isoLocal: isoLocal, dayKey: dayKey,
  fmt: function (ts) { return new Date(ts).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }); },
  rel: function (ts) {
    if (ts == null) return '—';
    var d = ts - Date.now();
    if (d < 0) return '已到期';
    var days = Math.round(d / DAY);
    if (days <= 0) return '今天';
    if (days === 1) return '明天';
    return days + ' 天后';
  }
};
})(window);
