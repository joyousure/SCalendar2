import fs from 'node:fs';
import path from 'node:path';

const OUTPUT_PATH = 'public/data/macro.json';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeBuffer(buf, contentType) {
  const headLen = Math.min(buf.length, 2048);
  let headAscii = '';
  for (let i = 0; i < headLen; i += 1) {
    const b = buf[i];
    headAscii += b >= 32 && b < 127 ? String.fromCharCode(b) : ' ';
  }
  const m = `${String(contentType || '')} ${headAscii}`.match(/charset=["']?\s*([a-z0-9_-]+)/i);
  const declared = m?.[1]?.toLowerCase() || '';
  const enc = declared === 'gbk' || declared === 'gb2312' || declared === 'gb18030' ? 'gb18030' : 'utf-8';
  try {
    return new TextDecoder(enc, { fatal: false }).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

async function fetchText(url, referer) {
  const headers = { 'User-Agent': UA, Accept: 'text/csv,application/xml,text/plain,*/*' };
  if (referer) headers.Referer = referer;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return decodeBuffer(buf, res.headers.get('content-type'));
}

function formatYmdFromDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseFredCsv(csvText) {
  const lines = String(csvText || '').trim().split(/\r?\n/).slice(1);
  const points = [];
  for (const line of lines) {
    const parts = line.split(',');
    if (parts.length < 2 || parts[1] === '.') continue;
    const period = parts[0].trim().slice(0, 7);
    const value = Number(parts[1].trim());
    if (/^\d{4}-\d{2}$/.test(period) && Number.isFinite(value)) {
      points.push({ period, value });
    }
  }
  return points;
}

async function fetchInternationalMacro() {
  const series = {};
  const sourcesUsed = [];

  const fredSeries = [
    ['cn_cpi_yoy', 'CPALTT01CNM659N', 'CPI同比'],
    ['cn_m2_yoy', 'MYAGM2CNM189S', 'M2广义货币'],
    ['cn_10y_yield', 'IRLTLT01CNM156N', '10年期国债'],
    ['cn_export_val', 'XTEXVA01CNM667S', '出口额基准'],
    ['cn_import_val', 'XTIMVA01CNM667S', '进口额基准'],
  ];

  for (const [key, fredId] of fredSeries) {
    try {
      const csv = await fetchText(
        `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(fredId)}`,
        'https://fred.stlouisfed.org/'
      );
      const parsed = parseFredCsv(csv);
      if (parsed.length > 0) {
        series[key] = parsed.slice(-24);
      }
    } catch {}
  }
  if (Object.keys(series).length > 0) sourcesUsed.push('FRED/OECD');

  const headlines = [];
  const rssList = [
    ['Federal Reserve', 'https://www.federalreserve.gov/feeds/press_all.xml', 'https://www.federalreserve.gov/'],
    ['BIS', 'https://www.bis.org/doclist/rss_all_categories.rss', 'https://www.bis.org/'],
    ['CNBC Economy', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', 'https://www.cnbc.com/'],
    ['Google Business', 'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-US&gl=US&ceid=US:en', 'https://news.google.com/'],
  ];

  for (const [mediaName, rssUrl, referer] of rssList) {
    try {
      const xml = await fetchText(rssUrl, referer);
      const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
      let m;
      let count = 0;
      while ((m = itemRe.exec(xml)) && count < 4) {
        const titleMatch = m[1].match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
        const dateMatch = m[1].match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i);
        const rawTitle = (titleMatch ? titleMatch[1] : '')
          .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
          .replace(/<[^>]+>/g, '')
          .trim();
        if (rawTitle) {
          count += 1;
          const parsedDate = dateMatch ? new Date(dateMatch[1]) : null;
          const pubDate =
            parsedDate && !Number.isNaN(parsedDate.getTime())
              ? formatYmdFromDate(parsedDate)
              : formatYmdFromDate(new Date());
          headlines.push({
            media: mediaName,
            title: rawTitle,
            pubDate,
          });
        }
      }
      if (count > 0) sourcesUsed.push(mediaName);
    } catch {}
  }

  return {
    ok: Object.keys(series).length > 0 || headlines.length > 0,
    syncedAt: Date.now(),
    sourcesUsed: Array.from(new Set(sourcesUsed)),
    series,
    headlines,
  };
}

function mergeFiniteSeries(prevSeries = {}, freshSeries = {}) {
  const merged = {};
  const allKeys = new Set([...Object.keys(prevSeries), ...Object.keys(freshSeries)]);
  for (const key of allKeys) {
    const byPeriod = new Map();
    const ingest = (list) => {
      if (Array.isArray(list)) {
        for (const pt of list) {
          const p = String(pt?.period || '').slice(0, 7);
          const v = Number(pt?.value);
          if (/^\d{4}-\d{2}$/.test(p) && Number.isFinite(v)) {
            byPeriod.set(p, v);
          }
        }
      } else if (list && typeof list === 'object') {
        for (const [p, rawV] of Object.entries(list)) {
          const v = Number(rawV);
          if (/^\d{4}-\d{2}$/.test(p) && Number.isFinite(v)) {
            byPeriod.set(p, v);
          }
        }
      }
    };
    ingest(prevSeries[key]);
    ingest(freshSeries[key]);
    const sorted = Array.from(byPeriod.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-36)
      .map(([period, value]) => ({ period, value }));
    if (sorted.length > 0) {
      merged[key] = sorted;
    }
  }
  return merged;
}

async function main() {
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });

  let prev = { ok: true, series: {}, headlines: [], sourcesUsed: [] };
  try {
    prev = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
  } catch {}

  const fresh = await fetchInternationalMacro();
  const mergedSeries = mergeFiniteSeries(prev.series || {}, fresh.series || {});
  const finalData = {
    ok: true,
    syncedAt: Date.now(),
    sourcesUsed: fresh.sourcesUsed.length > 0 ? fresh.sourcesUsed : (prev.sourcesUsed || []),
    series: mergedSeries,
    headlines: fresh.headlines.length > 0 ? fresh.headlines : (prev.headlines || []),
  };

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(finalData, null, 2));
  console.log(
    `Macro synced to ${OUTPUT_PATH}. Sources:`,
    finalData.sourcesUsed.join(', '),
    'Headlines:',
    finalData.headlines.length
  );
}

main().catch((e) => {
  console.error('Macro scrape error:', e);
  process.exitCode = 1;
});