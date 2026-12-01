'use strict';

// 测试单（PR #50 f29779e，2026-12-01）构造的正/负例原文：/workspace/qa-pr50-f29779e/tools/neg-cases.js。
// 文本与渲染记录原样照抄（factId / role / text 不改）；expect 是新版应得结果。
// A0（78 最终 insights 原样）是整份文件，不在这里，由 main 下限机检和测试单脚本覆盖。
const P = 'monthlyTheme.detailed';
const e = (id, role, text) => ({ path: P, placeholder: `{{${id}:${role}}}`, factId: id, role, text: String(text) });

module.exports = [
  { id: 'B1', desc: '上月正确拆分（main 误报点）', expect: 'PASS', text: '结构上，上月共有 134 个项目上榜，其中新秀 99 个、非新秀 35 个。', entries: [e('f6', 'prev_total_projects', 134), e('f8', 'prev_new', 99), e('f9', 'prev_prior', 35)] },
  { id: 'B2', desc: '上月错拆分 99+36', expect: 'FAIL', text: '结构上，上月共有 134 个项目上榜，其中新秀 99 个、非新秀 36 个。', entries: [e('f6', 'prev_total_projects', 134), e('f8', 'prev_new', 99), e('f9', 'prev_prior', 36)] },
  { id: 'B3', desc: '本月口径 99+35', expect: 'FAIL', text: '结构上，本月共有 133 个项目上榜，其中新秀 99 个、非新秀 35 个。', entries: [e('f1', 'total_projects', 133), e('f8', 'prev_new', 99), e('f9', 'prev_prior', 35)] },
  { id: 'B4', desc: '无口径 99+35', expect: 'FAIL', text: '结构上，新秀 99 个、非新秀 35 个。', entries: [e('f8', 'prev_new', 99), e('f9', 'prev_prior', 35)] },
  { id: 'B5', desc: '口径混用 上月新秀99+本月非新秀35', expect: 'FAIL', text: '结构上，上月新秀 99 个，本月非新秀 35 个。', entries: [e('f8', 'prev_new', 99), e('f9', 'prev_prior', 35)] },
  { id: 'B6', desc: '比较句「与上月相比」+99+35（口径歧义）', expect: 'FAIL', text: '与上月相比，新秀 99 个、非新秀 35 个。', entries: [e('f8', 'prev_new', 99), e('f9', 'prev_prior', 35)] },
  { id: 'B6b', desc: '比较句「较上月，本月」+99+35', expect: 'FAIL', text: '较上月，本月新秀 99 个、非新秀 35 个。', entries: [e('f8', 'prev_new', 99), e('f9', 'prev_prior', 35)] },
  { id: 'B7', desc: '本月正确 113+20', expect: 'PASS', text: '结构上，本月新秀 113 个、非新秀 20 个。', entries: [e('f998', 'new', 113), e('f5', 'prior', 20)] },
  { id: 'B8a', desc: '上月新秀 135 个（大于上月总数）', expect: 'FAIL', text: '结构上，上月新秀 135 个。', entries: [e('f8', 'prev_new', 135)] },
  { id: 'B8b', desc: '本月新秀 134 个（大于本月总数）', expect: 'FAIL', text: '结构上，本月新秀 134 个。', entries: [e('f998', 'new', 134)] },
  { id: 'R1', desc: '本月非新秀（重复上榜）20 个（78 真错原句式）', expect: 'FAIL', text: '本月非新秀（重复上榜）项目为 20 个，说明注意力流向新面孔。', entries: [e('f5', 'prior', 20)] },
  { id: 'R2', desc: '本月重复上榜 20 个（prior 冒充 recurring）', expect: 'FAIL', text: '本月重复上榜项目为 20 个。', entries: [e('f5', 'prior', 20)] },
  { id: 'R3', desc: '本月重复上榜 77 个（正确 recurring）', expect: 'PASS', text: '本月重复上榜项目为 77 个。', entries: [e('f999', 'recurring', 77)] },
  { id: 'R4', desc: '本月非新秀 20 个（正确 prior）', expect: 'PASS', text: '本月非新秀项目为 20 个。', entries: [e('f5', 'prior', 20)] },
  { id: 'L1', desc: '非新秀仅 35 个（上月值 prev_prior 当本月写）', expect: 'FAIL', text: '非新秀项目仅 35 个的事实预示着 12 月榜单将继续由新面孔刷新。', entries: [e('f9', 'prev_prior', 35)] },
  { id: 'L2', desc: '本月新秀 99 个（上月值 prev_new 当本月写）', expect: 'FAIL', text: '本月新秀 99 个。', entries: [e('f8', 'prev_new', 99)] },
  { id: 'L3', desc: '非新秀仅 20 个…新面孔（78 nextMonthForecast 句式，正确）', expect: 'PASS', text: '非新秀项目仅 20 个的事实预示着 12 月榜单将继续由新面孔刷新。', entries: [e('f5', 'prior', 20)] },
  { id: 'E1', desc: '工程审① 对比上月，新秀100+非新秀34（和=134）', expect: 'FAIL', text: '对比上月，新秀 100 个、非新秀 34 个。', entries: [] },
  { id: 'E2', desc: '工程审② 组合句上月正确后本月 1+1', expect: 'FAIL', text: '上月99个新秀之外还有35个非新秀。本月新秀1个、非新秀1个。', entries: [] },
  { id: 'E3', desc: '工程审③ 上月新秀 134 个（等于上月总数、不等于上月新秀事实）', expect: 'FAIL', text: '上月新秀 134 个。', entries: [] },
];
