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

// ─── 月报新秀 / 非新秀 口径判定（PR #50 第 3 轮） ───────────────────────────────
// 每个新秀 / 非新秀计数有两个互相独立的口径来源：
//   A. 渲染记录 role：数字由 {{f:role}} 渲染而来时，role 为 prev_new / prev_prior / prev_total_projects
//      即上月，new / prior / total_projects / recurring 即本月；没有渲染记录或 role 不属上述集合则无此来源。
//   B. 句中口径（读者看到的口径）：「上月 / 上个月」为上月，「本月 / 当月」为本月（「本月之前已上榜」里的
//      「本月」是分类名，不算口径词）。绑定方式只有两种：
//      - 比较参照：口径词紧跟在比较词（比 / 较 / 相比 / 对比 / 低于 / 高于 / 少于 / 多于 / 超过 / 不及 / 同比 / 环比；
//        第 4 轮补起点词「从 / 由」：「从上月的 208 个收缩至 134 个」的「上月」只管 208）
//        之后，或写成「与 / 和 / 跟 / 同 + 口径词 + 相比 / 比较 / 对比 / 相较 / 比」，如「比上月的 99 个新秀」
//        「低于上月的 741908 星」：它只绑定同一分句（，、；。等为界）里其后的第一个数字，即参照数本身，
//        其它数字一概不受它影响；同分句后面没有数字（「对比上月，新秀 100 个」「与上月相比，新秀 99 个」）
//        则什么都不绑。
//      - 范围口径词：其余口径词绑定同一句（。！？；换行为界）里它之后的数字，直到下一个范围口径词为止，
//        即每个数字取它前面同一句里最近的那个范围口径词。
//      - 月内分段词（上旬 / 中旬 / 下旬 / 月初 / 月中 / 月底 / 月末 / 首周 / 第 N 周 / 前 N 天）也是范围口径词，
//        口径为「月内分段」：这类数字是本月的一部分，不逐项对本月全月事实、不配对，只受 main 的检查；
//        引 prev_* 事实同样算冲突。
//      - 句中没有绑定到口径词的数字，读者按本月理解：句中口径 = 本月（与 main 默认一致）。
// 判定：句中口径为准。A 与句中口径不一致 → FAIL（口径冲突）；没有 A 时只用句中口径。
//       所以 role=prev_* 的数字必须写在「上月」口径下，否则冲突；role 只用来验证，从不替句子改口径。
// 上月口径的数字逐项对上月事实（prevMonthStats.rookies / priorProjects），成对时和要等于上月总项目；
// 本月口径的数字逐项对本月事实（rookiesCount / 总项目 − 新秀），成对和 = 本月总项目、单个不得大于本月总项目
// （后两条与 main 相同）。上月事实不全时上月口径一律按本月口径核。
// 下限：main 的每条新秀 / 非新秀 finding 原样算出，只有当它涉及的每个数字都是无冲突的上月口径、
// 且逐项等于上月事实（成对时和 = 上月总项目）才不报——也就是「上月数写对了」这一种。其余一律保留，
// 新版在此之上再加口径冲突、上月逐项核与逐句成对核，所以 main 拦的句子新版不会放行。
const PREV_COUNT_ROLES = new Set(['prev_new', 'prev_prior', 'prev_total_projects']);
const CURRENT_COUNT_ROLES = new Set(['new', 'prior', 'total_projects', 'recurring']);
const PERIOD_WORD_RE = /上(?:个)?月(?![初中底末])|(?:本|当)月(?!之前|以前|[初中底末])|上旬|中旬|下旬|(?:[上本当]月|\d+\s*月)?(?:月初|月中|月底|月末)|首周|第\s*[一二三四五1-5]\s*周|前\s*\d+\s*[天日]/g;
const COMPARATOR_RE = /(?:比|较|相比|对比|低于|高于|少于|多于|超过|不及|同比|环比|从|由)\s*$/;
const PAIRED_COMPARATOR_BEFORE_RE = /[与和跟同]\s*$/;
const PAIRED_COMPARATOR_AFTER_RE = /^\s*(?:相比|比较|对比|相较|比)/;
const SENTENCE_SEP_RE = /[。！？!?；;\n]/;
const CLAUSE_SEP_RE = /[，,、；;。！？!?\n]/;

function bindTextPeriods(text) {
  // 返回 Map<数字起点, 'prev' | 'current'>：每个数字在句中绑定到的口径词（没有则不在表里）。
  const bound = new Map();
  const numbers = [];
  const numberRe = /\d[\d,]*(?:\.\d+)?/g;
  let match;
  while ((match = numberRe.exec(text)) !== null) numbers.push(match.index);
  const words = [];
  PERIOD_WORD_RE.lastIndex = 0;
  while ((match = PERIOD_WORD_RE.exec(text)) !== null) {
    const period = /旬|月初|月中|月底|月末|周|[天日]$/.test(match[0]) ? 'partial'
      : (match[0].startsWith('上') ? 'prev' : 'current');
    const end = match.index + match[0].length;
    const before = text.slice(Math.max(0, match.index - 4), match.index);
    const comparison = COMPARATOR_RE.test(before)
      || (PAIRED_COMPARATOR_BEFORE_RE.test(before) && PAIRED_COMPARATOR_AFTER_RE.test(text.slice(end, end + 4)));
    words.push({ index: match.index, end, period, comparison });
  }
  const sentenceOf = (offset) => {
    let start = offset;
    while (start > 0 && !SENTENCE_SEP_RE.test(text[start - 1])) start -= 1;
    return start;
  };
  const referenceNumbers = new Map();
  for (const word of words) {
    if (!word.comparison) continue;
    let end = word.end;
    while (end < text.length && !CLAUSE_SEP_RE.test(text[end])) end += 1;
    const ref = numbers.find(offset => offset >= word.end && offset < end);
    if (ref !== undefined) referenceNumbers.set(ref, word.period);
  }
  for (const offset of numbers) {
    if (referenceNumbers.has(offset)) {
      bound.set(offset, referenceNumbers.get(offset));
      continue;
    }
    const start = sentenceOf(offset);
    let period = null;
    for (const word of words) {
      if (word.comparison || word.index < start || word.end > offset) continue;
      period = word.period;
    }
    if (period) bound.set(offset, period);
  }
  return bound;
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

  const prevNew = Number.isFinite(prev.rookies) ? prev.rookies : null;
  const prevPrior = Number.isFinite(prev.priorProjects)
    ? prev.priorProjects
    : (Number.isFinite(prev.projects) && prevNew !== null ? prev.projects - prevNew : null);
  const prevTotal = Number.isFinite(prev.projects) && prev.projects > 0 ? prev.projects : null;
  const prevKnown = prevNew !== null && prevPrior !== null && prevTotal !== null;

  // 来源 A：渲染记录 role（按 entry.text 在本字段里顺序定位）。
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
  // 来源 B：句中绑定口径词。
  const textPeriod = bindTextPeriods(text);
  const scopeCache = new Map();
  const scopeOf = (valueOffset) => {
    if (scopeCache.has(valueOffset)) return scopeCache.get(valueOffset);
    const role = roleByOffset.get(valueOffset);
    const fromRole = PREV_COUNT_ROLES.has(role) ? 'prev' : (CURRENT_COUNT_ROLES.has(role) ? 'current' : null);
    const fromText = textPeriod.get(valueOffset) || null;
    const textScope = fromText || 'current';
    const conflict = Boolean(fromRole && fromRole !== (textScope === 'partial' ? 'current' : textScope));
    const period = textScope === 'prev' && prevKnown ? 'prev' : (textScope === 'partial' ? 'partial' : 'current');
    const scope = { period, conflict, role, fromRole, fromText };
    scopeCache.set(valueOffset, scope);
    return scope;
  };
  const sentenceStart = (offset) => {
    let start = offset;
    while (start > 0 && !SENTENCE_SEP_RE.test(text[start - 1])) start -= 1;
    return start;
  };

  // 新秀 / 非新秀计数（按数字起点去重；「非新秀」不算新秀）。
  const mentions = new Map();
  const addMentions = (patterns, kind) => {
    for (const re of patterns) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(text)) !== null) {
        const value = Number(match[1]);
        if (!Number.isFinite(value)) continue;
        const valueOffset = match.index + match[0].search(/\d/);
        if (mentions.has(valueOffset)) continue;
        mentions.set(valueOffset, { kind, value, quote: match[0], valueOffset, sentence: sentenceStart(valueOffset) });
      }
    }
  };
  // 词在前时只绑定词后的第一个数字（PR #50 第 4 轮）：词与数字之间只许出现可选括注（「（重复上榜）」）、
  // 「项目 / 数 / 数量 / 总数」和连接词（为 / 达到 / 是 / 有 / 共 / 仅 / 约 / 合计 / 增至…），不跨数字、不跨逗号；
  // 数字后面要么是「个」，要么是分句 / 句子结束。「非新秀项目数为 20，另有 77 个…」绑定 20，不会跳到 77；
  // 「新秀中有 5 个进入前十」这类词后不是数量连接的，不当作新秀数。
  const BIND_AFTER = String.raw`(?:[（(][^（）()\d，,、；;。！？!?\n]{0,10}[）)])?\s*(?:项目)?(?:数量|总数|数)?\s*`
    + String.raw`(?:为|达到|达|是|有|共有|共|仅有|仅为|仅|只有|约|合计|增至|降至|减至)?\s*`
    + String.raw`(?<![\d,.])(\d+)(?![\d.])(?=\s*(?:个|[，,、；;。！？!?）)\n]|$))`;
  addMentions([
    /(?<![\d,.])(\d+)\s*个(?:项目)?\s*(?:本月|当月)?\s*(?:之前已上榜|非新秀)/g,
    new RegExp(String.raw`(?:之前已上榜|非新秀)` + BIND_AFTER, 'g'),
    // 严格绑定没命中时回落到 main 的 12 字窗口（PR #51 工程审 P1，PM 12:28 裁定），但窗口内不许有数字：
    // 「非新秀项目明显减少，只剩 35 个」「非新秀仅剩 23 个」照 main 取到 35 / 23，不比 main 少拦；
    // 「非新秀项目数为 20，另有 77 个」窗口过不了 20，仍不会跳到 77。严格绑定命中的数与回落取到的是同一个数（按起点去重）。
    /(?:之前已上榜|非新秀)[^。；\n\d]{0,12}(?<![\d,.])(\d+)\s*个/g,
  ], 'prior');
  addMentions([
    /(\d+)\s*个\s*(?:新项目|新秀)(?!精选)/g,
    new RegExp(String.raw`(?<!非)(?:新项目|新秀)(?!精选)` + BIND_AFTER, 'g'),
  ], 'new');
  const ordered = [...mentions.values()].sort((left, right) => left.valueOffset - right.valueOffset);
  const prevFact = kind => (kind === 'new' ? prevNew : prevPrior);
  const label = kind => (kind === 'new' ? '新秀' : '非新秀');

  // 1) 口径冲突。
  for (const mention of ordered) {
    const scope = scopeOf(mention.valueOffset);
    if (!scope.conflict) continue;
    const written = scope.fromText === 'prev' ? '句中写作上月'
      : (scope.fromText === 'partial' ? '句中写作月内分段' : (scope.fromText ? '句中写作本月' : '句中未写口径（按本月读）'));
    push(mention.quote, `口径冲突：${label(mention.kind)} ${mention.value} ${written}，所引事实 role=${scope.role}（${scope.fromRole === 'prev' ? '上月' : '本月'}）`);
  }
  // 1b) 其余由计数类事实渲染出的数字（总项目、重复上榜，及未被上面取数认作新秀 / 非新秀的数）同样两个来源比对：
  //     「非新秀较上月减少，仅 {{f9:prev_prior}} 个」里 35 没写上月口径，按本月读，与 role=prev_prior 冲突。
  for (const [offset, role] of roleByOffset) {
    if (mentions.has(offset) || !(PREV_COUNT_ROLES.has(role) || CURRENT_COUNT_ROLES.has(role))) continue;
    const scope = scopeOf(offset);
    if (!scope.conflict) continue;
    const value = (/^\d[\d,]*/.exec(text.slice(offset)) || [''])[0];
    const written = scope.fromText === 'prev' ? '句中写作上月'
      : (scope.fromText === 'partial' ? '句中写作月内分段' : (scope.fromText ? '句中写作本月' : '句中未写口径（按本月读）'));
    push(text.slice(offset, offset + value.length + 2), `口径冲突：数字 ${value} ${written}，所引事实 role=${role}（${scope.fromRole === 'prev' ? '上月' : '本月'}）`);
  }
  // 2) 逐项对事实：上月口径对 prevMonthStats，本月口径对本月新秀 / 非新秀。
  const currentFact = kind => (kind === 'new' ? rookies : prior);
  for (const mention of ordered) {
    if (scopeOf(mention.valueOffset).period === 'prev') {
      const expected = prevFact(mention.kind);
      if (mention.value !== expected) {
        push(mention.quote, `上月${label(mention.kind)}应为 ${expected}（prevMonthStats），实为 ${mention.value}`);
      }
      continue;
    }
    if (scopeOf(mention.valueOffset).period === 'partial') continue;
    const expected = currentFact(mention.kind);
    if (Number.isFinite(expected) && mention.value !== expected) {
      push(mention.quote, `本月${label(mention.kind)}应为 ${expected}（${mention.kind === 'new' ? 'rookiesCount' : '总项目 − 新秀'}），实为 ${mention.value}`);
    }
  }
  // 「上月数写对了」：无冲突的上月口径，且等于上月事实。main 的 finding 只有全部涉及数字都满足才不报。
  const correctPrev = (valueOffset) => {
    const mention = mentions.get(valueOffset);
    if (!mention) return false;
    const scope = scopeOf(valueOffset);
    return scope.period === 'prev' && !scope.conflict && mention.value === prevFact(mention.kind);
  };
  const exemptPair = (newOffset, priorOffset, sum) =>
    correctPrev(newOffset) && correctPrev(priorOffset) && sum === prevTotal
    && mentions.get(newOffset).kind === 'new' && mentions.get(priorOffset).kind === 'prior';

  if (Number.isFinite(total)) {
    // 3) main 原逻辑逐条复算（同样的正则、同样的取对方式、同样的消息），只按上面的条件豁免。
    const comboRe = /(\d+)\s*个(?:新项目|新秀)[^。；\n]{0,16}(?:之外|以外)[^。；\n]{0,8}(?:还有|另有)\s*(\d+)\s*个[^。；\n]{0,12}(?:之前已上榜|非新秀)/dg;
    let comboMatched = false;
    const comboOffsets = new Set();
    let match;
    while ((match = comboRe.exec(text)) !== null) {
      comboMatched = true;
      const newCount = Number(match[1]);
      const priorCount = Number(match[2]);
      const newOffset = match.indices[1][0];
      const priorOffset = match.indices[2][0];
      comboOffsets.add(newOffset);
      comboOffsets.add(priorOffset);
      const sum = newCount + priorCount;
      const bothPrev = scopeOf(newOffset).period === 'prev' && scopeOf(priorOffset).period === 'prev';
      if (sum !== total && !exemptPair(newOffset, priorOffset, sum)) {
        push(match[0], `新秀 ${newCount} + 非新秀 ${priorCount} = ${sum}，不等于总项目 ${total}`);
      }
      if (bothPrev && sum !== prevTotal) {
        push(match[0], `新秀 ${newCount} + 非新秀 ${priorCount} = ${sum}，不等于上月总项目 ${prevTotal}`);
      }
    }

    const mainCollect = (patterns) => {
      const values = [];
      for (const re of patterns) {
        re.lastIndex = 0;
        let found;
        while ((found = re.exec(text)) !== null) {
          const value = Number(found[1]);
          if (Number.isFinite(value)) values.push({ value, offset: found.index + found[0].search(/\d/) });
        }
      }
      return values;
    };
    if (!comboMatched) {
      // 第 4 轮（PM 裁定①，批准改 main 下限这一处）：「新秀 N 个」前补 (?<!非)，与上面取数同口径——
      // main 把「非新秀 20 个」里的「新秀」当新秀数，报「新秀 20 + 非新秀 20 = 40」，属 main 自身缺陷。
      // 只在两种读法都不等于总项目时才报：「非新秀 20 个，新秀 113 个」main 原读 20 + 113 = 133 放行，
      // 补 (?<!非) 后新秀读成 113，但 main 的非新秀取数会贪婪跨到 113，单用新读法反而误报 226；
      // 数字写错的同句仍由逐项核与逐句成对核拦下。
      const mainPrior = mainCollect([
        /(?<![\d,.])(\d+)\s*个(?:项目)?\s*(?:本月|当月)?\s*(?:之前已上榜|非新秀)/g,
        /(?:之前已上榜|非新秀)[^。；\n]{0,12}(?<![\d,.])(\d+)\s*个/g,
      ]);
      const mainNew = mainCollect([/(\d+)\s*个\s*(?:新项目|新秀)/g, /(?<!非)(?:新项目|新秀)\s*(\d+)\s*个/g]);
      const literalNew = mainCollect([/(\d+)\s*个\s*(?:新项目|新秀)/g, /(?:新项目|新秀)\s*(\d+)\s*个/g]);
      if (mainNew.length > 0 && mainPrior.length > 0) {
        const [n, p] = [mainNew[0], mainPrior[0]];
        const sum = n.value + p.value;
        const literalSum = literalNew.length > 0 ? literalNew[0].value + p.value : null;
        if (sum !== total && literalSum !== total && !exemptPair(n.offset, p.offset, sum)) {
          push(`${n.value} 个新秀，${p.value} 个非新秀`, `新秀 ${n.value} + 非新秀 ${p.value} = ${sum}，不等于总项目 ${total}`);
        }
      }
    }

    // 4) 逐句成对核（main 只核全文第一对）：每句第一个新秀与第一个非新秀，
    //    两个都是上月口径 → 和对上月总项目；两个都是本月口径 → 和对本月总项目；口径混用不配对（各自已逐项核）。
    const sentences = new Set();
    for (const mention of ordered) {
      if (mention.kind !== 'new' || comboOffsets.has(mention.valueOffset) || sentences.has(mention.sentence)) continue;
      sentences.add(mention.sentence);
      const partner = ordered.find(other => other.kind === 'prior' && other.sentence === mention.sentence
        && !comboOffsets.has(other.valueOffset));
      if (!partner) continue;
      const left = scopeOf(mention.valueOffset).period;
      const right = scopeOf(partner.valueOffset).period;
      if (left !== right || left === 'partial') continue;
      const expected = left === 'prev' ? prevTotal : total;
      const sum = mention.value + partner.value;
      if (sum !== expected) {
        push(
          `${mention.value} 个新秀，${partner.value} 个非新秀`,
          `新秀 ${mention.value} + 非新秀 ${partner.value} = ${sum}，不等于${left === 'prev' ? '上月' : ''}总项目 ${expected}`
        );
      }
    }

    // 5) main 的「部分大于总项目」：只豁免写对了的上月数。
    const tooLargeRe = /(\d+)\s*个(?:本月|当月)?\s*(?:新项目|新秀|之前已上榜|非新秀)/g;
    while ((match = tooLargeRe.exec(text)) !== null) {
      const value = Number(match[1]);
      if (value > total && !correctPrev(match.index)) push(match[0], `部分 ${value} 大于总项目 ${total}`);
    }

    const tooLargeReverseRe = /(?:新项目|新秀|之前已上榜|非新秀)\s*(\d+)\s*个/g;
    while ((match = tooLargeReverseRe.exec(text)) !== null) {
      const value = Number(match[1]);
      const valueOffset = match.index + match[0].search(/\d/);
      if (value > total && !correctPrev(valueOffset)) push(match[0], `部分 ${value} 大于总项目 ${total}`);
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
