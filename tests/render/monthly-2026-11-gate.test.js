'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { renderInsights } = require('../../src/render/placeholder-renderer');
const { check: checkB10 } = require('../../src/checker/rules/b10');
const { check: checkB7 } = require('../../src/checker/rules/b7');
const { buildMonthlyStats } = require('../../src/metrics/monthly-metrics');
const { buildFacts } = require('../../src/facts/build-facts');

// 78 闸证 check-monthly-2026-11.json（generatedAt 2026-12-01T00:15:59.270Z）与同次日志里的原句。
// 事实取自 78 facts-monthly-2026-11.json（f1–f12 原值）。
const FACTS = [
  { id: 'f1', value: 133, role: 'total_projects', project: null },
  { id: 'f4', value: 331744, role: 'total_month', project: null },
  { id: 'f5', value: 20, role: 'prior', project: null },
  { id: 'f6', value: 134, role: 'prev_total_projects', project: null },
  { id: 'f7', value: 741908, role: 'prev_month_total', project: null },
  { id: 'f8', value: 99, role: 'prev_new', project: null },
  { id: 'f9', value: 35, role: 'prev_prior', project: null },
  { id: 'f11', value: 22377, role: 'month_stars', project: 'elementalsouls/Claude-BugHunter' },
  { id: 'f12', value: 15, role: 'days_on_list', project: 'elementalsouls/Claude-BugHunter' },
  { id: 'f77', value: 77, role: 'recurring', project: null },
  { id: 'f2', value: 94, role: 'ai_projects', project: null },
];
const PROJECTS = ['elementalsouls/Claude-BugHunter'];

const FORECAST = '展望 2026 年 12 月，智能体主线大概率延续。本月合计新增 {{f4:total_month}} 星、较上月 {{f7:prev_month_total}} 星的回落。非新秀项目仅 {{f5:prior}} 个的事实预示着 12 月榜单将继续由新面孔刷新，留意大厂新开源仓库的首发效应。';
const FIRST_DETAILED = '头部方面，本月头部集中度的叙事被新面孔改写——{{p:elementalsouls/Claude-BugHunter}} 本月新增 {{f11:month_stars}} 星并录得 {{f12:days_on_list}} 天的在榜纪录。';
const PREV_SPLIT = '结构上，上月共有 {{f6:prev_total_projects}} 个项目上榜，其中新秀 {{f8:prev_new}} 个、非新秀 {{f9:prev_prior}} 个。';
const CONFLATED = '本月非新秀（重复上榜）项目为 {{f5:prior}} 个，说明绝大多数注意力仍流向新面孔。';

function render(fields) {
  return renderInsights({ insights: fields, facts: FACTS, projects: PROJECTS, level: 'monthly', period: '2026-11' });
}

function b10(rendered, path, value) {
  return checkB10(
    { r3: true, facts: FACTS, renderMap: { entries: rendered.entries } },
    { role: 'insights', strings: [{ path, value, line: 1 }] },
  );
}

test('月11 B10：非新秀后面的 prior 不再被同分句后面的「新面孔」槽判成 new', () => {
  const rendered = render({ nextMonthForecast: FORECAST });
  assert.deepEqual(rendered.errors, []);
  assert.deepEqual(b10(rendered, 'nextMonthForecast', rendered.insights.nextMonthForecast), []);
});

test('月11 首次渲染告警：「N 天的在榜纪录」与前面的「新面孔」「本月新增」同分句时仍判 days_on_list', () => {
  const rendered = render({ monthlyTheme: { detailed: FIRST_DETAILED } });
  assert.deepEqual(rendered.errors, []);
  assert.deepEqual(b10(rendered, 'monthlyTheme.detailed', rendered.insights.monthlyTheme.detailed), []);
});

test('新槽仍拦错 role：非新秀后写 AI 项目数、「天的在榜」前写本月新增星', () => {
  const wrong = render({
    a: '非新秀项目仅 {{f2:ai_projects}} 个。',
    b: '{{p:elementalsouls/Claude-BugHunter}} 录得 {{f11:month_stars}} 天的在榜纪录。',
  });
  assert.equal(wrong.errors.length, 2);
  assert.equal(b10(wrong, 'a', wrong.insights.a).length, 1);
  assert.equal(b10(wrong, 'b', wrong.insights.b).length, 1);
});

test('把非新秀写成「重复上榜」被拦（提示词第 7 条），真正的重复上榜数照常放行', () => {
  const wrong = render({ a: CONFLATED });
  assert.equal(b10(wrong, 'a', wrong.insights.a).length, 1);
  const right = render({ a: '另有 {{f77:recurring}} 个项目重复上榜（两天及以上）。' });
  assert.deepEqual(right.errors, []);
  assert.deepEqual(b10(right, 'a', right.insights.a), []);
});

const METRICS = {
  stats: { totalProjects: 133 },
  rookiesCount: 113,
  prevMonthStats: { projects: 134, rookies: 99, priorProjects: 35 },
};

function b7(value) {
  return checkB7(
    { level: 'monthly', metrics: METRICS, brief: {}, insights: {} },
    { kind: 'json', role: 'insights', strings: [{ path: 'monthlyTheme.detailed', value, line: 1 }] },
  ).filter(finding => /新秀|非新秀|总项目/.test(finding.message));
}

test('月11 B7：上月口径的新秀 + 非新秀 = 上月总项目，放行', () => {
  const rendered = render({ d: PREV_SPLIT });
  assert.deepEqual(b7(rendered.insights.d), []);
});

test('B7 仍拦真错数：上月拆分和不等于上月总项目、本月拆分和不等于本月总项目、口径混用', () => {
  const wrongPrev = b7('结构上，上月共有 134 个项目上榜，其中新秀 99 个、非新秀 36 个。');
  assert.ok(wrongPrev.some(finding => /上月非新秀应为 35（prevMonthStats），实为 36/.test(finding.message)));
  assert.ok(wrongPrev.some(finding => /不等于上月总项目 134/.test(finding.message)));
  assert.equal(b7('本月新秀 99 个、非新秀 35 个。').length, 1);
  assert.equal(b7('其中新秀 99 个、非新秀 35 个。').length, 1);
  assert.equal(b7('本月新秀 113 个，比上月的 99 个多，非新秀 21 个。').length, 1);
  assert.match(b7('本月新秀 99 个、非新秀 35 个。')[0].message, /不等于总项目 133/);
  assert.ok(b7('上月新秀 99 个、非新秀 36 个。').some(finding => /不等于上月总项目 134/.test(finding.message)));
});

// 工程审首轮（PR #50，2026-12-01 10:40 台北）三个反例原文：旧版 FAIL，1c7d7b8 误放行，须重新 FAIL。
const REVIEW_COUNTEREXAMPLES = [
  '对比上月，新秀 100 个、非新秀 34 个',
  '上月99个新秀之外还有35个非新秀。本月新秀1个、非新秀1个。',
  '上月新秀 134 个',
];

test('工程审反例①：上月口径逐项对上月新秀/非新秀事实，和等于上月总项目也拦', () => {
  const findings = b7(REVIEW_COUNTEREXAMPLES[0]);
  assert.ok(findings.some(finding => /上月新秀应为 99（prevMonthStats），实为 100/.test(finding.message)), JSON.stringify(findings));
  assert.ok(findings.some(finding => /上月非新秀应为 35（prevMonthStats），实为 34/.test(finding.message)), JSON.stringify(findings));
});

test('工程审反例②：组合句按上月口径过后，同段其它句的成对核照做', () => {
  const findings = b7(REVIEW_COUNTEREXAMPLES[1]);
  assert.ok(findings.some(finding => /新秀 1 \+ 非新秀 1 = 2，不等于总项目 133/.test(finding.message)), JSON.stringify(findings));
  assert.ok(!findings.some(finding => /99|35/.test(finding.message)), JSON.stringify(findings));
});

test('工程审反例③：上月新秀单个数也逐项对上月事实，不拿上月总项目当上限', () => {
  const findings = b7(REVIEW_COUNTEREXAMPLES[2]);
  assert.ok(findings.some(finding => /上月新秀应为 99（prevMonthStats），实为 134/.test(finding.message)), JSON.stringify(findings));
});

test('月11 真实句（99/35 与上月事实一致）仍放行，组合句写法同样放行', () => {
  assert.deepEqual(b7('结构上，上月共有 134 个项目上榜，其中新秀 99 个、非新秀 35 个；本月非新秀（重复上榜）项目为 20 个，说明绝大多数注意力仍流向新面孔。'), []);
  assert.deepEqual(b7('上月99个新秀之外还有35个非新秀。'), []);
});

test('月10 正式句「上月新秀高达 167 个，本月新秀数量大幅减少，非新秀项目为 35 个（上月为 41 个）」不新增误报', () => {
  // 月10 口径：本月 134 个项目、新秀 99、非新秀 35；上月（9 月）208 / 167 / 41。
  const october = {
    stats: { totalProjects: 134 },
    rookiesCount: 99,
    prevMonthStats: { projects: 208, rookies: 167, priorProjects: 41 },
  };
  const value = '新秀方面，上月新秀高达 167 个，本月新秀数量大幅减少，非新秀项目为 35 个（上月为 41 个），老牌项目的占比提高，榜单的延续性增强。';
  const findings = checkB7(
    { level: 'monthly', metrics: october, brief: {}, insights: {} },
    { kind: 'json', role: 'insights', strings: [{ path: 'monthlyTheme.detailed', value, line: 1 }] },
  );
  assert.deepEqual(findings, []);
});

test('月11 attempt1 原句：引本月 prior 的数字按事实 role 定口径，不因句中「上月的 N 星」误判成上月', () => {
  const forecast = '需要警惕的是总量层面：本月合计新增 {{f4:total_month}} 星，明显低于上月的 {{f7:prev_month_total}} 星，若 12 月出现更多 {{f5:prior}} 个非新秀级别的常青项目回落，榜单换血速度可能进一步加快。';
  const rendered = render({ nextMonthForecast: forecast });
  const findings = checkB7(
    { level: 'monthly', metrics: METRICS, brief: {}, insights: {}, renderMap: { entries: rendered.entries } },
    { kind: 'json', role: 'insights', strings: [{ path: 'nextMonthForecast', value: rendered.insights.nextMonthForecast, line: 1 }] },
  );
  assert.deepEqual(findings, []);
  // 同一句引的若是上月事实，仍逐项对上月事实（值来自事实表，必然一致，放行）；
  // 去掉渲染记录只剩文本时按口径词判上月，20 对不上上月非新秀 35，照拦。
  const textOnly = b7(rendered.insights.nextMonthForecast);
  assert.ok(textOnly.some(finding => /上月非新秀应为 35/.test(finding.message)), JSON.stringify(textOnly));
});

test('B7 本月正确拆分照常放行', () => {
  assert.deepEqual(b7('本月新秀 113 个、非新秀 20 个。'), []);
  assert.deepEqual(b7('本月新秀 113 个，比上月的 99 个多，非新秀 20 个。'), []);
});

test('月报 stats 全集进事实表：新秀数、重复上榜、头部集中度都有本月事实', () => {
  const metrics = {
    stats: { totalProjects: 3, aiProjects: 1, avgStars: '1k', newStarsTotal: 30, priorProjects: 1 },
    top: [{ fullName: 'a/a', daysOnList: 3, monthStars: 20, lastStars: 100 }, { fullName: 'b/b', daysOnList: 1, monthStars: 8, lastStars: 50 }, { fullName: 'c/c', daysOnList: 2, monthStars: 2, lastStars: 10 }],
    rookiesCount: 2,
    top5Share: 100,
  };
  const stats = buildMonthlyStats(metrics);
  assert.deepEqual(
    { recurringProjects: stats.recurringProjects, newProjects: stats.newProjects, priorProjects: stats.priorProjects, top5Share: stats.top5Share },
    { recurringProjects: 2, newProjects: 2, priorProjects: 1, top5Share: 100 },
  );
  const facts = buildFacts({ level: 'monthly', period: '2026-11', brief: { stats, prevMonthStats: {} }, metrics });
  const roles = facts.facts.filter(fact => fact.kind === 'total').map(fact => `${fact.role}=${fact.value}`);
  for (const expected of ['new=2', 'prior=1', 'recurring=2', 'top5_share=100']) assert.ok(roles.includes(expected), expected);
});
