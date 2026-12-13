import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

export type FiveOpinionSourceId = 'qiushi' | 'zjxc' | 'lifeweek' | 'liaowang' | 'yicai';

export interface FiveOpinionArticleDto {
  id: string;
  sourceId: FiveOpinionSourceId;
  sourceName: string;
  column: string;
  author: string;
  title: string;
  publishedAt: string;
  issueLabel: string;
  tier: 'offline_archive' | 'live_cache';
  summary: string;
  paragraphs: string[];
  cleanHtml?: string;
  keyTakeaways: string[];
  sourceUrl: string;
  method?: 'rss' | 'selector' | 'longest_div' | 'readability' | 'api';
  cachedAt: number;
}

export interface FiveChannelStatusDto {
  sourceId: FiveOpinionSourceId;
  sourceName: string;
  ok: boolean;
  fetchedCount: number;
  latencyMs: number;
}

interface SelectorsConfig {
  version: string;
  rateLimitsMs: Record<string, number>;
  alertRules: {
    minSuccessRate: number;
    minAvgContentLen: number;
    consecutiveFailureThreshold: number;
    windowHours: number;
  };
  sources: {
    qiushi: {
      rssFeeds: string[];
      fallbackPortalUrl: string;
      bodySelectors: string[];
    };
    zjxc: {
      listUrls: string[];
      articleUrlRegex: string;
      bodySelectors: string[];
    };
    lifeweek: {
      listApiTemplate: string;
      verifiedTagIds: Array<{ tagId: number; name: string }>;
      articleUrlTemplate: string;
      bodySelectors: string[];
    };
    liaowang: {
      entryUrls: string[];
      bodySelectors: string[];
    };
    yicai: {
      verifiedEndpoints: {
        yicaiLatest: string;
        cbnweekV5: string;
        dtYicaiList: string;
      };
      bodySelectors: string[];
    };
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.resolve(__dirname, '../config/opinions-selectors.json');

function loadSelectorsConfig(): SelectorsConfig {
  const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
  return JSON.parse(raw) as SelectorsConfig;
}

const SELECTORS_CONFIG = loadSelectorsConfig();

const DESKTOP_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const ALLOWED_FIVE_SOURCE_HOSTS = new Set<string>([
  'feed.quanwenrss.com',
  'quanwenrss.com',
  'www.qstheory.cn',
  'qstheory.cn',
  'zjnews.zjol.com.cn',
  'www.lifeweek.com.cn',
  'lifeweek.com.cn',
  'lw.xinhuanet.com',
  'lw.news.cn',
  'www.news.cn',
  'www.yicai.com',
  'api.cbnweek.com',
  'www.cbnweek.com',
  'dt.yicai.com',
]);

// ---------------------------------------------------------------------------
// Security & SSRF Guards
// ---------------------------------------------------------------------------

export function isPrivateOrDisallowedIp(ip: string): boolean {
  if (!net.isIP(ip)) return true;
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrDisallowedIp(normalized.slice(7));
  }
  if (normalized.includes(':')) {
    return normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd');
  }
  const parts = normalized.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export async function validatePublicArticleUrl(rawUrl: string): Promise<string | null> {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return null;
  }
  if (net.isIP(hostname)) {
    return isPrivateOrDisallowedIp(hostname) ? null : parsed.toString();
  }
  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records.length || records.some((r) => isPrivateOrDisallowedIp(r.address))) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeAllowlistedOpinionUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 600) return null;
  try {
    const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    const u = new URL(normalized);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    if (!ALLOWED_FIVE_SOURCE_HOSTS.has(u.hostname.toLowerCase())) return null;
    return u.toString();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Rate-Limited HTTP Client (src/lib/http.ts pattern)
// ---------------------------------------------------------------------------

const hostQueueTails = new Map<string, Promise<void>>();
const hostLastRequestAt = new Map<string, number>();

async function acquireHostSlot(hostname: string): Promise<void> {
  const minInterval = SELECTORS_CONFIG.rateLimitsMs[hostname] ?? 350;
  const prev = hostQueueTails.get(hostname) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  hostQueueTails.set(hostname, current);
  await prev;
  const elapsed = Date.now() - (hostLastRequestAt.get(hostname) ?? 0);
  if (elapsed < minInterval) {
    await new Promise((r) => setTimeout(r, minInterval - elapsed));
  }
  hostLastRequestAt.set(hostname, Date.now());
  release();
}

export function decodeBufferWithHtmlCharset(buf: ArrayBuffer, contentType?: string | null): string {
  const bytes = new Uint8Array(buf);
  const probeLen = Math.min(bytes.length, 4096);
  let asciiProbe = '';
  for (let i = 0; i < probeLen; i++) {
    asciiProbe += String.fromCharCode(bytes[i]);
  }
  const ctMatch = contentType?.match(/charset\s*=\s*["']?([a-zA-Z0-9_-]+)/i);
  const metaMatch = asciiProbe.match(/<meta[^>]+charset\s*=\s*["']?([a-zA-Z0-9_-]+)/i);
  const rawCharset = (ctMatch?.[1] || metaMatch?.[1] || 'utf-8').toLowerCase();
  const decoderLabel =
    rawCharset === 'gbk' || rawCharset === 'gb2312' || rawCharset === 'gb18030'
      ? 'gb18030'
      : 'utf-8';
  try {
    return new TextDecoder(decoderLabel, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

export async function rateLimitedFetchText(
  rawUrl: string,
  options: { timeoutMs?: number; accept?: string; requireAllowlist?: boolean } = {}
): Promise<{ ok: boolean; status: number; finalUrl: string; text: string; latencyMs: number; error?: string }> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const checked = options.requireAllowlist
    ? sanitizeAllowlistedOpinionUrl(rawUrl)
    : await validatePublicArticleUrl(rawUrl);
  if (!checked) {
    return { ok: false, status: 400, finalUrl: rawUrl, text: '', latencyMs: 0, error: 'URL rejected by policy' };
  }

  let currentUrl = checked;
  const t0 = Date.now();
  for (let hop = 0; hop < 4; hop++) {
    const parsedHost = new URL(currentUrl).hostname.toLowerCase();
    await acquireHostSlot(parsedHost);
    try {
      const resp = await fetch(currentUrl, {
        headers: {
          'User-Agent': DESKTOP_CHROME_UA,
          Accept:
            options.accept ||
            'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) {
          return {
            ok: false,
            status: 502,
            finalUrl: currentUrl,
            text: '',
            latencyMs: Date.now() - t0,
            error: 'Redirect without Location',
          };
        }
        const nextUrl = new URL(loc, currentUrl).toString();
        const validNext = options.requireAllowlist
          ? sanitizeAllowlistedOpinionUrl(nextUrl)
          : await validatePublicArticleUrl(nextUrl);
        if (!validNext) {
          return {
            ok: false,
            status: 400,
            finalUrl: currentUrl,
            text: '',
            latencyMs: Date.now() - t0,
            error: 'Blocked redirect target',
          };
        }
        currentUrl = validNext;
        continue;
      }
      const latencyMs = Date.now() - t0;
      if (!resp.ok) {
        return { ok: false, status: resp.status, finalUrl: currentUrl, text: '', latencyMs, error: `HTTP ${resp.status}` };
      }
      const buf = await resp.arrayBuffer();
      const text = decodeBufferWithHtmlCharset(buf, resp.headers.get('content-type'));
      return { ok: text.length > 50, status: resp.status, finalUrl: currentUrl, text, latencyMs };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        finalUrl: currentUrl,
        text: '',
        latencyMs: Date.now() - t0,
        error: err instanceof Error ? err.message : 'Fetch error',
      };
    }
  }
  return { ok: false, status: 508, finalUrl: currentUrl, text: '', latencyMs: Date.now() - t0, error: 'Too many redirects' };
}

// ---------------------------------------------------------------------------
// Text, Sanitization & 3-Layer Extractor (src/lib/extract.ts pattern)
// ---------------------------------------------------------------------------

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&emsp;/gi, ' ')
    .replace(/&ensp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ldquo;/gi, '“')
    .replace(/&rdquo;/gi, '”')
    .replace(/&lsquo;/gi, '‘')
    .replace(/&rsquo;/gi, '’')
    .replace(/&mdash;/gi, '—')
    .replace(/&middot;/gi, '·')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function extractMetaTag(html: string, keys: string[]): string {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re1 = new RegExp(
      `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']{1,300})["'][^>]*>`,
      'i'
    );
    const re2 = new RegExp(
      `<meta[^>]+content=["']([^"']{1,300})["'][^>]+(?:name|property)=["']${escaped}["'][^>]*>`,
      'i'
    );
    const m = html.match(re1) || html.match(re2);
    if (m?.[1]) {
      const val = decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim();
      if (val) return val;
    }
  }
  return '';
}

function sanitizeInlineWhitelistedHtml(rawInline: string, baseUrl = ''): string {
  const withoutScripts = rawInline
    .replace(/<(script|style|iframe|svg|canvas|video|audio|button|form)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(source|input|embed|object)[^>]*\/?>/gi, ' ');

  const tokens: string[] = [];
  const tagRe = /<(?:\/?(?:strong|b|em|i)\b[^>]*|img\b[^>]*\/?)>/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(withoutScripts)) !== null) {
    if (match.index > lastIdx) {
      const plain = decodeHtmlEntities(withoutScripts.slice(lastIdx, match.index).replace(/<[^>]+>/g, '')).replace(
        /\s+/g,
        ' '
      );
      if (plain) tokens.push(escapeHtml(plain));
    }
    const rawTagStr = match[0];
    if (/^<img\b/i.test(rawTagStr)) {
      const srcMatch = rawTagStr.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      const altMatch = rawTagStr.match(/\balt\s*=\s*["']([^"']*)["']/i);
      if (srcMatch?.[1]) {
        try {
          const abs = baseUrl ? new URL(srcMatch[1], baseUrl).toString() : srcMatch[1];
          const u = new URL(abs);
          if (u.protocol === 'https:' || u.protocol === 'http:') {
            const altVal = altMatch?.[1] ? escapeHtml(decodeHtmlEntities(altMatch[1]).trim().slice(0, 140)) : '';
            tokens.push(`<img src="${escapeHtml(u.toString())}" alt="${altVal}" />`);
          }
        } catch {}
      }
    } else {
      const isClose = rawTagStr.startsWith('</');
      const nameMatch = rawTagStr.match(/^<\/?([a-z]+)/i);
      const rawTag = (nameMatch?.[1] || '').toLowerCase();
      const normTag = rawTag === 'b' ? 'strong' : rawTag === 'i' ? 'em' : rawTag;
      if (normTag === 'strong' || normTag === 'em') {
        tokens.push(isClose ? `</${normTag}>` : `<${normTag}>`);
      }
    }
    lastIdx = tagRe.lastIndex;
  }
  if (lastIdx < withoutScripts.length) {
    const tail = decodeHtmlEntities(withoutScripts.slice(lastIdx).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ');
    if (tail) tokens.push(escapeHtml(tail));
  }
  return tokens.join('').replace(/\s+/g, ' ').trim();
}

export function dumpDomSnippet(html: string): string {
  if (!html) return '';
  const bodyIdx = html.search(/<body[\s>]/i);
  const sample = bodyIdx >= 0 ? html.slice(bodyIdx, bodyIdx + 1200) : html.slice(0, 1200);
  return sample
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

function findBalancedElementContent(html: string, openTagMatchIndex: number, tagName: string): string {
  const openTagEnd = html.indexOf('>', openTagMatchIndex);
  if (openTagEnd === -1) return '';
  const openRe = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  const closeRe = new RegExp(`</${tagName}\\s*>`, 'gi');
  let depth = 1;
  let pos = openTagEnd + 1;
  while (pos < html.length && depth > 0) {
    openRe.lastIndex = pos;
    closeRe.lastIndex = pos;
    const nextOpen = openRe.exec(html);
    const nextClose = closeRe.exec(html);
    if (!nextClose) return html.slice(openTagEnd + 1);
    if (nextOpen && nextOpen.index < nextClose.index) {
      depth += 1;
      pos = openRe.lastIndex;
    } else {
      depth -= 1;
      if (depth === 0) {
        return html.slice(openTagEnd + 1, nextClose.index);
      }
      pos = closeRe.lastIndex;
    }
  }
  return html.slice(openTagEnd + 1);
}

function matchSelectorFragment(cleanedHtml: string, selector: string): string | null {
  const trimmed = selector.trim();
  if (!trimmed) return null;

  // Handle compound Qiushi selector "section.container div.clipboard_text" -> check last segment then direct
  const parts = trimmed.split(/\s+/);
  const target = parts[parts.length - 1];

  if (target === 'article' || target === 'main') {
    const re = new RegExp(`<${target}\\b[^>]*>`, 'gi');
    const matches: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(cleanedHtml)) !== null) {
      const inner = findBalancedElementContent(cleanedHtml, m.index, target);
      if (inner.length > 200) matches.push(inner);
    }
    matches.sort((a, b) => b.length - a.length);
    return matches[0] || null;
  }

  if (target.startsWith('#')) {
    const idName = target.slice(1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<(div|section|span|article)\\b[^>]*\\bid\\s*=\\s*["']${idName}["'][^>]*>`, 'i');
    const m = re.exec(cleanedHtml);
    if (m) return findBalancedElementContent(cleanedHtml, m.index, m[1]);
    return null;
  }

  const wildcardMatch = target.match(/^\[class\*=['"]([^'"]+)['"]\]$/i);
  if (wildcardMatch) {
    const substr = wildcardMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<(div|section)\\b[^>]*\\bclass\\s*=\\s*["'][^"']*${substr}[^"']*["'][^>]*>`, 'gi');
    const candidates: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(cleanedHtml)) !== null) {
      const inner = findBalancedElementContent(cleanedHtml, m.index, m[1]);
      if (inner.length > 200) candidates.push(inner);
    }
    candidates.sort((a, b) => b.length - a.length);
    return candidates[0] || null;
  }

  const classMatch = target.match(/^(?:([a-z0-9]+))?\.([a-zA-Z0-9_-]+)$/i);
  if (classMatch) {
    const tag = classMatch[1] || 'div';
    const cls = classMatch[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(
      `<${tag}\\b[^>]*\\bclass\\s*=\\s*["'][^"']*\\b${cls}\\b[^"']*["'][^>]*>`,
      'gi'
    );
    const candidates: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(cleanedHtml)) !== null) {
      const inner = findBalancedElementContent(cleanedHtml, m.index, tag);
      if (inner.length > 150) candidates.push(inner);
    }
    candidates.sort((a, b) => b.length - a.length);
    return candidates[0] || null;
  }

  return null;
}

function findLongestDivFragment(cleanedHtml: string): string | null {
  const divRe = /<(div|section)\b[^>]*>/gi;
  let best = '';
  let bestScore = 0;
  let m: RegExpExecArray | null;
  let scanned = 0;
  while ((m = divRe.exec(cleanedHtml)) !== null && scanned < 200) {
    scanned += 1;
    const inner = findBalancedElementContent(cleanedHtml, m.index, m[1]);
    if (inner.length < 300 || inner.length > 120000) continue;
    const pCount = (inner.match(/<p[\s>]/gi) || []).length;
    const plainLen = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().length;
    const linkLen = [...inner.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].reduce((s, lm) => s + lm[1].length, 0);
    const linkDensity = plainLen > 0 ? linkLen / plainLen : 1;
    if (linkDensity > 0.45) continue;
    const score = plainLen * (1 + Math.min(pCount, 12) * 0.15);
    if (score > bestScore && pCount >= 2) {
      bestScore = score;
      best = inner;
    }
  }
  return best || null;
}

export function extractCleanArticleStructure(
  html: string,
  sourceUrl = '',
  customSelectors: string[] = []
): {
  title: string;
  author: string;
  publishDate: string;
  summary: string;
  cleanHtml: string;
  markdown: string;
  paragraphs: string[];
  method: 'selector' | 'longest_div' | 'readability';
} {
  if (!html) {
    return {
      title: '',
      author: '',
      publishDate: '',
      summary: '',
      cleanHtml: '',
      markdown: '',
      paragraphs: [],
      method: 'readability',
    };
  }

  const ogTitle = extractMetaTag(html, ['og:title', 'twitter:title']);
  const h1Match = html.match(/<h1[^>]*>([\s\S]{2,220}?)<\/h1>/i);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const titleCandidate =
    (h1Match ? decodeHtmlEntities(h1Match[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() : '') ||
    ogTitle ||
    (titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() : '');
  const title =
    titleCandidate.split(/\s*[-|_—–]\s*(?:求是|浙江新闻|潮新闻|三联|第一财经|瞭望|新华)/)[0]?.trim() ||
    titleCandidate;

  const author = extractMetaTag(html, ['author', 'article:author', 'byl']) || '权威媒体专栏';
  const rawPub =
    extractMetaTag(html, ['article:published_time', 'og:updated_time', 'pubdate', 'publishdate', 'date']) ||
    sourceUrl;
  const pubDateMatch =
    rawPub.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/) ||
    html.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  const publishDate = pubDateMatch
    ? `${pubDateMatch[1]}-${pubDateMatch[2].padStart(2, '0')}-${pubDateMatch[3].padStart(2, '0')}`
    : new Date().toISOString().slice(0, 10);

  // Layer 0: Strip boilerplate, nav, footer, scripts, styles, iframes, ads, recommendations
  const cleanedHtml = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<(script|style|noscript|iframe|svg|canvas|header|footer|nav|aside|form|video|audio|button|select|textarea)[^>]*>[\s\S]*?<\/\1>/gi,
      ' '
    )
    .replace(/<(input|source|embed|object|hr)[^>]*\/?>/gi, ' ')
    .replace(
      /<(div|section|ul|aside)[^>]+(?:id|class)=["'][^"']*(?:nav|menu|breadcrumb|header|footer|sidebar|advert|ad-box|ad_wrapper|banner|promo|related|recommend|comment|share|social|qrcode|paywall|buy-box|copyright|toolbar|read-more|hot-news|rank-list)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
      ' '
    );

  // Layer 1: Site-specific / semantic selectors
  const defaultSelectors = [
    ...customSelectors,
    'article',
    'main',
    'div.article-content',
    'div.acticle-content',
    'div.content',
    '#detailContent',
    '#detail',
    'div.clipboard_text',
    'div.m-txt',
    '#content',
  ];

  let targetFragment = '';
  let method: 'selector' | 'longest_div' | 'readability' = 'readability';
  for (const sel of defaultSelectors) {
    const matched = matchSelectorFragment(cleanedHtml, sel);
    if (matched && matched.replace(/<[^>]+>/g, '').trim().length >= 160) {
      targetFragment = matched;
      method = 'selector';
      break;
    }
  }

  // Layer 2: Longest density-filtered container
  if (!targetFragment) {
    const longest = findLongestDivFragment(cleanedHtml);
    if (longest) {
      targetFragment = longest;
      method = 'longest_div';
    }
  }

  // Layer 3: Full-document Readability fallback
  if (!targetFragment) {
    targetFragment = cleanedHtml;
    method = 'readability';
  }

  const noiseLineRe =
    /^(版权声明|免责声明|Copyright|ICP|备案|扫一扫|分享到|责编|责任编辑|点击查看更多|登录|注册|下载客户端|延伸阅读|相关推荐|点击关注|未经授权|转载须知|打开APP|扫码关注|广告|相关阅读|热门推荐|返回首页|上一篇|下一篇|版权所有|开通数字刊会员|来源[:：]?\s*$)/i;

  const paragraphs: string[] = [];
  const htmlBlocks: string[] = [];
  const mdBlocks: string[] = [];
  const plainSnippets: string[] = [];
  const seen = new Set<string>();

  const collectBlocks = (fragment: string, minParagraphLen: number) => {
    const blockRe = /<(h2|h3|h4|p|blockquote|ul|ol)[^>]*>([\s\S]*?)<\/\1>/gi;
    let m: RegExpExecArray | null;
    while ((m = blockRe.exec(fragment)) !== null && paragraphs.length < 180) {
      const rawTag = m[1].toLowerCase();
      const innerRaw = m[2];
      if (rawTag === 'ul' || rawTag === 'ol') {
        const listItems: string[] = [];
        const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
        let lm: RegExpExecArray | null;
        while ((lm = liRe.exec(innerRaw)) !== null) {
          const plainLi = decodeHtmlEntities(lm[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
          if (plainLi.length >= 4 && !noiseLineRe.test(plainLi) && !seen.has(plainLi)) {
            seen.add(plainLi);
            listItems.push(plainLi);
          }
        }
        if (listItems.length > 0) {
          const tag = rawTag === 'ol' ? 'ol' : 'ul';
          htmlBlocks.push(`<${tag}>${listItems.map((li) => `<li>${escapeHtml(li)}</li>`).join('')}</${tag}>`);
          listItems.forEach((li, idx) => {
            const prefix = tag === 'ol' ? `${idx + 1}. ` : '- ';
            mdBlocks.push(`${prefix}${li}`);
            paragraphs.push(`${prefix}${li}`);
            plainSnippets.push(li);
          });
        }
        continue;
      }

      const plain = decodeHtmlEntities(innerRaw.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      const minLen = rawTag === 'h2' || rawTag === 'h3' || rawTag === 'h4' ? 4 : minParagraphLen;
      if (plain.length < minLen || noiseLineRe.test(plain) || seen.has(plain)) {
        continue;
      }
      seen.add(plain);
      const inlineHtml = sanitizeInlineWhitelistedHtml(innerRaw, sourceUrl) || escapeHtml(plain);

      if (rawTag === 'h2' || rawTag === 'h4') {
        htmlBlocks.push(`<h2>${escapeHtml(plain)}</h2>`);
        mdBlocks.push(`## ${plain}`);
        paragraphs.push(`## ${plain}`);
      } else if (rawTag === 'h3') {
        htmlBlocks.push(`<h3>${escapeHtml(plain)}</h3>`);
        mdBlocks.push(`### ${plain}`);
        paragraphs.push(`## ${plain}`);
      } else if (rawTag === 'blockquote') {
        htmlBlocks.push(`<blockquote><p>${inlineHtml}</p></blockquote>`);
        mdBlocks.push(`> ${plain}`);
        paragraphs.push(`> ${plain}`);
        plainSnippets.push(plain);
      } else {
        htmlBlocks.push(`<p>${inlineHtml}</p>`);
        mdBlocks.push(plain);
        paragraphs.push(plain);
        plainSnippets.push(plain);
      }
    }
  };

  collectBlocks(targetFragment, 10);
  if (paragraphs.length < 3 && targetFragment !== cleanedHtml) {
    method = 'readability';
    collectBlocks(cleanedHtml, 14);
  }

  const summary = plainSnippets.join(' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return {
    title,
    author,
    publishDate,
    summary,
    cleanHtml: htmlBlocks.join('\n'),
    markdown: mdBlocks.join('\n\n'),
    paragraphs,
    method,
  };
}

// ---------------------------------------------------------------------------
// SQLite Extraction Logs, Daily Stats & Alert Evaluation (src/lib/db.ts pattern)
// ---------------------------------------------------------------------------

export function initOpinionsCollectorTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS opinions_extraction_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id TEXT NOT NULL,
      url TEXT NOT NULL,
      ok INTEGER NOT NULL,
      method TEXT NOT NULL,
      content_len INTEGER NOT NULL DEFAULT 0,
      status_code INTEGER NOT NULL DEFAULT 0,
      error_msg TEXT NOT NULL DEFAULT '',
      dom_snippet TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS opinions_daily_stats (
      stat_date TEXT NOT NULL,
      source_id TEXT NOT NULL,
      total_count INTEGER NOT NULL DEFAULT 0,
      ok_count INTEGER NOT NULL DEFAULT 0,
      avg_len REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (stat_date, source_id)
    );
    CREATE TABLE IF NOT EXISTS opinions_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_id TEXT NOT NULL,
      alert_type TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

export class OpinionsCollectorStore {
  private stmtInsertLog;
  private stmtAggregateDay;
  private stmtUpsertDaily;
  private stmtRecentLogs;
  private stmtFailureSamples;
  private stmtInsertAlert;

  constructor(private db: DatabaseSync) {
    initOpinionsCollectorTables(db);
    this.stmtInsertLog = db.prepare(
      `INSERT INTO opinions_extraction_logs
       (source_id, url, ok, method, content_len, status_code, error_msg, dom_snippet, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    this.stmtAggregateDay = db.prepare(
      `SELECT COUNT(*) AS total_count,
              SUM(ok) AS ok_count,
              AVG(CASE WHEN ok = 1 THEN content_len ELSE NULL END) AS avg_len
       FROM opinions_extraction_logs
       WHERE source_id = ? AND substr(created_at, 1, 10) = ?`
    );
    this.stmtUpsertDaily = db.prepare(
      `INSERT INTO opinions_daily_stats (stat_date, source_id, total_count, ok_count, avg_len, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(stat_date, source_id) DO UPDATE SET
         total_count = excluded.total_count,
         ok_count = excluded.ok_count,
         avg_len = excluded.avg_len,
         updated_at = excluded.updated_at`
    );
    this.stmtRecentLogs = db.prepare(
      `SELECT ok, content_len, method, error_msg, created_at
       FROM opinions_extraction_logs
       WHERE source_id = ?
       ORDER BY id DESC LIMIT 20`
    );
    this.stmtFailureSamples = db.prepare(
      `SELECT url, status_code, error_msg, dom_snippet, created_at
       FROM opinions_extraction_logs
       WHERE source_id = ? AND ok = 0
       ORDER BY id DESC LIMIT ?`
    );
    this.stmtInsertAlert = db.prepare(
      `INSERT INTO opinions_alerts (source_id, alert_type, detail, created_at) VALUES (?, ?, ?, ?)`
    );
  }

  logExtraction(params: {
    sourceId: string;
    url: string;
    ok: boolean;
    method: string;
    contentLen: number;
    statusCode: number;
    errorMsg?: string;
    domSnippet?: string;
  }): void {
    const nowIso = new Date().toISOString();
    this.stmtInsertLog.run(
      params.sourceId,
      params.url.slice(0, 500),
      params.ok ? 1 : 0,
      params.method,
      params.contentLen,
      params.statusCode,
      (params.errorMsg || '').slice(0, 300),
      params.ok ? '' : (params.domSnippet || '').slice(0, 500),
      nowIso
    );
    this.aggregateDaily(params.sourceId, nowIso.slice(0, 10));
  }

  aggregateDaily(sourceId: string, statDate: string): void {
    const row = this.stmtAggregateDay.get(sourceId, statDate) as
      | { total_count: number; ok_count: number | null; avg_len: number | null }
      | undefined;
    if (!row) return;
    this.stmtUpsertDaily.run(
      statDate,
      sourceId,
      row.total_count || 0,
      row.ok_count || 0,
      Number(row.avg_len || 0),
      new Date().toISOString()
    );
  }

  evaluateAlerts(sourceId: string): { triggered: boolean; reason?: string } {
    const recent = this.stmtRecentLogs.all(sourceId) as Array<{
      ok: number;
      content_len: number;
      error_msg: string;
    }>;
    if (recent.length === 0) return { triggered: false };

    let consecutiveFails = 0;
    for (const r of recent) {
      if (r.ok === 0) consecutiveFails += 1;
      else break;
    }

    const okRows = recent.filter((r) => r.ok === 1);
    const successRate = okRows.length / recent.length;
    const avgLen = okRows.length
      ? okRows.reduce((s, r) => s + r.content_len, 0) / okRows.length
      : 0;

    if (consecutiveFails >= SELECTORS_CONFIG.alertRules.consecutiveFailureThreshold) {
      const reason = `Consecutive failures: ${consecutiveFails}`;
      this.recordAlert(sourceId, 'consecutive_failure', reason);
      return { triggered: true, reason };
    }
    if (
      recent.length >= 5 &&
      successRate < SELECTORS_CONFIG.alertRules.minSuccessRate &&
      avgLen < SELECTORS_CONFIG.alertRules.minAvgContentLen
    ) {
      const reason = `Low success rate (${(successRate * 100).toFixed(0)}%) and avgLen (${Math.round(avgLen)})`;
      this.recordAlert(sourceId, 'degraded_extraction', reason);
      return { triggered: true, reason };
    }
    return { triggered: false };
  }

  getFailureSamples(sourceId: string, limit = 5) {
    return this.stmtFailureSamples.all(sourceId, limit);
  }

  recordAlert(sourceId: string, alertType: string, detail: string): void {
    this.stmtInsertAlert.run(sourceId, alertType, detail, new Date().toISOString());
  }
}

// ---------------------------------------------------------------------------
// 5-Source Collection & Extraction Handlers (fetch.ts / list.ts / diagnose.ts)
// ---------------------------------------------------------------------------

function formatCompactDate(raw: string): string | null {
  const m8 = raw.match(/(202[4-9])[-/.]?(\d{2})[-/.]?(\d{2})/);
  if (!m8) return null;
  const yyyy = m8[1];
  const mm = m8[2];
  const dd = m8[3];
  if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return null;
  return `${yyyy}-${mm}-${dd}`;
}

function classifyDtoTier(publishedAt: string): 'offline_archive' | 'live_cache' {
  return publishedAt < '2026-11-01' ? 'offline_archive' : 'live_cache';
}

function stripCdata(raw: string): string {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
}

function inferSourceFromUrl(url: string): FiveOpinionSourceId {
  const lower = url.toLowerCase();
  if (lower.includes('qstheory.cn') || lower.includes('quanwenrss.com')) return 'qiushi';
  if (lower.includes('zjol.com.cn')) return 'zjxc';
  if (lower.includes('lifeweek.com.cn')) return 'lifeweek';
  if (lower.includes('lw.xinhuanet.com') || lower.includes('lw.news.cn')) return 'liaowang';
  return 'yicai';
}

function getSourceSelectors(sourceId: FiveOpinionSourceId): string[] {
  switch (sourceId) {
    case 'qiushi':
      return SELECTORS_CONFIG.sources.qiushi.bodySelectors;
    case 'zjxc':
      return SELECTORS_CONFIG.sources.zjxc.bodySelectors;
    case 'lifeweek':
      return SELECTORS_CONFIG.sources.lifeweek.bodySelectors;
    case 'liaowang':
      return SELECTORS_CONFIG.sources.liaowang.bodySelectors;
    case 'yicai':
      return SELECTORS_CONFIG.sources.yicai.bodySelectors;
  }
}

export async function fetchAndExtractOpinionArticle(
  rawUrl: string,
  store?: OpinionsCollectorStore,
  explicitSourceId?: FiveOpinionSourceId
): Promise<{
  ok: boolean;
  sourceId: FiveOpinionSourceId;
  url: string;
  title: string;
  author: string;
  publishDate: string;
  summary: string;
  cleanHtml: string;
  markdown: string;
  paragraphs: string[];
  method: string;
  contentLen: number;
  error?: string;
}> {
  const safeUrl = sanitizeAllowlistedOpinionUrl(rawUrl);
  const sourceId = explicitSourceId || inferSourceFromUrl(rawUrl);
  if (!safeUrl) {
    return {
      ok: false,
      sourceId,
      url: rawUrl,
      title: '',
      author: '',
      publishDate: '',
      summary: '',
      cleanHtml: '',
      markdown: '',
      paragraphs: [],
      method: 'rejected',
      contentLen: 0,
      error: 'Unsupported or invalid source URL',
    };
  }

  // Lifeweek SSR pages embed preview/paywall in HTML; primary structured body is at /api/article/{id}
  if (sourceId === 'lifeweek') {
    const lwMatch = safeUrl.match(/lifeweek\.com\.cn\/article\/(\d+)/i);
    if (lwMatch) {
      const apiUrl = `https://www.lifeweek.com.cn/api/article/${lwMatch[1]}`;
      const apiRes = await rateLimitedFetchText(apiUrl, {
        timeoutMs: 10000,
        requireAllowlist: true,
        accept: 'application/json',
      });
      if (apiRes.ok) {
        try {
          const payload = JSON.parse(apiRes.text) as {
            model?: {
              title?: string;
              aritcleAuthors?: string;
              daodu?: string;
              content?: string;
              summary?: string;
              pubTime?: string;
            };
          };
          const m = payload?.model;
          if (m && (m.content || m.daodu)) {
            const rawDaodu = (m.daodu || '').trim();
            const rawContent = (m.content || '').trim();
            const combinedHtml =
              rawDaodu && !rawContent.includes(rawDaodu.slice(0, 24))
                ? `<article><blockquote><p>${rawDaodu}</p></blockquote>\n${rawContent}</article>`
                : `<article>${rawContent || `<p>${rawDaodu}</p>`}</article>`;
            const parsedApi = extractCleanArticleStructure(combinedHtml, safeUrl, ['article']);
            const plainLen = parsedApi.paragraphs.join('\n').replace(/\s+/g, '').length;
            const ok = parsedApi.paragraphs.length > 0 && plainLen >= 80;
            store?.logExtraction({
              sourceId: 'lifeweek',
              url: safeUrl,
              ok,
              method: 'api',
              contentLen: plainLen,
              statusCode: apiRes.status,
              errorMsg: ok ? '' : 'Lifeweek API content too short',
            });
            if (ok) {
              return {
                ok: true,
                sourceId: 'lifeweek',
                url: safeUrl,
                title: decodeHtmlEntities((m.title || parsedApi.title || '').trim()),
                author: decodeHtmlEntities((m.aritcleAuthors || '').trim()) || '三联专栏作者',
                publishDate: formatCompactDate(m.pubTime || '') || parsedApi.publishDate,
                summary: decodeHtmlEntities(
                  (m.summary || rawDaodu || parsedApi.summary || parsedApi.paragraphs[0] || '').trim()
                ).slice(0, 140),
                cleanHtml: parsedApi.cleanHtml,
                markdown: parsedApi.markdown,
                paragraphs: parsedApi.paragraphs,
                method: 'api',
                contentLen: plainLen,
              };
            }
          }
        } catch {}
      }
    }
  }

  const fetched = await rateLimitedFetchText(safeUrl, { timeoutMs: 12000, requireAllowlist: true });
  if (!fetched.ok) {
    store?.logExtraction({
      sourceId,
      url: safeUrl,
      ok: false,
      method: 'http',
      contentLen: 0,
      statusCode: fetched.status,
      errorMsg: fetched.error || `HTTP ${fetched.status}`,
    });
    store?.evaluateAlerts(sourceId);
    return {
      ok: false,
      sourceId,
      url: safeUrl,
      title: '',
      author: '',
      publishDate: '',
      summary: '',
      cleanHtml: '',
      markdown: '',
      paragraphs: [],
      method: 'http',
      contentLen: 0,
      error: fetched.error,
    };
  }

  const parsed = extractCleanArticleStructure(fetched.text, fetched.finalUrl, getSourceSelectors(sourceId));
  const plainLen = parsed.paragraphs.join('\n').replace(/\s+/g, '').length;
  const ok = parsed.paragraphs.length > 0 && plainLen >= 80;

  store?.logExtraction({
    sourceId,
    url: safeUrl,
    ok,
    method: parsed.method,
    contentLen: plainLen,
    statusCode: fetched.status,
    errorMsg: ok ? '' : 'Extracted content too short or empty',
    domSnippet: ok ? '' : dumpDomSnippet(fetched.text),
  });
  if (!ok) {
    store?.evaluateAlerts(sourceId);
  }

  return {
    ok,
    sourceId,
    url: fetched.finalUrl,
    title: parsed.title,
    author: parsed.author,
    publishDate: parsed.publishDate,
    summary: parsed.summary,
    cleanHtml: parsed.cleanHtml,
    markdown: parsed.markdown,
    paragraphs: parsed.paragraphs,
    method: parsed.method,
    contentLen: plainLen,
  };
}

export async function fetchFiveSourceList(
  store?: OpinionsCollectorStore
): Promise<{
  ok: boolean;
  syncedAt: number;
  articles: FiveOpinionArticleDto[];
  channelStatuses: FiveChannelStatusDto[];
}> {
  const now = Date.now();
  const collected: FiveOpinionArticleDto[] = [];
  const channelStatuses: FiveChannelStatusDto[] = [];
  const hydrationTargets: FiveOpinionArticleDto[] = [];

  // Run all 5 sources concurrently (with per-host rate limiting enforced inside rateLimitedFetchText)
  const [qiushiOutcome, zjxcOutcome, lifeweekOutcome, liaowangOutcome, yicaiOutcome] = await Promise.all([
    // 1. 《求是》（QuanwenRSS primary -> qstheory fallback）
    (async () => {
      const t0 = Date.now();
      const items: FiveOpinionArticleDto[] = [];
      const seenLinks = new Set<string>();
      for (const feedUrl of SELECTORS_CONFIG.sources.qiushi.rssFeeds) {
        const res = await rateLimitedFetchText(feedUrl, { timeoutMs: 8000, requireAllowlist: true });
        if (!res.ok || !res.text.includes('<item>')) continue;
        const itemRe = /<item>([\s\S]*?)<\/item>/gi;
        let m: RegExpExecArray | null;
        while ((m = itemRe.exec(res.text)) !== null && items.length < 12) {
          const block = m[1];
          const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
          const linkRaw = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '';
          const pubRaw = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '';
          const encodedRaw = block.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/i)?.[1] || '';
          const descRaw = block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '';

          const title = decodeHtmlEntities(stripCdata(titleRaw)).replace(/\s+/g, ' ').trim();
          const link = sanitizeAllowlistedOpinionUrl(stripCdata(linkRaw));
          if (!title || !link || seenLinks.has(link)) continue;
          seenLinks.add(link);

          let dateStr = formatCompactDate(link) || '2026-11-15';
          if (pubRaw) {
            const d = new Date(stripCdata(pubRaw));
            if (!Number.isNaN(d.getTime())) {
              dateStr = d.toISOString().slice(0, 10);
            }
          }

          const bodyHtml = stripCdata(encodedRaw || descRaw);
          const parsedBody = extractCleanArticleStructure(bodyHtml, link, SELECTORS_CONFIG.sources.qiushi.bodySelectors);
          const idHash = crypto.createHash('sha1').update(link).digest('hex').slice(0, 12);
          const plainLen = parsedBody.paragraphs.join('').length;

          store?.logExtraction({
            sourceId: 'qiushi',
            url: link,
            ok: parsedBody.paragraphs.length > 0,
            method: 'rss',
            contentLen: plainLen,
            statusCode: 200,
          });

          const colName = feedUrl.includes('-wp')
            ? '本刊编辑部 · 求是网评'
            : feedUrl.includes('-yc')
            ? '本刊编辑部 · 原创'
            : '本刊编辑部';

          items.push({
            id: `live-qiushi-${idHash}`,
            sourceId: 'qiushi',
            sourceName: '《求是》',
            column: colName,
            author: '本刊编辑部',
            title,
            publishedAt: dateStr,
            issueLabel: `${dateStr} 求是网`,
            tier: classifyDtoTier(dateStr),
            summary: parsedBody.summary || `${title}——《求是》官方评论文章。`,
            paragraphs: parsedBody.paragraphs,
            cleanHtml: parsedBody.cleanHtml,
            keyTakeaways: parsedBody.paragraphs.filter((p) => !p.startsWith('## ')).slice(0, 3).map((p) => p.slice(0, 90)),
            sourceUrl: link,
            method: 'rss',
            cachedAt: now,
          });
        }
        if (items.length >= 10) break;
      }

      // Direct qstheory fallback if RSS returned 0
      if (items.length === 0) {
        const homeRes = await rateLimitedFetchText(SELECTORS_CONFIG.sources.qiushi.fallbackPortalUrl, {
          timeoutMs: 8000,
          requireAllowlist: true,
        });
        if (homeRes.ok) {
          const linkRe = /<a[^>]+href="(https?:\/\/www\.qstheory\.cn\/(202[5-9]\d{4})\/[^"]+\/c\.html)"[^>]*>([\s\S]{4,160}?)<\/a>/gi;
          let m: RegExpExecArray | null;
          while ((m = linkRe.exec(homeRes.text)) !== null && items.length < 6) {
            const safe = sanitizeAllowlistedOpinionUrl(m[1]);
            const dateStr = formatCompactDate(m[2]) || '2026-11-15';
            const title = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
            if (!safe || title.length < 6 || seenLinks.has(safe)) continue;
            seenLinks.add(safe);
            const idHash = crypto.createHash('sha1').update(safe).digest('hex').slice(0, 12);
            const dto: FiveOpinionArticleDto = {
              id: `live-qiushi-${idHash}`,
              sourceId: 'qiushi',
              sourceName: '《求是》',
              column: '本刊编辑部',
              author: '本刊编辑部',
              title,
              publishedAt: dateStr,
              issueLabel: `${dateStr} 求是网`,
              tier: classifyDtoTier(dateStr),
              summary: `${title}——《求是》官方专栏。`,
              paragraphs: [],
              keyTakeaways: [],
              sourceUrl: safe,
              method: 'selector',
              cachedAt: now,
            };
            items.push(dto);
            hydrationTargets.push(dto);
          }
        }
      }
      return { items, ok: items.length > 0, latencyMs: Date.now() - t0 };
    })(),

    // 2. 浙江宣传 (zjnews.zjol.com.cn/zjxc/index_1.shtml)
    (async () => {
      const t0 = Date.now();
      const items: FiveOpinionArticleDto[] = [];
      const seen = new Set<string>();
      for (const listUrl of SELECTORS_CONFIG.sources.zjxc.listUrls) {
        const res = await rateLimitedFetchText(listUrl, { timeoutMs: 8000, requireAllowlist: true });
        if (!res.ok) continue;
        const re = /<a[^>]+href="([^"]*\/zjxc\/(202[5-9]\d{2})\/t(202[5-9]\d{4})_\d+\.shtml)"[^>]*>([\s\S]{4,180}?)<\/a>/gi;
        let m: RegExpExecArray | null;
        while ((m = re.exec(res.text)) !== null && items.length < 10) {
          const safe = sanitizeAllowlistedOpinionUrl(m[1]);
          const dateStr = formatCompactDate(m[3]) || '2026-11-01';
          const title = decodeHtmlEntities(m[4].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
          if (!safe || title.length < 5 || seen.has(safe)) continue;
          seen.add(safe);
          const dto: FiveOpinionArticleDto = {
            id: `live-zjxc-${m[3]}-${items.length}`,
            sourceId: 'zjxc',
            sourceName: '浙江宣传',
            column: '时评与思想专栏',
            author: '浙江宣传编辑部',
            title,
            publishedAt: dateStr,
            issueLabel: `${dateStr} 发布`,
            tier: classifyDtoTier(dateStr),
            summary: `${title}——中共浙江省委宣传部“浙江宣传”权威专栏。`,
            paragraphs: [],
            keyTakeaways: [],
            sourceUrl: safe,
            method: 'selector',
            cachedAt: now,
          };
          items.push(dto);
          if (items.length <= 5) hydrationTargets.push(dto);
        }
        if (items.length >= 10) break;
      }
      return { items, ok: items.length > 0, latencyMs: Date.now() - t0 };
    })(),

    // 3. 《三联生活周刊》 (tagId=5 专栏, 39 思想, 42 观察)
    (async () => {
      const t0 = Date.now();
      const items: FiveOpinionArticleDto[] = [];
      const seen = new Set<string>();
      for (const tagSpec of SELECTORS_CONFIG.sources.lifeweek.verifiedTagIds) {
        const apiUrl = SELECTORS_CONFIG.sources.lifeweek.listApiTemplate.replace('{tagId}', String(tagSpec.tagId));
        const res = await rateLimitedFetchText(apiUrl, { timeoutMs: 8000, requireAllowlist: true, accept: 'application/json' });
        if (!res.ok) continue;
        try {
          const parsed = JSON.parse(res.text) as {
            model?: {
              articleResponseList?: Array<{
                id?: number;
                title?: string;
                summary?: string;
                pubTime?: string;
                flag?: boolean;
                teacherList?: Array<{ name?: string }>;
              }>;
            };
          };
          const list = parsed?.model?.articleResponseList || [];
          // Sort non-paywalled (flag === false) first so readers get complete original full text
          const ordered = [...list].sort((a, b) => Number(Boolean(a.flag)) - Number(Boolean(b.flag)));
          for (const row of ordered) {
            if (!row.id || !row.title) continue;
            const artUrl = SELECTORS_CONFIG.sources.lifeweek.articleUrlTemplate.replace('{id}', String(row.id));
            if (seen.has(artUrl)) continue;
            seen.add(artUrl);
            const dateStr = formatCompactDate(row.pubTime || '') || '2026-11-15';
            const authorName = row.teacherList?.[0]?.name?.trim() || '三联专栏作者';
            const summaryText = decodeHtmlEntities((row.summary || '').trim());
            const dto: FiveOpinionArticleDto = {
              id: `live-lifeweek-${row.id}`,
              sourceId: 'lifeweek',
              sourceName: '《三联生活周刊》',
              column: `卷首语 · ${tagSpec.name}`,
              author: authorName,
              title: decodeHtmlEntities(row.title.trim()),
              publishedAt: dateStr,
              issueLabel: `${dateStr} 三联·${tagSpec.name}`,
              tier: classifyDtoTier(dateStr),
              summary: summaryText || `${row.title}——《三联生活周刊》${tagSpec.name}栏目。`,
              paragraphs: summaryText ? [summaryText] : [],
              keyTakeaways: [],
              sourceUrl: artUrl,
              method: 'api',
              cachedAt: now,
            };
            items.push(dto);
            if (hydrationTargets.filter((x) => x.sourceId === 'lifeweek').length < 3) {
              hydrationTargets.push(dto);
            }
            if (items.length >= 10) break;
          }
        } catch {}
        if (items.length >= 10) break;
      }
      return { items, ok: items.length > 0, latencyMs: Date.now() - t0 };
    })(),

    // 4. 《瞭望》新闻周刊 · 瞭望评 (sp2.htm text commentary + lw.news.cn homepage)
    (async () => {
      const t0 = Date.now();
      const items: FiveOpinionArticleDto[] = [];
      const seen = new Set<string>();
      for (const entryUrl of SELECTORS_CONFIG.sources.liaowang.entryUrls) {
        const res = await rateLimitedFetchText(entryUrl, { timeoutMs: 8000, requireAllowlist: true });
        if (!res.ok) continue;
        const baseOrigin = new URL(res.finalUrl).origin;
        const artRe = /<a[^>]+href="([^"]*(202[5-9]\d{4})\/[^"]+\/c\.html)"[^>]*>([\s\S]{4,160}?)<\/a>/gi;
        let m: RegExpExecArray | null;
        while ((m = artRe.exec(res.text)) !== null && items.length < 10) {
          const abs = m[1].startsWith('http') ? m[1] : `${baseOrigin}/${m[1].replace(/^\/+/, '')}`;
          const safe = sanitizeAllowlistedOpinionUrl(abs);
          const title = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
          if (!safe || title.length < 6 || /^第\d+期/.test(title) || seen.has(safe)) continue;
          if (!entryUrl.includes('sp2') && !/(评|访谈|随笔|观察)/.test(title)) continue;
          seen.add(safe);
          const dateStr = formatCompactDate(m[2]) || '2026-11-20';
          const dto: FiveOpinionArticleDto = {
            id: `live-lw-${m[2]}-${items.length}`,
            sourceId: 'liaowang',
            sourceName: '《瞭望》新闻周刊',
            column: '瞭望评',
            author: '瞭望评论员',
            title,
            publishedAt: dateStr,
            issueLabel: `${dateStr} 瞭望评`,
            tier: classifyDtoTier(dateStr),
            summary: `${title}——新华社《瞭望》新闻周刊“瞭望评”专栏。`,
            paragraphs: [],
            keyTakeaways: [],
            sourceUrl: safe,
            method: 'selector',
            cachedAt: now,
          };
          items.push(dto);
          if (items.length <= 4) hydrationTargets.push(dto);
        }
        if (items.length >= 6) break;
      }
      return { items, ok: items.length > 0, latencyMs: Date.now() - t0 };
    })(),

    // 5. 《第一财经》 · 编者按与商业评论 (yicai ajax + cbnweek v5 + dt.yicai)
    (async () => {
      const t0 = Date.now();
      const items: FiveOpinionArticleDto[] = [];
      const seen = new Set<string>();

      const [ycRes1, ycRes2, cbnRes, dtRes] = await Promise.all([
        rateLimitedFetchText(SELECTORS_CONFIG.sources.yicai.verifiedEndpoints.yicaiLatest, {
          timeoutMs: 7000,
          requireAllowlist: true,
          accept: 'application/json',
        }),
        rateLimitedFetchText('https://www.yicai.com/api/ajax/getlatest?page=2&pagesize=80', {
          timeoutMs: 7000,
          requireAllowlist: true,
          accept: 'application/json',
        }),
        rateLimitedFetchText(SELECTORS_CONFIG.sources.yicai.verifiedEndpoints.cbnweekV5, {
          timeoutMs: 7000,
          requireAllowlist: true,
          accept: 'application/json',
        }),
        rateLimitedFetchText(SELECTORS_CONFIG.sources.yicai.verifiedEndpoints.dtYicaiList, {
          timeoutMs: 7000,
          requireAllowlist: true,
          accept: 'application/json',
        }),
      ]);

      // 5a. Yicai editorial / commentary / /news/ items
      for (const ycRes of [ycRes1, ycRes2]) {
        if (!ycRes.ok) continue;
        try {
          const rows = JSON.parse(ycRes.text) as Array<{
            NewsTitle?: string;
            CreateDate?: string;
            url?: string;
            ChannelName?: string;
            NewsNotes?: string;
            NewsAuthor?: string;
          }>;
          if (!Array.isArray(rows)) continue;
          for (const row of rows) {
            const title = (row.NewsTitle || '').trim();
            const ch = (row.ChannelName || '').trim();
            const combined = `${ch} ${title}`;
            const rawPath = row.url || '';
            if (!title || rawPath.includes('/video/') || rawPath.includes('/brief/')) continue;
            if (/地震|天气|降雨|台风|快讯/.test(title)) continue;
            if (!/(编者按|一财社论|社论|壹快评|评论|观点|洞察|商论|专栏|深度)/.test(combined)) continue;
            const safe = sanitizeAllowlistedOpinionUrl(
              rawPath.startsWith('http') ? rawPath : `https://www.yicai.com${rawPath}`
            );
            if (!safe || seen.has(safe)) continue;
            seen.add(safe);
            const dateStr = formatCompactDate(row.CreateDate || '') || '2026-12-01';
            const notes = decodeHtmlEntities((row.NewsNotes || '').replace(/<[^>]+>/g, '').trim());
            const dto: FiveOpinionArticleDto = {
              id: `live-yicai-${safe.replace(/\D/g, '').slice(-10) || items.length}`,
              sourceId: 'yicai',
              sourceName: '《第一财经》',
              column: /编者按/.test(combined) ? '编者按' : /社论/.test(combined) ? '一财社论' : '商业评论',
              author: (row.NewsAuthor || '').trim() || '第一财经评论员',
              title,
              publishedAt: dateStr,
              issueLabel: `${dateStr} ${ch || '商业评论'}`,
              tier: classifyDtoTier(dateStr),
              summary: notes || `${title}——《第一财经》编者按与商业评论。`,
              paragraphs: notes ? [notes] : [],
              keyTakeaways: [],
              sourceUrl: safe,
              method: 'api',
              cachedAt: now,
            };
            items.push(dto);
            if (hydrationTargets.filter((x) => x.sourceId === 'yicai').length < 4) {
              hydrationTargets.push(dto);
            }
            if (items.length >= 6) break;
          }
        } catch {}
      }

      // 5b. CBNWeek v5 (first_page_infos verified live)
      if (cbnRes.ok && items.length < 10) {
        try {
          const parsed = JSON.parse(cbnRes.text) as {
            code?: number;
            data?: Array<{
              data?: Array<{
                id?: number;
                title?: string;
                display_time?: string;
                magazine?: { name?: string; description?: string };
              }>;
            }>;
          };
          for (const group of parsed.data || []) {
            for (const entry of group.data || []) {
              if (!entry.id || !entry.title || items.length >= 10) break;
              const webUrl = `https://www.cbnweek.com/#/article_detail/${entry.id}`;
              if (seen.has(webUrl)) continue;
              seen.add(webUrl);
              const dateStr = formatCompactDate(entry.display_time || '') || '2026-12-01';
              items.push({
                id: `live-cbnweek-${entry.id}`,
                sourceId: 'yicai',
                sourceName: '《第一财经》',
                column: entry.magazine?.name || '商业评论 · YiMagazine',
                author: '第一财经YiMagazine',
                title: entry.title.trim(),
                publishedAt: dateStr,
                issueLabel: `${dateStr} 第一财经杂志`,
                tier: classifyDtoTier(dateStr),
                summary: entry.magazine?.description || `${entry.title.trim()}——第一财经商业评论精选。`,
                paragraphs: [],
                keyTakeaways: [],
                sourceUrl: webUrl,
                method: 'api',
                cachedAt: now,
              });
            }
          }
        } catch {}
      }

      // 5c. DT Yicai (dt.yicai.com/api/getNewsList verified live)
      if (dtRes.ok && items.length < 12) {
        try {
          const parsed = JSON.parse(dtRes.text) as {
            errno?: number;
            data?: {
              data?: Array<{
                newsid?: number;
                newstitle?: string;
                newsnotes?: string;
                creatername?: string;
                lastdate?: string;
                createdate?: string;
              }>;
            };
          };
          for (const row of parsed.data?.data || []) {
            if (!row.newsid || !row.newstitle || items.length >= 12) break;
            const artUrl = `https://dt.yicai.com/news/${row.newsid}.html`;
            if (seen.has(artUrl)) continue;
            seen.add(artUrl);
            const dateStr = formatCompactDate(row.lastdate || row.createdate || '') || '2025-03-05';
            const notes = decodeHtmlEntities((row.newsnotes || '').trim());
            const dto: FiveOpinionArticleDto = {
              id: `live-dtyicai-${row.newsid}`,
              sourceId: 'yicai',
              sourceName: '《第一财经》',
              column: 'DT商业评论',
              author: (row.creatername || '').trim() || 'DT商业观察',
              title: row.newstitle.trim(),
              publishedAt: dateStr,
              issueLabel: `${dateStr} DT商业观察`,
              tier: classifyDtoTier(dateStr),
              summary: notes || `${row.newstitle.trim()}——第一财经DT商业观察。`,
              paragraphs: notes ? [notes] : [],
              keyTakeaways: [],
              sourceUrl: artUrl,
              method: 'api',
              cachedAt: now,
            };
            items.push(dto);
          }
        } catch {}
      }

      return { items, ok: items.length > 0, latencyMs: Date.now() - t0 };
    })(),
  ]);

  const outcomes: Array<{ id: FiveOpinionSourceId; name: string; res: { items: FiveOpinionArticleDto[]; ok: boolean; latencyMs: number } }> = [
    { id: 'qiushi', name: '《求是》本刊编辑部', res: qiushiOutcome },
    { id: 'zjxc', name: '浙江宣传', res: zjxcOutcome },
    { id: 'lifeweek', name: '《三联生活周刊》专栏', res: lifeweekOutcome },
    { id: 'liaowang', name: '《瞭望》瞭望评', res: liaowangOutcome },
    { id: 'yicai', name: '《第一财经》评论', res: yicaiOutcome },
  ];

  for (const out of outcomes) {
    collected.push(...out.res.items);
    channelStatuses.push({
      sourceId: out.id,
      sourceName: out.name,
      ok: out.res.ok,
      fetchedCount: out.res.items.length,
      latencyMs: out.res.latencyMs,
    });
  }

  // Hydrate full clean original articles for the top previews across the 5 sources
  if (hydrationTargets.length > 0) {
    const hydrated = await Promise.allSettled(
      hydrationTargets.map((target) => fetchAndExtractOpinionArticle(target.sourceUrl, store, target.sourceId))
    );
    hydrated.forEach((hRes, idx) => {
      if (hRes.status !== 'fulfilled' || !hRes.value.ok) return;
      const target = hydrationTargets[idx];
      const extracted = hRes.value;
      if (extracted.paragraphs.length > 0) {
        target.paragraphs = extracted.paragraphs;
        target.cleanHtml = extracted.cleanHtml;
        target.method = extracted.method as FiveOpinionArticleDto['method'];
        if (extracted.summary) target.summary = extracted.summary;
        target.keyTakeaways = extracted.paragraphs
          .filter((p) => !p.startsWith('## '))
          .slice(0, 3)
          .map((p) => p.slice(0, 90));
      }
    });
  }

  return {
    ok: channelStatuses.some((c) => c.ok),
    syncedAt: now,
    articles: collected,
    channelStatuses,
  };
}

export function diagnoseOpinionSource(store: OpinionsCollectorStore, sourceId: FiveOpinionSourceId) {
  const alertCheck = store.evaluateAlerts(sourceId);
  const failures = store.getFailureSamples(sourceId, 5);
  return {
    ok: true,
    sourceId,
    alert: alertCheck,
    recentFailures: failures,
  };
}
