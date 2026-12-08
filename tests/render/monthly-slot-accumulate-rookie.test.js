'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { renderInsights } = require('../../src/render/placeholder-renderer');
const { check: checkB10 } = require('../../src/checker/rules/b10');

test('月11实测回归：「作为新面孔以 N 星的新增」与「积累 M 星」不再错槽', () => {
  const facts = [
    { id: 'f23', role: 'month_stars', value: 11908, project: 'meta/astryx' },
    { id: 'f24', role: 'days_on_list', value: 5, project: 'meta/astryx' },
    { id: 'f14', role: 'month_stars', value: 15800, project: 'elementalsouls/Claude-BugHunter' },
    { id: 'f15', role: 'days_on_list', value: 9, project: 'elementalsouls/Claude-BugHunter' },
    { id: 'f16', role: 'stars', value: 21000, project: 'elementalsouls/Claude-BugHunter' },
  ];
  const s1 = '{{p:meta/astryx}} 作为新面孔以 {{f23:month_stars}} 星的新增、{{f24:days_on_list}} 天在榜迅速跻身头部';
  const s2 = '{{p:elementalsouls/Claude-BugHunter}} 以 {{f14:month_stars}} 星的新增登顶月榜，凭借 {{f15:days_on_list}} 天在榜的表现积累 {{f16:stars}} 星，其累计体量几乎全由本月的 {{f14:month_stars}} 星贡献；全月平均每个上榜项目累计获得约 {{f3:avg_stars}} 星。';
  facts.push({ id: 'f3', role: 'avg_stars', value: 51000, project: null });

  const rendered = renderInsights({
    insights: { trendEvolution: [{ analysis: s1 }, { analysis: s2 }] },
    facts,
    projects: ['meta/astryx', 'elementalsouls/Claude-BugHunter'],
    level: 'monthly',
    period: '2026-11',
  });
  assert.deepEqual(rendered.errors, []);

  const findings = checkB10(
    { r3: true, facts, renderMap: { entries: rendered.entries } },
    {
      role: 'insights',
      strings: [
        { path: 'trendEvolution[0].analysis', value: rendered.insights.trendEvolution[0].analysis, line: 1 },
        { path: 'trendEvolution[1].analysis', value: rendered.insights.trendEvolution[1].analysis, line: 2 },
      ],
    },
  );
  assert.deepEqual(findings, []);
});

test('负面守门：「星的新增」与「积累」仍拦截错用 role', () => {
  const rendered = renderInsights({
    insights: {
      trendEvolution: [
        { analysis: '{{p:a/b}} 作为新面孔以 {{f1:stars}} 星的新增，积累 {{f2:days_on_list}} 星' },
      ],
    },
    facts: [
      { id: 'f1', role: 'stars', value: 1000, project: 'a/b' },
      { id: 'f2', role: 'days_on_list', value: 5, project: 'a/b' },
    ],
    projects: ['a/b'],
    level: 'monthly',
    period: '2026-11',
  });
  assert.equal(rendered.errors.length, 2);
});
