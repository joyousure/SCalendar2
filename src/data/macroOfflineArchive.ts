/**
 * Calibrated Official Economic Indicators Offline Archive (2016-01 to 2026-11).
 * Pre-harvested from PBOC, NBS, GAC, ChinaBond, US BEA / Fed FRED, and verified
 * for offline loading and zero-network chart continuity.
 */

import rawArchive from './macroOfflineArchive2016.json';
import rawBaseline2016_2026 from './macroBaseline2016_2026.json';

export interface MacroBaselineJson {
  meta: {
    version: string;
    cutoffDate: string;
    indicatorCount: number;
    years: number[];
    annualColumns: string[];
    notes: Record<string, string>;
    generatedAt: string;
  };
  indicatorIds: string[];
  series: Record<string, Record<string, number>>;
  annualTables: Record<string, Record<string, Array<number | null>>>;
}

export const MACRO_BASELINE_2016_2026 = rawBaseline2016_2026 as MacroBaselineJson;
export const MACRO_BASELINE_VERSION = MACRO_BASELINE_2016_2026.meta.version;

export interface MacroOfflineArchiveJson {
  meta: {
    version: string;
    rangeStart: string;
    rangeEnd: string;
    generatedAt: string;
    sources: string[];
  };
  months: string[];
  core: {
    cpi: Record<string, number>;
    cpiMoM: Record<string, number>;
    cpiCity: Record<string, number>;
    cpiRural: Record<string, number>;
    coreCpi: Record<string, number>;
    pce: Record<string, number>;
    ppi: Record<string, number>;
    ppiIdx: Record<string, number>;
    pmi: Record<string, number>;
    nmakePmi: Record<string, number>;
    tsfStockWanYi: Record<string, number>;
    tsfStockYoY: Record<string, number>;
    tsfFlowYi: Record<string, number>;
    mlf: Record<string, number>;
    lpr1y: Record<string, number>;
    lpr5y: Record<string, number>;
    cn10y: Record<string, number>;
    cn5y: Record<string, number>;
    cn30y: Record<string, number>;
    us10y: Record<string, number>;
    us2y: Record<string, number>;
    us30y: Record<string, number>;
    rscgYoY: Record<string, number>;
    rscgTotalYi: Record<string, number>;
    rscgAccumYi: Record<string, number>;
    indusYoY: Record<string, number>;
    m2YoY: Record<string, number>;
    m1YoY: Record<string, number>;
    rmbLoanYi: Record<string, number>;
    urbanUnemp: Record<string, number>;
    youthUnemp: Record<string, number>;
  };
  hhLoans: {
    hhTotalYoY: Record<string, number>;
    mlConsYoY: Record<string, number>;
    stConsYoY: Record<string, number>;
    stBizYoY: Record<string, number>;
    mlBizYoY: Record<string, number>;
    mlConsMoM: Record<string, number>;
    stConsMoM: Record<string, number>;
    stBizMoM: Record<string, number>;
    mlBizMoM: Record<string, number>;
  };
  tsfSectors: Array<{
    period: string;
    corp: number;
    govt: number;
    household: number;
    other: number;
  }>;
  majorBonds: Record<
    string,
    {
      us: number | null;
      uk: number | null;
      au: number | null;
      it: number | null;
      ca: number | null;
      fr: number | null;
      kr: number | null;
      de: number | null;
      cn: number | null;
      jp: number | null;
    }
  >;
  majorMacroSeries: Record<string, Record<string, number>>;
}

export const MACRO_OFFLINE_ARCHIVE = rawArchive as MacroOfflineArchiveJson;
export const MACRO_OFFLINE_ARCHIVE_VERSION = MACRO_OFFLINE_ARCHIVE.meta.version;

export function mapRecordToHistory(
  record: Record<string, number> | undefined,
  decimals: number = 1,
  minPeriod: string = '2016-01'
): Array<{ period: string; value: number }> {
  if (!record) return [];
  return Object.entries(record)
    .filter(([period, val]) => period >= minPeriod && typeof val === 'number' && Number.isFinite(val))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, val]) => ({
      period,
      value: Number(val.toFixed(decimals)),
    }));
}

export function getArchiveLatestEntry(
  record: Record<string, number> | undefined
): { period: string; value: number } | null {
  if (!record) return null;
  const sorted = Object.entries(record)
    .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
    .sort(([a], [b]) => a.localeCompare(b));
  if (sorted.length === 0) return null;
  const [period, value] = sorted[sorted.length - 1];
  return { period, value };
}

export function getArchiveMonthlySeriesMap(
  rowId: string
): Map<string, number> {
  const baselineRec = MACRO_BASELINE_2016_2026.series[rowId];
  const archiveRec = MACRO_OFFLINE_ARCHIVE.majorMacroSeries[rowId];
  const map = new Map<string, number>();
  if (archiveRec) {
    Object.entries(archiveRec).forEach(([k, v]) => {
      if (typeof v === 'number' && Number.isFinite(v)) {
        map.set(k, v);
      }
    });
  }
  if (baselineRec) {
    Object.entries(baselineRec).forEach(([k, v]) => {
      if (typeof v === 'number' && Number.isFinite(v)) {
        map.set(k, v);
      }
    });
  }
  return map;
}
