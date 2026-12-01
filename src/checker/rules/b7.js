'use strict';

const { stripHtml, normalize, displayNumberEquals } = require('../text');
const HEADER_FIELDS = require('../header-fields');
const { makeFinding } = require('./util');

const EMPTY_VALUES = new Set(['', '0', '0%', 'null', '[]', 'undefined']);

function parseNumber(value) {
  const match = /(-?[0-9][0-9,]*(?:\.[0-9]+)?)/.exec(String(value || ''));
  if (!match) return null;
  return Number(match[1].replace(/,/g, ''));
}

function parseCards(doc) {
  const cards = [];
  const re = /<div class="stat-value">([\s\S]*?)<\/div>\s*<div class="stat-label">([^<]+)<\/div>/g;
  let match;
  while ((match = re.exec(doc.raw)) !== null) {
    cards.push({
      value: stripHtml(match[1]).replace(/\s+/g, ' ').trim(),
      label: match[2].trim(),
      line: doc.lineAtOffset(match.index),
    });
  }
  // r11b：ml/mv 顺序（label 在前）且可与 stat-* 并存
  const re2 = /<div class="ml[^"]*stat-label[^"]*">([^<]+)<\/div>\s*<div class="mv[^"]*stat-value[^"]*">([\s\S]*?)<\/div>/g;
  while ((match = re2.exec(doc.raw)) !== null) {
    const label = match[1].trim();
    const value = stripHtml(match[2]).replace(/\s+/g, ' ').trim();
    if (cards.some(c => c.label === label && c.value === value)) continue;
    cards.push({ value, label, line: doc.lineAtOffset(match.index) });
  }
  return cards;
}

function expectedHeaderValues(ctx) {
  const briefStats = ctx.brief?.stats || {};
  const projects = ctx.projects;

  if (ctx.level === 'daily') {
    return {
      totalProjects: projects.length,
      aiProjects: projects.filter(project => project.isAI).length,
      avgStars: briefStats.avgStars || briefStats.avg_stars || null,
      hotProjects: projects.filter(project => project.todayStars > 100).length,
    };
  }

  if (ctx.level === 'weekly') {
    const total = projects.length;
    const ai = projects.filter(project => project.isAI).length;
    const maxTodayStars = projects.reduce((max, project) => Math.max(max, project.todayStars), 0);
    const metrics = ctx.metrics || {};
    return {
      totalProjects: total,
      totalProjectsLegacy: total,
      avgStars: briefStats.avgStars || briefStats.avg_stars || null,
      aiPercent: total > 0 ? Math.round((ai / total) * 100) : null,
      darkHorse: maxTodayStars,
      weekNewStars: metrics.weekNewStars ?? null,
      churnRate: metrics.churnRate != null ? `${metrics.churnRate}%` : null,
      exHeadRate: null,
    };
  }

  if (ctx.level === 'monthly') {
    const metrics = ctx.metrics;
    if (!metrics) return {};
    const items = metrics.top || [];
    return {
      totalProjects: metrics.stats.totalProjects,
      recurringProjects: items.filter(item => item.daysOnList >= 2).length,
      newProjects: metrics.rookiesCount,
      aiProjects: metrics.stats.aiProjects,
    };
  }

  return {};
}

function collectClaims(ctx) {
  const claims = { ai: [], percent: [], totalProjects: [] };
  const visit = (text, line) => {
    const aiMatch = /([0-9]+)\s*个(?:上榜)?项目中\s*([0-9]+)\s*个(?:为|与)?\s*AI/.exec(text);
    if (aiMatch) {
      claims.ai.push({
        total: Number(aiMatch[1]),
        ai: Number(aiMatch[2]),
        line,
        text: aiMatch[0],
      });
    }
    const percentRe = /占比\s*([0-9]+(?:\.[0-9]+)?)\s*%/g;
    let percentMatch;
    while ((percentMatch = percentRe.exec(text)) !== null) {
      claims.percent.push({ percent: Number(percentMatch[1]), line, text: percentMatch[0] });
    }
    const totalRe = /去重\s*([0-9]+)\s*个项目/g;
    let totalMatch;
    while ((totalMatch = totalRe.exec(text)) !== null) {
      claims.totalProjects.push({ total: Number(totalMatch[1]), line, text: totalMatch[0] });
    }
  };

  if (ctx.insights) visit(JSON.stringify(ctx.insights), null);
  return claims;
}

function checkHtml(ctx, doc) {
  const findings = [];
  const fields = HEADER_FIELDS[ctx.level] || [];
  const byLabel = new Map(fields.map(field => [field.label, field]));
  const expected = expectedHeaderValues(ctx);
  const claims = collectClaims(ctx);
  const cards = parseCards(doc);

  for (const card of cards) {
    const field = byLabel.get(card.label);
    if (!field) {
      findings.push(makeFinding('B7', doc, {
        field: `header.${card.label}`,
        line: card.line,
        quote: `${card.value}（stat-label: ${card.label}）`,
        message: '页头出现字段清单之外的数值字段（J12）',
      }));
      continue;
    }

    if (EMPTY_VALUES.has(normalize(card.value))) {
      findings.push(makeFinding('B7', doc, {
        field: `header.${field.key}`,
        line: card.line,
        quote: `${card.value}（stat-label: ${card.label}）`,
        message: '无信息卡：值为 0/null/空串/空数组（J12）',
      }));
      continue;
    }

    const expectedValue = expected[field.key];
    if (expectedValue === null || expectedValue === undefined) continue;

    if (field.kind === 'text') {
      const isStarDisplay = /Stars$/i.test(field.key);
      const equal = isStarDisplay
        ? displayNumberEquals(card.value, expectedValue)
        : normalize(card.value).toLowerCase() === normalize(String(expectedValue)).toLowerCase();
      if (!equal) {
        findings.push(makeFinding('B7', doc, {
          field: `header.${field.key}`,
          line: card.line,
          quote: `${card.value}（stat-label: ${card.label}）`,
          message: `页头 ${field.key}=${card.value} 与 stats ${expectedValue} 不一致`,
        }));
      }
      continue;
    }

    if (field.key === 'aiPercent') {
      const bodyPercent = claims.percent.find(claim => claim.percent !== expectedValue);
      if (bodyPercent) {
        findings.push(makeFinding('B7', doc, {
          field: `header.${field.key}`,
          line: card.line,
          quote: `${card.value}（stat-label: ${card.label}）`,
          message: `页头 ${card.value} 与正文「${bodyPercent.text}」不一致（stats 口径应为 ${expectedValue}%）`,
        }));
        continue;
      }
    }

    const actual = parseNumber(card.value);
    if (actual === null) continue;
    if (Math.abs(actual - Number(expectedValue)) > 0.001) {
      findings.push(makeFinding('B7', doc, {
        field: `header.${field.key}`,
        line: card.line,
        quote: `${card.value}（stat-label: ${card.label}）`,
        message: `页头 ${field.key}=${actual} 与数据 ${expectedValue} 不一致`,
      }));
    }
  }

  if (ctx.level === 'monthly') {
    checkMonthlyCombinations(ctx, doc, { value: doc.text, path: 'body', line: null }, findings);
  }

  return findings;
}

function checkMonthlyCombinations(ctx, doc, item, findings) {
  const metrics = ctx.metrics;
  if (ctx.level !== 'monthly' || !metrics) return;

  const text = String(item.value || '');
  const total = metrics.stats?.totalProjects ?? ctx.brief?.stats?.totalProjects;
  const rookies = metrics.rookiesCount ?? ctx.brief?.stats?.newProjects;
  const prior = Number.isFinite(total) && Number.isFinite(rookies) ? total - rookies : null;
  const prev = metrics.prevMonthStats || ctx.brief?.prevMonthStats || {};
  const seen = new Set();
  const push = (quote, message) => {
    const key = `${quote}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(makeFinding('B7', doc, {
      field: item.path,
      line: item.line,
      quote,
      message,
    }));
  };

  // 新秀 / 非新秀 按口径核（口径判定见 periodAt）。
  // - 上月口径：每个数逐项对上月事实（prevMonthStats.rookies / priorProjects），成对时和还要等于上月总项目。
  //   月11 monthlyTheme.detailed「上月共 134 个项目上榜，其中新秀 99 个、非新秀 35 个」与上月事实一致，放行；
  //   「对比上月，新秀 100 个、非新秀 34 个」「上月新秀 134 个」逐项对不上，照拦。
  // - 本月口径（及口径混用、上月事实缺失）：与改动前一致，成对和等于本月总项目、单个不得大于本月总项目。
  const prevNew = Number.isFinite(prev.rookies) ? prev.rookies : null;
  const prevPrior = Number.isFinite(prev.priorProjects)
    ? prev.priorProjects
    : (Number.isFinite(prev.projects) && prevNew !== null ? prev.projects - prevNew : null);
  const prevTotal = Number.isFinite(prev.projects) && prev.projects > 0 ? prev.projects : null;
  const prevKnown = prevNew !== null && prevPrior !== null && prevTotal !== null;
  const SENTENCE_SEP_RE = /[。！？!?\n]/;
  const PERIOD_MARK_RE = /上(?:个)?月|本月|当月/g;
  const sentenceStart = (offset) => {
    let start = offset;
    while (start > 0 && !SENTENCE_SEP_RE.test(text[start - 1])) start -= 1;
    return start;
  };
  const CLAUSE_SEP_RE = /[，,、；;]/;
  // 口径取数字前同一句里最近的「上月 / 本月 / 当月」，没有则按本月。
  // 「比上月的 99 个多」「较上月 741908 星」这类比较参照（比/较 + 口径词，同分句后面紧跟数字）
  // 只说明那一个参照数，不改变句子口径：「本月新秀 113 个，比上月的 99 个多，非新秀 20 个」的
  // 非新秀仍是本月。「对比上月，新秀 100 个…」的口径词后面没有数字，照常算上月口径。
  const isComparisonMark = (index, length) => {
    if (!/[比较]/.test(text[index - 1] || '')) return false;
    let end = index + length;
    while (end < text.length && !CLAUSE_SEP_RE.test(text[end]) && !SENTENCE_SEP_RE.test(text[end])) end += 1;
    return /\d/.test(text.slice(index + length, end));
  };
  const periodAt = (offset) => {
    const start = sentenceStart(offset);
    let period = 'current';
    let mark;
    PERIOD_MARK_RE.lastIndex = 0;
    const head = text.slice(start, offset);
    while ((mark = PERIOD_MARK_RE.exec(head)) !== null) {
      if (isComparisonMark(start + mark.index, mark[0].length)) continue;
      period = mark[0].startsWith('上') ? 'prev' : 'current';
    }
    return period;
  };
  // 数字有渲染记录时以所引事实的 role 定口径（prev_new / prev_prior / prev_total_projects 为上月，
  // 其余为本月）；没有渲染记录（纯文本、用例、HTML 正文）才看口径词。
  // 月11 attempt1 nextMonthForecast「明显低于上月的 741908 星，若 12 月出现更多 20 个非新秀…」的 20
  // 引的是本月 prior（f5），只看口径词会误判成上月。
  const PREV_ROLES = new Set(['prev_new', 'prev_prior', 'prev_total_projects']);
  const roleByOffset = new Map();
  if (item.path && Array.isArray(ctx.renderMap?.entries)) {
    let cursor = 0;
    for (const entry of ctx.renderMap.entries) {
      if (!entry || !entry.factId || String(entry.path || '') !== String(item.path)) continue;
      const entryText = String(entry.text === undefined || entry.text === null ? '' : entry.text);
      if (!entryText) continue;
      const index = text.indexOf(entryText, cursor);
      if (index < 0) continue;
      cursor = index + entryText.length;
      if (entry.role) roleByOffset.set(index, entry.role);
    }
  }
  const isPrev = (offset, valueOffset = offset) => {
    if (!prevKnown) return false;
    const role = roleByOffset.get(valueOffset);
    if (role) return PREV_ROLES.has(role);
    return periodAt(offset) === 'prev';
  };
  // 已逐项对过上月事实的匹配起点：「部分大于总项目」不再拿本月总项目重复核它们。
  const prevChecked = new Set();
  const checkPrevItem = (kind, value, quote, offset) => {
    prevChecked.add(offset);
    const expected = kind === 'new' ? prevNew : prevPrior;
    if (value !== expected) {
      push(quote, `上月${kind === 'new' ? '新秀' : '非新秀'}应为 ${expected}（prevMonthStats），实为 ${value}`);
    }
  };

  const comboOffsets = new Set();
  const collect = (patterns, kind) => {
    const values = [];
    let match;
    for (const re of patterns) {
      while ((match = re.exec(text)) !== null) {
        const value = Number(match[1]);
        if (!Number.isFinite(value)) continue;
        const valueOffset = match.index + match[0].search(/\d/);
        // 组合句里的两个数已在上面核过，这里不重复取。
        if (comboOffsets.has(valueOffset)) continue;
        const prevScope = isPrev(match.index, valueOffset);
        if (prevScope) checkPrevItem(kind, value, match[0], match.index);
        values.push({
          value,
          quote: match[0],
          index: match.index,
          sentence: sentenceStart(match.index),
          prev: prevScope,
        });
      }
    }
    return values.sort((left, right) => left.index - right.index);
  };

  if (Number.isFinite(total)) {
    // 组合句「A 个新秀之外还有 B 个非新秀」：两数位置记下，下面的成对核不再重复取这两个数，
    // 但其余句子的成对核照做（不因命中组合句而跳过）。
    const comboRe = /(\d+)\s*个(?:新项目|新秀)[^。；\n]{0,16}(?:之外|以外)[^。；\n]{0,8}(?:还有|另有)\s*(\d+)\s*个[^。；\n]{0,12}(?:之前已上榜|非新秀)/dg;
    let match;
    while ((match = comboRe.exec(text)) !== null) {
      const newCount = Number(match[1]);
      const priorCount = Number(match[2]);
      const newOffset = match.indices[1][0];
      const priorOffset = match.indices[2][0];
      comboOffsets.add(newOffset);
      comboOffsets.add(priorOffset);
      if (isPrev(match.index, newOffset) && isPrev(match.index, priorOffset)) {
        checkPrevItem('new', newCount, match[0], newOffset);
        checkPrevItem('prior', priorCount, match[0], priorOffset);
        if (newCount + priorCount !== prevTotal) {
          push(match[0], `新秀 ${newCount} + 非新秀 ${priorCount} = ${newCount + priorCount}，不等于上月总项目 ${prevTotal}`);
        }
      } else if (newCount + priorCount !== total) {
        push(match[0], `新秀 ${newCount} + 非新秀 ${priorCount} = ${newCount + priorCount}，不等于总项目 ${total}`);
      }
    }

    const newCounts = collect([
      /(\d+)\s*个\s*(?:新项目|新秀)/g,
      /(?<!非)(?:新项目|新秀)\s*(\d+)\s*个/g,
    ], 'new');
    const priorCounts = collect([
      /(?<![\d,.])(\d+)\s*个(?:项目)?\s*(?:本月|当月)?\s*(?:之前已上榜|非新秀)/g,
      /(?:之前已上榜|非新秀)[^。；\n]{0,12}(?<![\d,.])(\d+)\s*个/g,
    ], 'prior');

    // 全文第一对（与改动前一致）+ 每句各自的第一对。
    const pairs = [];
    if (newCounts.length > 0 && priorCounts.length > 0) pairs.push([newCounts[0], priorCounts[0]]);
    const sentences = new Set();
    for (const newItem of newCounts) {
      if (sentences.has(newItem.sentence)) continue;
      sentences.add(newItem.sentence);
      const priorItem = priorCounts.find(item => item.sentence === newItem.sentence);
      if (!priorItem) continue;
      if (pairs.some(([n, p]) => n === newItem && p === priorItem)) continue;
      pairs.push([newItem, priorItem]);
    }
    for (const [newItem, priorItem] of pairs) {
      const bothPrev = newItem.prev && priorItem.prev;
      const expected = bothPrev ? prevTotal : total;
      if (newItem.value + priorItem.value !== expected) {
        push(
          `${newItem.value} 个新秀，${priorItem.value} 个非新秀`,
          `新秀 ${newItem.value} + 非新秀 ${priorItem.value} = ${newItem.value + priorItem.value}，不等于${bothPrev ? '上月' : ''}总项目 ${expected}`
        );
      }
    }

    const tooLargeRe = /(\d+)\s*个(?:本月|当月)?\s*(?:新项目|新秀|之前已上榜|非新秀)/g;
    while ((match = tooLargeRe.exec(text)) !== null) {
      if (prevChecked.has(match.index)) continue;
      const value = Number(match[1]);
      if (value > total) push(match[0], `部分 ${value} 大于总项目 ${total}`);
    }

    const tooLargeReverseRe = /(?:新项目|新秀|之前已上榜|非新秀)\s*(\d+)\s*个/g;
    while ((match = tooLargeReverseRe.exec(text)) !== null) {
      if (prevChecked.has(match.index) || prevChecked.has(match.index - 1)) continue;
      const value = Number(match[1]);
      if (value > total) push(match[0], `部分 ${value} 大于总项目 ${total}`);
    }
  }

  if (Number.isFinite(prior)) {
    const priorRe = /(?<![\d,.])(\d+)\s*个(?:项目)?\s*(?:本月|当月)?\s*之前已上榜/g;
    const priorReverseRe = /(?:本月|当月)之前已上榜[^。；\n]{0,12}(?<![\d,.])(\d+)\s*个/g;
    let match;
    while ((match = priorRe.exec(text)) !== null) {
      const value = Number(match[1]);
      if (value !== prior) {
        push(match[0], `「本月之前已上榜」应为总项目 ${total} − 新秀 ${rookies} = ${prior}，实为 ${value}`);
      }
    }
    while ((match = priorReverseRe.exec(text)) !== null) {
      const value = Number(match[1]);
      if (value !== prior) {
        push(match[0], `「本月之前已上榜」应为总项目 ${total} − 新秀 ${rookies} = ${prior}，实为 ${value}`);
      }
    }
  }

  if (Number.isFinite(prev.projects) && Number.isFinite(prev.rookies)) {
    const prevAllRe = /上(?:个)?月(?:的)?\s*(\d+)\s*个(?:项目)?(?:全部|都)(?:为|是)新秀/g;
    let match;
    while ((match = prevAllRe.exec(text)) !== null) {
      const claimed = Number(match[1]);
      if (claimed === prev.projects && prev.rookies !== prev.projects) {
        push(match[0], `上月 ${claimed} 个项目并非全部为新秀：上月新秀为 ${prev.rookies}`);
      }
    }
  }
}

function checkInsights(ctx, doc) {
  const findings = [];
  const stats = ctx.brief?.stats || {};
  const metrics = ctx.metrics;

  for (const item of doc.strings) {
    const text = item.value;

    const aiMatch = /([0-9]+)\s*个(?:上榜)?项目中\s*([0-9]+)\s*个(?:为|与)?\s*AI/.exec(text);
    if (aiMatch && Number.isFinite(Number(stats.aiProjects))) {
      const claimed = Number(aiMatch[2]);
      if (claimed !== Number(stats.aiProjects)) {
        findings.push(makeFinding('B7', doc, {
          field: item.path,
          line: item.line,
          quote: aiMatch[0],
          message: `正文称 ${claimed} 个 AI 项目，stats.aiProjects=${stats.aiProjects}`,
        }));
      }
    }

    if (ctx.level === 'monthly' && metrics) {
      const totalRe = /去重\s*([0-9]+)\s*个项目/g;
      let totalMatch;
      while ((totalMatch = totalRe.exec(text)) !== null) {
        const claimed = Number(totalMatch[1]);
        if (claimed !== metrics.stats.totalProjects) {
          findings.push(makeFinding('B7', doc, {
            field: item.path,
            line: item.line,
            quote: totalMatch[0],
            message: `正文称去重 ${claimed} 个项目，日榜去重应为 ${metrics.stats.totalProjects}（J17）`,
          }));
        }
      }
      checkMonthlyCombinations(ctx, doc, item, findings);
    }
  }

  return findings;
}

function check(ctx, doc) {
  if (doc.kind === 'html') return checkHtml(ctx, doc);
  return checkInsights(ctx, doc);
}

module.exports = {
  id: 'B7',
  applies: (ctx, doc) => doc.role === 'html' || doc.role === 'insights',
  check,
};
