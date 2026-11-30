# 易考宝 · P3 交互原型（Direction D）

完整可交互的前端原型，基于 P2 基线 `c73167e` 的视觉方向重做信息架构与交互，不修改正式前后端。
P2 原型仍保留在 `docs/design-p2/`，两套可以并存对照。

## 预览入口

- 直接双击本目录下的 `index.html` 即可（`file://` 下已验证可用，无需构建、无需服务器）。
- 或在仓库根目录起一个静态服务：`python -m http.server 8766`，打开 <http://127.0.0.1:8766/docs/design-p3/index.html>。

首屏默认是「今天」。没有任何后端依赖；题库、学习记录、考试历史、资料与作答都只在当前页面的内存里，刷新即回到种子状态。只有外观、配色、密度、每日预算与练习偏好会写进 `localStorage` 的 `ee.settings.v3`；要连这些一起清掉，用「设置 → 账户与安全 → 重置演示数据与偏好」。界面左下角标着「示例数据 · 交互原型」，不冒充真实历史。

## 目录

```
docs/design-p3/
index.html                  唯一入口；脚本按 icons → domain → components → app → views 顺序加载
assets/design-system.css    Direction D 令牌、外壳、答题器、浮层、断点（1024 / 1100 / 768 / 640 / 375）
assets/icons.js             图标符号表（沿用 P2）
assets/domain.js            唯一的领域层：FSRS-5 调度、判分、建卡、错题清除、今日队列、复习四视图、统计
assets/components.js        共享组件：题目行、题库卡、选项、判定块、解析、图表、组卷面板
assets/app.js               外壳与路由（hash 路由）、对话框 / 抽屉 / 菜单 / toast、设置持久化
assets/views/*.js           13 个视图模块
BACKEND-ADJUSTMENTS.md      后端能力配套调整清单（本轮只记录，不改生产代码）
```

## 路由

| 路由 | 页面 |
| --- | --- |
| `#/today` | 今天（合并队列） |
| `#/banks` | 题库列表 |
| `#/banks/:id` | 题库工作区（`?tab=questions\|structure\|members\|import\|history\|settings`） |
| `#/banks/:id/q/:qid` | 题目页 |
| `#/review?tab=due\|mistakes\|weak\|excluded` | 复习四视图 |
| `#/diagnosis` | 学习档案 |
| `#/exams` / `#/exam/:id` / `#/exam/:id?report=1` | 模考中心 / 考场 / 成绩报告 |
| `#/practice/:id` | 答题器（无外壳，整屏） |
| `#/notes` / `#/notes/:id` | 资料 |
| `#/settings?tab=appearance\|practice\|ai\|account\|about` | 设置 |
| `#/instance` | 实例管理 |
| `#/login` / `#/forbidden?reason=admin` | 登录 / 403 |

## 哪些操作是真的

真的：作答与判分（单选/多选/判断/填空/问答）、错题与薄弱状态、FSRS 间隔与到期、排除与恢复、错题「再答对 N 次」清除、今日队列去重与预算截断、新题上限、考试计时与到点自动交卷、得分率与已答正确率两套口径、CSV 导出、JSON 导出、主题/配色/密度持久化。

明确不假装：登录不校验密码；文件导入不解析文件（可选择写入 12 道标「示例」的题，或取消零写入）；上传资料不保存文件；AI 不发起外部请求（保存只做字段校验）；重置密码生成的是演示字符串。这些地方界面都直说，不用「成功」提示掩盖。

## 与正式后端的关系

原型复用正式后端的 FSRS-5 参数与 `next_interval` 口径，不另立一套。需要后端配合的改动列在 `BACKEND-ADJUSTMENTS.md`，本轮没有改任何生产代码。
