export const MIN_TARGET_YEAR = 2026;
export const MIN_HISTORY_YEAR = 2025;
export const MAX_PER_SOURCE_ARTICLES = 360;

export const HEAD_NOISE_RE =
  /^(来源|作者|原标题|发表于|发布时间|责编|编辑|校对|排版|图源|图片来源|新华社发|视觉中国|点击量|阅读量|分享到|字体[:：]|微信扫一扫|原标题[:：]|Title:|URL Source:|Published Time:|Markdown Content:)[:：]?/i;

export const TAIL_STOP_RE =
  /(责任编辑|【纠错】|【责任编辑|此内容为第一财经原创|第一财经广告合作|未经第一财经|第一财经保留追究|新报业媒体有限公司版权所有|新报业媒体|SPH\s*Media|MDDI\s*\(P\)|MCI\s*\(P\)|早报俱乐部|成为早报订户|立即订阅.*早报|延伸阅读|相关推荐|相关阅读|相关报道|热门文章|更多报道|阅读下一篇|上一篇[:：]|下一篇[:：]|未经授权.*禁止转载|扫一扫.*关注|版权声明|报社热线|新闻热线|读者热线|订阅热线|特别声明|免责声明|文章内容仅供参考，不构成投资建议|点赞.*在看|打开.*客户端|下载三联中读|三联生活周刊版权所有|精彩评论|写评论|购买本期杂志|加入VIP|会员免费读)/i;

export const ZAOBAO_TAIL_STOP_RE =
  /^(?:延伸阅读|相关阅读|相关新闻|热门|早报俱乐部|订阅热线|新报业媒体|MDDI\s*\(P\)|提醒：新加坡网络业者|在中国的用户请游览)[:：]?/i;

export const ZAOBAO_TRAILING_TAG_RE =
  /^(?:社论|早报社论|言论|标签[:：]?\s*社论|栏目[:：]?\s*社论|关键词[:：]?\s*社论)$/i;

export const LINE_NOISE_RE =
  /^(打印本页|关闭窗口|分享让更多人看到|返回顶部|举报|关键字|文章作者|点击查看原文|微信扫描二维码|来源：《求是》|来源：浙江宣传|来源：瞭望|刊于《瞭望》|“浙江宣传”微信公众号|相关新闻|热门推荐|点击下载.*客户端|免费试读|打开App阅读|下载三联中读App)$/i;

export const QIUSHI_STRICT_BYLINE_RE =
  /(?:《求是》杂志编辑部|《求是》杂志评论员|本刊编辑部|本刊评论员)/;

export const LIFEWEEK_PRIORITY_COL_RE = /卷首语|专栏|评论|声音/;

export const YICAI_CHANNEL_EXACT_RE = /^(?:商业评论|评论)$/;
export const YICAI_NON_COMMENT_CHANNEL_RE =
  /^(?:快讯|滚动|股市|公司|宏观|金融|科创|财经|消费|汽车|地产|全球|视频|直播)$/;
export const YICAI_COMMENT_TEXT_RE = /(?:商业评论|一财社论|编者按|评论员)/;

export function decodeBasicEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&mdash;/gi, '—')
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&lsquo;|&rsquo;/gi, "'")
    .replace(/&middot;/gi, '·')
    .replace(/&amp;/gi, '&');
}

export function cleanSingleLine(raw: string): string {
  return decodeBasicEntities(raw)
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseDateToYmd(input: string | number | undefined): string | null {
  if (typeof input === 'number' && Number.isFinite(input)) {
    const ms = input < 1e12 ? input * 1000 : input;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getFullYear();
      if (y >= 2020 && y <= 2035) return d.toISOString().slice(0, 10);
    }
    return null;
  }
  if (!input || typeof input !== 'string') return null;
  const s = input.trim();
  const ymd = s.match(/(20\d{2})[-/年.](\d{1,2})[-/月.](\d{1,2})/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = ymd[2].padStart(2, '0');
    const d = ymd[3].padStart(2, '0');
    if (y >= 2020 && y <= 2035 && Number(m) <= 12 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }
  const compact = s.match(/(?:^|[^\d])(20\d{2})(\d{2})(\d{2})(?:[^\d]|$)/);
  if (compact) {
    const y = Number(compact[1]);
    const m = Number(compact[2]);
    const d = Number(compact[3]);
    if (y >= 2020 && y <= 2035 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${compact[1]}-${compact[2]}-${compact[3]}`;
    }
  }
  return null;
}

/**
 * Enforces >= 2026 article cutoff: rejects explicit 2025 / earlier dates or URL/title markers.
 */
export function isYear2026OrLater(
  publishedAt?: string | null,
  url?: string,
  title?: string
): boolean {
  const combined = `${publishedAt || ''} ${url || ''} ${title || ''}`;
  if (/(?:^|[^\d])(2020|2021|2022|2023|2024|2025)(?:[-_/年第.]|$)/.test(combined)) {
    return false;
  }
  if (publishedAt && /^\d{4}/.test(publishedAt)) {
    const yr = Number(publishedAt.slice(0, 4));
    if (Number.isFinite(yr) && yr < MIN_TARGET_YEAR) return false;
  }
  if (url) {
    const urlDate = parseDateToYmd(url);
    if (urlDate && Number(urlDate.slice(0, 4)) < MIN_TARGET_YEAR) return false;
  }
  return true;
}

/**
 * Allows 2025+ articles for historical deep pagination (zjxc pages 2..30, qiushi past issues, yicai history)
 * while rejecting pre-2025 sidebar template links.
 */
export function isYear2025OrLater(
  publishedAt?: string | null,
  url?: string,
  title?: string
): boolean {
  const combined = `${publishedAt || ''} ${url || ''} ${title || ''}`;
  if (/(?:^|[^\d])(201\d|2020|2021|2022|2023|2024)(?:[-_/年第.]|$)/.test(combined)) {
    return false;
  }
  if (publishedAt && /^\d{4}/.test(publishedAt)) {
    const yr = Number(publishedAt.slice(0, 4));
    if (Number.isFinite(yr) && yr < MIN_HISTORY_YEAR) return false;
  }
  if (url) {
    const urlDate = parseDateToYmd(url);
    if (urlDate && Number(urlDate.slice(0, 4)) < MIN_HISTORY_YEAR) return false;
  }
  return true;
}

export function stripZjxcBottomAndTopicNoise(html: string): string {
  let cleaned = html
    .replace(/<(header|nav|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, '\n')
    .replace(
      /<(div|section|ul)\b[^>]*class=["'][^"']*(?:recommend|jingpin|zhuanti|topic|special|hot|footer|bottom|link)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
      '\n'
    );
  const cutoffMatch = cleaned.match(/(?:精品推荐|专题推荐|热点专题|更多专题)/);
  if (cutoffMatch && typeof cutoffMatch.index === 'number' && cutoffMatch.index > 300) {
    cleaned = cleaned.slice(0, cutoffMatch.index);
  }
  return cleaned;
}

export function stripYicaiNavNoise(html: string): string {
  return html
    .replace(/<(header|nav|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, '\n')
    .replace(
      /<(div|section|ul)\b[^>]*class=["'][^"']*(?:hot|rank|top-list|sidebar|m-hot|right)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
      '\n'
    );
}

export function isYicaiStrictCommentMeta(channelName?: string, text?: string): boolean {
  const ch = cleanSingleLine(channelName || '');
  if (ch && YICAI_CHANNEL_EXACT_RE.test(ch)) return true;
  if (ch && YICAI_NON_COMMENT_CHANNEL_RE.test(ch)) return false;
  if (text && YICAI_COMMENT_TEXT_RE.test(text)) return true;
  return false;
}
