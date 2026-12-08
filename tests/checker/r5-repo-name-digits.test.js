'use strict';

// 2026-12-08 现网误报：hero.lead「Niko1221/Strata … 12,703 … 2,847」
// 被 R5 抽成数字 1221，facts 里没有这条指标。1221 来自 owner 名，不是星数。

const test = require('node:test');
const assert = require('node:assert/strict');
const r5 = require('../../src/checker/rules/r5');

const PROD_LEAD = '今日 16 个项目上榜，新增星合计 12,703 星；Niko1221/Strata 以 2,847 星居首，已连续在榜 3 天。';

function baseFacts(extra = []) {
  return [
    { id: 'f1', role: 'total_projects', value: 16 },
    { id: 'f2', role: 'total_today', value: 12703 },
    { id: 'f3', role: 'today_stars', value: 2847, project: 'Niko1221/Strata' },
    { id: 'f4', role: 'streak', value: 3, project: 'Niko1221/Strata' },
    ...extra,
  ];
}

function run({ lead, facts, projects, analysis }) {
  const names = projects || [{ fullName: 'Niko1221/Strata', todayStars: 2847 }];
  const json = {
    version: 'r5',
    analysis: analysis || '榜单结构平稳，头部仓库见结论。新增星与事实表一致。',
    advice: [{ text: '继续看头部仓库的次日表现。' }],
    hypeIndex: { score: 3, reason: '热度中等。' },
  };
  const ctx = {
    level: 'daily',
    facts: facts || baseFacts(),
    brief: { projects: names },
    viewModel: {
      hero: { lead, topProject: names[0] && (names[0].fullName || names[0]) },
      projects: names,
    },
  };
  return r5.check(ctx, {
    role: 'insights',
    path: 'insights-2026-12-08.json',
    json,
  }, {});
}

function about(findings, token) {
  return findings.filter(item => String(item.message).includes(token));
}

test('已知仓库全名里的数字不再误报，合法星数仍可通过', () => {
  const findings = run({
    lead: PROD_LEAD,
    analysis: '头部仓库是 Niko1221/Strata。新增星与事实表一致。',
  });
  assert.deepEqual(about(findings, '1221'), [], findings.map(item => item.message));
  assert.deepEqual(
    findings.filter(item => item.message.includes('3 位以上数字')),
    [],
    findings.map(item => item.message),
  );
});

test('只写 owner（名字里带数字）也不把这段数字当指标', () => {
  const findings = run({
    lead: '今日 Niko1221 以 2,847 星居首，新增星合计 12,703。',
  });
  assert.deepEqual(about(findings, '1221'), [], findings.map(item => item.message));
});

test('仓库名后半段带数字时，这段数字也不当指标', () => {
  const findings = run({
    lead: '今日 acme/tool2024 以 2,847 星居首，新增星合计 12,703。',
    projects: [{ fullName: 'acme/tool2024', todayStars: 2847 }],
    facts: baseFacts().map(fact => (
      fact.project ? { ...fact, project: 'acme/tool2024' } : fact
    )),
  });
  assert.deepEqual(about(findings, '2024'), [], findings.map(item => item.message));
  assert.deepEqual(
    findings.filter(item => item.message.includes('3 位以上数字')),
    [],
    findings.map(item => item.message),
  );
});

test('纯数字仓库名只屏蔽整段全名，旁边同值的指标数字仍要拦', () => {
  const projects = [{ fullName: 'foo/99999', todayStars: 2847 }];
  const facts = [
    { id: 'f2', role: 'total_today', value: 12703 },
    { id: 'f3', role: 'today_stars', value: 2847, project: 'foo/99999' },
  ];
  const masked = run({
    lead: '今日 foo/99999 以 2,847 星居首，新增星合计 12,703。',
    projects,
    facts,
  });
  assert.deepEqual(about(masked, '99999'), [], masked.map(item => item.message));

  const leaked = run({
    lead: '今日 foo/99999 以 2,847 星居首，另计 99999 星。',
    projects,
    facts,
  });
  const hits = about(leaked, '99999');
  assert.ok(hits.length >= 1, leaked.map(item => item.message).join('\n'));
  assert.ok(hits.some(item => item.message.includes('3 位以上数字')));
});

test('仓库名旁边另写一个 facts 没有的大数字仍 FAIL', () => {
  const findings = run({
    lead: `${PROD_LEAD}另计 99999 星。`,
  });
  assert.deepEqual(about(findings, '1221'), [], findings.map(item => item.message));
  const hits = about(findings, '99999');
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].field, 'hero.lead');
  assert.match(hits[0].message, /3 位以上数字「99999」/);
});

test('名字里的 1221 不能放行文本里单独出现的 1221', () => {
  const findings = run({
    lead: '今日 Niko1221/Strata 另计 1221 星，新增星合计 12,703。',
  });
  const hits = about(findings, '1221');
  assert.ok(hits.length >= 1, findings.map(item => item.message).join('\n'));
  assert.match(hits[0].message, /3 位以上数字「1221」/);
});

test('未登记的仓库名里的数字仍然要拦', () => {
  const findings = run({
    lead: '今日 Ghost1221/Nope 以 2,847 星居首，新增星合计 12,703。',
  });
  const hits = about(findings, '1221');
  assert.ok(hits.length >= 1, findings.map(item => item.message).join('\n'));
  assert.match(hits[0].message, /3 位以上数字「1221」/);
});

test('事实表只登记了仓库全名、brief 没有项目列表时也不误报', () => {
  const findings = run({
    lead: PROD_LEAD,
    projects: [],
  });
  assert.deepEqual(about(findings, '1221'), [], findings.map(item => item.message));
});

test('仓库只出现在当期 brief、facts 没有 project 字段时也不误报', () => {
  const findings = run({
    lead: PROD_LEAD,
    facts: baseFacts().map(({ project, ...rest }) => rest),
  });
  assert.deepEqual(about(findings, '1221'), [], findings.map(item => item.message));
});

test('只写在 insights 项目列表里的仓库名，不能把名字里的数字洗白', () => {
  const json = {
    version: 'r5',
    analysis: '榜单结构平稳，头部仓库见结论。新增星与事实表一致。',
    advice: [{ text: '继续看头部仓库的次日表现。' }],
    hypeIndex: { score: 3, reason: '热度中等。' },
    projects: [{
      fullName: 'Niko1221/Strata',
      descShortZh: '一个开源仓库',
      descZh: '这是一个开源仓库的中文说明',
    }],
  };
  const ctx = {
    level: 'daily',
    facts: baseFacts().map(({ project, ...rest }) => rest),
    brief: { projects: [] },
    viewModel: { hero: { lead: PROD_LEAD } },
  };
  const findings = r5.check(ctx, {
    role: 'insights',
    path: 'insights-2026-12-08.json',
    json,
  }, {});
  const hits = about(findings, '1221');
  assert.ok(hits.length >= 1, findings.map(item => item.message).join('\n'));
  assert.match(hits[0].message, /3 位以上数字「1221」/);
});
