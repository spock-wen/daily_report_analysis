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
  { id: 'f3', value: 113, role: 'new', project: null },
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
  // 本月口径（含未写口径）照 main 核成对和，另外逐项对本月事实（新秀 113、非新秀 20）。
  assert.ok(b7('本月新秀 99 个、非新秀 35 个。').some(finding => /不等于总项目 133/.test(finding.message)));
  assert.ok(b7('本月新秀 99 个、非新秀 35 个。').some(finding => /本月新秀应为 113（rookiesCount），实为 99/.test(finding.message)));
  assert.ok(b7('其中新秀 99 个、非新秀 35 个。').some(finding => /不等于总项目 133/.test(finding.message)));
  const mixed = b7('本月新秀 113 个，比上月的 99 个多，非新秀 21 个。');
  assert.ok(mixed.some(finding => /不等于总项目 133/.test(finding.message)), JSON.stringify(mixed));
  assert.ok(mixed.some(finding => /本月非新秀应为 20（总项目 − 新秀），实为 21/.test(finding.message)), JSON.stringify(mixed));
  assert.ok(b7('上月新秀 99 个、非新秀 36 个。').some(finding => /不等于上月总项目 134/.test(finding.message)));
});

// 工程审首轮（PR #50，2026-12-01 10:40 台北）三个反例原文：旧版 FAIL，1c7d7b8 误放行，须重新 FAIL。
const REVIEW_COUNTEREXAMPLES = [
  '对比上月，新秀 100 个、非新秀 34 个',
  '上月99个新秀之外还有35个非新秀。本月新秀1个、非新秀1个。',
  '上月新秀 134 个',
];

test('工程审反例①：「对比上月，」后面同分句没有参照数，不绑定口径，按 main 默认本月核，照拦', () => {
  const findings = b7(REVIEW_COUNTEREXAMPLES[0]);
  assert.ok(findings.some(finding => /新秀 100 \+ 非新秀 34 = 134，不等于总项目 133/.test(finding.message)), JSON.stringify(findings));
  // 明确写成上月口径时逐项对上月事实，和等于上月总项目也拦。
  const prevScoped = b7('上月新秀 100 个、非新秀 34 个');
  assert.ok(prevScoped.some(finding => /上月新秀应为 99（prevMonthStats），实为 100/.test(finding.message)), JSON.stringify(prevScoped));
  assert.ok(prevScoped.some(finding => /上月非新秀应为 35（prevMonthStats），实为 34/.test(finding.message)), JSON.stringify(prevScoped));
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
  // 去掉渲染记录只剩文本：「低于上月的 741908 星」是比较参照，只绑定 741908，20 不受「上月」影响，
  // 按 main 默认本月核（20 ≤ 133），与 main 一致放行。
  assert.deepEqual(b7(rendered.insights.nextMonthForecast), []);
});

// 工程审第 2 轮（PR #50，2026-12-01 10:55 台北）反例⑤原文：引上月事实却写「本月」，main FAIL，f29779e 误放行。
const REVIEW_COUNTEREXAMPLE_5 = '本月新秀 99 个、非新秀 35 个';

function b7Rendered(template) {
  const rendered = render({ d: template });
  return checkB7(
    { level: 'monthly', metrics: METRICS, brief: {}, insights: {}, renderMap: { entries: rendered.entries } },
    { kind: 'json', role: 'insights', strings: [{ path: 'd', value: rendered.insights.d, line: 1 }] },
  ).filter(finding => /新秀|非新秀|总项目|口径/.test(finding.message));
}

test('工程审反例⑤：role=prev_* 与句中「本月」冲突，FAIL', () => {
  const template = '本月新秀 {{f8:prev_new}} 个、非新秀 {{f9:prev_prior}} 个';
  assert.equal(render({ d: template }).insights.d, REVIEW_COUNTEREXAMPLE_5);
  const findings = b7Rendered(template);
  assert.ok(findings.some(finding => /口径冲突：新秀 99 句中写作本月，所引事实 role=prev_new（上月）/.test(finding.message)), JSON.stringify(findings));
  assert.ok(findings.some(finding => /口径冲突：非新秀 35 句中写作本月，所引事实 role=prev_prior（上月）/.test(finding.message)), JSON.stringify(findings));
  assert.ok(b7(REVIEW_COUNTEREXAMPLE_5).length > 0);
});

test('口径冲突反向也拦：role=prior 写在「上月」之后', () => {
  const findings = b7Rendered('上月非新秀 {{f5:prior}} 个');
  assert.ok(findings.some(finding => /口径冲突：非新秀 20 句中写作上月，所引事实 role=prior（本月）/.test(finding.message)), JSON.stringify(findings));
});

test('句中口径为准：上月事实写在「上月」后放行；句中未写口径按本月读，引 prev_* 即冲突', () => {
  assert.deepEqual(b7Rendered('上月新秀 {{f8:prev_new}} 个、非新秀 {{f9:prev_prior}} 个'), []);
  const unmarked = b7Rendered('其中新秀 {{f8:prev_new}} 个、非新秀 {{f9:prev_prior}} 个');
  assert.ok(unmarked.some(finding => /口径冲突：新秀 99 句中未写口径（按本月读），所引事实 role=prev_new（上月）/.test(finding.message)), JSON.stringify(unmarked));
  assert.deepEqual(b7Rendered('其中新秀 {{f3:new}} 个、非新秀 {{f5:prior}} 个'), []);
});

test('比较参照只绑定其后的参照数：「比上月的 N 个新秀」逐项对上月事实，其余数字不受影响', () => {
  // 参照数 99 对上月新秀 99 一致，不报逐项错；但 main 按全文第一对（99 个新秀 + 20 个非新秀）报和不等于 133，
  // 这对数字口径混用，不属「上月数写对了」的豁免，按下限要求照 main 拦（不新增放行）。
  const rightRef = b7('本月新秀 113 个，比上月的 99 个新秀多，非新秀 20 个。');
  assert.ok(!rightRef.some(finding => /上月新秀应为/.test(finding.message)), JSON.stringify(rightRef));
  assert.ok(rightRef.some(finding => /新秀 99 \+ 非新秀 20 = 119，不等于总项目 133/.test(finding.message)), JSON.stringify(rightRef));
  const wrongRef = b7('本月新秀 113 个，比上月的 100 个新秀多，非新秀 20 个。');
  assert.ok(wrongRef.some(finding => /上月新秀应为 99（prevMonthStats），实为 100/.test(finding.message)), JSON.stringify(wrongRef));
  assert.ok(b7('本月新秀 113 个，较上月 99 个新秀，非新秀 21 个。').some(finding => /不等于总项目 133/.test(finding.message)));
});

test('B7 本月正确拆分照常放行', () => {
  assert.deepEqual(b7('本月新秀 113 个、非新秀 20 个。'), []);
  assert.deepEqual(b7('本月新秀 113 个，比上月的 99 个多，非新秀 20 个。'), []);
});

// 测试单构造正/负例（原文照抄自测试单脚本）：B7 + B10 结果须与 expect 一致；有渲染记录的再跑一遍纯文本，
// 纯文本下 B10 不适用，只要求 expect=FAIL 的 B7 类（数值 / 口径）例仍 FAIL，R1/R2 这类只靠 role 判的例不要求。
const QA_CASES = require('./monthly-2026-11-qa-cases');
const QA_FACTS = [...FACTS, { id: 'f998', value: 113, role: 'new', project: null }, { id: 'f999', value: 77, role: 'recurring', project: null }];

function qaCheck(text, entries) {
  const ctx = { level: 'monthly', metrics: METRICS, brief: {}, insights: {}, r3: true, facts: QA_FACTS, renderMap: entries ? { entries } : undefined };
  const doc = { kind: 'json', role: 'insights', strings: [{ path: 'monthlyTheme.detailed', value: text, line: 1 }] };
  return [...checkB7(ctx, doc), ...(entries ? checkB10(ctx, doc) : [])];
}

for (const qa of QA_CASES) {
  test(`测试单 ${qa.id}（${qa.desc}）→ ${qa.expect}`, () => {
    const findings = qaCheck(qa.text, qa.entries.length ? qa.entries : null);
    assert.equal(findings.length > 0 ? 'FAIL' : 'PASS', qa.expect, JSON.stringify(findings));
    if (qa.expect === 'FAIL' && !['R1', 'R2'].includes(qa.id)) {
      assert.ok(qaCheck(qa.text, null).length > 0, `纯文本也应 FAIL：${qa.text}`);
    }
  });
}

test('月内分段口径（上旬 / 月初 / 第 N 周…）只受 main 检查，不对全月新秀事实：月07 正式句不新增误报', () => {
  // 月07 trendEvolution[0].analysis 原句；第 3 轮加入「本月口径逐项对本月事实」后机检发现的唯一新增 FAIL，属误报。
  assert.deepEqual(b7('7月上旬共有96个新项目上榜，主导类型为Agent，市场表现出对新框架和概念验证的极大热情。'), []);
  assert.ok(b7('上旬新秀 200 个').some(finding => /部分 200 大于总项目 133/.test(finding.message)));
  assert.ok(b7Rendered('上旬新秀 {{f8:prev_new}} 个').some(finding => /口径冲突：新秀 99 句中写作月内分段/.test(finding.message)));
});

test('B10 组合句「N 个新秀之外还有 {{f:prior}} 个非新秀」：数字在词前的新秀 / 非新秀槽落在数字上，不误判', () => {
  const ok = render({ d: '本月{{f3:new}}个新秀之外还有{{f5:prior}}个非新秀。' });
  assert.deepEqual(b10(ok, 'd', ok.insights.d), []);
  const wrong = render({ d: '本月{{f3:new}}个新秀之外还有{{f77:recurring}}个非新秀。' });
  assert.ok(b10(wrong, 'd', wrong.insights.d).length > 0);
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
