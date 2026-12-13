import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';

const OZ_TO_G = 31.1034768;
const KG_TO_OZ = 1000 / OZ_TO_G; // 32.15074656862798 oz/kg
const LB_TO_MT = 2204.62262185;
const COMEX_HG_CENTS_LB_TO_USD_T = 22.046226;
const STORAGE_KEY = 'cm_terminal_4d_v1';
const SINA_METAL_LIVE_URL =
  'https://hq.sinajs.cn/list=fx_susdcnh,nf_AU0,nf_AG0,nf_CU0,nf_AL0,nf_ZN0,nf_NI0,nf_SN0,hf_GC,hf_SI,hf_XPT,hf_HG,hf_CAD,hf_AHD,hf_ZSD,hf_NID,hf_SND';

export type MetalCode = 'AU' | 'AG' | 'PT' | 'CU' | 'AL' | 'ZN' | 'SN' | 'NI';
export type TaxRegime = 'FTA' | 'MFN';
export type GlobalAnchorMode = 'PRIMARY' | 'SECONDARY';
export type CopperComexUnit = 'usd_t' | 'cents_lb';

export interface MetalArbitrageTerminalProps {
  onDrawerOpenChange?: (open: boolean) => void;
  refreshTrigger?: number;
  onUpdatedTimeChange?: (timeStr: string) => void;
}

interface MetalConfigInput {
  code: MetalCode;
  name: string;
  category: 'precious' | 'industrial';
  domSpotName: string;
  domSpotPrice: number;
  domFutName: string;
  domFutPrice: number;
  domUnit: string;
  mainName: string;
  mainPrice: number;
  mainUnit: '$/oz' | '$/t';
  subName?: string;
  subPrice?: number;
  subUnit?: '$/oz' | '$/t';
  cifPremium: number;
  cifUnit: '$/oz' | '$/t';
  brandSwapUsd: number;
  lmeCash3M: number;
  importVat: number;
  importDutyFTA: number;
  importDutyMFN: number;
  exportVatLoss: number;
  exportDuty: number;
  domContractSize: number;
  domContractUnit: 'g' | 'kg' | 't';
  domContractLabel: string;
  foreignContractSize: number;
  foreignContractUnit: 'oz' | 't';
  foreignContractLabel: string;
  foreignUsContractSize?: number;
  foreignUsContractLabel?: string;
  taxNote: string;
}

interface TerminalPersistedState {
  version: number;
  spotFx: number;
  swapPips3M: number;
  dteDays: number;
  usdRate: number;
  cnyRate: number;
  carryDays: number;
  nightGapBuffer: boolean;
  taxRegime: TaxRegime;
  globalAnchor: GlobalAnchorMode;
  comexCuUnit: CopperComexUnit;
  darkMode: boolean;
  metals: Record<MetalCode, MetalConfigInput>;
}

interface ComputedMetalMetrics {
  config: MetalConfigInput;
  contractFx: number;
  activeAnchorKind: 'PRIMARY' | 'SECONDARY';
  activeAnchorName: string;
  rawGlobalQuote: number;
  globalAlignedPrice: number;
  isPromptAligned: boolean;
  isSqueezeAlert: boolean;
  activeGlobalUnit: '$/oz' | '$/t';
  globalPureUsdUnit: number;
  globalAllInUsdUnit: number;
  fobUsdUnit: number;
  activeImportDuty: number;
  baseImpParity: number;
  carryCost: number;
  gapCost: number;
  importParity: number;
  exportParity: number;
  deadbandLowerPct: number;
  futPremiumPct: number;
  spotPremiumPct: number;
  domBasis: number;
  signal: 'IMPORT_OPEN' | 'DEADBAND' | 'EXPORT_OPEN';
  pureImpliedFx: number;
  fxDevBps: number;
  priceDecimals: number;
}

const SVG_ICONS = {
  radar: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
      <path d="M12 2a10 10 0 1 0 10 10" />
      <path d="M12 6a6 6 0 1 0 6 6" />
      <path d="M12 10a2 2 0 1 0 2 2" />
      <path d="M12 12l7-7" />
    </svg>
  ),
  sliders: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </svg>
  ),
  chevronDown: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  ),
  chevronUp: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <polyline points="18 15 12 9 6 15" />
    </svg>
  ),
  reset: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  ),
  sun: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </svg>
  ),
  moon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  ),
  shield: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  ),
  alert: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  ),
  close: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  ),
  swap: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="m16 3 4 4-4 4" />
      <path d="M20 7H4" />
      <path d="m8 21-4-4 4-4" />
      <path d="M4 17h16" />
    </svg>
  ),
  calculator: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <rect width="16" height="20" x="4" y="2" rx="2" />
      <line x1="8" x2="16" y1="6" y2="6" />
      <line x1="16" x2="16" y1="14" y2="18" />
      <path d="M16 10h.01" />
      <path d="M12 10h.01" />
      <path d="M8 10h.01" />
      <path d="M12 14h.01" />
      <path d="M8 14h.01" />
      <path d="M12 18h.01" />
      <path d="M8 18h.01" />
    </svg>
  ),
  grid: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M3 9h18" />
      <path d="M3 15h18" />
      <path d="M9 3v18" />
      <path d="M15 3v18" />
    </svg>
  ),
  chart: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="M3 3v18h18" />
      <path d="M7 10h7" />
      <path d="M7 14h11" />
      <path d="M7 6h4" />
    </svg>
  ),
  anchor: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <circle cx="12" cy="5" r="3" />
      <line x1="12" x2="12" y1="22" y2="8" />
      <path d="M5 12H2a10 10 0 0 0 20 0h-3" />
    </svg>
  ),
};

const METAL_ORDER: MetalCode[] = ['AU', 'AG', 'PT', 'CU', 'AL', 'ZN', 'SN', 'NI'];

function createDefaultBenchmarkState(initialDark = false): TerminalPersistedState {
  return {
    version: 1,
    spotFx: 6.6802,
    swapPips3M: 0,
    dteDays: 45,
    usdRate: 0.048,
    cnyRate: 0.025,
    carryDays: 30,
    nightGapBuffer: false,
    taxRegime: 'FTA',
    globalAnchor: 'PRIMARY',
    comexCuUnit: 'usd_t',
    darkMode: initialDark,
    metals: {
      AU: {
        code: 'AU',
        name: '黄金',
        category: 'precious',
        domSpotName: 'Au99.99',
        domSpotPrice: 781.73,
        domFutName: '上期所 AU主力',
        domFutPrice: 783.2,
        domUnit: '元/克',
        mainName: 'LBMA 伦敦金',
        mainPrice: 3795.15,
        mainUnit: '$/oz',
        subName: 'COMEX 黄金',
        subPrice: 3812.4,
        subUnit: '$/oz',
        cifPremium: 1.5,
        cifUnit: '$/oz',
        brandSwapUsd: 0,
        lmeCash3M: 0,
        importVat: 0,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0,
        exportDuty: 0,
        domContractSize: 1000,
        domContractUnit: 'g',
        domContractLabel: '1000g/手',
        foreignContractSize: 100,
        foreignContractUnit: 'oz',
        foreignContractLabel: 'COMEX 100oz/手',
        taxNote: '央行配额管制 · 统计套利',
      },
      AG: {
        code: 'AG',
        name: '白银',
        category: 'precious',
        domSpotName: '1#国标银',
        domSpotPrice: 10258,
        domFutName: '上期所 AG主力',
        domFutPrice: 10285,
        domUnit: '元/千克',
        mainName: 'LBMA 伦敦银',
        mainPrice: 46.35,
        mainUnit: '$/oz',
        subName: 'COMEX 白银',
        subPrice: 46.68,
        subUnit: '$/oz',
        cifPremium: 0.15,
        cifUnit: '$/oz',
        brandSwapUsd: 0,
        lmeCash3M: 0,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 15,
        domContractUnit: 'kg',
        domContractLabel: '15kg/手',
        foreignContractSize: 5000,
        foreignContractUnit: 'oz',
        foreignContractLabel: 'COMEX 5000oz/手',
        taxNote: '进VAT 13% · 出口折损 13%',
      },
      PT: {
        code: 'PT',
        name: '铂金',
        category: 'precious',
        domSpotName: 'Pt99.95',
        domSpotPrice: 331.36,
        domFutName: '上金所 Pt(T+D)参考',
        domFutPrice: 332.5,
        domUnit: '元/克',
        mainName: 'LPPM 伦敦铂',
        mainPrice: 1378.9,
        mainUnit: '$/oz',
        subName: 'NYMEX 铂金',
        subPrice: 1385.5,
        subUnit: '$/oz',
        cifPremium: 10.0,
        cifUnit: '$/oz',
        brandSwapUsd: 0,
        lmeCash3M: 0,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 1000,
        domContractUnit: 'g',
        domContractLabel: '1000g/手',
        foreignContractSize: 50,
        foreignContractUnit: 'oz',
        foreignContractLabel: 'NYMEX 50oz/手',
        taxNote: '进VAT 13% · 出口折损 13%',
      },
      CU: {
        code: 'CU',
        name: '铜',
        category: 'industrial',
        domSpotName: '长江1#铜',
        domSpotPrice: 100460,
        domFutName: '上期所 CU主力',
        domFutPrice: 100280,
        domUnit: '元/吨',
        mainName: 'LME 铜(3M)',
        mainPrice: 12394.4,
        mainUnit: '$/t',
        subName: 'COMEX 铜',
        subPrice: 12554.4,
        subUnit: '$/t',
        cifPremium: 55,
        cifUnit: '$/t',
        brandSwapUsd: 20,
        lmeCash3M: 12,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0.01,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 5,
        domContractUnit: 't',
        domContractLabel: '5t/手',
        foreignContractSize: 25,
        foreignContractUnit: 't',
        foreignContractLabel: 'LME 25t/手',
        foreignUsContractSize: 11.3398,
        foreignUsContractLabel: 'COMEX 11.3398t/手',
        taxNote: '进VAT 13% · 税0%(MFN 1%)',
      },
      AL: {
        code: 'AL',
        name: '铝',
        category: 'industrial',
        domSpotName: '长江A00铝',
        domSpotPrice: 22410,
        domFutName: '上期所 AL主力',
        domFutPrice: 22380,
        domUnit: '元/吨',
        mainName: 'LME 铝(3M)',
        mainPrice: 2856.35,
        mainUnit: '$/t',
        cifPremium: 110,
        cifUnit: '$/t',
        brandSwapUsd: 15,
        lmeCash3M: -18,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0.13,
        exportDuty: 0.15,
        domContractSize: 5,
        domContractUnit: 't',
        domContractLabel: '5t/手',
        foreignContractSize: 25,
        foreignContractUnit: 't',
        foreignContractLabel: 'LME 25t/手',
        taxNote: '含15%出口税 · VAT 13%',
      },
      ZN: {
        code: 'ZN',
        name: '锌',
        category: 'industrial',
        domSpotName: '长江0#锌',
        domSpotPrice: 24220,
        domFutName: '上期所 ZN主力',
        domFutPrice: 24190,
        domUnit: '元/吨',
        mainName: 'LME 锌(3M)',
        mainPrice: 3559.93,
        mainUnit: '$/t',
        cifPremium: 95,
        cifUnit: '$/t',
        brandSwapUsd: 15,
        lmeCash3M: 5,
        importVat: 0.13,
        importDutyFTA: 0.01,
        importDutyMFN: 0.01,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 5,
        domContractUnit: 't',
        domContractLabel: '5t/手',
        foreignContractSize: 25,
        foreignContractUnit: 't',
        foreignContractLabel: 'LME 25t/手',
        taxNote: '进税 1% · VAT 13%',
      },
      SN: {
        code: 'SN',
        name: '锡',
        category: 'industrial',
        domSpotName: '长江1#锡',
        domSpotPrice: 331100,
        domFutName: '上期所 SN主力',
        domFutPrice: 330800,
        domUnit: '元/吨',
        mainName: 'LME 锡(3M)',
        mainPrice: 41648.3,
        mainUnit: '$/t',
        cifPremium: 280,
        cifUnit: '$/t',
        brandSwapUsd: 40,
        lmeCash3M: 45,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 1,
        domContractUnit: 't',
        domContractLabel: '1t/手',
        foreignContractSize: 5,
        foreignContractUnit: 't',
        foreignContractLabel: 'LME 5t/手',
        taxNote: '进VAT 13% · 零关税',
      },
      NI: {
        code: 'NI',
        name: '镍',
        category: 'industrial',
        domSpotName: 'SMM 1#电解镍',
        domSpotPrice: 120150,
        domFutName: '上期所 NI主力',
        domFutPrice: 120300,
        domUnit: '元/吨',
        mainName: 'LME 镍(3M)',
        mainPrice: 15624.65,
        mainUnit: '$/t',
        cifPremium: 180,
        cifUnit: '$/t',
        brandSwapUsd: 30,
        lmeCash3M: -85,
        importVat: 0.13,
        importDutyFTA: 0.01,
        importDutyMFN: 0.02,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 1,
        domContractUnit: 't',
        domContractLabel: '1t/手',
        foreignContractSize: 25,
        foreignContractUnit: 't',
        foreignContractLabel: 'LME 25t/手',
        taxNote: '进税 1%(MFN 2%) · VAT 13%',
      },
    },
  };
}

function safeFinite(val: unknown, fallback: number, min = 0, max = 1e9): number {
  if (typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max) {
    return val;
  }
  return fallback;
}

function safeDeepMergeState(raw: unknown, initialDark: boolean): TerminalPersistedState {
  const base = createDefaultBenchmarkState(initialDark);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const obj = raw as Record<string, unknown>;
  const rawMetals =
    obj.metals && typeof obj.metals === 'object' && !Array.isArray(obj.metals)
      ? (obj.metals as Record<string, unknown>)
      : {};

  const mergedMetals = { ...base.metals };
  for (const code of METAL_ORDER) {
    const def = base.metals[code];
    const candidate = rawMetals[code];
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      const m = candidate as Record<string, unknown>;
      mergedMetals[code] = {
        ...def,
        domSpotPrice: safeFinite(m.domSpotPrice, def.domSpotPrice, 0.0001),
        domFutPrice: safeFinite(m.domFutPrice, def.domFutPrice, 0.0001),
        mainPrice: safeFinite(m.mainPrice, def.mainPrice, 0.0001),
        subPrice:
          def.subPrice !== undefined
            ? safeFinite(m.subPrice, def.subPrice, 0.0001)
            : undefined,
        cifPremium: safeFinite(m.cifPremium, def.cifPremium, -5000, 10000),
        brandSwapUsd: safeFinite(m.brandSwapUsd, def.brandSwapUsd, 0, 5000),
        lmeCash3M: safeFinite(m.lmeCash3M, def.lmeCash3M, -5000, 5000),
      };
    }
  }

  return {
    version: 1,
    spotFx: safeFinite(obj.spotFx, base.spotFx, 1, 20),
    swapPips3M: safeFinite(obj.swapPips3M, base.swapPips3M, -5000, 5000),
    dteDays: Math.round(safeFinite(obj.dteDays, base.dteDays, 1, 180)),
    usdRate: safeFinite(obj.usdRate, base.usdRate, 0, 0.5),
    cnyRate: safeFinite(obj.cnyRate, base.cnyRate, 0, 0.5),
    carryDays: Math.round(safeFinite(obj.carryDays, base.carryDays, 0, 365)),
    nightGapBuffer:
      typeof obj.nightGapBuffer === 'boolean' ? obj.nightGapBuffer : base.nightGapBuffer,
    taxRegime: obj.taxRegime === 'MFN' ? 'MFN' : 'FTA',
    globalAnchor: obj.globalAnchor === 'SECONDARY' ? 'SECONDARY' : 'PRIMARY',
    comexCuUnit: obj.comexCuUnit === 'cents_lb' ? 'cents_lb' : 'usd_t',
    darkMode: typeof obj.darkMode === 'boolean' ? obj.darkMode : initialDark,
    metals: mergedMetals,
  };
}

function loadStateSafe(initialDark: boolean): TerminalPersistedState {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const rawStr = window.localStorage.getItem(STORAGE_KEY);
      if (rawStr) {
        return safeDeepMergeState(JSON.parse(rawStr), initialDark);
      }
    }
  } catch {
    // fallback safely to benchmark snapshot
  }
  return createDefaultBenchmarkState(initialDark);
}

function saveStateSafe(state: TerminalPersistedState): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore localStorage quota/privacy errors
  }
}

function computeForwardFxRate(
  spotFx: number,
  cnyRateDecimal: number,
  usdRateDecimal: number,
  dteDays: number
): number {
  const clampedDte = Math.min(180, Math.max(1, dteDays));
  const denom = Math.max(0.0001, 1 + usdRateDecimal * (clampedDte / 360));
  return spotFx * ((1 + cnyRateDecimal * (clampedDte / 360)) / denom);
}

interface ParsedSinaMetalQuotes {
  spotFx?: number;
  domFutures: Partial<Record<MetalCode, number>>;
  foreignPrimary: Partial<Record<MetalCode, number>>;
  foreignSecondary: Partial<Record<MetalCode, number>>;
}

function parseSinaQuotesText(rawText: string): ParsedSinaMetalQuotes | null {
  if (!rawText || typeof rawText !== 'string') return null;
  const map: Record<string, string[]> = {};
  const re = /hq_str_([a-zA-Z0-9_]+)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rawText)) !== null) {
    if (m[2]) {
      map[m[1]] = m[2].split(',');
    }
  }
  if (Object.keys(map).length === 0) return null;

  const parseNum = (s: string | undefined, min = 0.0001, max = 1e8): number | undefined => {
    if (!s) return undefined;
    const n = Number(s.trim());
    return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
  };

  const fxParts = map.fx_susdcnh;
  const spotFx = fxParts
    ? parseNum(fxParts[1], 4, 12) ?? parseNum(fxParts[8], 4, 12) ?? parseNum(fxParts[3], 4, 12)
    : undefined;

  const getNfPrice = (key: string, min = 1, max = 2e6): number | undefined => {
    const p = map[key];
    if (!p) return undefined;
    return (
      parseNum(p[8], min, max) ??
      parseNum(p[9], min, max) ??
      parseNum(p[10], min, max) ??
      parseNum(p[5], min, max) ??
      parseNum(p[2], min, max)
    );
  };

  const getHfPrice = (key: string, min = 0.1, max = 1e6): number | undefined => {
    const p = map[key];
    if (!p) return undefined;
    return parseNum(p[0], min, max) ?? parseNum(p[7], min, max);
  };

  const domFutures: Partial<Record<MetalCode, number>> = {
    AU: getNfPrice('nf_AU0', 100, 10000),
    AG: getNfPrice('nf_AG0', 500, 100000),
    CU: getNfPrice('nf_CU0', 10000, 500000),
    AL: getNfPrice('nf_AL0', 5000, 100000),
    ZN: getNfPrice('nf_ZN0', 5000, 150000),
    NI: getNfPrice('nf_NI0', 20000, 800000),
    SN: getNfPrice('nf_SN0', 50000, 1500000),
  };

  const hgCentsLb = getHfPrice('hf_HG', 50, 2000);
  const hgUsdT =
    hgCentsLb !== undefined ? Number((hgCentsLb * COMEX_HG_CENTS_LB_TO_USD_T).toFixed(2)) : undefined;

  const foreignPrimary: Partial<Record<MetalCode, number>> = {
    CU: getHfPrice('hf_CAD', 2000, 50000),
    AL: getHfPrice('hf_AHD', 500, 15000),
    ZN: getHfPrice('hf_ZSD', 500, 15000),
    NI: getHfPrice('hf_NID', 3000, 100000),
    SN: getHfPrice('hf_SND', 5000, 150000),
  };

  const gc = getHfPrice('hf_GC', 500, 20000);
  const si = getHfPrice('hf_SI', 5, 500);
  const xpt = getHfPrice('hf_XPT', 200, 10000);

  if (gc !== undefined) foreignPrimary.AU = gc;
  if (si !== undefined) foreignPrimary.AG = si;
  if (xpt !== undefined) foreignPrimary.PT = xpt;

  const foreignSecondary: Partial<Record<MetalCode, number>> = {
    AU: gc,
    AG: si,
    PT: xpt,
    CU: hgUsdT,
  };

  const hasAny =
    spotFx !== undefined ||
    Object.values(domFutures).some((v) => v !== undefined) ||
    Object.values(foreignPrimary).some((v) => v !== undefined) ||
    Object.values(foreignSecondary).some((v) => v !== undefined);

  return hasAny ? { spotFx, domFutures, foreignPrimary, foreignSecondary } : null;
}

async function fetchLiveMetalQuotes(): Promise<ParsedSinaMetalQuotes | null> {
  let timerId: ReturnType<typeof globalThis.setTimeout> | null = null;
  try {
    const capWin =
      typeof window !== 'undefined'
        ? (window as unknown as {
            Capacitor?: {
              isNativePlatform?: () => boolean;
              Plugins?: {
                CapacitorHttp?: {
                  request?: (opts: {
                    method: string;
                    url: string;
                    headers?: Record<string, string>;
                    responseType?: string;
                    connectTimeout?: number;
                    readTimeout?: number;
                  }) => Promise<{ status?: number; data?: unknown }>;
                };
              };
            };
          })
        : null;

    if (
      capWin?.Capacitor?.isNativePlatform?.() &&
      capWin.Capacitor.Plugins?.CapacitorHttp?.request
    ) {
      const resp = await Promise.race([
        capWin.Capacitor.Plugins.CapacitorHttp.request({
          method: 'GET',
          url: SINA_METAL_LIVE_URL,
          headers: {
            Referer: 'https://finance.sina.com.cn',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          },
          responseType: 'text',
          connectTimeout: 8000,
          readTimeout: 8000,
        }),
        new Promise<null>((resolve) => {
          timerId = globalThis.setTimeout(() => resolve(null), 8500);
        }),
      ]);
      if (
        resp &&
        (resp.status === undefined || (resp.status >= 200 && resp.status < 400)) &&
        typeof resp.data === 'string' &&
        resp.data.length > 0
      ) {
        return parseSinaQuotesText(resp.data);
      }
    }
  } catch {
    // Offline fallback handled cleanly by caller
  } finally {
    if (timerId !== null) {
      globalThis.clearTimeout(timerId);
    }
  }

  return null;
}

function computeMetalMetrics(
  config: MetalConfigInput,
  params: {
    spotFx: number;
    swapPips3M: number;
    dteDays: number;
    usdRate: number;
    cnyRate: number;
    carryDays: number;
    nightGapBuffer: boolean;
    taxRegime: TaxRegime;
    globalAnchor: GlobalAnchorMode;
  },
  fxOverride?: number,
  globalPriceScale = 1
): ComputedMetalMetrics {
  const {
    spotFx,
    dteDays,
    usdRate,
    cnyRate,
    carryDays,
    nightGapBuffer,
    taxRegime,
    globalAnchor,
  } = params;

  const clampedDte = Math.min(180, Math.max(1, dteDays));

  // 1.2 利率平价远期定价（贵金属锚定即期 spotFx，有色金属锚定 DTE 远期 forwardRate）
  const baseContractFx =
    config.category === 'precious'
      ? spotFx
      : computeForwardFxRate(spotFx, cnyRate, usdRate, clampedDte);
  const contractFx = fxOverride !== undefined ? fxOverride : baseContractFx;

  // 1.3 国际基准价对齐 P_global_aligned
  const hasSubAnchor = typeof config.subPrice === 'number' && Number.isFinite(config.subPrice);
  const useSecondary = globalAnchor === 'SECONDARY' && hasSubAnchor;
  const activeAnchorKind: 'PRIMARY' | 'SECONDARY' = useSecondary ? 'SECONDARY' : 'PRIMARY';
  const activeAnchorName = useSecondary && config.subName ? config.subName : config.mainName;
  const activeGlobalUnit = useSecondary && config.subUnit ? config.subUnit : config.mainUnit;
  const rawGlobalQuote =
    useSecondary && config.subPrice !== undefined ? config.subPrice : config.mainPrice;

  const isPromptAligned = !useSecondary && config.category === 'industrial';
  const baseAligned = isPromptAligned
    ? rawGlobalQuote + config.lmeCash3M * ((90 - clampedDte) / 90)
    : rawGlobalQuote;
  const globalAlignedPrice = Math.max(0, baseAligned * globalPriceScale);
  const isSqueezeAlert = config.category === 'industrial' && config.lmeCash3M > 30;

  // 2. 量纲换算、升贴水、品牌置换与离岸物流费
  const cifRaw = config.cifPremium;
  const brandSwap = config.brandSwapUsd;

  let globalPureUsdUnit = 0;
  let globalAllInUsdUnit = 0;
  let fobUsdUnit = 0;

  if (config.code === 'AU' || config.code === 'PT') {
    globalPureUsdUnit = globalAlignedPrice / OZ_TO_G;
    globalAllInUsdUnit = (globalAlignedPrice + cifRaw) / OZ_TO_G;
    fobUsdUnit = config.code === 'AU' ? 0 : (0.5 * cifRaw) / OZ_TO_G;
  } else if (config.code === 'AG') {
    globalPureUsdUnit = globalAlignedPrice * KG_TO_OZ;
    globalAllInUsdUnit = (globalAlignedPrice + cifRaw) * KG_TO_OZ;
    fobUsdUnit = 0.5 * cifRaw * KG_TO_OZ;
  } else {
    globalPureUsdUnit = globalAlignedPrice;
    globalAllInUsdUnit = globalAlignedPrice + cifRaw + brandSwap;
    fobUsdUnit = 0.5 * cifRaw;
  }

  // 3. 持仓资金成本与双向全成本平价（含增值税垫资）
  const activeImportDuty =
    taxRegime === 'FTA' ? config.importDutyFTA : config.importDutyMFN;

  const baseImpParity =
    globalAllInUsdUnit * contractFx * (1 + activeImportDuty) * (1 + config.importVat);

  const carryCost =
    config.code === 'AU'
      ? 0
      : baseImpParity * ((usdRate * 0.7 + cnyRate * 0.3) * (carryDays / 365)) +
        baseImpParity *
          (config.importVat / (1 + config.importVat)) *
          cnyRate *
          (15 / 365);

  const gapCost = nightGapBuffer ? baseImpParity * 0.003 : 0;
  const importParity = baseImpParity + carryCost + gapCost;

  const exportNumerator = Math.max(0, globalPureUsdUnit - fobUsdUnit) * contractFx;
  const exportParity =
    exportNumerator / ((1 + config.exportVatLoss) * (1 + config.exportDuty));

  const deadbandLowerPct =
    importParity > 0 ? ((exportParity - importParity) / importParity) * 100 : 0;

  // 5. 期现双维衍生指标与纯净隐含汇率
  const futPremiumPct =
    importParity > 0 ? ((config.domFutPrice - importParity) / importParity) * 100 : 0;
  const spotPremiumPct =
    importParity > 0 ? ((config.domSpotPrice - importParity) / importParity) * 100 : 0;
  const domBasis = config.domSpotPrice - config.domFutPrice;

  let signal: 'IMPORT_OPEN' | 'DEADBAND' | 'EXPORT_OPEN' = 'DEADBAND';
  if (config.domFutPrice > importParity) {
    signal = 'IMPORT_OPEN';
  } else if (config.domFutPrice < exportParity) {
    signal = 'EXPORT_OPEN';
  }

  const pureFxDenominator =
    globalAllInUsdUnit * (1 + activeImportDuty) * (1 + config.importVat);
  const pureImpliedFx =
    pureFxDenominator > 0
      ? (config.domFutPrice - carryCost - gapCost) / pureFxDenominator
      : contractFx;
  const fxDevBps =
    contractFx > 0 ? ((pureImpliedFx - contractFx) / contractFx) * 10000 : 0;

  const priceDecimals = config.code === 'AU' || config.code === 'PT' ? 2 : 0;

  return {
    config,
    contractFx,
    activeAnchorKind,
    activeAnchorName,
    rawGlobalQuote,
    globalAlignedPrice,
    isPromptAligned,
    isSqueezeAlert,
    activeGlobalUnit,
    globalPureUsdUnit,
    globalAllInUsdUnit,
    fobUsdUnit,
    activeImportDuty,
    baseImpParity,
    carryCost,
    gapCost,
    importParity,
    exportParity,
    deadbandLowerPct,
    futPremiumPct,
    spotPremiumPct,
    domBasis,
    signal,
    pureImpliedFx,
    fxDevBps,
    priceDecimals,
  };
}

function fmtPrice(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtSignedPrice(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '0';
  const prefix = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${prefix}${Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function fmtSignedPct(value: number): string {
  if (!Number.isFinite(value)) return '0.00%';
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(2)}%`;
}

function fmtSignedBps(value: number): string {
  if (!Number.isFinite(value)) return '0 bps';
  const rounded = Math.round(value);
  const prefix = rounded > 0 ? '+' : '';
  return `${prefix}${rounded} bps`;
}

interface DecimalInputProps {
  value: number;
  decimals?: number;
  onChange: (nextVal: number) => void;
  className?: string;
  ariaLabel?: string;
  allowNegative?: boolean;
  minVal?: number;
  maxVal?: number;
}

const DecimalNumberInput: React.FC<DecimalInputProps> = ({
  value,
  decimals = 2,
  onChange,
  className = '',
  ariaLabel,
  allowNegative = false,
  minVal,
  maxVal,
}) => {
  const formatted = useMemo(() => {
    if (!Number.isFinite(value)) return '0';
    return decimals === 0 ? String(Math.round(value)) : String(Number(value.toFixed(decimals)));
  }, [value, decimals]);

  const [draft, setDraft] = useState(formatted);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatted);
    }
  }, [formatted, focused]);

  const commitValue = (parsed: number): number => {
    let next = Number.isFinite(parsed) ? parsed : 0;
    if (!allowNegative && next < 0) next = 0;
    if (minVal !== undefined && next < minVal) next = minVal;
    if (maxVal !== undefined && next > maxVal) next = maxVal;
    return Number.isFinite(next) ? next : 0;
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={focused ? draft : formatted}
      onFocus={(e) => {
        setFocused(true);
        setDraft(formatted);
        e.currentTarget.select();
      }}
      onBlur={() => {
        setFocused(false);
        const trimmed = draft.trim();
        if (trimmed === '' || trimmed === '-' || trimmed === '.') {
          const fallbackVal = commitValue(0);
          onChange(fallbackVal);
          setDraft(
            decimals === 0
              ? String(Math.round(fallbackVal))
              : String(Number(fallbackVal.toFixed(decimals)))
          );
          return;
        }
        const parsed = parseFloat(trimmed.replace(/,/g, ''));
        if (Number.isFinite(parsed)) {
          const clamped = commitValue(parsed);
          onChange(clamped);
          setDraft(
            decimals === 0
              ? String(Math.round(clamped))
              : String(Number(clamped.toFixed(decimals)))
          );
          return;
        }
        setDraft(formatted);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        const regex = allowNegative ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/;
        if (regex.test(raw) || raw === '' || (allowNegative && raw === '-')) {
          setDraft(raw);
          if (raw === '' || raw === '-' || raw === '.' || raw === '-.') {
            onChange(0);
            return;
          }
          const parsed = parseFloat(raw);
          if (Number.isFinite(parsed) && (allowNegative || parsed >= 0)) {
            let liveVal = parsed;
            if (maxVal !== undefined && liveVal > maxVal) liveVal = maxVal;
            onChange(liveVal);
          }
        }
      }}
      className={className}
    />
  );
};

export const MetalArbitrageTerminal: React.FC<MetalArbitrageTerminalProps> = ({
  onDrawerOpenChange,
  refreshTrigger = 0,
  onUpdatedTimeChange,
}) => {
  const initialDarkDetected =
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('dark');

  const [state, setState] = useState<TerminalPersistedState>(() =>
    loadStateSafe(initialDarkDetected)
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedCode, setSelectedCode] = useState<MetalCode | null>(null);
  const [hedgeDomLots, setHedgeDomLots] = useState<number>(10);
  const [domMarginRatePct, setDomMarginRatePct] = useState<number>(12);
  const [resetToast, setResetToast] = useState<string | null>(null);
  const [isLiveSyncing, setIsLiveSyncing] = useState(false);
  const lastTriggerTargetRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    saveStateSafe(state);
  }, [state]);

  const closeDrawer = useCallback(() => {
    setSelectedCode(null);
    window.setTimeout(() => {
      lastTriggerTargetRef.current?.focus?.();
    }, 30);
  }, []);

  useEffect(() => {
    onDrawerOpenChange?.(Boolean(selectedCode));
  }, [selectedCode, onDrawerOpenChange]);

  useEffect(() => {
    return () => {
      onDrawerOpenChange?.(false);
    };
  }, [onDrawerOpenChange]);

  useSystemBackLayer(
    Boolean(selectedCode),
    closeDrawer,
    BACK_PRIORITY.MODAL,
    'metal-4d-drawer'
  );

  useEffect(() => {
    if (!selectedCode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeDrawer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCode, closeDrawer]);

  const applyLiveQuotes = useCallback(
    (quotes: ParsedSinaMetalQuotes, baseSnapshot?: TerminalPersistedState) => {
      setState((prev) => {
        const src = baseSnapshot ?? prev;
        const nextMetals = { ...src.metals };
        for (const code of METAL_ORDER) {
          const cur = src.metals[code];
          const liveDomFut = quotes.domFutures[code];
          const liveMain = quotes.foreignPrimary[code];
          const liveSub = quotes.foreignSecondary[code];
          let nextSpot = cur.domSpotPrice;
          if (liveDomFut !== undefined && cur.domFutPrice > 0) {
            const basis = cur.domSpotPrice - cur.domFutPrice;
            nextSpot = Math.max(0.01, Number((liveDomFut + basis).toFixed(code === 'AU' || code === 'PT' ? 2 : 0)));
          }
          nextMetals[code] = {
            ...cur,
            domFutPrice: liveDomFut ?? cur.domFutPrice,
            domSpotPrice: nextSpot,
            mainPrice: liveMain ?? cur.mainPrice,
            subPrice: cur.subPrice !== undefined ? (liveSub ?? cur.subPrice) : undefined,
          };
        }
        return {
          ...src,
          spotFx: quotes.spotFx ?? src.spotFx,
          metals: nextMetals,
        };
      });
      onUpdatedTimeChange?.(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      );
    },
    [onUpdatedTimeChange]
  );

  const syncLiveFeed = useCallback(
    async (baseSnapshot?: TerminalPersistedState, silent = false) => {
      setIsLiveSyncing(true);
      try {
        const quotes = await fetchLiveMetalQuotes();
        if (quotes) {
          applyLiveQuotes(quotes, baseSnapshot);
          if (!silent) {
            setResetToast('已同步实时行情');
            window.setTimeout(() => setResetToast(null), 1800);
          }
        } else if (!silent) {
          setResetToast('已恢复基准快照');
          window.setTimeout(() => setResetToast(null), 1800);
        }
      } finally {
        setIsLiveSyncing(false);
      }
    },
    [applyLiveQuotes]
  );

  useEffect(() => {
    void syncLiveFeed(undefined, true);
  }, [syncLiveFeed]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      void syncLiveFeed(undefined, false);
    }
  }, [refreshTrigger, syncLiveFeed]);

  const handleResetBenchmark = useCallback(() => {
    const fresh = createDefaultBenchmarkState(state.darkMode);
    setState(fresh);
    saveStateSafe(fresh);
    setHedgeDomLots(10);
    setDomMarginRatePct(12);
    void syncLiveFeed(fresh, false);
  }, [state.darkMode, syncLiveFeed]);

  const updateMetalField = useCallback(
    (
      code: MetalCode,
      field:
        | 'domSpotPrice'
        | 'domFutPrice'
        | 'mainPrice'
        | 'subPrice'
        | 'cifPremium'
        | 'brandSwapUsd'
        | 'lmeCash3M',
      val: number
    ) => {
      setState((prev) => ({
        ...prev,
        metals: {
          ...prev.metals,
          [code]: {
            ...prev.metals[code],
            [field]: Number.isFinite(val) ? val : 0,
          },
        },
      }));
    },
    []
  );

  const engineParams = useMemo(
    () => ({
      spotFx: state.spotFx,
      swapPips3M: state.swapPips3M,
      dteDays: state.dteDays,
      usdRate: state.usdRate,
      cnyRate: state.cnyRate,
      carryDays: state.carryDays,
      nightGapBuffer: state.nightGapBuffer,
      taxRegime: state.taxRegime,
      globalAnchor: state.globalAnchor,
    }),
    [state]
  );

  const computedList = useMemo(() => {
    return METAL_ORDER.map((code) =>
      computeMetalMetrics(state.metals[code], engineParams)
    );
  }, [state.metals, engineParams]);

  const computedMap = useMemo(() => {
    const map = {} as Record<MetalCode, ComputedMetalMetrics>;
    for (const item of computedList) {
      map[item.config.code] = item;
    }
    return map;
  }, [computedList]);

  // 按期货盘面净溢价率 Fut_Premium_Pct 降序排列
  const sortedForBullet = useMemo(() => {
    return [...computedList].sort((a, b) => b.futPremiumPct - a.futPremiumPct);
  }, [computedList]);

  // 动态自适应比例尺：完整包裹最深死区、期货点与现货环，且圆点/圆环安全限制在 2%~98%
  const bulletScale = useMemo(() => {
    let minVal = -15;
    let maxVal = 10;
    for (const m of sortedForBullet) {
      minVal = Math.min(minVal, m.deadbandLowerPct, m.futPremiumPct, m.spotPremiumPct);
      maxVal = Math.max(maxVal, m.futPremiumPct, m.spotPremiumPct);
    }
    const minBound = Math.min(-15, Math.floor(minVal - 4));
    const maxBound = Math.max(10, Math.ceil(maxVal + 4));
    const span = Math.max(10, maxBound - minBound);
    return {
      minBound,
      maxBound,
      span,
      toPctPos: (val: number) =>
        Math.min(98, Math.max(2, ((val - minBound) / span) * 100)),
    };
  }, [sortedForBullet]);

  // 顶部雷达核心指标
  const radarMetrics = useMemo(() => {
    const clampedDte = Math.min(180, Math.max(1, state.dteDays));
    const industrialContractFx = computeForwardFxRate(
      state.spotFx,
      state.cnyRate,
      state.usdRate,
      clampedDte
    );
    const cuBasis =
      (state.metals.CU.subPrice ?? state.metals.CU.mainPrice) -
      state.metals.CU.mainPrice;
    const auEfp =
      (state.metals.AU.subPrice ?? state.metals.AU.mainPrice) -
      state.metals.AU.mainPrice;
    const cuDislocation = Math.abs(cuBasis) > 150;
    const auDislocation = Math.abs(auEfp) > 15;
    const usDislocation = cuDislocation || auDislocation;

    const auAgRatio =
      state.metals.AG.mainPrice > 0
        ? state.metals.AU.mainPrice / state.metals.AG.mainPrice
        : 0;
    const cuAuRatio =
      state.metals.AU.mainPrice > 0
        ? (state.metals.CU.mainPrice / LB_TO_MT / state.metals.AU.mainPrice) * 1000
        : 0;

    return {
      clampedDte,
      industrialContractFx,
      cuBasis,
      auEfp,
      cuDislocation,
      auDislocation,
      usDislocation,
      auAgRatio,
      cuAuRatio,
    };
  }, [state]);

  const selectedMetrics = selectedCode ? computedMap[selectedCode] : null;

  // 3×3 敏感度分析矩阵 (汇率 -1%, 0%, +1% × 外盘价格 -2%, 0%, +2%)
  const sensitivityMatrix = useMemo(() => {
    if (!selectedMetrics) return null;
    const fxDeltas = [-0.01, 0, 0.01];
    const priceDeltas = [-0.02, 0, 0.02];
    return fxDeltas.map((fxD) => ({
      fxDelta: fxD,
      fxValue: selectedMetrics.contractFx * (1 + fxD),
      cells: priceDeltas.map((pD) => {
        const res = computeMetalMetrics(
          selectedMetrics.config,
          engineParams,
          selectedMetrics.contractFx * (1 + fxD),
          1 + pD
        );
        return {
          priceDelta: pD,
          futPremiumPct: res.futPremiumPct,
          signal: res.signal,
        };
      }),
    }));
  }, [selectedMetrics, engineParams]);

  // 双口径跨市对冲与保证金风控计算器
  const hedgeCalculation = useMemo(() => {
    if (!selectedMetrics) return null;
    const cfg = selectedMetrics.config;
    const lots = Math.max(0, Number.isFinite(hedgeDomLots) ? hedgeDomLots : 0);
    const marginRate = Math.min(1, Math.max(0.01, (Number.isFinite(domMarginRatePct) ? domMarginRatePct : 12) / 100));
    const totalDomQty = lots * cfg.domContractSize;

    // 换算成外盘对应物理计量单位
    let physicalForeignUnitQty = totalDomQty;
    if (cfg.domContractUnit === 'g') {
      physicalForeignUnitQty = totalDomQty / OZ_TO_G;
    } else if (cfg.domContractUnit === 'kg') {
      physicalForeignUnitQty = totalDomQty * KG_TO_OZ;
    }

    const useComexCopperUnit =
      cfg.code === 'CU' &&
      selectedMetrics.activeAnchorKind === 'SECONDARY' &&
      Boolean(cfg.foreignUsContractSize);

    const foreignContractSize = useComexCopperUnit
      ? (cfg.foreignUsContractSize as number)
      : cfg.foreignContractSize;
    const foreignContractLabel = useComexCopperUnit
      ? (cfg.foreignUsContractLabel as string)
      : cfg.foreignContractLabel;

    const exactPhysicalForeignLots = foreignContractSize > 0 ? physicalForeignUnitQty / foreignContractSize : 0;
    const vatFactor = 1 + cfg.importVat;
    const exactSpreadForeignLots = exactPhysicalForeignLots * vatFactor;

    const formatWholeLotNote = (exact: number): string => {
      if (!Number.isFinite(exact) || exact <= 0) return '整手 0';
      const rounded = Math.round(exact);
      if (rounded === 0) return '整手 0 · 需迷你合约对冲';
      const deltaPct = ((rounded - exact) / exact) * 100;
      if (Math.abs(deltaPct) < 0.1) return `整手 ${rounded}`;
      return `整手 ${rounded} · 敞口差 ${deltaPct > 0 ? '+' : ''}${deltaPct.toFixed(1)}%`;
    };

    const physicalWholeNote = formatWholeLotNote(exactPhysicalForeignLots);
    const spreadWholeNote = formatWholeLotNote(exactSpreadForeignLots);

    const domNotionalRmb = totalDomQty * cfg.domFutPrice;
    const domInitialMarginRmb = domNotionalRmb * marginRate;

    const foreignNotionalPhysicalUsd = totalDomQty * selectedMetrics.globalPureUsdUnit;
    const foreignNotionalSpreadUsd = foreignNotionalPhysicalUsd * vatFactor;

    const foreignInitialMarginPhysicalUsd = foreignNotionalPhysicalUsd * 0.1;
    const foreignInitialMarginSpreadUsd = foreignNotionalSpreadUsd * 0.1;

    // 交易摩擦损耗：双边手续费(约万分之二) + 20bps 锁汇滑点
    const foreignNotionalSpreadRmb = foreignNotionalSpreadUsd * selectedMetrics.contractFx;
    const bilateralCommissionRmb = (domNotionalRmb + foreignNotionalSpreadRmb) * 0.0002;
    const fxSlippageRmb = foreignNotionalSpreadRmb * 0.002;
    const totalFrictionRmb = bilateralCommissionRmb + fxSlippageRmb;

    // 外盘单边反向波动 10% 时的追加备用金需求
    const adverse10ReservePhysicalUsd = foreignNotionalPhysicalUsd * 0.1;
    const adverse10ReserveSpreadUsd = foreignNotionalSpreadUsd * 0.1;
    const adverse10ReserveSpreadRmb =
      adverse10ReserveSpreadUsd * selectedMetrics.contractFx;

    return {
      totalDomQty,
      domUnitLabel: cfg.domContractUnit,
      physicalForeignUnitQty,
      foreignUnitLabel: cfg.foreignContractUnit,
      foreignContractLabel,
      exactPhysicalForeignLots,
      exactSpreadForeignLots,
      physicalWholeNote,
      spreadWholeNote,
      vatFactor,
      domNotionalRmb,
      domInitialMarginRmb,
      foreignNotionalPhysicalUsd,
      foreignNotionalSpreadUsd,
      foreignInitialMarginPhysicalUsd,
      foreignInitialMarginSpreadUsd,
      bilateralCommissionRmb,
      fxSlippageRmb,
      totalFrictionRmb,
      adverse10ReservePhysicalUsd,
      adverse10ReserveSpreadUsd,
      adverse10ReserveSpreadRmb,
    };
  }, [selectedMetrics, hedgeDomLots, domMarginRatePct]);

  const d = state.darkMode;

  const theme = useMemo(
    () =>
      d
        ? {
            root: 'bg-black text-slate-100',
            stickyBar:
              'bg-[#1C1C1E]/88 border-white/[0.08] text-slate-100 backdrop-blur-2xl backdrop-saturate-180',
            surface: 'bg-[#1C1C1E] border-white/[0.08]',
            surfaceSubtle: 'bg-[#2C2C2E] border-white/[0.08]',
            card: 'bg-[#1C1C1E] border-white/[0.08] hover:border-amber-500/45',
            textMuted: 'text-neutral-400',
            textSoft: 'text-neutral-200',
            input:
              'bg-[#2C2C2E] border-white/[0.1] text-slate-100 focus:border-amber-400',
            controlNeutral:
              'bg-[#2C2C2E] text-slate-200 border-white/[0.08] hover:bg-[#3A3A3C]',
            sheetBg: 'bg-[#1C1C1E] border-white/[0.1] text-slate-100',
            divider: 'border-white/[0.08]',
            deadbandFill: 'bg-neutral-700/45 border-neutral-600/50',
            zeroLine: 'bg-amber-400',
            bridgeLine: 'bg-neutral-400/75',
          }
        : {
            root: 'bg-[#F2F2F7] text-slate-900',
            stickyBar:
              'bg-white/85 border-black/[0.06] text-slate-900 backdrop-blur-2xl backdrop-saturate-180',
            surface: 'bg-white border-black/[0.06] shadow-2xs',
            surfaceSubtle: 'bg-[#F2F2F7] border-black/[0.06]',
            card: 'bg-white border-black/[0.06] hover:border-amber-500/60 shadow-2xs',
            textMuted: 'text-neutral-500',
            textSoft: 'text-neutral-700',
            input:
              'bg-[#F2F2F7] border-black/[0.08] text-slate-900 focus:border-amber-500',
            controlNeutral:
              'bg-[#F2F2F7] text-slate-700 border-black/[0.08] hover:bg-black/[0.06]',
            sheetBg: 'bg-white border-black/[0.08] text-slate-900',
            divider: 'border-black/[0.06]',
            deadbandFill: 'bg-neutral-200/85 border-neutral-300/75',
            zeroLine: 'bg-amber-600',
            bridgeLine: 'bg-neutral-500/75',
          },
    [d]
  );

  return (
    <div
      className={`w-full rounded-2xl border overflow-hidden transition-colors ${theme.root} ${
        d ? 'border-white/[0.08]' : 'border-black/[0.06]'
      }`}
      style={{
        fontVariantNumeric: 'tabular-nums',
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* 1. 顶部吸顶雷达 (Sticky Global Radar) */}
      <div className={`sticky top-0 z-20 border-b px-3 py-2 ${theme.stickyBar}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-amber-500 shrink-0">{SVG_ICONS.radar}</span>
            <span className="text-[12px] font-extrabold tracking-tight truncate">
              四维金属套利雷达
            </span>
            <span
              className={`text-[10.5px] font-bold shrink-0 ${
                radarMetrics.usDislocation
                  ? 'text-rose-500'
                  : state.globalAnchor === 'SECONDARY'
                  ? 'text-sky-500'
                  : 'text-emerald-500'
              }`}
            >
              ·{' '}
              {radarMetrics.usDislocation
                ? '伦敦/美盘异动'
                : state.globalAnchor === 'SECONDARY'
                ? '美盘次锚'
                : '伦敦主锚'}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() =>
                setState((prev) => ({
                  ...prev,
                  nightGapBuffer: !prev.nightGapBuffer,
                }))
              }
              title="休市跳空安全边际 (+0.3%)"
              className={`h-7 px-2 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer whitespace-nowrap ${
                state.nightGapBuffer
                  ? 'bg-amber-500 text-slate-950 border-amber-500'
                  : theme.controlNeutral
              }`}
            >
              {SVG_ICONS.shield}
              <span>夜盘跳空保护{state.nightGapBuffer ? ' · 开' : ''}</span>
            </button>

            <button
              type="button"
              onClick={handleResetBenchmark}
              disabled={isLiveSyncing}
              className={`h-7 px-2 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer whitespace-nowrap ${
                resetToast
                  ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/40'
                  : theme.controlNeutral
              }`}
            >
              <span className={isLiveSyncing ? 'animate-spin inline-flex' : 'inline-flex'}>
                {SVG_ICONS.reset}
              </span>
              <span>{isLiveSyncing ? '同步中' : resetToast || '重置基准快照'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setState((prev) => ({ ...prev, darkMode: !prev.darkMode }))
              }
              aria-label={d ? '切换日间模式' : '切换夜盘交易室暗黑模式'}
              title={d ? '切换日间模式' : '切换夜盘交易室暗黑模式'}
              className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0 ${theme.controlNeutral}`}
            >
              {d ? SVG_ICONS.sun : SVG_ICONS.moon}
            </button>
          </div>
        </div>

        {/* 紧凑四格宏微观指标带 */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mt-1.5">
          <div className={`px-2 py-1 rounded-lg border ${theme.surfaceSubtle}`}>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              USD/CNH 即期
            </div>
            <div className="text-[12px] font-extrabold tabular-nums">
              {state.spotFx.toFixed(4)}
            </div>
          </div>

          <div className={`px-2 py-1 rounded-lg border ${theme.surfaceSubtle}`}>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              有色交割日汇率 ({radarMetrics.clampedDte}D)
            </div>
            <div className="text-[12px] font-extrabold tabular-nums text-amber-500">
              {radarMetrics.industrialContractFx.toFixed(4)}
            </div>
          </div>

          <div className={`px-2 py-1 rounded-lg border ${theme.surfaceSubtle}`}>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              COMEX-LME 铜基差
            </div>
            <div
              className={`text-[12px] font-extrabold tabular-nums ${
                radarMetrics.cuDislocation
                  ? 'text-rose-500'
                  : radarMetrics.cuBasis >= 0
                  ? 'text-emerald-500'
                  : 'text-sky-500'
              }`}
            >
              {radarMetrics.cuBasis >= 0 ? '+' : ''}
              {radarMetrics.cuBasis.toFixed(0)} $/t
            </div>
          </div>

          <div className={`px-2 py-1 rounded-lg border ${theme.surfaceSubtle}`}>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              金银比 / 铜金比
            </div>
            <div className="text-[11.5px] font-extrabold tabular-nums flex items-center justify-between gap-1">
              <span>{radarMetrics.auAgRatio.toFixed(1)}x</span>
              <span className={theme.textMuted}>/</span>
              <span>{radarMetrics.cuAuRatio.toFixed(2)}</span>
            </div>
          </div>
        </div>

        {radarMetrics.usDislocation && (
          <div className="mt-1.5 px-2.5 py-1 rounded-xl bg-rose-500/12 border border-rose-500/35 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-rose-500 min-w-0">
              <span className="shrink-0">{SVG_ICONS.alert}</span>
              <span className="truncate">
                跨洋警报：
                {radarMetrics.cuDislocation
                  ? `COMEX-LME铜 ${radarMetrics.cuBasis >= 0 ? '+' : ''}${radarMetrics.cuBasis.toFixed(0)}$/t`
                  : ''}
                {radarMetrics.cuDislocation && radarMetrics.auDislocation ? ' · ' : ''}
                {radarMetrics.auDislocation
                  ? `COMEX-伦敦金 ${radarMetrics.auEfp >= 0 ? '+' : ''}${radarMetrics.auEfp.toFixed(2)}$/oz`
                  : ''}
              </span>
            </div>
            {state.globalAnchor !== 'SECONDARY' && (
              <button
                type="button"
                onClick={() =>
                  setState((prev) => ({ ...prev, globalAnchor: 'SECONDARY' }))
                }
                className="px-2 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-extrabold shrink-0 cursor-pointer active:scale-95 transition-transform"
              >
                切次锚
              </button>
            )}
          </div>
        )}
      </div>

      {/* 2. 可折叠宏观与资金参数抽屉 */}
      <div className={`border-b ${theme.divider}`}>
        <button
          type="button"
          onClick={() => setDrawerOpen((o) => !o)}
          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:opacity-90"
        >
          <div className="flex items-center gap-1.5 text-[11.5px] font-bold min-w-0 flex-1">
            <span className="text-amber-500 shrink-0">{SVG_ICONS.sliders}</span>
            {drawerOpen ? (
              <span className="truncate">宏观与资金参数</span>
            ) : (
              <span className="truncate tabular-nums">
                宏观参数 · DTE {state.dteDays}D · 美{(state.usdRate * 100).toFixed(1)}%/中
                {(state.cnyRate * 100).toFixed(1)}% · 资金{state.carryDays}D
              </span>
            )}
          </div>
          <span className={`${theme.textMuted} shrink-0`}>
            {drawerOpen ? SVG_ICONS.chevronUp : SVG_ICONS.chevronDown}
          </span>
        </button>

        {drawerOpen && (
          <div className={`px-3 pb-3 pt-1.5 space-y-2.5 border-t ${theme.divider}`}>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  即期汇率 Spot_FX
                </label>
                <DecimalNumberInput
                  ariaLabel="即期汇率"
                  value={state.spotFx}
                  decimals={4}
                  minVal={1}
                  maxVal={20}
                  onChange={(val) =>
                    setState((prev) => ({ ...prev, spotFx: val }))
                  }
                  className={`w-full px-2 py-1.5 rounded-lg border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  IRP 远期基差 (Pips)
                </label>
                <div
                  className={`w-full px-2 py-1.5 rounded-lg border text-xs font-extrabold tabular-nums ${theme.surfaceSubtle} ${
                    radarMetrics.industrialContractFx - state.spotFx >= 0 ? 'text-amber-500' : 'text-emerald-500'
                  }`}
                >
                  {(() => {
                    const pips = Math.round((radarMetrics.industrialContractFx - state.spotFx) * 10000);
                    return `${pips >= 0 ? '+' : ''}${pips} bps`;
                  })()}
                </div>
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  距交割日 DTE (1~180)
                </label>
                <DecimalNumberInput
                  ariaLabel="合约剩余交割天数"
                  value={state.dteDays}
                  decimals={0}
                  minVal={1}
                  maxVal={180}
                  onChange={(val) =>
                    setState((prev) => ({
                      ...prev,
                      dteDays: Math.min(180, Math.max(1, Math.round(val))),
                    }))
                  }
                  className={`w-full px-2 py-1.5 rounded-lg border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  美元利率 (%)
                </label>
                <DecimalNumberInput
                  ariaLabel="美元资金利率"
                  value={state.usdRate * 100}
                  decimals={2}
                  minVal={0}
                  maxVal={30}
                  onChange={(pct) =>
                    setState((prev) => ({ ...prev, usdRate: pct / 100 }))
                  }
                  className={`w-full px-2 py-1.5 rounded-lg border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  人民币利率 (%)
                </label>
                <DecimalNumberInput
                  ariaLabel="人民币资金利率"
                  value={state.cnyRate * 100}
                  decimals={2}
                  minVal={0}
                  maxVal={30}
                  onChange={(pct) =>
                    setState((prev) => ({ ...prev, cnyRate: pct / 100 }))
                  }
                  className={`w-full px-2 py-1.5 rounded-lg border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  资金占用天数 (Carry)
                </label>
                <DecimalNumberInput
                  ariaLabel="贸易资金占用天数"
                  value={state.carryDays}
                  decimals={0}
                  minVal={0}
                  maxVal={365}
                  onChange={(val) =>
                    setState((prev) => ({
                      ...prev,
                      carryDays: Math.min(365, Math.max(0, Math.round(val))),
                    }))
                  }
                  className={`w-full px-2 py-1.5 rounded-lg border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <div className={`text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  进口关税税制
                </div>
                <div className={`grid grid-cols-2 p-0.5 rounded-lg border ${theme.surfaceSubtle}`}>
                  {(['FTA', 'MFN'] as TaxRegime[]).map((regime) => (
                    <button
                      key={regime}
                      type="button"
                      onClick={() =>
                        setState((prev) => ({ ...prev, taxRegime: regime }))
                      }
                      className={`py-1.5 rounded-md text-[11px] font-bold cursor-pointer transition-all whitespace-nowrap ${
                        state.taxRegime === regime
                          ? 'bg-amber-500 text-slate-950'
                          : theme.textMuted
                      }`}
                    >
                      {regime === 'FTA' ? 'FTA 零关税' : 'MFN 最惠国'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className={`text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  国际定价主锚 / 次锚
                </div>
                <div className={`grid grid-cols-2 p-0.5 rounded-lg border ${theme.surfaceSubtle}`}>
                  {(
                    [
                      { id: 'PRIMARY', label: '伦敦主锚 (调期)' },
                      { id: 'SECONDARY', label: '美盘次锚 (COMEX/NYM)' },
                    ] as { id: GlobalAnchorMode; label: string }[]
                  ).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() =>
                        setState((prev) => ({ ...prev, globalAnchor: a.id }))
                      }
                      className={`py-1.5 rounded-md text-[10.5px] font-bold truncate px-1.5 cursor-pointer transition-all whitespace-nowrap ${
                        state.globalAnchor === a.id
                          ? 'bg-sky-500 text-white'
                          : theme.textMuted
                      }`}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. 中部双点全景子弹图 (Dual-Dot Sorted Bullet Chart) */}
      <div className={`px-3 py-3 border-b ${theme.divider}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 text-[12px] font-extrabold">
            <span className="text-amber-500">{SVG_ICONS.chart}</span>
            <span>双点全景子弹图（按期货盘面溢价降序）</span>
          </div>
          <div className={`flex flex-wrap items-center gap-2.5 text-[10px] font-semibold ${theme.textMuted}`}>
            <span className="flex items-center gap-1">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-500" />
              实心点: 期货溢价
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-2.5 h-2.5 rounded-full border-2 border-amber-500 bg-transparent" />
              空心环: 现货溢价
            </span>
            <span className="flex items-center gap-1">
              <span className={`inline-block w-2.5 h-2 rounded-xs border ${theme.deadbandFill}`} />
              税费死区
            </span>
          </div>
        </div>

        <div className="relative h-4 text-[9px] tabular-nums font-bold mb-1 flex items-center">
          <div className="w-9 shrink-0 mr-2" />
          <div className="relative flex-1 h-4">
            <span
              className={`absolute left-0 text-slate-400 ${
                bulletScale.toPctPos(0) < 34 ? 'hidden sm:inline' : ''
              }`}
            >
              {bulletScale.minBound}%
            </span>
            <span
              className="absolute top-0 translate-x-[-100%] pr-1.5 text-amber-500 whitespace-nowrap"
              style={{
                left: `${bulletScale.toPctPos(0)}%`,
              }}
            >
              0% 进口平价线
            </span>
            <span className="absolute right-0 text-slate-400">+{bulletScale.maxBound}%</span>
          </div>
          <div className="w-16 shrink-0 ml-2" />
        </div>

        <div className="space-y-1.5">
          {sortedForBullet.map((m) => {
            const zeroPos = bulletScale.toPctPos(0);
            const deadPos = bulletScale.toPctPos(m.deadbandLowerPct);
            const futPos = bulletScale.toPctPos(m.futPremiumPct);
            const spotPos = bulletScale.toPctPos(m.spotPremiumPct);

            const deadLeft = Math.min(deadPos, zeroPos);
            const deadWidth = Math.max(1.5, Math.abs(zeroPos - deadPos));
            const bridgeLeft = Math.min(futPos, spotPos);
            const bridgeWidth = Math.abs(futPos - spotPos);

            const futDotColor =
              m.signal === 'IMPORT_OPEN'
                ? 'bg-emerald-500 border-emerald-400'
                : m.signal === 'EXPORT_OPEN'
                ? 'bg-rose-500 border-rose-400'
                : 'bg-amber-500 border-amber-400';

            const spotRingColor =
              m.spotPremiumPct > 0
                ? 'border-emerald-500'
                : m.spotPremiumPct < m.deadbandLowerPct
                ? 'border-rose-500'
                : d
                ? 'border-sky-300'
                : 'border-sky-600';

            const pctTextColor =
              m.signal === 'IMPORT_OPEN'
                ? 'text-emerald-500'
                : m.signal === 'EXPORT_OPEN'
                ? 'text-rose-500'
                : theme.textSoft;

            return (
              <button
                key={m.config.code}
                type="button"
                onClick={() => setSelectedCode(m.config.code)}
                className="w-full flex items-center gap-2 py-1 rounded-lg hover:bg-amber-500/8 transition-colors cursor-pointer text-left"
              >
                <div className="w-9 shrink-0 text-[11px] font-extrabold tabular-nums">
                  {m.config.code}
                  <span className={`block text-[9px] font-medium ${theme.textMuted}`}>
                    {m.config.name}
                  </span>
                </div>

                {/* Dual-Dot Track */}
                <div
                  className={`relative flex-1 h-5 rounded-md overflow-hidden ${
                    d ? 'bg-[#2C2C2E]' : 'bg-[#E5E5EA]'
                  }`}
                >
                  {/* 专属灰底死区 */}
                  <div
                    className={`absolute top-0.5 bottom-0.5 rounded-xs border ${theme.deadbandFill}`}
                    style={{ left: `${deadLeft}%`, width: `${deadWidth}%` }}
                  />
                  {/* 0% 全成本进口平价线 */}
                  <div
                    className={`absolute top-0 bottom-0 w-0.5 ${theme.zeroLine}`}
                    style={{ left: `${zeroPos}%` }}
                  />
                  {/* 期现张力连接线 */}
                  {bridgeWidth > 0.2 && (
                    <div
                      className={`absolute top-1/2 -translate-y-1/2 h-[2px] ${theme.bridgeLine}`}
                      style={{ left: `${bridgeLeft}%`, width: `${bridgeWidth}%` }}
                    />
                  )}
                  {/* 空心圆环：现货实际溢价率 */}
                  <div
                    title={`现货溢价 ${fmtSignedPct(m.spotPremiumPct)}`}
                    className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full border-2 ${spotRingColor} ${
                      d ? 'bg-[#1C1C1E]' : 'bg-white'
                    }`}
                    style={{ left: `${spotPos}%` }}
                  />
                  {/* 实心圆点：期货盘面溢价率 */}
                  <div
                    title={`期货溢价 ${fmtSignedPct(m.futPremiumPct)}`}
                    className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full border ${futDotColor}`}
                    style={{ left: `${futPos}%` }}
                  />
                </div>

                <div className="w-16 text-right shrink-0 tabular-nums">
                  <div className={`text-[11px] font-extrabold leading-tight ${pctTextColor}`}>
                    {fmtSignedPct(m.futPremiumPct)}
                  </div>
                  <div className={`text-[9px] leading-tight ${theme.textMuted}`}>
                    现 {fmtSignedPct(m.spotPremiumPct)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. 底部 8 大金属四维精算卡片流 */}
      <div className="p-3 pb-[calc(env(safe-area-inset-bottom)+80px)] space-y-2.5">
        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-extrabold tracking-tight truncate min-w-0">
              8大金属四维精算矩阵
            </span>
            <span
              className={`text-[10px] font-semibold shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border ${theme.surfaceSubtle} ${theme.textMuted}`}
            >
              {state.nightGapBuffer ? '含 0.3% 跳空缓冲' : '实时含息含税口径'}
            </span>
          </div>
          <p className={`text-[10.5px] ${theme.textMuted}`}>
            点击卡片可编辑调期与风控对冲
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {computedList.map((m) => {
            const signalLabel =
              m.signal === 'IMPORT_OPEN'
                ? '进口窗口打开'
                : m.signal === 'EXPORT_OPEN'
                ? '反套 / 出口窗口'
                : '税费死区';

            const signalClass =
              m.signal === 'IMPORT_OPEN'
                ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/35'
                : m.signal === 'EXPORT_OPEN'
                ? 'bg-rose-500/15 text-rose-500 border-rose-500/35'
                : theme.controlNeutral;

            const isBack = m.domBasis > 0;
            const isContango = m.domBasis < 0;

            return (
              <button
                key={m.config.code}
                type="button"
                onClick={(e) => {
                  lastTriggerTargetRef.current = e.currentTarget;
                  setSelectedCode(m.config.code);
                }}
                className={`ios-list-cv w-full text-left rounded-2xl border p-3 transition-all cursor-pointer active:scale-[0.98] ${theme.card}`}
              >
                {/* 头部：名称 + 静态锚/税制说明 + 套利状态 */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[14px] font-black tracking-tight">
                        {m.config.name}
                      </span>
                      <span className="text-[11px] font-extrabold text-amber-500 tabular-nums">
                        {m.config.code}
                      </span>
                      <span className={`text-[10.5px] font-semibold ${theme.textMuted}`}>
                        · {m.activeAnchorKind === 'SECONDARY' ? '美盘次锚' : '伦敦主锚'}
                      </span>
                    </div>
                    <div className={`text-[10px] mt-0.5 truncate ${theme.textMuted}`}>
                      {m.config.taxNote}
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-lg border text-[10.5px] font-extrabold tabular-nums ${signalClass}`}
                    >
                      {signalLabel} {fmtSignedPct(m.futPremiumPct)}
                    </span>
                    {m.isSqueezeAlert && (
                      <span className="px-1.5 py-0.5 rounded-md bg-rose-500/15 text-rose-500 border border-rose-500/35 text-[9.5px] font-extrabold">
                        LME近月挤仓警示 (+{m.config.lmeCash3M})
                      </span>
                    )}
                  </div>
                </div>

                {/* 第一行主视觉：国内主力期货价 vs 国际交割日对齐锚价 */}
                <div className="grid grid-cols-2 gap-2 mt-2.5">
                  <div className={`p-2 rounded-lg border ${theme.surfaceSubtle}`}>
                    <div className={`text-[10px] truncate ${theme.textMuted}`}>
                      {m.config.domFutName}
                    </div>
                    <div className="text-[14.5px] font-black tabular-nums mt-0.5">
                      ¥{fmtPrice(m.config.domFutPrice, m.priceDecimals)}
                      <span className={`text-[10px] font-semibold ms-1 ${theme.textMuted}`}>
                        {m.config.domUnit}
                      </span>
                    </div>
                  </div>

                  <div className={`p-2 rounded-lg border ${theme.surfaceSubtle}`}>
                    <div className={`text-[10px] truncate ${theme.textMuted}`}>
                      {m.activeAnchorName}
                      {m.isPromptAligned ? ' (交割日对齐)' : ''}
                    </div>
                    <div className="text-[14.5px] font-black tabular-nums mt-0.5">
                      ${fmtPrice(m.globalAlignedPrice, 2)}
                      <span className={`text-[10px] font-semibold ms-1 ${theme.textMuted}`}>
                        {m.activeGlobalUnit}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 第二行：国内现货价 + 期现基差(Spot - Fut) & LME Cash-3M / 次锚差 */}
                <div className="grid grid-cols-2 gap-2 mt-1.5">
                  <div className={`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-1 ${theme.surface}`}>
                    <div className="min-w-0">
                      <div className={`text-[9.5px] truncate ${theme.textMuted}`}>
                        现货 {m.config.domSpotName}
                      </div>
                      <div className="text-[11.5px] font-extrabold tabular-nums">
                        ¥{fmtPrice(m.config.domSpotPrice, m.priceDecimals)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-[9px] ${theme.textMuted}`}>
                        基差(现-期)
                      </div>
                      <div
                        className={`text-[11px] font-extrabold tabular-nums ${
                          isBack
                            ? 'text-emerald-500'
                            : isContango
                            ? theme.textMuted
                            : theme.textSoft
                        }`}
                      >
                        {fmtSignedPrice(m.domBasis, m.priceDecimals)}{' '}
                        <span className="text-[9px]">
                          {isBack ? 'Back' : isContango ? 'Cont' : '平'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className={`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-1 ${theme.surface}`}>
                    {m.config.category === 'industrial' ? (
                      <>
                        <div className="min-w-0">
                          <div className={`text-[9.5px] truncate ${theme.textMuted}`}>
                            LME Cash-3M
                          </div>
                          <div
                            className={`text-[11.5px] font-extrabold tabular-nums ${
                              m.config.lmeCash3M > 30
                                ? 'text-rose-500'
                                : m.config.lmeCash3M > 0
                                ? 'text-emerald-500'
                                : theme.textMuted
                            }`}
                          >
                            {m.config.lmeCash3M >= 0 ? '+' : ''}
                            {m.config.lmeCash3M.toFixed(0)} $/t
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`text-[9px] ${theme.textMuted}`}>
                            品牌置换
                          </div>
                          <div className="text-[11px] font-bold tabular-nums">
                            +${m.config.brandSwapUsd}/t
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <div className={`text-[9.5px] truncate ${theme.textMuted}`}>
                            现货溢价率
                          </div>
                          <div className="text-[11.5px] font-extrabold tabular-nums">
                            {fmtSignedPct(m.spotPremiumPct)}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`text-[9px] ${theme.textMuted}`}>
                            {m.config.subName || '次锚'}
                          </div>
                          <div className="text-[11px] font-bold tabular-nums">
                            ${fmtPrice(m.config.subPrice ?? m.config.mainPrice, 2)}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* 底部通栏：全成本含税进口平价 + 纯净隐含汇率(Bps偏离) */}
                <div
                  className={`mt-2 px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                    d
                      ? 'bg-amber-500/8 border-amber-500/25'
                      : 'bg-amber-50/90 border-amber-200/80'
                  }`}
                >
                  <div className="min-w-0">
                    <div className={`text-[9.5px] font-bold ${theme.textMuted}`}>
                      全成本含税进口平价 (息¥{m.carryCost.toFixed(m.priceDecimals)})
                    </div>
                    <div className="text-[13px] font-black tabular-nums text-amber-500">
                      ¥{fmtPrice(m.importParity, m.priceDecimals)}{' '}
                      <span className={`text-[10px] font-semibold ${theme.textMuted}`}>
                        / 出口 ¥{fmtPrice(m.exportParity, m.priceDecimals)}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className={`text-[9.5px] font-bold ${theme.textMuted}`}>
                      纯净隐含汇率 ({m.contractFx.toFixed(4)})
                    </div>
                    <div className="text-[12px] font-black tabular-nums">
                      {m.pureImpliedFx.toFixed(4)}{' '}
                      <span
                        className={`text-[10.5px] ${
                          m.fxDevBps >= 0 ? 'text-emerald-500' : 'text-rose-500'
                        }`}
                      >
                        ({fmtSignedBps(m.fxDevBps)})
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 5. 底部弹出精算与风控抽屉 (Bottom Sheet) */}
      {selectedMetrics && hedgeCalculation && sensitivityMatrix && (
        <div
          className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs"
          onClick={closeDrawer}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-lg max-h-[90dvh] rounded-t-3xl sm:rounded-3xl border shadow-2xl flex flex-col overflow-hidden ${theme.sheetBg}`}
            style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
          >
            <div className="w-10 h-1 rounded-full bg-slate-400/40 mx-auto mt-2.5 sm:hidden shrink-0" />
            <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0 ${theme.divider}`}>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-amber-500">{SVG_ICONS.anchor}</span>
                  <h3 className="text-base font-black truncate">
                    {selectedMetrics.config.name} ({selectedMetrics.config.code}) 四维精算抽屉
                  </h3>
                </div>
                <p className={`text-[11px] truncate tabular-nums ${theme.textMuted}`}>
                  适用汇率 {selectedMetrics.contractFx.toFixed(4)} · 死区{' '}
                  {selectedMetrics.deadbandLowerPct.toFixed(2)}% ~ 0.00% · 期现差{' '}
                  {fmtSignedPrice(selectedMetrics.domBasis, selectedMetrics.priceDecimals)}
                </p>
              </div>
              <CircleCloseButton
                dataBack
                onClick={closeDrawer}
                ariaLabel="关闭"
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 pb-24 space-y-4">
              {/* 1. 四维价格与调期编辑 */}
              <div className={`p-3 rounded-2xl border space-y-2.5 ${theme.surfaceSubtle}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold">四维价格与调期编辑</span>
                  <span className="text-[11px] font-bold text-amber-500 tabular-nums">
                    期 {fmtSignedPct(selectedMetrics.futPremiumPct)} / 现 {fmtSignedPct(selectedMetrics.spotPremiumPct)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      国内期货 ({selectedMetrics.config.domFutName})
                    </label>
                    <DecimalNumberInput
                      ariaLabel="国内期货价"
                      value={selectedMetrics.config.domFutPrice}
                      decimals={selectedMetrics.priceDecimals}
                      onChange={(v) =>
                        updateMetalField(selectedMetrics.config.code, 'domFutPrice', v)
                      }
                      className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>

                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      国内现货 ({selectedMetrics.config.domSpotName})
                    </label>
                    <DecimalNumberInput
                      ariaLabel="国内现货价"
                      value={selectedMetrics.config.domSpotPrice}
                      decimals={selectedMetrics.priceDecimals}
                      onChange={(v) =>
                        updateMetalField(selectedMetrics.config.code, 'domSpotPrice', v)
                      }
                      className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>

                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      外盘主锚 ({selectedMetrics.config.mainName})
                    </label>
                    <DecimalNumberInput
                      ariaLabel="外盘主锚价"
                      value={selectedMetrics.config.mainPrice}
                      decimals={2}
                      onChange={(v) =>
                        updateMetalField(selectedMetrics.config.code, 'mainPrice', v)
                      }
                      className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>

                  {selectedMetrics.config.subPrice !== undefined ? (
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className={`text-[10px] font-bold truncate ${theme.textMuted}`}>
                          外盘次锚 ({selectedMetrics.config.subName} ·{' '}
                          {selectedMetrics.config.code === 'CU' &&
                          state.comexCuUnit === 'cents_lb'
                            ? '¢/lb'
                            : selectedMetrics.config.subUnit}
                          )
                        </label>
                        {selectedMetrics.config.code === 'CU' && (
                          <button
                            type="button"
                            onClick={() =>
                              setState((prev) => ({
                                ...prev,
                                comexCuUnit:
                                  prev.comexCuUnit === 'usd_t'
                                    ? 'cents_lb'
                                    : 'usd_t',
                              }))
                            }
                            className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500 text-[9.5px] font-extrabold flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                          >
                            {SVG_ICONS.swap}
                            <span>
                              {state.comexCuUnit === 'usd_t' ? '切¢/lb' : '切$/t'}
                            </span>
                          </button>
                        )}
                      </div>
                      {selectedMetrics.config.code === 'CU' &&
                      state.comexCuUnit === 'cents_lb' ? (
                        <DecimalNumberInput
                          ariaLabel="COMEX铜美分每磅"
                          value={(selectedMetrics.config.subPrice / LB_TO_MT) * 100}
                          decimals={2}
                          onChange={(centsPerLb) =>
                            updateMetalField(
                              'CU',
                              'subPrice',
                              (centsPerLb / 100) * LB_TO_MT
                            )
                          }
                          className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                        />
                      ) : (
                        <DecimalNumberInput
                          ariaLabel="外盘次锚价"
                          value={selectedMetrics.config.subPrice}
                          decimals={2}
                          onChange={(v) =>
                            updateMetalField(selectedMetrics.config.code, 'subPrice', v)
                          }
                          className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                        />
                      )}
                    </div>
                  ) : (
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                        LME Cash-3M 调期 ($/t)
                      </label>
                      <DecimalNumberInput
                        ariaLabel="LME Cash-3M 升贴水"
                        value={selectedMetrics.config.lmeCash3M}
                        decimals={0}
                        allowNegative
                        minVal={-5000}
                        maxVal={5000}
                        onChange={(v) =>
                          updateMetalField(selectedMetrics.config.code, 'lmeCash3M', v)
                        }
                        className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                      />
                    </div>
                  )}

                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      CIF 升贴水 ({selectedMetrics.config.cifUnit})
                    </label>
                    <DecimalNumberInput
                      ariaLabel="CIF升贴水"
                      value={selectedMetrics.config.cifPremium}
                      decimals={selectedMetrics.config.category === 'precious' ? 2 : 0}
                      allowNegative
                      minVal={-5000}
                      maxVal={10000}
                      onChange={(v) =>
                        updateMetalField(selectedMetrics.config.code, 'cifPremium', v)
                      }
                      className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>

                  {selectedMetrics.config.category === 'industrial' && (
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                        品牌置换费 Brand_Swap ($/t)
                      </label>
                      <DecimalNumberInput
                        ariaLabel="品牌置换费"
                        value={selectedMetrics.config.brandSwapUsd}
                        decimals={0}
                        minVal={0}
                        maxVal={5000}
                        onChange={(v) =>
                          updateMetalField(selectedMetrics.config.code, 'brandSwapUsd', v)
                        }
                        className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                      />
                    </div>
                  )}

                  {selectedMetrics.config.code === 'CU' && (
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                        LME Cash-3M 调期 ($/t)
                      </label>
                      <DecimalNumberInput
                        ariaLabel="铜 LME Cash-3M 升贴水"
                        value={selectedMetrics.config.lmeCash3M}
                        decimals={0}
                        allowNegative
                        minVal={-5000}
                        maxVal={5000}
                        onChange={(v) =>
                          updateMetalField('CU', 'lmeCash3M', v)
                        }
                        className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* 2. 双口径跨市对冲与保证金风控计算器 */}
              <div className={`p-3 rounded-2xl border space-y-2.5 ${theme.surfaceSubtle}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold">
                    <span className="text-amber-500">{SVG_ICONS.calculator}</span>
                    <span>双口径跨市对冲与保证金风控</span>
                  </div>
                  <span className={`text-[10px] font-bold ${theme.textMuted}`}>
                    {selectedMetrics.config.domContractLabel} · {hedgeCalculation.foreignContractLabel}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      国内目标手数 ({selectedMetrics.config.domContractLabel})
                    </label>
                    <DecimalNumberInput
                      ariaLabel="国内目标手数"
                      value={hedgeDomLots}
                      decimals={1}
                      minVal={0}
                      maxVal={10000}
                      onChange={(v) => setHedgeDomLots(v)}
                      className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>

                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      国内保证金率 (%)
                    </label>
                    <DecimalNumberInput
                      ariaLabel="国内保证金率"
                      value={domMarginRatePct}
                      decimals={1}
                      minVal={1}
                      maxVal={100}
                      onChange={(v) => setDomMarginRatePct(v)}
                      className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>
                </div>

                <div className={`text-[10.5px] tabular-nums ${theme.textMuted}`}>
                  物理总量：{hedgeCalculation.totalDomQty.toLocaleString('en-US')}{' '}
                  {hedgeCalculation.domUnitLabel} ≈{' '}
                  {hedgeCalculation.physicalForeignUnitQty.toFixed(2)}{' '}
                  {hedgeCalculation.foreignUnitLabel}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className={`p-2.5 rounded-xl border ${theme.surface}`}>
                    <div className="text-[10.5px] font-extrabold text-sky-500">
                      ① 实物交割对冲 (1:1 物理重量)
                    </div>
                    <div className="text-base font-black tabular-nums mt-1 flex flex-wrap items-baseline gap-1.5">
                      <span>{hedgeCalculation.exactPhysicalForeignLots.toFixed(2)} 手</span>
                      <span className={`text-[11px] font-bold ${theme.textMuted}`}>
                        ({hedgeCalculation.physicalWholeNote})
                      </span>
                    </div>
                    <div className={`text-[10px] font-bold tabular-nums mt-1 ${theme.textMuted}`}>
                      外盘名义：${Math.round(hedgeCalculation.foreignNotionalPhysicalUsd).toLocaleString('en-US')}
                    </div>
                  </div>

                  <div className={`p-2.5 rounded-xl border ${theme.surface}`}>
                    <div className="text-[10.5px] font-extrabold text-emerald-500">
                      ② 含税价差博弈 (×{hedgeCalculation.vatFactor.toFixed(2)} VAT)
                    </div>
                    <div className="text-base font-black tabular-nums mt-1 flex flex-wrap items-baseline gap-1.5">
                      <span>{hedgeCalculation.exactSpreadForeignLots.toFixed(2)} 手</span>
                      <span className={`text-[11px] font-bold ${theme.textMuted}`}>
                        ({hedgeCalculation.spreadWholeNote})
                      </span>
                    </div>
                    <div className={`text-[10px] font-bold tabular-nums mt-1 ${theme.textMuted}`}>
                      外盘名义：${Math.round(hedgeCalculation.foreignNotionalSpreadUsd).toLocaleString('en-US')}
                    </div>
                  </div>
                </div>

                {/* 保证金、摩擦损耗与 10% 极端波动追加备用金 */}
                <div className={`p-2.5 rounded-xl border space-y-1.5 text-[11px] tabular-nums ${theme.surface}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={theme.textMuted}>
                      国内建仓保证金 ({domMarginRatePct.toFixed(1)}%)
                    </span>
                    <span className="font-extrabold">
                      ¥{Math.round(hedgeCalculation.domInitialMarginRmb).toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={theme.textMuted}>
                      外盘初始保证金 (10% 名义 · 1:1 / 含税)
                    </span>
                    <span className="font-extrabold">
                      ${Math.round(hedgeCalculation.foreignInitialMarginPhysicalUsd).toLocaleString('en-US')} / $
                      {Math.round(hedgeCalculation.foreignInitialMarginSpreadUsd).toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={theme.textMuted}>
                      交易摩擦损耗 (双边2‱手续费 + 20bps锁汇滑点)
                    </span>
                    <span className="font-extrabold text-amber-500">
                      ¥{Math.round(hedgeCalculation.totalFrictionRmb).toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className={`pt-1.5 border-t flex items-center justify-between gap-2 ${theme.divider}`}>
                    <span className="font-bold text-rose-500">
                      外盘反向波动 10% 追加备用金 (1:1 / 含税)
                    </span>
                    <span className="font-black text-rose-500 text-right">
                      ${Math.round(hedgeCalculation.adverse10ReservePhysicalUsd).toLocaleString('en-US')} / $
                      {Math.round(hedgeCalculation.adverse10ReserveSpreadUsd).toLocaleString('en-US')}
                      <span className={`block text-[9.5px] font-semibold ${theme.textMuted}`}>
                        (约 ¥{Math.round(hedgeCalculation.adverse10ReserveSpreadRmb).toLocaleString('en-US')})
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              {/* 3. 3×3 敏感度分析矩阵 */}
              <div className={`p-3 rounded-2xl border space-y-2 ${theme.surfaceSubtle}`}>
                <div className="flex items-center gap-1.5 text-xs font-extrabold">
                  <span className="text-amber-500">{SVG_ICONS.grid}</span>
                  <span>3×3 敏感度分析矩阵（预期期货盘面净溢价率）</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-center border-collapse tabular-nums text-[11px]">
                    <thead>
                      <tr className={`border-b ${theme.divider}`}>
                        <th className={`py-1.5 px-1 text-left text-[10px] ${theme.textMuted}`}>
                          汇率 \ 外盘
                        </th>
                        <th className={`py-1.5 px-1 font-bold ${theme.textMuted}`}>
                          -2% (${(selectedMetrics.globalAlignedPrice * 0.98).toFixed(selectedMetrics.config.category === 'precious' ? 2 : 0)})
                        </th>
                        <th className={`py-1.5 px-1 font-bold ${theme.textMuted}`}>
                          0% (${selectedMetrics.globalAlignedPrice.toFixed(selectedMetrics.config.category === 'precious' ? 2 : 0)})
                        </th>
                        <th className={`py-1.5 px-1 font-bold ${theme.textMuted}`}>
                          +2% (${(selectedMetrics.globalAlignedPrice * 1.02).toFixed(selectedMetrics.config.category === 'precious' ? 2 : 0)})
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sensitivityMatrix.map((row) => (
                        <tr key={row.fxDelta} className={`border-b last:border-b-0 ${theme.divider}`}>
                          <td className="py-2 px-1 text-left font-bold">
                            {row.fxDelta === 0
                              ? '0%'
                              : `${row.fxDelta > 0 ? '+' : ''}${(row.fxDelta * 100).toFixed(0)}%`}
                            <span className={`block text-[9.5px] font-normal ${theme.textMuted}`}>
                              {row.fxValue.toFixed(4)}
                            </span>
                          </td>
                          {row.cells.map((cell) => {
                            const cellTone =
                              cell.signal === 'IMPORT_OPEN'
                                ? 'bg-emerald-500/15 text-emerald-500 font-extrabold'
                                : cell.signal === 'EXPORT_OPEN'
                                ? 'bg-rose-500/15 text-rose-500 font-extrabold'
                                : theme.textSoft;
                            return (
                              <td
                                key={cell.priceDelta}
                                className={`py-2 px-1 rounded-md ${cellTone}`}
                              >
                                {fmtSignedPct(cell.futPremiumPct)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MetalArbitrageTerminal;
