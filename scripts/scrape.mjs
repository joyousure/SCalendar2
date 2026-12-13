import fs from 'node:fs';
import path from 'node:path';

const OUTPUT_PATH = 'public/data/opinions.json';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const HEAD_NOISE =
  /^(?:来源|作者|原标题|发表于|发布时间|发布|更新|责编|编辑|校对|排版|图源|图片来源|新华社发|视觉中国|字体大小|朗读|Title:|URL Source:|Published Time:|Markdown Content:|首页\s*>|言论\s*>|社论\s*>|微信扫一扫|分享到)[:：]?/i;

const TAIL_STOP =
  /(?:责任编辑|【纠错】|【责任编辑|此内容为第一财经原创|第一财经广告合作|新报业媒体有限公司版权所有|MDDI\s*\(P\)|MCI\s*\(P\)|早报俱乐部|订阅热线|早报广告联系|新闻热线|提醒：新加坡网络业者|在中国的用户请游览|延伸阅读|相关推荐|相关阅读|相关新闻|热门文章|阅读下一篇|上一篇[:：]|下一篇[:：]|未经授权.*禁止转载|扫一扫.*关注|开通数字刊会员|下载三联中读|版权声明)/i;

const ANTI_BOT_RE =
  /(?:请开启\s*JavaScript|Access\s+Denied|Cloudflare|Just\s+a\s+moment|403\s+Forbidden|安全验证|请输入验证码|行为验证)/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const jitterSleep = () => sleep(300 + Math.floor(Math.random() * 500));

function normalizeUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    u.protocol = 'https:';
    u.search = '';
    u.hash = '';
    return u.href.replace(/\/+$/, '');
  } catch {
    return String(rawUrl || '').trim();
  }
}

function normalizeTitleKey(rawTitle) {
  return String(rawTitle || '')
    .replace(/^(?:早报社论|社论|【?瞭望评】?|一财社论|编者按|浙江宣传|卷首语|专栏|新华网评)[:：\s]*/i, '')
    .replace(/[\s\-—:：·,，.。!！?？“”"‘’'《》()（）[\]【】、/|｜]+/g, '')
    .trim()
    .toLowerCase();
}

function deterministicId(sourceId, title) {
  const key = `${sourceId}:${normalizeTitleKey(title) || String(title || '').trim()}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${sourceId}-${(hash >>> 0).toString(36)}`;
}

function decodeHtmlEntities(str) {
  const map = {
    '&nbsp;': ' ',
    '&quot;': '"',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&ldquo;': '“',
    '&rdquo;': '”',
    '&lsquo;': '‘',
    '&rsquo;': '’',
    '&mdash;': '—',
    '&ndash;': '–',
    '&hellip;': '…',
    '&middot;': '·',
  };
  return String(str || '')
    .replace(
      /&(?:nbsp|quot|amp|lt|gt|ldquo|rdquo|lsquo|rsquo|mdash|ndash|hellip|middot);/gi,
      (m) => map[m.toLowerCase()] || ' '
    )
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(Number(dec));
      } catch {
        return '';
      }
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    });
}

function decodeBuffer(buf, contentType) {
  const headLen = Math.min(buf.length, 2400);
  let headAscii = '';
  for (let i = 0; i < headLen; i += 1) {
    const b = buf[i];
    headAscii += b >= 32 && b < 127 ? String.fromCharCode(b) : ' ';
  }
  const m = `${String(contentType || '')} ${headAscii}`.match(/charset=["']?\s*([a-z0-9_-]+)/i);
  const declared = m?.[1]?.toLowerCase() || '';
  const wantsGb = declared === 'gbk' || declared === 'gb2312' || declared === 'gb18030';
  const decodeWith = (enc) => {
    try {
      return new TextDecoder(enc, { fatal: false }).decode(buf);
    } catch {
      return new TextDecoder('utf-8').decode(buf);
    }
  };
  if (wantsGb) return decodeWith('gb18030');
  const utf8Text = decodeWith('utf-8');
  const utf8Bad = (utf8Text.slice(0, 4000).match(/\uFFFD/g) || []).length;
  if (utf8Bad >= 4) {
    const gbText = decodeWith('gb18030');
    const gbBad = (gbText.slice(0, 4000).match(/\uFFFD/g) || []).length;
    if (gbBad < utf8Bad) return gbText;
  }
  return utf8Text;
}

function formatYmdFromDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeDate(rawVal, rawHtml, url) {
  if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
    if (typeof rawVal === 'number' || /^\d{10,13}$/.test(String(rawVal))) {
      const ms = Number(rawVal) < 1e12 ? Number(rawVal) * 1000 : Number(rawVal);
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return formatYmdFromDate(d);
    }
    const strMatch = String(rawVal).match(/(20\d{2})[-/年.](\d{1,2})[-/月.](\d{1,2})/);
    if (strMatch) {
      return `${strMatch[1]}-${strMatch[2].padStart(2, '0')}-${strMatch[3].padStart(2, '0')}`;
    }
  }
  const metaMatch = String(rawHtml || '').match(
    /(?:article:published_time|pubdate|publishdate)["']?\s*(?:content|datetime)=["'](\d{4}-\d{2}-\d{2})/i
  );
  if (metaMatch) return metaMatch[1];
  const urlMatch =
    String(url || '').match(/story(\d{4})(\d{2})(\d{2})-/i) ||
    String(url || '').match(/\/(\d{4})[-/](\d{2})[-/](\d{2})\//) ||
    String(url || '').match(/\/(\d{4})(\d{2})(\d{2})\//);
  if (urlMatch) return `${urlMatch[1]}-${urlMatch[2]}-${urlMatch[3]}`;
  return formatYmdFromDate(new Date());
}

function stripJsonpSafe(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return JSON.parse(trimmed);
  }
  const clean = trimmed.replace(/^[a-zA-Z0-9_$.]+\(/, '').replace(/\);?\s*$/, '');
  if (clean.startsWith('{') || clean.startsWith('[')) {
    return JSON.parse(clean);
  }
  return null;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanTextToParagraphs(raw, isMarkdown = false, sourceId = '') {
  let text = String(raw || '');
  if (!isMarkdown) {
    text = text
      .replace(
        /<(?:h[1-4]|div|section)[^>]*>\s*(?:延伸阅读|相关新闻|相关推荐|早报俱乐部|新报业媒体有限公司版权所有)[\s\S]*$/i,
        ''
      )
      .replace(
        /<(script|style|nav|header|footer|aside|noscript|iframe|svg|figure|figcaption|form|button)\b[^>]*>[\s\S]*?<\/\1>/gi,
        '\n'
      )
      .replace(
        /<(div|section|ul)\b[^>]*class=["'][^"']*(?:share|qr|qrcode|ewm|copyright|footer|recommend|related|sidebar|nav)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
        '\n'
      )
      .replace(/<\/(p|div|h1|h2|h3|h4|blockquote|li|tr)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '');
  }
  const lines = decodeHtmlEntities(text).split(/\r?\n/);
  const paragraphs = [];
  const seen = new Set();

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^[-*•]?\s*\[[^\]]+\]\(https?:\/\/[^)]+\)$/.test(trimmed)) break;
    if (/^#{1,3}\s*(?:延伸阅读|相关新闻|相关推荐|热门|最新|言论)/.test(trimmed)) break;
    const t = trimmed
      .replace(/^[#>*\-\s]+/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
    if (!t) continue;
    if (TAIL_STOP.test(t)) break;
    if (paragraphs.length < 4 && t.length < 65 && HEAD_NOISE.test(t)) continue;
    if (t.length >= 12 && !seen.has(t)) {
      seen.add(t);
      paragraphs.push(t);
    }
  }

  // Front 400-char dedup on Qiushi so repeated abstract/highlight lead paragraphs do not duplicate
  if (sourceId === 'qiushi' && paragraphs.length >= 3) {
    const deduped = [paragraphs[0]];
    let frontJoined = paragraphs[0].slice(0, 400);
    for (let i = 1; i < paragraphs.length; i += 1) {
      const p = paragraphs[i];
      const probe = p.slice(0, Math.min(48, p.length));
      if (frontJoined.length < 400 && probe.length >= 16 && frontJoined.includes(probe)) {
        continue;
      }
      deduped.push(p);
      if (frontJoined.length < 400) {
        frontJoined += p.slice(0, 400 - frontJoined.length);
      }
    }
    return deduped;
  }

  return paragraphs;
}

function isBodyHealthy(paragraphs) {
  if (!Array.isArray(paragraphs) || paragraphs.length < 2) return false;
  const full = paragraphs.join('\n');
  if (full.replace(/\s+/g, '').length < 200) return false;
  const badChars = (full.match(/\uFFFD/g) || []).length;
  if (badChars >= 2) return false;
  if (ANTI_BOT_RE.test(full)) return false;
  return true;
}

function buildHtml(paragraphs) {
  return paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
}

async function fetchDirect(url, referer) {
  const headers = {
    'User-Agent': UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  };
  if (referer) headers.Referer = referer;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return decodeBuffer(buf, res.headers.get('content-type'));
}

async function fetchViaReader(url, retry = 1) {
  for (let attempt = 0; attempt <= retry; attempt += 1) {
    await sleep(attempt === 0 ? 1800 : 4000);
    try {
      const res = await fetch(`https://r.jina.ai/${url}`, {
        headers: { 'User-Agent': UA, 'X-Return-Format': 'markdown' },
        signal: AbortSignal.timeout(20000),
      });
      if (res.status === 429 && attempt < retry) continue;
      if (!res.ok) throw new Error(`Reader HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (attempt === retry) throw e;
    }
  }
  return '';
}

async function mapPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i], i);
      await jitterSleep();
    }
  });
  await Promise.all(workers);
  return results;
}

async function fetchZaobaoCloud(prevByUrl, prevById) {
  const seen = new Set();
  const links = [];

  const entryPages = [
    'https://www.zaobao.com/forum/editorial',
    'https://www.zaobao.com/forum',
  ];
  for (const entryUrl of entryPages) {
    try {
      const html = await fetchDirect(entryUrl, 'https://www.zaobao.com/');
      const re = /<a\b[^>]*href=["']([^"']*\/forum\/(?:editorial|opinion)\/story[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = re.exec(html))) {
        let fullUrl = '';
        try {
          fullUrl = normalizeUrl(new URL(m[1], 'https://www.zaobao.com').href);
        } catch {}
        const h3Match = m[2].match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i);
        const title = decodeHtmlEntities(h3Match ? h3Match[1] : m[2])
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .replace(/^(?:早报)?社论[:：]\s*/, '')
          .trim();
        if (fullUrl && title.length >= 6 && !seen.has(fullUrl)) {
          seen.add(fullUrl);
          links.push({ url: fullUrl, title });
        }
      }
    } catch {}
  }

  for (const page of [2, 3]) {
    try {
      const apiText = await fetchDirect(
        `https://www.zaobao.com/_plat/api/v2/articles/forum/editorial?page=${page}&limit=20`,
        'https://www.zaobao.com/forum/editorial'
      );
      const parsed = stripJsonpSafe(apiText);
      const arr = parsed?.data || parsed?.articles || parsed?.items || [];
      for (const item of arr) {
        const rawPath = item.url || item.path || item.link || '';
        if (!rawPath) continue;
        const fullUrl = normalizeUrl(
          String(rawPath).startsWith('http') ? rawPath : `https://www.zaobao.com${rawPath}`
        );
        const title = decodeHtmlEntities(item.title || '')
          .replace(/^(?:早报)?社论[:：]\s*/, '')
          .trim();
        if (fullUrl.includes('/story') && title.length >= 6 && !seen.has(fullUrl)) {
          seen.add(fullUrl);
          links.push({ url: fullUrl, title });
        }
      }
    } catch {}
  }

  const items = [];
  const needFetch = [];
  for (const lk of links.slice(0, 36)) {
    const stableId = deterministicId('zaobao', lk.title);
    const prev = prevByUrl.get(lk.url) || prevById.get(stableId);
    if (prev && isBodyHealthy(prev.paragraphs)) {
      items.push(prev);
    } else {
      needFetch.push(lk);
    }
  }

  let fetchedNew = 0;
  const fetched = await mapPool(needFetch, 3, async (lk) => {
    const stableId = deterministicId('zaobao', lk.title);
    const prev = prevByUrl.get(lk.url) || prevById.get(stableId);
    try {
      const detailHtml = await fetchDirect(lk.url, 'https://www.zaobao.com/forum/editorial');
      const paragraphs = cleanTextToParagraphs(detailHtml, false, 'zaobao');
      if (!isBodyHealthy(paragraphs)) {
        return prev && isBodyHealthy(prev.paragraphs) ? prev : null;
      }
      const pubDate = normalizeDate(null, detailHtml, lk.url);
      fetchedNew += 1;
      return {
        id: stableId,
        sourceId: 'zaobao',
        sourceName: '《联合早报》',
        column: '早报社论',
        author: '联合早报社论',
        title: lk.title,
        publishedAt: pubDate,
        issueLabel: `${pubDate} 早报社论`,
        summary: paragraphs.join(' ').slice(0, 140),
        paragraphs,
        cleanHtml: buildHtml(paragraphs),
        sourceUrl: lk.url,
      };
    } catch {
      return prev && isBodyHealthy(prev.paragraphs) ? prev : null;
    }
  });

  for (const art of fetched) {
    if (art) items.push(art);
  }
  return { items, fetchedNew, linksFound: links.length };
}

async function fetchLifeweekCloud(prevByUrl, prevById) {
  const seen = new Set();
  const links = [];

  for (const kw of ['卷首语', '专栏', '评论']) {
    try {
      const apiRes = await fetchDirect(
        `https://www.lifeweek.com.cn/api/article/search?keyword=${encodeURIComponent(kw)}&page=1&size=15`,
        'https://www.lifeweek.com.cn/'
      );
      const parsed = stripJsonpSafe(apiRes);
      const list = parsed?.model?.list || parsed?.data?.list || parsed?.list || [];
      for (const r of list) {
        const id = String(r.id || r.articleId || '').trim();
        const title = decodeHtmlEntities(r.title || '').trim();
        if (!id || !title || seen.has(id)) continue;
        seen.add(id);
        links.push({
          id,
          url: normalizeUrl(`https://www.lifeweek.com.cn/article/${id}`),
          title,
        });
      }
    } catch {}
  }

  if (links.length < 5) {
    for (const entry of ['https://www.lifeweek.com.cn/column', 'https://www.lifeweek.com.cn/']) {
      try {
        const md = await fetchViaReader(entry, 1);
        const re = /\[([^\]]{6,100})\]\((https?:\/\/(?:www\.|m\.)?lifeweek\.com\.cn\/article\/(\d+))\)/g;
        let m;
        while ((m = re.exec(md))) {
          const id = m[3];
          const title = decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim();
          if (!seen.has(id) && title) {
            seen.add(id);
            links.push({
              id,
              url: normalizeUrl(`https://www.lifeweek.com.cn/article/${id}`),
              title,
            });
          }
        }
      } catch {}
    }
  }

  const items = [];
  const needFetch = [];
  for (const lk of links.slice(0, 20)) {
    const stableId = deterministicId('lifeweek', lk.title);
    const prev = prevByUrl.get(lk.url) || prevById.get(stableId);
    if (prev && isBodyHealthy(prev.paragraphs)) {
      items.push(prev);
    } else {
      needFetch.push(lk);
    }
  }

  let fetchedNew = 0;
  const fetched = await mapPool(needFetch, 3, async (lk) => {
    const stableId = deterministicId('lifeweek', lk.title);
    const prev = prevByUrl.get(lk.url) || prevById.get(stableId);

    try {
      const j = stripJsonpSafe(
        await fetchDirect(`https://www.lifeweek.com.cn/api/article/${lk.id}`, 'https://www.lifeweek.com.cn/')
      );
      const mod = j?.model || {};
      const paragraphs = cleanTextToParagraphs(mod.content || '', false, 'lifeweek');
      const finalTitle = decodeHtmlEntities(mod.title || lk.title).trim();
      const pubDate = normalizeDate(mod.publishTime, null, lk.url);
      if (finalTitle && isBodyHealthy(paragraphs)) {
        fetchedNew += 1;
        return {
          id: deterministicId('lifeweek', finalTitle),
          sourceId: 'lifeweek',
          sourceName: '《三联生活周刊》',
          column: mod.tagName || '卷首语 · 专栏',
          author: mod.aritcleAuthors || '三联生活周刊',
          title: finalTitle,
          publishedAt: pubDate,
          issueLabel: `${pubDate} 三联生活周刊`,
          summary: paragraphs.join(' ').slice(0, 140),
          paragraphs,
          cleanHtml: buildHtml(paragraphs),
          sourceUrl: lk.url,
        };
      }
    } catch {}

    try {
      const articleMd = await fetchViaReader(lk.url, 1);
      const paragraphs = cleanTextToParagraphs(articleMd, true, 'lifeweek');
      const pubDate = normalizeDate(null, articleMd, lk.url);
      const finalTitle = lk.title || paragraphs[0]?.slice(0, 40) || '';
      if (finalTitle && isBodyHealthy(paragraphs)) {
        fetchedNew += 1;
        return {
          id: deterministicId('lifeweek', finalTitle),
          sourceId: 'lifeweek',
          sourceName: '《三联生活周刊》',
          column: '卷首语 · 专栏',
          author: '三联生活周刊',
          title: finalTitle,
          publishedAt: pubDate,
          issueLabel: `${pubDate} 三联生活周刊`,
          summary: paragraphs.join(' ').slice(0, 140),
          paragraphs,
          cleanHtml: buildHtml(paragraphs),
          sourceUrl: lk.url,
        };
      }
    } catch {}

    return prev && isBodyHealthy(prev.paragraphs) ? prev : null;
  });

  for (const art of fetched) {
    if (art) items.push(art);
  }
  return { items, fetchedNew, linksFound: links.length };
}

async function fetchLiaowangCloud(prevByUrl, prevById) {
  const links = [];
  const seen = new Set();
  try {
    const raw = await fetchDirect(
      `https://qc.wa.news.cn/nodeart/list?nid=11215499&pgnum=1&cnt=20&_t=${Date.now()}`,
      'https://lw.news.cn/'
    );
    const parsed = stripJsonpSafe(raw);
    const rows = parsed?.data?.list || parsed?.list || [];
    for (const r of rows) {
      const url = normalizeUrl(r.LinkUrl || r.linkUrl || r.url || '');
      const title = decodeHtmlEntities(r.Title || r.title || '')
        .replace(/^(?:【?瞭望评】?|新华时评[:：]?)\s*/, '')
        .trim();
      if (!url || !title || seen.has(url)) continue;
      seen.add(url);
      links.push({ url, title, publishedAt: r.PubTime || r.pubTime });
    }
  } catch {}

  const items = [];
  const needFetch = [];
  for (const lk of links.slice(0, 18)) {
    const stableId = deterministicId('liaowang', lk.title);
    const prev = prevByUrl.get(lk.url) || prevById.get(stableId);
    if (prev && isBodyHealthy(prev.paragraphs)) {
      items.push(prev);
    } else {
      needFetch.push(lk);
    }
  }

  let fetchedNew = 0;
  const fetched = await mapPool(needFetch, 3, async (lk) => {
    const stableId = deterministicId('liaowang', lk.title);
    const prev = prevByUrl.get(lk.url) || prevById.get(stableId);
    try {
      const html = await fetchDirect(lk.url, 'https://lw.news.cn/');
      const paragraphs = cleanTextToParagraphs(html, false, 'liaowang');
      if (!isBodyHealthy(paragraphs)) {
        return prev && isBodyHealthy(prev.paragraphs) ? prev : null;
      }
      const pubDate = normalizeDate(lk.publishedAt, html, lk.url);
      fetchedNew += 1;
      return {
        id: stableId,
        sourceId: 'liaowang',
        sourceName: '《瞭望》',
        column: '瞭望评',
        author: '瞭望周刊社',
        title: lk.title,
        publishedAt: pubDate,
        issueLabel: `${pubDate} 瞭望评`,
        summary: paragraphs.join(' ').slice(0, 140),
        paragraphs,
        cleanHtml: buildHtml(paragraphs),
        sourceUrl: lk.url,
      };
    } catch {
      return prev && isBodyHealthy(prev.paragraphs) ? prev : null;
    }
  });

  for (const art of fetched) {
    if (art) items.push(art);
  }
  return { items, fetchedNew, linksFound: links.length };
}

process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));

async function main() {
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });

  let prevArticles = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
    if (Array.isArray(parsed?.articles)) {
      prevArticles = parsed.articles.filter((a) => a && a.id && a.title && isBodyHealthy(a.paragraphs));
    }
  } catch {}

  const tasks = [
    ['zaobao', 180, fetchZaobaoCloud],
    ['lifeweek', 120, fetchLifeweekCloud],
    ['liaowang', 120, fetchLiaowangCloud],
  ];

  const merged = [];
  const channelStatuses = [];

  for (const [sid, maxKeep, fn] of tasks) {
    const t0 = Date.now();
    const oldList = prevArticles.filter((a) => a.sourceId === sid);
    const prevByUrl = new Map(oldList.filter((a) => a.sourceUrl).map((a) => [normalizeUrl(a.sourceUrl), a]));
    const prevById = new Map(oldList.map((a) => [a.id, a]));
    try {
      const res = await fn(prevByUrl, prevById);
      const fresh = Array.isArray(res?.items) ? res.items : [];
      const combinedMap = new Map(oldList.map((a) => [a.id, a]));
      for (const item of fresh) {
        if (item && item.id && isBodyHealthy(item.paragraphs)) {
          combinedMap.set(item.id, item);
        }
      }
      const combined = Array.from(combinedMap.values())
        .sort((a, b) => {
          const cmp = String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));
          return cmp !== 0 ? cmp : String(b.id || '').localeCompare(String(a.id || ''));
        })
        .slice(0, maxKeep);
      merged.push(...combined);
      channelStatuses.push({
        sourceId: sid,
        ok: combined.length > 0,
        count: combined.length,
        freshCount: res?.fetchedNew || 0,
        durationMs: Date.now() - t0,
      });
      console.log(`[${sid}] found=${res?.linksFound || 0}, new=${res?.fetchedNew || 0}, total=${combined.length}`);
    } catch (err) {
      merged.push(...oldList);
      channelStatuses.push({
        sourceId: sid,
        ok: oldList.length > 0,
        count: oldList.length,
        durationMs: Date.now() - t0,
        error: String(err?.message || err),
      });
      console.error(`[${sid}] failed:`, err?.message || err);
    }
  }

  // Keep any preserved articles from other sources (e.g. qiushi, zjxc, yicai) already stored in baseline JSON
  const handledSet = new Set(tasks.map((t) => t[0]));
  for (const prevArt of prevArticles) {
    if (!handledSet.has(prevArt.sourceId)) {
      merged.push(prevArt);
    }
  }

  const finalArticles = merged.length > 0 ? merged : prevArticles;
  const payload = {
    ok: true,
    syncedAt: Date.now(),
    channelStatuses,
    articles: finalArticles,
  };
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(payload, null, 2));
  console.log(`Total synced to ${OUTPUT_PATH}: ${finalArticles.length}`);
}

main().catch((e) => {
  console.error('Fatal error:', e);
  process.exitCode = 1;
});