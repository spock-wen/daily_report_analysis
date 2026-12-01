'use strict';

/**
 * 站内读者链检查（只读、离线）：对一张已生成的正式页，逐条核它的站内链接。
 *
 * 判坏（任一命中即 bad）：
 *   - 仅FAIL链：目标路径含 .FAIL
 *   - 缺正式名：目标在 reports 根下不存在（例：12-01 日报链 W49 周报，当周未发布 → 404）
 *   - 红条：目标页正文带 FAIL 红条（与 readerPeriodHref 同一判据）
 *   - 越界：相对路径跳出 reports 根
 * 外站链接、页内锚点、mailto/javascript 不查。
 */

const fs = require('fs');
const nodePath = require('path');
const { hasReaderFailChrome } = require('../generator/report-nav');

const SITE_HOSTS = ['report.wenspock.site', 'report.wenspock.com'];

function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractHrefs(html) {
  const hrefs = [];
  const re = /<a\b[^>]*?\bhref\s*=\s*("([^"]*)"|'([^']*)')/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    const raw = match[2] != null ? match[2] : match[3];
    hrefs.push(decodeEntities(raw).trim());
  }
  return hrefs;
}

// 返回相对 reports 根的路径（'/' 分隔），外站/锚点返回 null，越界返回 { outside: true }
function siteTarget(href, pageRel) {
  if (!href || href.startsWith('#')) return null;
  if (/^(mailto|javascript|tel|data):/i.test(href)) return null;
  let pathPart;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) {
    let url;
    try {
      url = new URL(href, 'https://report.wenspock.site/');
    } catch (_) {
      return null;
    }
    if (!/^https?:$/.test(url.protocol) || !SITE_HOSTS.includes(url.hostname)) return null;
    pathPart = decodeURIComponent(url.pathname);
  } else {
    const clean = href.split('#')[0].split('?')[0];
    if (!clean) return null;
    pathPart = clean.startsWith('/')
      ? clean
      : nodePath.posix.join('/', nodePath.posix.dirname(pageRel), clean);
    pathPart = decodeURIComponent(pathPart);
  }
  const normalized = nodePath.posix.normalize(pathPart);
  if (!normalized.startsWith('/')) return { outside: true };
  let rel = normalized.replace(/^\/+/, '');
  if (rel.startsWith('..')) return { outside: true };
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  return { rel };
}

/**
 * @param {string} pagePath 已生成的页面文件（应在 reportsRoot 下）
 * @param {{ reportsRoot: string }} opts
 * @returns {{ page: string, links: Array<{href:string,target:string,bad:string[]}>, bad: Array<{href:string,target:string,bad:string[]}> }}
 */
function checkPageLinks(pagePath, opts = {}) {
  const reportsRoot = nodePath.resolve(opts.reportsRoot);
  const absPage = nodePath.resolve(pagePath);
  const pageRel = nodePath.relative(reportsRoot, absPage).split(nodePath.sep).join('/');
  const html = fs.readFileSync(absPage, 'utf8');
  const seen = new Map();
  for (const href of extractHrefs(html)) {
    const target = siteTarget(href, pageRel);
    if (!target) continue;
    const key = target.outside ? `outside:${href}` : target.rel;
    if (seen.has(key)) continue;
    const reasons = [];
    if (target.outside) {
      reasons.push('越界');
    } else {
      if (/\.FAIL(\.|$)/.test(target.rel)) reasons.push('仅FAIL链');
      const abs = nodePath.join(reportsRoot, target.rel);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        reasons.push('缺正式名');
      } else if (abs.endsWith('.html') && abs !== absPage && hasReaderFailChrome(fs.readFileSync(abs, 'utf8'))) {
        reasons.push('红条');
      }
    }
    seen.set(key, { href, target: target.outside ? '(越界)' : target.rel, bad: reasons });
  }
  const links = [...seen.values()];
  return { page: pageRel, links, bad: links.filter(link => link.bad.length > 0) };
}

function formatLinkReport(result) {
  const lines = [`站内链检查：${result.page} links=${result.links.length} bad=${result.bad.length}`];
  for (const item of result.bad) {
    lines.push(`BAD_LINK ${item.href} → ${item.target} [${item.bad.join(',')}]`);
  }
  return lines;
}

module.exports = {
  SITE_HOSTS,
  extractHrefs,
  siteTarget,
  checkPageLinks,
  formatLinkReport,
};
