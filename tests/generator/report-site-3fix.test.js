#!/usr/bin/env node
'use strict';

/**
 * 报告站三处修复（2026-12-01）：
 *   ① 首页月报卡「收录 / 月星」与月报正文页头同一口径（monthlyHeadline）
 *   ② 四页主导航统一走 readerPeriodHref（readerNavPaths）：生成正式页时本页自身算已发布，
 *      新月报导航「月报」指向本期而不是上一期；FAIL 审阅页不算
 *   ③ 日报「本周周报」当周未发布时回落最近一篇已发布周报；晨检 check-report.js daily
 *      核日报页全部站内链，死链必拦、真实可达链照常放行
 * 渲染出的四类页都断言：没有任何读者链接指向缺正式名 / .FAIL / 红条页。
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { test } = require('node:test');

const { renderDailyV3, buildArchive } = require('../../src/generator/daily-v3-view-model');
const { renderHomeV3 } = require('../../src/generator/home-v3-view-model');
const { renderWeeklyV3 } = require('../../src/generator/weekly-v3-view-model');
const { renderMonthlyV3, monthlyHeadline } = require('../../src/generator/monthly-v3-view-model');
const { readerNavPaths, resolveReaderPeriodHref } = require('../../src/generator/report-nav');
const { checkPageLinks } = require('../../src/checker/site-links');
const { formatCount } = require('../../src/generator/wmh-v3-shared');

const ROOT = path.resolve(__dirname, '../..');
const CHECK_REPORT = path.join(ROOT, 'scripts/check-report.js');
const FAIL_BODY = '<div class="fail-banner">内容核查未通过（FAIL）</div>';

function writePage(filePath, body = 'ok') {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `<!doctype html><html><body>${body}</body></html>`);
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value));
}

function withEnv(env, fn) {
  const prev = {};
  for (const [key, value] of Object.entries(env)) {
    prev[key] = process.env[key];
    process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

// 夹具对齐 12-01 现场：W48 已发布、W49 未发布；10 月正式、11 月正式页尚未落盘；
// 11-02/11-03 两份日报 brief 供月度指标计算。
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'report-site-3fix-'));
  const reports = path.join(root, 'reports');
  const data = path.join(root, 'data');
  writePage(path.join(reports, 'index.html'), 'home');
  writePage(path.join(reports, 'wiki-index.html'), 'wiki');
  writePage(path.join(reports, 'weekly', 'github-weekly-2026-W47.html'), 'W47');
  writePage(path.join(reports, 'weekly', 'github-weekly-2026-W48.html'), 'W48');
  writePage(path.join(reports, 'monthly', 'github-monthly-2026-10.html'), '2026-10');
  writePage(path.join(reports, 'monthly', 'github-monthly-2026-09.FAIL.html'), FAIL_BODY);
  writePage(path.join(reports, 'daily', 'github-ai-trending-2026-11-29.html'), '11-29');
  writePage(path.join(reports, 'daily', 'github-ai-trending-2026-11-30.html'), '11-30');
  writeJson(path.join(data, 'briefs', 'daily', 'data-2026-11-02.json'), {
    date: '2026-11-02',
    projects: [
      { fullName: 'acme/a', stars: 1100, todayStars: 100, isAI: true },
      { fullName: 'acme/b', stars: 600, todayStars: 50 },
    ],
  });
  writeJson(path.join(data, 'briefs', 'daily', 'data-2026-11-03.json'), {
    date: '2026-11-03',
    projects: [{ fullName: 'acme/a', stars: 1300, todayStars: 200, isAI: true }],
  });
  return { root, reports, data };
}

function cleanup(fx) {
  fs.rmSync(fx.root, { recursive: true, force: true });
}

function monthlyBrief() {
  // aggregation 是聚合口径（138 / topGainers 累计星），stats 是 compute-metrics 写的正文口径
  return {
    date: '2026-11',
    period: '2026-11',
    projects: [],
    stats: { totalProjects: 2, aiProjects: 1, newStarsTotal: 350 },
    aggregation: {
      totalProjects: 138,
      topGainers: [{ fullName: 'acme/a', stars: 266616 }, { fullName: 'acme/b', stars: 266616 }],
    },
    aiInsights: { monthlyTheme: { oneLiner: '11 月测试主题' } },
  };
}

function dailyData(date) {
  return {
    date,
    projects: [{ fullName: 'acme/a', repo: 'acme/a', todayStars: 10, stars: 100, isAI: true, language: 'JS' }],
    stats: { totalProjects: 1, aiProjects: 1, totalToday: 10 },
    scrapedAt: `${date}T00:00:00.000Z`,
    generatedAt: `${date}T00:30:00.000Z`,
  };
}

function navHrefs(html) {
  const nav = html.match(/<nav class="navlinks"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(nav, '应有主导航');
  const out = {};
  const re = /<a href="([^"]*)"[^>]*>([^<]+)<\/a>/g;
  let match;
  while ((match = re.exec(nav[1])) !== null) out[match[2]] = match[1].replace(/&#x2F;/g, '/');
  return out;
}

function assertNoBadReaderLinks(file, reports, label) {
  const result = checkPageLinks(file, { reportsRoot: reports });
  assert.ok(result.links.length > 0, `${label} 应有站内链`);
  assert.deepEqual(result.bad, [], `${label} 不得有读者链指向缺正式名 / .FAIL / 红条`);
}

test('① 首页月报卡与月报正文页头同一口径，不用 aggregation.totalProjects / topGainers 星均值', () => {
  const fx = fixture();
  try {
    withEnv({ REPORT_OUT_DIR: fx.reports, REPORT_DATA_DIR: fx.data }, () => {
      const brief = monthlyBrief();
      const headline = monthlyHeadline({ ...brief, month: '2026-11' });
      assert.equal(headline.totalProjects, 2);
      assert.equal(headline.newStarsTotal, 350);

      const monthlyHtml = renderMonthlyV3({ ...brief, month: '2026-11' });
      const meta = monthlyHtml.match(/<p class="meta">([^<]*)<\/p>/)[1];
      assert.match(meta, new RegExp(`收录 ${headline.totalProjects} 项目`));
      assert.match(meta, new RegExp(`月度新增星 ${formatCount(headline.newStarsTotal)}`));

      writeJson(path.join(fx.data, 'briefs', 'monthly', 'data-month-2026-11.json'), brief);
      fs.writeFileSync(path.join(fx.reports, 'monthly', 'github-monthly-2026-11.html'), monthlyHtml);
      const { collectReportsData } = require('../../scripts/generate-index');
      const collected = collectReportsData();
      const card = collected.monthly.find(m => m.month === '2026-11');
      assert.ok(card, '11 月正式页在盘上时首页应收 11 月');
      assert.equal(card.projectCount, headline.totalProjects, '收录数 = 正文页头（不是 aggregation 138）');
      assert.equal(card.newStarsDisplay, formatCount(headline.newStarsTotal), '月星 = 正文月度新增星（不是 topGainers 星均值）');

      const home = renderHomeV3(collected);
      assert.match(home, new RegExp(`2026-11 · 收录 ${headline.totalProjects}<`));
      assert.doesNotMatch(home, /收录 138/);
      assert.doesNotMatch(home, /266\.6k/);
    });
  } finally {
    cleanup(fx);
  }
});

test('② 新生成的月报：导航「月报」指向本期（本期尚未落盘）；FAIL 审阅页回落上一期', () => {
  const fx = fixture();
  try {
    withEnv({ REPORT_OUT_DIR: fx.reports, REPORT_DATA_DIR: fx.data }, () => {
      const file = path.join(fx.reports, 'monthly', 'github-monthly-2026-11.html');
      assert.equal(fs.existsSync(file), false, '前提：本期文件尚未落盘');
      const html = renderMonthlyV3({ ...monthlyBrief(), month: '2026-11' });
      const nav = navHrefs(html);
      assert.equal(nav['月报'], '../monthly/github-monthly-2026-11.html');
      assert.equal(nav['周报'], '../weekly/github-weekly-2026-W48.html');
      assert.equal(nav['日报'], '../daily/github-ai-trending-2026-11-30.html');
      fs.writeFileSync(file, html);
      assertNoBadReaderLinks(file, fx.reports, '月报页');

      fs.rmSync(file);
      const failHtml = renderMonthlyV3({ ...monthlyBrief(), month: '2026-11', isFail: true });
      assert.equal(navHrefs(failHtml)['月报'], '../monthly/github-monthly-2026-10.html', 'FAIL 审阅页不把自己当已发布');
    });
  } finally {
    cleanup(fx);
  }
});

test('② 四页导航同一套：readerNavPaths 跳过 .FAIL / 红条，含 self', () => {
  const fx = fixture();
  try {
    withEnv({ REPORT_OUT_DIR: fx.reports, REPORT_DATA_DIR: fx.data }, () => {
      writePage(path.join(fx.reports, 'monthly', 'github-monthly-2026-11.html'), FAIL_BODY);
      const home = readerNavPaths({ prefix: '' });
      assert.equal(home.monthly, 'monthly/github-monthly-2026-10.html', '红条正式名不算已发布');
      assert.equal(home.home, 'index.html');
      const daily = readerNavPaths({ prefix: '../', self: { kind: 'daily', id: '2026-12-01' } });
      assert.equal(daily.daily, '../daily/github-ai-trending-2026-12-01.html');
      assert.equal(daily.weekly, '../weekly/github-weekly-2026-W48.html');
    });
  } finally {
    cleanup(fx);
  }
});

test('③ 12-01 日报：W49 未发布 → 面包屑/存档链 W48；首页/日报/周报渲染零坏链', () => {
  const fx = fixture();
  try {
    withEnv({ REPORT_OUT_DIR: fx.reports, REPORT_DATA_DIR: fx.data }, () => {
      assert.equal(resolveReaderPeriodHref('weekly', '2026-W49', { prefix: '../' }).id, '2026-W48');
      const html = renderDailyV3(dailyData('2026-12-01'));
      assert.doesNotMatch(html, /github-weekly-2026-W49/);
      const crumb = html.match(/aria-label="面包屑">([\s\S]*?)<\/nav>/)[1].replace(/&#x2F;/g, '/');
      assert.match(crumb, /href="\.\.\/weekly\/github-weekly-2026-W48\.html"/);
      assert.match(html, /<p class="meta">2026-W49 · /, '页头仍写本页所属 ISO 周');
      assert.equal(navHrefs(html)['日报'], '../daily/github-ai-trending-2026-12-01.html', '日报导航含本页自身');
      const dailyFile = path.join(fx.reports, 'daily', 'github-ai-trending-2026-12-01.html');
      fs.writeFileSync(dailyFile, html);
      assertNoBadReaderLinks(dailyFile, fx.reports, '日报页');

      const items = buildArchive({ date: '2026-12-01', weekLabel: '2026-W49', priorDates: ['2026-11-30'] });
      const hrefs = items.map(item => item.href).filter(Boolean);
      assert.equal(hrefs.filter(href => href.includes('W49')).length, 0);
      assert.equal(new Set(hrefs).size, hrefs.length, '存档 href 唯一');

      const weeklyHtml = renderWeeklyV3({
        weekStart: '2026-W48',
        week: '2026-W48',
        weekEnd: '2026-11-29',
        projects: [{ fullName: 'acme/a', todayStars: 10, stars: 100 }],
        weekMetrics: { startDate: '2026-11-23', endDate: '2026-11-29', weekNewStars: 10, week: '2026-W48' },
      });
      assert.equal(navHrefs(weeklyHtml)['周报'], '../weekly/github-weekly-2026-W48.html');
      const weeklyFile = path.join(fx.reports, 'weekly', 'github-weekly-2026-W48.html');
      fs.writeFileSync(weeklyFile, weeklyHtml);
      assertNoBadReaderLinks(weeklyFile, fx.reports, '周报页');

      const homeHtml = renderHomeV3({
        daily: [{ date: '2026-12-01', projectCount: 1, projects: [{ fullName: 'acme/a', todayStars: 10 }] }],
        weekly: [{ week: '2026-W48', projectCount: 1, projects: [] }],
        monthly: [{ month: '2026-10', projectCount: 1 }, { month: '2026-09', projectCount: 1 }],
      });
      const indexFile = path.join(fx.reports, 'index.html');
      fs.writeFileSync(indexFile, homeHtml);
      assertNoBadReaderLinks(indexFile, fx.reports, '首页');
    });
  } finally {
    cleanup(fx);
  }
});

function runCheck(fx, date) {
  return spawnSync(process.execPath, [CHECK_REPORT, 'daily', date, '--data-dir', fx.data, '--reports-dir', fx.reports, '--out-dir', path.join(fx.root, 'check')], {
    encoding: 'utf8',
    env: { ...process.env, REPORT_OUT_DIR: fx.reports, REPORT_DATA_DIR: fx.data },
  });
}

test('③ 晨检 check-report.js daily：日报页死链必拦，可达链照常放行', () => {
  const fx = fixture();
  try {
    writeJson(path.join(fx.data, 'briefs', 'daily', 'data-2026-12-01.json'), dailyData('2026-12-01'));
    const daily = path.join(fx.reports, 'daily', 'github-ai-trending-2026-12-01.html');
    writePage(daily, '<a href="../index.html">首页</a><a href="../weekly/github-weekly-2026-W49.html">2026-W49</a>'
      + '<a href="../monthly/github-monthly-2026-09.FAIL.html">9 月</a>');
    const bad = runCheck(fx, '2026-12-01');
    assert.equal(bad.status, 1, bad.stdout + bad.stderr);
    assert.match(bad.stdout, /BAD_LINK \.\.\/weekly\/github-weekly-2026-W49\.html → weekly\/github-weekly-2026-W49\.html \[缺正式名\]/);
    assert.match(bad.stdout, /github-monthly-2026-09\.FAIL\.html.*仅FAIL链/);

    writePage(daily, '<a href="../index.html">首页</a><a href="../weekly/github-weekly-2026-W48.html">2026-W48</a>'
      + '<a href="https://report.wenspock.site/monthly/github-monthly-2026-10.html">10 月</a><a href="https://github.com/acme/a">外站</a>');
    const good = runCheck(fx, '2026-12-01');
    assert.equal(good.status, 0, good.stdout + good.stderr);
    assert.match(good.stdout, /站内链检查：daily\/github-ai-trending-2026-12-01\.html links=3 bad=0/);
  } finally {
    cleanup(fx);
  }
});
