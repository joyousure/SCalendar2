import { OPINION_SOURCE_MAP } from '../../data/opinionsArchivePack';
import {
  isSafeRemoteHttpUrl,
  normalizeSourceUrlKey,
  normalizeTitleKey,
  upgradeToHttpsIfKnownDomain,
} from './http';
import {
  cleanSingleLine,
  HEAD_NOISE_RE,
  isYear2025OrLater,
  isYear2026OrLater,
  LINE_NOISE_RE,
  parseDateToYmd,
  TAIL_STOP_RE,
  ZAOBAO_TAIL_STOP_RE,
  ZAOBAO_TRAILING_TAG_RE,
} from './interceptor';
import type { DiscoveredLink, OpinionArticle, OpinionSourceId, YicaiRowCandidate } from './types';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function paragraphsToSafeCleanHtml(paragraphs: string[]): string {
  return paragraphs
    .map((p) => {
      if (p.startsWith('## ')) {
        return `<h2>${escapeHtml(p.slice(3).trim())}</h2>`;
      }
      if (p.startsWith('> ')) {
        return `<blockquote><p>${escapeHtml(p.slice(2).trim())}</p></blockquote>`;
      }
      return `<p>${escapeHtml(p)}</p>`;
    })
    .join('');
}

function pushCleanLines(lines: string[], sourceId?: OpinionSourceId): string[] {
  const paragraphs: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of lines) {
    if (rawLine.trim() === '__HARD_TAIL_STOP__') break;
    const isHeading = rawLine.startsWith('## ');
    const isQuote = rawLine.startsWith('> ');
    const body = isHeading
      ? rawLine.slice(3)
      : isQuote
      ? rawLine.slice(2)
      : rawLine;

    const t = cleanSingleLine(body);
    if (!t) continue;
    if (sourceId === 'zaobao' && ZAOBAO_TAIL_STOP_RE.test(t)) break;
    if (TAIL_STOP_RE.test(t)) break;
    if (sourceId === 'zaobao' && ZAOBAO_TRAILING_TAG_RE.test(t)) continue;
    if (LINE_NOISE_RE.test(t)) continue;
    if (paragraphs.length < 4 && t.length < 65 && HEAD_NOISE_RE.test(t)) continue;
    if (!isHeading && !isQuote && t.length < 10) continue;

    const token = isHeading ? `## ${t}` : isQuote ? `> ${t}` : t;
    if (!seen.has(token)) {
      seen.add(token);
      paragraphs.push(token);
    }
  }

  if (sourceId === 'zaobao') {
    while (
      paragraphs.length > 0 &&
      ZAOBAO_TRAILING_TAG_RE.test(paragraphs[paragraphs.length - 1])
    ) {
      paragraphs.pop();
    }
  }
  return paragraphs;
}

const SOURCE_SELECTORS: Record<OpinionSourceId, string[]> = {
  qiushi: [
    '#detail',
    '#p-detail',
    '.detail',
    '.content',
    '#article_content',
    '.text_con',
    '.trs_editor',
    '.TRS_Editor',
    '.detail-content',
    'article',
  ],
  zjxc: [
    '.article-content',
    '.detail_text',
    '.article_con',
    '.contTxt',
    '.content',
    '.article',
    '#detail',
    '.news-con',
    '.TRS_Editor',
    '#zoom',
    '.main-text',
    'article',
  ],
  lifeweek: ['.article-content', '.detail-content', '.content', '.article-body', 'article'],
  liaowang: ['#p-detail', '#detail', '.main-aticle', '.article-content', '.detail-content', '.content', '.text', 'article'],
  yicai: ['#multi-text', '.m-txt', '.txt', '.article-content', '.news_content', '.detail_content', 'article'],
  zaobao: ['.article-content-container', '.article-body', '.story-body', '#story-body', 'article'],
};

const DOM_REMOVE_SELECTORS = [
  'script',
  'style',
  'nav',
  'header',
  'footer',
  'aside',
  'noscript',
  'iframe',
  'svg',
  'form',
  'button',
  '.share',
  '.ad',
  '.advertisement',
  '.related',
  '.related-articles',
  '.article-related',
  '.recommend',
  '.hot-articles',
  '.article-footer',
  '.subscribe-banner',
  '.paywall-banner',
  '.membership-banner',
  '.social-share',
  '.article-share',
  '.article-tags',
  '.more-articles',
  '[data-testid*="related"]',
  '[class*="related-article"]',
  '[class*="subscribe"]',
  '.copyright',
  '.qr',
  '.qrcode',
  '.ewm',
  '.editor',
  '.bianji',
  '.page',
  '.pages',
  '#pages',
  '.bottom_link',
  '.article-meta',
  '.author-card',
  '.keyword',
  '.tags',
  '.m-gzh',
  '.statement',
].join(',');

function extractStructuredLinesFromElement(
  doc: Document,
  root: Element,
  sourceId: OpinionSourceId
): string[] {
  const clone = root.cloneNode(true) as Element;

  let hitHardStop = false;
  for (const p of Array.from(clone.querySelectorAll('p'))) {
    if (hitHardStop) {
      p.remove();
      continue;
    }
    const pText = cleanSingleLine(p.textContent || '');
    if (sourceId === 'zaobao') {
      if (ZAOBAO_TRAILING_TAG_RE.test(pText)) {
        p.remove();
        continue;
      }
      if (ZAOBAO_TAIL_STOP_RE.test(pText)) {
        p.replaceWith(doc.createTextNode('\n__HARD_TAIL_STOP__\n'));
        hitHardStop = true;
        continue;
      }
      const anchors = p.querySelectorAll('a');
      const firstAnchor = p.querySelector('a');
      if (anchors.length === 1 && firstAnchor && pText.length > 0) {
        const aLen = cleanSingleLine(firstAnchor.textContent || '').replace(/\s+/g, '').length;
        const pLen = pText.replace(/\s+/g, '').length;
        if (pLen > 0 && aLen / pLen >= 0.8) {
          p.replaceWith(doc.createTextNode('\n__HARD_TAIL_STOP__\n'));
          hitHardStop = true;
          continue;
        }
      }
    }
  }

  clone.querySelectorAll('h2, h3').forEach((h) => {
    const txt = cleanSingleLine(h.textContent || '');
    if (txt.length >= 3 && txt.length <= 70) {
      h.replaceWith(doc.createTextNode(`\n## ${txt}\n`));
    }
  });
  clone.querySelectorAll('blockquote').forEach((bq) => {
    const txt = cleanSingleLine(bq.textContent || '');
    if (txt.length >= 6) {
      bq.replaceWith(doc.createTextNode(`\n> ${txt}\n`));
    }
  });
  const html = (clone.innerHTML || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|section|article|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<(p|div|li)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return html.split(/\r?\n/);
}

/**
 * Extracts denoised article paragraphs using DOMParser pre-cleaning + site-specific containers,
 * handling <br> + <div> + <p> layouts uniformly with hard tail-noise truncation.
 */
export function extractDenoisedParagraphs(
  rawHtml: string,
  sourceId: OpinionSourceId
): {
  paragraphs: string[];
  cleanHtml: string;
  extractedTitle?: string;
  extractedDate?: string;
  extractedAuthor?: string;
  rawBodyHead?: string;
  channelHint?: string;
} {
  if (!rawHtml || typeof rawHtml !== 'string') {
    return { paragraphs: [], cleanHtml: '' };
  }

  let extractedTitle: string | undefined;
  let extractedDate: string | undefined;
  let extractedAuthor: string | undefined;
  let rawBodyHead: string | undefined;
  let channelHint: string | undefined;

  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(rawHtml, 'text/html');

      const h1 = doc.querySelector('h1, .tit, .title, .article-title');
      const h1Text = cleanSingleLine(h1?.textContent || '');
      if (h1Text.length >= 4 && h1Text.length <= 160) {
        extractedTitle = h1Text;
      }

      const metaDate =
        doc
          .querySelector(
            'meta[property="article:published_time"],meta[name="publishdate"],meta[name="PubDate"],meta[name="pubdate"],time[datetime]'
          )
          ?.getAttribute('content') ||
        doc.querySelector('time[datetime]')?.getAttribute('datetime') ||
        '';
      const parsedMetaDate =
        parseDateToYmd(metaDate) || parseDateToYmd(doc.body?.textContent?.slice(0, 1800) || '');
      if (parsedMetaDate) extractedDate = parsedMetaDate;

      const metaAuthor =
        doc.querySelector('meta[name="author"]')?.getAttribute('content')?.trim() ||
        cleanSingleLine(
          doc.querySelector('.appellation, .headword, .author-name, .info .author')?.textContent || ''
        );
      if (metaAuthor && metaAuthor.length <= 60) extractedAuthor = metaAuthor;

      const infoPreHead = cleanSingleLine(
        doc.querySelector('.info, .appellation, .highlight, .article-meta')?.textContent || ''
      );
      channelHint = cleanSingleLine(
        doc.querySelector('meta[name="channel"]')?.getAttribute('content') ||
          doc
            .querySelector(
              '.m-crumb, .crumbs, .crumb, .breadcrumb, .m-title .f-fl, .m-title a[href*="/comment"], .channel-name'
            )
            ?.textContent ||
          ''
      );

      doc.querySelectorAll(DOM_REMOVE_SELECTORS).forEach((el) => el.remove());

      const selectors = SOURCE_SELECTORS[sourceId] || ['.content', 'article'];
      const lines: string[] = [];

      if (sourceId === 'qiushi') {
        const hl = doc.querySelector('.highlight');
        if (hl) {
          const hlText = cleanSingleLine(hl.textContent || '');
          if (hlText.length >= 20) lines.push(`> ${hlText}`);
        }
      }

      let container: Element | null = null;
      for (const sel of selectors) {
        if (sourceId === 'qiushi' && sel === '.highlight') continue;
        const found = doc.querySelector(sel);
        if (found && cleanSingleLine(found.textContent || '').length >= 60) {
          container = found;
          break;
        }
      }

      const targetRoot = container || doc.body;
      if (targetRoot) {
        const containerText = cleanSingleLine(targetRoot.textContent || '');
        rawBodyHead = cleanSingleLine(
          infoPreHead ? `${infoPreHead} ${containerText}` : containerText
        ).slice(0, 800);
        lines.push(...extractStructuredLinesFromElement(doc, targetRoot, sourceId));
      }

      const paragraphs = pushCleanLines(lines, sourceId);
      if (paragraphs.length >= 2) {
        return {
          paragraphs,
          cleanHtml: paragraphsToSafeCleanHtml(paragraphs),
          extractedTitle,
          extractedDate,
          extractedAuthor,
          rawBodyHead,
          channelHint,
        };
      }
    } catch {
      // Fall through to regex fallback
    }
  }

  const stripped = rawHtml
    .replace(
      /<(script|style|nav|header|footer|aside|noscript|iframe|svg|figure|figcaption)\b[^>]*>[\s\S]*?<\/\1>/gi,
      '\n'
    )
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|blockquote|li|tr)>/gi, '\n')
    .replace(/<(p|div|li)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  if (!rawBodyHead) {
    rawBodyHead = cleanSingleLine(stripped).slice(0, 800);
  }
  const paragraphs = pushCleanLines(stripped.split(/\r?\n/), sourceId);
  return {
    paragraphs,
    cleanHtml: paragraphsToSafeCleanHtml(paragraphs),
    extractedTitle,
    extractedDate,
    extractedAuthor,
    rawBodyHead,
    channelHint,
  };
}

/**
 * Extracts denoised article paragraphs from `r.jina.ai` rendered Markdown output.
 */
export function extractDenoisedFromJinaMarkdown(
  rawMd: string,
  sourceId: OpinionSourceId
): {
  paragraphs: string[];
  cleanHtml: string;
  extractedTitle?: string;
  extractedDate?: string;
  extractedAuthor?: string;
} {
  if (!rawMd || typeof rawMd !== 'string') {
    return { paragraphs: [], cleanHtml: '' };
  }

  let extractedTitle: string | undefined;
  let extractedDate: string | undefined;
  let extractedAuthor: string | undefined;

  const titleMatch = rawMd.match(/^Title:\s*(.+)$/m);
  if (titleMatch?.[1]) {
    const t = cleanSingleLine(
      titleMatch[1].replace(/\s*[-_|｜]\s*(?:三联生活周刊|Lifeweek).*$/i, '')
    );
    if (t.length >= 4 && t.length <= 160) extractedTitle = t;
  }

  const pubMatch = rawMd.match(/^Published Time:\s*(.+)$/m);
  if (pubMatch?.[1]) {
    extractedDate = parseDateToYmd(pubMatch[1]) || undefined;
  }

  const contentMarker = rawMd.indexOf('Markdown Content:');
  const bodyMd =
    contentMarker >= 0 ? rawMd.slice(contentMarker + 'Markdown Content:'.length) : rawMd;

  if (!extractedDate) {
    extractedDate = parseDateToYmd(bodyMd.slice(0, 1400)) || undefined;
  }

  const authorMatch = bodyMd.slice(0, 1200).match(/(?:文\s*[|｜/]\s*|作者[:：]\s*)([^\n\r|｜]{2,24})/);
  if (authorMatch?.[1]) {
    const a = cleanSingleLine(authorMatch[1]);
    if (a.length >= 2 && a.length <= 24) extractedAuthor = a;
  }

  const rawLines = bodyMd.split(/\r?\n/);
  const cleanedLines: string[] = [];
  let startedBody = false;

  for (const line of rawLines) {
    const noImg = line.replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim();
    if (!noImg) continue;
    if (/^[-=*_]{3,}$/.test(noImg)) continue;

    const isNavBullet = /^[*•-]\s+\[[^\]]{1,24}\]\(https?:\/\/[^)]+\)\s*$/.test(noImg);
    const isStandaloneShortLink = /^\[[^\]]{1,20}\]\(https?:\/\/[^)]+\)\s*$/.test(noImg);
    if (!startedBody && (isNavBullet || isStandaloneShortLink)) continue;

    const plainLine = noImg
      .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g, '$1')
      .trim();

    if (/^#{1,3}\s+/.test(plainLine)) {
      const hText = cleanSingleLine(plainLine.replace(/^#+\s*/, ''));
      if (!extractedTitle && hText.length >= 4 && hText.length <= 120) {
        extractedTitle = hText;
        continue;
      }
      if (extractedTitle && normalizeTitleKey(hText) === normalizeTitleKey(extractedTitle)) {
        continue;
      }
      if (hText.length >= 3 && hText.length <= 60) {
        cleanedLines.push(`## ${hText}`);
      }
      continue;
    }

    if (/^>\s+/.test(plainLine)) {
      const qText = cleanSingleLine(plainLine.replace(/^>\s+/, ''));
      if (qText.length >= 6) {
        startedBody = true;
        cleanedLines.push(`> ${qText}`);
      }
      continue;
    }

    const stripped = cleanSingleLine(plainLine.replace(/^[*•-]\s+/, ''));
    if (!stripped) continue;
    if (!startedBody && /^(?:首页|杂志|专栏|专题|听书|搜索|登录|注册|三联生活周刊)$/i.test(stripped)) {
      continue;
    }
    if (stripped.length >= 25) startedBody = true;
    cleanedLines.push(stripped);
  }

  const paragraphs = pushCleanLines(cleanedLines, sourceId);
  return {
    paragraphs,
    cleanHtml: paragraphsToSafeCleanHtml(paragraphs),
    extractedTitle,
    extractedDate,
    extractedAuthor,
  };
}

export function stableArticleId(
  sourceId: OpinionSourceId,
  url: string,
  fallbackKey?: string
): string {
  const key = normalizeSourceUrlKey(url) || fallbackKey || url;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${sourceId}-${(hash >>> 0).toString(36)}`;
}

export function extractAnchorLinks(
  html: string,
  baseUrl: string,
  options: {
    matchRe: RegExp;
    excludeRe?: RegExp;
    preferRe?: RegExp;
  }
): DiscoveredLink[] {
  const found: DiscoveredLink[] = [];
  const seenUrl = new Set<string>();
  const seenTitle = new Set<string>();

  const tryPush = (rawHref: string, rawTitle: string, contextText = '') => {
    let fullUrl = '';
    try {
      fullUrl = upgradeToHttpsIfKnownDomain(new URL(rawHref, baseUrl).href);
    } catch {
      return;
    }
    if (!isSafeRemoteHttpUrl(fullUrl)) return;
    if (options.excludeRe && options.excludeRe.test(fullUrl)) return;

    const title = cleanSingleLine(rawTitle.replace(/<[^>]+>/g, ''))
      .replace(/^(?:【?瞭望评】?|早报社论[:：]?|社论[:：]|一财社论[:：]|浙江宣传\s*[|丨｜:：]\s*)\s*/, '')
      .trim();

    if (title.length < 7 || title.length > 120) return;
    if (!options.matchRe.test(`${fullUrl} ${title}`)) return;

    const discoveredDate = parseDateToYmd(fullUrl) || parseDateToYmd(contextText) || undefined;
    if (!isYear2025OrLater(discoveredDate, fullUrl, title)) return;

    const normUrl = normalizeSourceUrlKey(fullUrl);
    const normTitle = normalizeTitleKey(title);
    if (seenUrl.has(normUrl) || (normTitle && seenTitle.has(normTitle))) return;
    seenUrl.add(normUrl);
    if (normTitle) seenTitle.add(normTitle);
    found.push({ url: fullUrl, title, publishedAt: discoveredDate });
  };

  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html))) {
    const startIdx = Math.max(0, m.index - 80);
    const endIdx = Math.min(html.length, m.index + m[0].length + 140);
    tryPush(m[1], m[2], html.slice(startIdx, endIdx));
  }

  if (options.preferRe) {
    found.sort((a, b) => {
      const aPref = options.preferRe!.test(`${a.url} ${a.title}`) ? 1 : 0;
      const bPref = options.preferRe!.test(`${b.url} ${b.title}`) ? 1 : 0;
      return bPref - aPref;
    });
  }
  return found;
}

export function cleanZjxcTitle(raw: string): string {
  return cleanSingleLine(raw)
    .replace(/^浙江宣传\s*[|丨｜:：]\s*/, '')
    .trim();
}

export function extractZjxcShtmlLinks(html: string, baseUrl: string): DiscoveredLink[] {
  const found: DiscoveredLink[] = [];
  const seenUrl = new Set<string>();
  const seenTitle = new Set<string>();

  const anchorRe = /<a\b([^>]*)href=["']([^"']+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html))) {
    const attrs = `${m[1]} ${m[3]}`;
    const rawHref = m[2];
    const innerText = cleanSingleLine(m[4].replace(/<[^>]+>/g, ''));
    const titleAttrMatch = attrs.match(/\btitle=["']([^"']+)["']/i);
    const attrTitle = titleAttrMatch ? cleanSingleLine(titleAttrMatch[1]) : '';
    const rawTitle = innerText.includes('浙江宣传')
      ? innerText
      : attrTitle.includes('浙江宣传')
      ? attrTitle
      : innerText;

    if (!rawTitle.includes('浙江宣传')) continue;

    let fullUrl = '';
    try {
      const absHref = upgradeToHttpsIfKnownDomain(new URL(rawHref, baseUrl).href);
      const parsedUrl = new URL(absHref);
      if (!/(?:^|\.)zjol\.com\.cn$/i.test(parsedUrl.hostname)) continue;
      if (!/\.shtml$/i.test(parsedUrl.pathname)) continue;
      if (/\/index(?:_\d+)?\.shtml$/i.test(parsedUrl.pathname)) continue;
      if (/\/(?:zhuanti|topic|video|about|contact)\//i.test(parsedUrl.pathname)) continue;
      fullUrl = parsedUrl.href;
    } catch {
      continue;
    }
    if (!isSafeRemoteHttpUrl(fullUrl)) continue;

    const cleanedTitle = cleanZjxcTitle(rawTitle);
    if (cleanedTitle.length < 4 || cleanedTitle.length > 120) continue;

    const startIdx = Math.max(0, m.index - 80);
    const endIdx = Math.min(html.length, m.index + m[0].length + 140);
    const discoveredDate =
      parseDateToYmd(fullUrl) || parseDateToYmd(html.slice(startIdx, endIdx)) || undefined;
    if (!isYear2025OrLater(discoveredDate, fullUrl, cleanedTitle)) continue;

    const uKey = normalizeSourceUrlKey(fullUrl);
    const tKey = normalizeTitleKey(cleanedTitle);
    if (seenUrl.has(uKey) || (tKey && seenTitle.has(tKey))) continue;
    seenUrl.add(uKey);
    if (tKey) seenTitle.add(tKey);
    found.push({ url: fullUrl, title: cleanedTitle, publishedAt: discoveredDate });
  }
  return found;
}

export function cleanLifeweekCandidateTitle(raw: string): string {
  return cleanSingleLine(
    raw
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/^#{1,6}\s*/, '')
      .replace(/^[*•>-]+\s*/, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  )
    .replace(/\s*\|\s*.*$/, '')
    .trim();
}

export function parseXinhuaRollingJson(rawText: string): DiscoveredLink[] {
  if (!rawText) return [];
  const trimmed = rawText.trim();
  const jsonText = trimmed.startsWith('{')
    ? trimmed
    : trimmed.replace(/^[^(]+\(/, '').replace(/\);?\s*$/, '');
  if (!jsonText.startsWith('{')) return [];

  try {
    const parsed = JSON.parse(jsonText) as {
      data?: { list?: Array<Record<string, unknown>> };
      list?: Array<Record<string, unknown>>;
    };
    const rows = parsed?.data?.list || parsed?.list || [];
    if (!Array.isArray(rows)) return [];

    const out: DiscoveredLink[] = [];
    for (const r of rows) {
      const linkUrl = cleanSingleLine(String(r.LinkUrl || r.linkUrl || r.url || ''));
      const title = cleanSingleLine(String(r.Title || r.title || ''))
        .replace(/^(?:【?瞭望评】?|新华时评[:：]?|新华网评[:：]?)\s*/, '')
        .trim();
      if (!linkUrl || !title || !isSafeRemoteHttpUrl(linkUrl)) continue;
      const pubDate =
        parseDateToYmd(String(r.PubTime || r.pubTime || r.publishTime || '')) || undefined;
      if (!isYear2026OrLater(pubDate, linkUrl, title)) continue;
      out.push({
        url: upgradeToHttpsIfKnownDomain(linkUrl),
        title,
        publishedAt: pubDate,
        author: cleanSingleLine(String(r.Author || r.SourceName || '')) || undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function normalizeYicaiRows(
  rawData: unknown,
  defaultOrigin = 'https://www.yicai.com'
): YicaiRowCandidate[] {
  const list = Array.isArray(rawData)
    ? rawData
    : rawData && typeof rawData === 'object'
    ? ((rawData as Record<string, unknown>).data &&
      Array.isArray((rawData as Record<string, unknown>).data)
        ? ((rawData as Record<string, unknown>).data as unknown[])
        : (rawData as { data?: { data?: unknown[] } }).data?.data || [])
    : [];

  const out: YicaiRowCandidate[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const rawId = r.newsid ?? r.NewsID ?? r.id ?? '';
    const id = String(rawId || '').trim();
    const title = cleanSingleLine(String(r.newstitle ?? r.NewsTitle ?? r.title ?? ''));
    if (!id || !title) continue;

    const rawUrl = String(r.url ?? r.Url ?? '').trim();
    const fullUrl = rawUrl.startsWith('http')
      ? upgradeToHttpsIfKnownDomain(rawUrl)
      : `${defaultOrigin}${rawUrl.startsWith('/') ? rawUrl : `/news/${id}.html`}`;

    if (!isSafeRemoteHttpUrl(fullUrl)) continue;
    const pubDate =
      parseDateToYmd(
        String(
          r.CreationDate ??
            r.CreateDate ??
            r.LastUpdateDate ??
            r.originDate ??
            r.pubDate ??
            ''
        )
      ) || undefined;

    if (!isYear2025OrLater(pubDate, fullUrl, title)) continue;

    out.push({
      id,
      title,
      notes: cleanSingleLine(String(r.newsnotes ?? r.NewsNotes ?? r.desc ?? '')),
      author: cleanSingleLine(String(r.creatername ?? r.Author ?? r.author ?? '')),
      channelName: cleanSingleLine(
        String(
          r.ChannelName ??
            r.channelname ??
            r.channelName ??
            r.ColumnName ??
            r.columnname ??
            r.columnName ??
            ''
        )
      ),
      publishedAt: pubDate,
      url: fullUrl,
    });
  }
  return out;
}

export function buildArticleRecord(params: {
  id?: string;
  sourceId: OpinionSourceId;
  title: string;
  url: string;
  publishedAt?: string;
  column?: string;
  author?: string;
  summary?: string;
  paragraphs: string[];
  cleanHtml?: string;
}): OpinionArticle {
  const meta = OPINION_SOURCE_MAP[params.sourceId];
  const dateStr = params.publishedAt || new Date().toISOString().slice(0, 10);
  const paras = params.paragraphs;
  const cleanHtml =
    params.cleanHtml || (paras.length > 0 ? paragraphsToSafeCleanHtml(paras) : undefined);
  const summary =
    (params.summary && cleanSingleLine(params.summary)) ||
    paras.find((p) => !p.startsWith('## '))?.replace(/^>\s*/, '').slice(0, 180) ||
    params.title;

  return {
    id: params.id || stableArticleId(params.sourceId, params.url),
    sourceId: params.sourceId,
    sourceName: meta.name,
    column: params.column || meta.columnLabel,
    author: params.author || meta.name,
    title: cleanSingleLine(params.title),
    publishedAt: dateStr,
    issueLabel: `${dateStr} ${meta.columnLabel}`,
    tier: 'live_cache',
    summary: summary.slice(0, 260),
    paragraphs: paras,
    ...(cleanHtml ? { cleanHtml } : {}),
    sourceUrl: params.url,
    cachedAt: Date.now(),
  };
}

export function dedupArticlesDualKey(articles: OpinionArticle[]): OpinionArticle[] {
  const out: OpinionArticle[] = [];
  const seenUrl = new Set<string>();
  const seenTitle = new Set<string>();

  for (const art of articles) {
    const uKey = normalizeSourceUrlKey(art.sourceUrl);
    const tKey = normalizeTitleKey(art.title);
    if ((uKey && seenUrl.has(uKey)) || (tKey && seenTitle.has(tKey))) {
      continue;
    }
    if (uKey) seenUrl.add(uKey);
    if (tKey) seenTitle.add(tKey);
    out.push(art);
  }
  return out;
}
