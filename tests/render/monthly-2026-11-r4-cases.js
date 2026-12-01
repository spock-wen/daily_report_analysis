'use strict';

// PR #50 第 4 轮语料。
// 1) 78 nopush 补跑（2026-12-01 11:49 台北）实际产物 monthlyTheme.detailed 原文、该字段渲染记录、所引事实，
//    取自 /home/box/shared/ops/monthly-2026-11-rerun/artifacts/（after.sha256 与 78 一致）。
// 2) 测试单第 3 轮自补例 X1–X15、C1–C6（/workspace/qa-pr50-ede95b5/tools/neg-extra.js 原文照抄）。
const RERUN_78_DETAILED = "2026 年 11 月的 GitHub Trending 呈现出清晰的「Agent 月」面貌。日榜去重共 133 个项目，其中 AI 项目达 94 个，AI 已是绝对主线。全部上榜项目本月合计新增 331744 星，上榜项目平均 59000 星的体量基础也在说明，榜单既有巨量存量项目，也有大量刚起步的新面孔。结构上值得关注的是流动性的变化：本月新秀数达到 113 个，非新秀项目数为 20，另有 77 个项目实现两天及以上的重复上榜——新面孔大量涌入、老项目持续霸榜并存，说明 Agent 主题既有热度也有粘性。头部集中度方面，本月 Top5 头部集中度为 24%，而上月这一数字为 51%，头部对增量星数的垄断明显松动，中腰部项目获得了更多曝光空间。总量上，上月总项目数为 134、上月合计新增 741908 星，本月增量星数整体回落，但项目数量基本持平，说明热度分布更分散。月度冠军 elementalsouls/Claude-BugHunter 本月新增 22377 星，15 天在榜，累计 28541 星；紧随其后的 obra/superpowers 同样拿下 20464 星的新增并保持 14 天的在榜纪录。技能包（skills）类仓库的集体上榜——从 mattpocock/skills 到 anthropics/skills、google/skills——构成了本月最鲜明的主题线索：开发者正在把 Agent 能力拆成可复用、可组合的技能单元。";
const RERUN_78_ENTRIES = [{"path": "monthlyTheme.detailed", "placeholder": "{{f1:total_projects}}", "factId": "f1", "role": "total_projects", "text": "133"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f2:ai_projects}}", "factId": "f2", "role": "ai_projects", "text": "94"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f4:total_month}}", "factId": "f4", "role": "total_month", "text": "331744"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f3:avg_stars}}", "factId": "f3", "role": "avg_stars", "text": "59000"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f6:new}}", "factId": "f6", "role": "new", "text": "113"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f7:prior}}", "factId": "f7", "role": "prior", "text": "20"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f5:recurring}}", "factId": "f5", "role": "recurring", "text": "77"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f8:top5_share}}", "factId": "f8", "role": "top5_share", "text": "24"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f13:prev_top5_share}}", "factId": "f13", "role": "prev_top5_share", "text": "51"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f9:prev_total_projects}}", "factId": "f9", "role": "prev_total_projects", "text": "134"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f10:prev_month_total}}", "factId": "f10", "role": "prev_month_total", "text": "741908"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f14:month_stars}}", "factId": "f14", "role": "month_stars", "text": "22377"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f15:days_on_list}}", "factId": "f15", "role": "days_on_list", "text": "15"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f16:stars}}", "factId": "f16", "role": "stars", "text": "28541"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f17:month_stars}}", "factId": "f17", "role": "month_stars", "text": "20464"}, {"path": "monthlyTheme.detailed", "placeholder": "{{f18:days_on_list}}", "factId": "f18", "role": "days_on_list", "text": "14"}];
const RERUN_78_FACTS = [{"id": "f1", "value": 133, "role": "total_projects", "project": null}, {"id": "f2", "value": 94, "role": "ai_projects", "project": null}, {"id": "f3", "value": 59000, "role": "avg_stars", "project": null}, {"id": "f4", "value": 331744, "role": "total_month", "project": null}, {"id": "f5", "value": 77, "role": "recurring", "project": null}, {"id": "f6", "value": 113, "role": "new", "project": null}, {"id": "f7", "value": 20, "role": "prior", "project": null}, {"id": "f8", "value": 24, "role": "top5_share", "project": null}, {"id": "f9", "value": 134, "role": "prev_total_projects", "project": null}, {"id": "f10", "value": 741908, "role": "prev_month_total", "project": null}, {"id": "f13", "value": 51, "role": "prev_top5_share", "project": null}, {"id": "f14", "value": 22377, "role": "month_stars", "project": "elementalsouls/Claude-BugHunter"}, {"id": "f15", "value": 15, "role": "days_on_list", "project": "elementalsouls/Claude-BugHunter"}, {"id": "f16", "value": 28541, "role": "stars", "project": "elementalsouls/Claude-BugHunter"}, {"id": "f17", "value": 20464, "role": "month_stars", "project": "obra/superpowers"}, {"id": "f18", "value": 14, "role": "days_on_list", "project": "obra/superpowers"}];

const P = 'monthlyTheme.detailed';
const e = (id, role, text) => ({ path: P, placeholder: `{{${id}:${role}}}`, factId: id, role, text: String(text) });
// [id, 期望, 说明, 原文, 渲染记录]
const cases = [
  // 句中写上月但 role 是本月
  ['X1', 'FAIL', '句中「上月」+ role=new(113)', '上月新秀 113 个。', [e('f998', 'new', 113)]],
  ['X2', 'FAIL', '句中「上月」+ role=prior(20)', '上月非新秀 20 个。', [e('f5', 'prior', 20)]],
  ['X3', 'FAIL', '句中「上月」拆分 113+20 + 本月 role', '上月新秀 113 个、非新秀 20 个。', [e('f998', 'new', 113), e('f5', 'prior', 20)]],
  // 句中口径与 role 冲突（本月写 prev_*）
  ['X4', 'FAIL', '「本月非新秀 35」+ role=prev_prior', '本月非新秀 35 个。', [e('f9', 'prev_prior', 35)]],
  ['X5', 'FAIL', '「当月新秀 99」+ role=prev_new', '当月新秀 99 个。', [e('f8', 'prev_new', 99)]],
  // 无口径但值等于上月
  ['X6', 'FAIL', '无口径「新秀 99 个」+ role=prev_new', '新秀 99 个。', [e('f8', 'prev_new', 99)]],
  ['X7', 'FAIL', '无口径「非新秀 35 个」无 role（纯数字）', '非新秀 35 个。', []],
  ['X8', 'FAIL', '无口径「99 个新秀、35 个非新秀」+ prev role', '99 个新秀、35 个非新秀。', [e('f8', 'prev_new', 99), e('f9', 'prev_prior', 35)]],
  // 比较句「比上月的 N」
  ['X9', 'PASS', '比较句正确：本月 113，比上月的 99 个新秀多', '本月新秀 113 个，比上月的 99 个新秀多。', [e('f998', 'new', 113), e('f8', 'prev_new', 99)]],
  ['X10', 'FAIL', '比较句参照数写错：比上月的 100 个新秀多', '本月新秀 113 个，比上月的 100 个新秀多。', [e('f998', 'new', 113)]],
  ['X11', 'FAIL', '比较句主数写成上月值：本月新秀 99，比上月的 99 个持平', '本月新秀 99 个，与上月的 99 个持平。', [e('f8', 'prev_new', 99), e('f8', 'prev_new', 99)]],
  ['X12', 'FAIL', '「较上月」后接本月数却引 prev_prior', '非新秀较上月减少，仅 35 个。', [e('f9', 'prev_prior', 35)]],
  ['X13', 'PASS', '「与上月相比，」后接本月正确 113+20', '与上月相比，新秀 113 个、非新秀 20 个。', [e('f998', 'new', 113), e('f5', 'prior', 20)]],
  // 正确上月句（不得误报）
  ['C1', 'PASS', '上月正确拆分（短句）', '上月新秀 99 个、非新秀 35 个。', [e('f8', 'prev_new', 99), e('f9', 'prev_prior', 35)]],
  ['C2', 'PASS', '上个月共 134，其中新秀 99', '上个月共有 134 个项目上榜，其中新秀 99 个。', [e('f6', 'prev_total_projects', 134), e('f8', 'prev_new', 99)]],
  ['C3', 'PASS', '上月正确 + 本月正确同句', '上月新秀 99 个、非新秀 35 个；本月新秀 113 个、非新秀 20 个。', [e('f8', 'prev_new', 99), e('f9', 'prev_prior', 35), e('f998', 'new', 113), e('f5', 'prior', 20)]],
  ['C4', 'PASS', '本月正确 + 较上月参照', '本月新秀 113 个，较上月 99 个明显增加。', [e('f998', 'new', 113), e('f8', 'prev_new', 99)]],
  ['C5', 'PASS', '上月非新秀 35（单项正确）', '上月非新秀仅 35 个。', [e('f9', 'prev_prior', 35)]],
  ['C6', 'PASS', '与上月的 99 个新秀相比，本月增至 113', '与上月的 99 个新秀相比，本月新秀增至 113 个。', [e('f8', 'prev_new', 99), e('f998', 'new', 113)]],
  // 其他边界
  ['X14', 'FAIL', '上月错拆分 99+36（纯文本/无 role）', '上月新秀 99 个、非新秀 36 个。', []],
  ['X15', 'FAIL', '本月非新秀 77（recurring 冒充 prior）', '本月非新秀 77 个。', [e('f999', 'recurring', 77)]],
];

// PM 裁定①（第 4 轮补充）：「非新秀 N 个」不得被 main 原逻辑当作「新秀 N 个」。
// 正确句须 PASS；数字写错的同类句须 FAIL（[原文, 须命中的 finding 正则源]）。
const NON_ROOKIE_OK = [
  '非新秀 20 个',
  '本月非新秀 20 个。',
  '新秀 113 个，非新秀 20 个。',
  // 非新秀在前：main 原读「新秀 20 + 非新秀 113」恰为 133；补 (?<!非) 后不得因 main 非新秀取数贪婪跨到 113 而误报 226。
  '非新秀 20 个，新秀 113 个。',
  '本月非新秀 20 个，新秀 113 个。',
  '本月新秀 113 个、非新秀 20 个；上月新秀 99 个、非新秀 35 个。',
];
const NON_ROOKIE_WRONG = [
  ['非新秀 21 个', '本月非新秀应为 20（总项目 − 新秀），实为 21'],
  ['非新秀 35 个', '本月非新秀应为 20（总项目 − 新秀），实为 35'],
  ['本月非新秀 77 个。', '本月非新秀应为 20（总项目 − 新秀），实为 77'],
  ['非新秀 200 个', '非新秀'],
  ['新秀 113 个，非新秀 21 个。', '新秀 113 \\+ 非新秀 21 = 134，不等于总项目 133'],
  ['非新秀 21 个，新秀 113 个。', '新秀 113 \\+ 非新秀 21 = 134，不等于总项目 133'],
  ['新秀 112 个，非新秀 20 个。', '本月新秀应为 113（rookiesCount），实为 112'],
  ['非新秀 20 个，新秀 112 个。', '本月新秀应为 113（rookiesCount），实为 112'],
  ['新秀 20 个，非新秀 20 个。', '新秀 20 \\+ 非新秀 20 = 40'],
];

// PR #51 工程审首轮 P1（12:28 PM 退回）：严格绑定只认白名单连接词，比 main 的 12 字窗口窄，下面的错数 main 拦、59b1d2e 放行。
// 回落 main 窗口（窗口内不许有数字）后须照拦（[原文, 须命中的 finding 正则源]）；同句式写对数字须放行。
const REVIEW_P1_WRONG = [
  ['非新秀项目明显减少，只剩 35 个。', '本月非新秀应为 20（总项目 − 新秀），实为 35'],
  ['本月非新秀仅剩 35 个。', '本月非新秀应为 20（总项目 − 新秀），实为 35'],
  ['非新秀减少到 35 个。', '本月非新秀应为 20（总项目 − 新秀），实为 35'],
  ['非新秀项目共计 35 个。', '本月非新秀应为 20（总项目 − 新秀），实为 35'],
  ['新秀高达 110 个，非新秀仅剩 23 个。', '本月非新秀应为 20（总项目 − 新秀），实为 23'],
  ['非新秀只剩下 35 个，新秀 113 个。', '本月非新秀应为 20（总项目 − 新秀），实为 35'],
];
const REVIEW_P1_OK = [
  '非新秀项目明显减少，只剩 20 个。',
  '本月非新秀仅剩 20 个。',
  '非新秀减少到 20 个。',
  '非新秀项目共计 20 个。',
  '新秀高达 113 个，非新秀仅剩 20 个。',
  '上月非新秀只剩 35 个。',
];

module.exports = { RERUN_78_DETAILED, RERUN_78_ENTRIES, RERUN_78_FACTS, QA_ROUND3_CASES: cases, NON_ROOKIE_OK, NON_ROOKIE_WRONG, REVIEW_P1_WRONG, REVIEW_P1_OK };
