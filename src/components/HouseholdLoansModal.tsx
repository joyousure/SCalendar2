import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  HOUSEHOLD_LOAN_SUB_INDICATORS,
  HouseholdLoanSubIndicator,
  MacroIndicator,
  fetchLiveMacroIndicators,
  getFilteredHouseholdLoanData,
} from '../utils/financeService';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';

interface HouseholdLoansModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
  onSelectSubIndicator: (indicator: MacroIndicator) => void;
  zIndexClass?: string;
  suspendBackLayer?: boolean;
  backPriority?: number;
}

function formatStatPeriodLabel(statPeriod: string, language: Language): string {
  const m = /^(\d{4})-(\d{2})$/.exec(statPeriod || '');
  if (!m) return statPeriod || '2026-11';
  const yr = Number(m[1]);
  const mo = Number(m[2]);
  if (isChineseLocale(language) || language === 'ja') {
    return `${yr}年${mo}月`;
  }
  if (language === 'ko') {
    return `${yr}년 ${mo}월`;
  }
  const monthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthsFr = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
  const monthsRu = ['Янв.', 'Фев.', 'Март', 'Апр.', 'Май', 'Июнь', 'Июль', 'Авг.', 'Сент.', 'Окт.', 'Нояб.', 'Дек.'];
  if (language === 'fr') return `${monthsFr[mo - 1] || mo} ${yr}`;
  if (language === 'ru') return `${monthsRu[mo - 1] || mo} ${yr}`;
  return `${monthsEn[mo - 1] || mo} ${yr}`;
}

function getCopy(language: Language) {
  if (language === 'zh-TW') {
    return {
      title: '住戶貸款分項走勢',
      subtitle: '2016年至今餘額同比（%）· 中國人民銀行',
      latestWord: '最新',
      lowestSince2016: '2016年以來最低',
      highestSince2016: '2016年以來最高',
      peakWord: '峰值',
      avgWord: '均值',
      unpublishedSuffix: '項未公布已過濾',
      names: {
        hh_ml_consumer: '中長期消費貸款（以房貸為主）',
        hh_st_consumer: '短期消費貸款',
        hh_st_business: '短期經營貸款',
        hh_ml_business: '中長期經營貸款',
      } as Record<string, string>,
    };
  }
  if (isChineseLocale(language)) {
    return {
      title: '住户贷款分项走势',
      subtitle: '2016年至今余额同比（%）· 中国人民银行',
      latestWord: '最新',
      lowestSince2016: '2016年以来最低',
      highestSince2016: '2016年以来最高',
      peakWord: '峰值',
      avgWord: '均值',
      unpublishedSuffix: '项未公布已过滤',
      names: {
        hh_ml_consumer: '中长期消费贷款（以房贷为主）',
        hh_st_consumer: '短期消费贷款',
        hh_st_business: '短期经营贷款',
        hh_ml_business: '中长期经营贷款',
      } as Record<string, string>,
    };
  }
  if (language === 'ja') {
    return {
      title: '家計部門ローン内訳推移',
      subtitle: '2016年〜現在 残高前年比 (%) · 中国人民銀行',
      latestWord: '最新',
      lowestSince2016: '2016年以降で最低',
      highestSince2016: '2016年以降で最高',
      peakWord: 'ピーク',
      avgWord: '平均',
      unpublishedSuffix: '件未公表を除外',
      names: {
        hh_ml_consumer: '中長期消費ローン（住宅中心）',
        hh_st_consumer: '短期消費ローン',
        hh_st_business: '短期事業性ローン',
        hh_ml_business: '中長期事業性ローン',
      } as Record<string, string>,
    };
  }
  if (language === 'ko') {
    return {
      title: '가계대출 세부 항목 추이',
      subtitle: '2016년~현재 잔액 전년 대비 (%) · 중국인민은행',
      latestWord: '최신',
      lowestSince2016: '2016년 이후 최저',
      highestSince2016: '2016년 이후 최고',
      peakWord: '고점',
      avgWord: '평균',
      unpublishedSuffix: '건 미발표 제외',
      names: {
        hh_ml_consumer: '중장기 소비대출(주택담보 중심)',
        hh_st_consumer: '단기 소비대출',
        hh_st_business: '단기 경영대출',
        hh_ml_business: '중장기 경영대출',
      } as Record<string, string>,
    };
  }
  if (language === 'fr') {
    return {
      title: 'Prêts aux ménages (2016–2026)',
      subtitle: 'Croissance annuelle des encours (%) · PBOC',
      latestWord: 'Dernier',
      lowestSince2016: 'plus bas depuis 2016',
      highestSince2016: 'plus haut depuis 2016',
      peakWord: 'Pic',
      avgWord: 'Moy.',
      unpublishedSuffix: 'non publiés exclus',
      names: {
        hh_ml_consumer: 'Conso moyen/long terme (immo.)',
        hh_st_consumer: 'Conso court terme',
        hh_st_business: 'Pro court terme',
        hh_ml_business: 'Pro moyen/long terme',
      } as Record<string, string>,
    };
  }
  if (language === 'ru') {
    return {
      title: 'Кредиты домохозяйствам (2016–2026)',
      subtitle: 'Годовой темп роста остатков (%) · НБК',
      latestWord: 'Посл.',
      lowestSince2016: 'минимум с 2016 г.',
      highestSince2016: 'максимум с 2016 г.',
      peakWord: 'Пик',
      avgWord: 'Сред.',
      unpublishedSuffix: 'неопубл. исключено',
      names: {
        hh_ml_consumer: 'Долгоср. потреб. (ипотека)',
        hh_st_consumer: 'Краткоср. потребительские',
        hh_st_business: 'Краткоср. бизнес-кредиты',
        hh_ml_business: 'Долгоср. бизнес-кредиты',
      } as Record<string, string>,
    };
  }
  return {
    title: 'Household Loans Breakdown',
    subtitle: 'Balance YoY Growth Since 2016 (%) · PBOC',
    latestWord: 'Latest',
    lowestSince2016: 'lowest since 2016',
    highestSince2016: 'highest since 2016',
    peakWord: 'Peak',
    avgWord: 'Avg',
    unpublishedSuffix: 'unpublished excluded',
    names: {
      hh_ml_consumer: 'M/L Consumer Loans (Mortgages)',
      hh_st_consumer: 'Short-Term Consumer Loans',
      hh_st_business: 'Short-Term Business Loans',
      hh_ml_business: 'M/L Business Loans',
    } as Record<string, string>,
  };
}

const X_TICKS = [2016, 2018, 2020, 2022, 2024, 2026];

interface SubChartCardProps {
  item: HouseholdLoanSubIndicator;
  displayName: string;
  latestWord: string;
  lowestSince2016Label: string;
  highestSince2016Label: string;
  peakWord: string;
  avgWord: string;
  isZh: boolean;
  onSelect: (enrichedItem: HouseholdLoanSubIndicator) => void;
}

function formatSignedPct(v: number, decimals: number = 1): string {
  return `${v > 0 ? '+' : ''}${v.toFixed(decimals)}%`;
}

const HouseholdLoanSubCard: React.FC<SubChartCardProps> = ({
  item,
  displayName,
  latestWord,
  lowestSince2016Label,
  highestSince2016Label,
  peakWord,
  avgWord,
  isZh,
  onSelect,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const touchMovedRef = useRef(false);

  // Dynamically filter 2016-to-present published points and auto-compute all stats
  const filtered = useMemo(
    () => getFilteredHouseholdLoanData(item, '2016-01'),
    [item]
  );

  const pts = filtered.publishedPoints;
  const activePt =
    hoveredIdx !== null && pts[hoveredIdx]
      ? pts[hoveredIdx]
      : filtered.latestPoint;
  const isHovering = hoveredIdx !== null && pts[hoveredIdx] !== undefined;

  const { yMin, yMax } = useMemo(() => {
    const vals = pts.map((p) => p.value);
    const minData = vals.length > 0 ? Math.min(0, ...vals) : 0;
    const maxTick = vals.length > 0 ? Math.max(...item.yTicks, ...vals) : Math.max(...item.yTicks);
    const negSpan = minData < 0 ? Math.abs(minData) : 0;
    const bottomPad = Math.max(negSpan * 0.36, 4.5);
    const topPad = Math.max((maxTick - minData) * 0.1, 3.5);
    return {
      yMin: minData - bottomPad,
      yMax: maxTick + topPad,
    };
  }, [pts, item.yTicks]);

  const VB_W = 320;
  const VB_H = 148;
  const PAD_L = 36;
  const PAD_R = 14;
  const PAD_T = 10;
  const PAD_B = 22;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;

  const X_MIN = 2015.75;
  const X_MAX = 2027.15;

  const mapY = (v: number) => PAD_T + ((yMax - v) / Math.max(yMax - yMin, 0.1)) * PLOT_H;
  const mapX = (yearVal: number) =>
    PAD_L + ((yearVal - X_MIN) / (X_MAX - X_MIN)) * PLOT_W;

  const polylinePoints = pts
    .map((p) => `${mapX(p.timeYear).toFixed(1)},${mapY(p.value).toFixed(1)}`)
    .join(' ');

  const latestPt = filtered.latestPoint;
  const signedActiveVal = activePt ? formatSignedPct(activePt.value, item.decimals) : '--';

  const statusText = isHovering && activePt
    ? `${activePt.period} · ${signedActiveVal}`
    : filtered.isLowestSince2016
    ? isZh
      ? `${latestWord} ${signedActiveVal}，${lowestSince2016Label}`
      : `${latestWord} ${signedActiveVal}, ${lowestSince2016Label}`
    : filtered.isHighestSince2016
    ? isZh
      ? `${latestWord} ${signedActiveVal}，${highestSince2016Label}`
      : `${latestWord} ${signedActiveVal}, ${highestSince2016Label}`
    : `${latestWord} ${signedActiveVal}`;

  const handleSvgPointerMove = (clientX: number, svgEl: SVGSVGElement | null) => {
    if (!svgEl || pts.length < 2) return;
    const rect = svgEl.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * VB_W;
    let best = 0;
    let minD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.abs(mapX(pts[i].timeYear) - relX);
      if (d < minD) {
        minD = d;
        best = i;
      }
    }
    setHoveredIdx(best);
  };

  const handleCardClick = () => {
    if (touchMovedRef.current) {
      touchMovedRef.current = false;
      setHoveredIdx(null);
      return;
    }
    const latestStr = latestPt ? formatSignedPct(latestPt.value, item.decimals) : item.latestVal;
    const peakLabel = filtered.maxPoint
      ? `${filtered.maxPoint.period.slice(0, 4)}${isZh ? '年高点' : ' Peak'}`
      : item.secondaryLabel;
    const peakVal = filtered.maxPoint
      ? formatSignedPct(filtered.maxPoint.value, item.decimals)
      : item.secondaryVal;

    onSelect({
      ...item,
      latestVal: latestStr,
      numericValue: latestPt ? latestPt.value : item.numericValue,
      changeYoY: latestStr,
      statusTag: filtered.isLowestSince2016
        ? lowestSince2016Label
        : filtered.isHighestSince2016
        ? highestSince2016Label
        : item.statusTag,
      secondaryLabel: peakLabel,
      secondaryVal: peakVal,
      history: pts.map((p) => ({ period: p.period, value: p.value })),
    });
  };

  // Auto-computed SVG callout box inside top-right open plot area
  const calloutPeakText = filtered.maxPoint
    ? `${peakWord} ${formatSignedPct(filtered.maxPoint.value, 1)} (${filtered.maxPoint.period.slice(2).replace('-', '/')})`
    : '';
  const calloutAvgText =
    filtered.meanValue !== null ? `${avgWord} ${formatSignedPct(filtered.meanValue, 1)}` : '';
  const calloutText = calloutAvgText ? `${calloutPeakText} · ${calloutAvgText}` : calloutPeakText;
  const calloutW = Math.min(182, Math.max(110, calloutText.length * 5.8 + 14));
  const calloutX = VB_W - PAD_R - calloutW;
  const calloutY = PAD_T + 1;

  return (
    <button
      type="button"
      onClick={handleCardClick}
      onMouseLeave={() => setHoveredIdx(null)}
      className="group h-full min-h-0 text-start rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] hover:border-black/[0.14] dark:hover:border-white/[0.16] px-2 pt-1.5 pb-1 sm:px-3.5 sm:pt-2.5 sm:pb-2 [@media(max-height:560px)]:px-2 [@media(max-height:560px)]:py-1 transition-all active:scale-[0.98] cursor-pointer flex flex-col justify-between gap-0.5 shadow-2xs overflow-hidden"
    >
      {/* Colored Title & Dynamically Computed Status Subtitle */}
      <div className="px-0.5 sm:px-1 min-w-0 w-full shrink-0 flex items-start justify-between gap-1">
        <div className="min-w-0 flex-1">
          <h3
            className="text-[11px] sm:text-[13.5px] [@media(max-height:560px)]:text-[10.5px] font-bold leading-tight truncate"
            style={{ color: item.accentHex }}
          >
            {displayName}
          </h3>
          <p
            className="text-[10px] sm:text-xs [@media(max-height:560px)]:text-[9.5px] font-semibold tabular-nums leading-tight mt-0.5 truncate"
            style={{ color: item.accentHex }}
          >
            {statusText}
          </p>
        </div>
        <ChevronRight
          className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all"
          strokeWidth={1.75}
          style={{ color: item.accentHex }}
        />
      </div>

      {/* 2016–2026 Line Chart with Y-ticks, 0% solid baseline, auto-computed callout box & terminal marker */}
      <div className="econ-chart-cq w-full flex-1 min-h-0 flex items-center justify-center overflow-hidden">
        <svg
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          preserveAspectRatio="xMidYMid meet"
          className="econ-svg-responsive econ-svg-subcard touch-none"
          onMouseMove={(e) => handleSvgPointerMove(e.clientX, e.currentTarget)}
          onMouseLeave={() => setHoveredIdx(null)}
          onTouchStart={() => {
            touchMovedRef.current = false;
          }}
          onTouchMove={(e) => {
            touchMovedRef.current = true;
            if (e.touches[0]) handleSvgPointerMove(e.touches[0].clientX, e.currentTarget);
          }}
          onTouchEnd={() => setHoveredIdx(null)}
        >
          {/* Y-Axis Ticks & Horizontal Gridlines */}
          {item.yTicks.map((tickVal) => {
            const ty = mapY(tickVal);
            const isZero = tickVal === 0;
            return (
              <g key={tickVal}>
                <line
                  x1={PAD_L}
                  x2={VB_W - PAD_R}
                  y1={ty}
                  y2={ty}
                  stroke="currentColor"
                  className={
                    isZero
                      ? 'text-neutral-800 dark:text-neutral-200'
                      : 'text-neutral-300/80 dark:text-neutral-700/75'
                  }
                  strokeWidth={isZero ? '1.15' : '0.85'}
                  strokeDasharray={isZero ? undefined : '2.5 3'}
                />
                <text
                  x={PAD_L - 6}
                  y={ty + 3.5}
                  textAnchor="end"
                  className="fill-neutral-700 dark:fill-neutral-300 text-[11px] font-mono tabular-nums"
                >
                  {tickVal}%
                </text>
              </g>
            );
          })}

          {/* X-Axis Year Labels: 2016, 2018, 2020, 2022, 2024, 2026 */}
          {X_TICKS.map((yr) => (
            <text
              key={yr}
              x={mapX(yr)}
              y={VB_H - 4}
              textAnchor="middle"
              className="fill-neutral-700 dark:fill-neutral-300 text-[10.5px] font-mono tabular-nums"
            >
              {yr}
            </text>
          ))}

          {/* Auto-Computed Peak & Mean Annotation Callout Box */}
          {calloutText && (
            <g className="pointer-events-none">
              <rect
                x={calloutX}
                y={calloutY}
                width={calloutW}
                height={15}
                rx="4"
                className="fill-white/95 dark:fill-[#1C1C1E]/95 [.amoled-mode_&]:fill-black"
                stroke={item.accentHex}
                strokeOpacity="0.45"
                strokeWidth="0.9"
              />
              <text
                x={calloutX + calloutW / 2}
                y={calloutY + 10.5}
                textAnchor="middle"
                style={{ fill: item.accentHex }}
                className="text-[9.5px] font-mono font-semibold tabular-nums"
              >
                {calloutText}
              </text>
            </g>
          )}

          {/* Trajectory Line */}
          {pts.length >= 2 && (
            <polyline
              fill="none"
              stroke={item.accentHex}
              strokeWidth="2.3"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polylinePoints}
            />
          )}

          {/* Hover Crosshair & Highlight Dot */}
          {isHovering && activePt && (
            <g>
              <line
                x1={mapX(activePt.timeYear)}
                x2={mapX(activePt.timeYear)}
                y1={PAD_T}
                y2={VB_H - PAD_B}
                stroke="currentColor"
                className="text-neutral-400/75 dark:text-neutral-500/75"
                strokeWidth="0.9"
                strokeDasharray="2 3"
              />
              <circle
                cx={mapX(activePt.timeYear)}
                cy={mapY(activePt.value)}
                r="4"
                fill={item.accentHex}
                className="stroke-neutral-900 dark:stroke-white"
                strokeWidth="1.5"
              />
            </g>
          )}

          {/* Terminal Point Circle Marker */}
          {latestPt && (
            <circle
              cx={mapX(latestPt.timeYear)}
              cy={mapY(latestPt.value)}
              r="4.3"
              fill={item.accentHex}
              className="stroke-neutral-900 dark:stroke-white"
              strokeWidth="1.6"
            />
          )}
        </svg>
      </div>
    </button>
  );
};

export const HouseholdLoansModal: React.FC<HouseholdLoansModalProps> = ({
  open,
  language,
  onClose,
  onSelectSubIndicator,
  zIndexClass,
  suspendBackLayer = false,
  backPriority,
}) => {
  const isRtl = isRtlLanguage(language);
  const isZh = isChineseLocale(language);
  const copy = useMemo(() => getCopy(language), [language]);
  const [liveTick, setLiveTick] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  const handleSyncLive = async () => {
    setIsSyncing(true);
    try {
      await fetchLiveMacroIndicators(true);
      setLiveTick((n) => n + 1);
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchLiveMacroIndicators(false).then(() => {
      if (active) setLiveTick((n) => n + 1);
    });
    return () => {
      active = false;
    };
  }, [open]);

  useSystemBackLayer(
    open && !suspendBackLayer,
    onClose,
    backPriority ?? BACK_PRIORITY.NESTED_MODAL,
    'household-loans-modal'
  );

  // Aggregate dynamic unpublished period count across all 4 sub-indicators
  const totalUnpublishedCount = useMemo(() => {
    void liveTick;
    return HOUSEHOLD_LOAN_SUB_INDICATORS.reduce((acc, item) => {
      return acc + getFilteredHouseholdLoanData(item, '2016-01').unpublishedPeriods.length;
    }, 0);
  }, [liveTick]);

  const latestLabel = useMemo(() => {
    void liveTick;
    const rawPeriod = HOUSEHOLD_LOAN_SUB_INDICATORS[0]?.statPeriod || '2026-11';
    return formatStatPeriodLabel(rawPeriod, language);
  }, [language, liveTick]);

  if (!open) return null;

  const modalContent = (
    <div
      className={`fixed inset-0 ${zIndexClass || 'z-50'} flex items-center justify-center overflow-y-auto px-2.5 sm:px-5 pt-[max(1.15rem,calc(env(safe-area-inset-top)+0.6rem))] pb-[max(1.15rem,calc(env(safe-area-inset-bottom)+0.6rem))] sm:pt-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] sm:pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+0.75rem))] [@media(max-height:560px)]:py-2.5 [@media(max-height:560px)]:px-3 bg-black/55 backdrop-blur-md select-none animate-modal-backdrop`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        role="dialog"
        aria-modal="true"
        aria-label={copy.title}
        className="econ-modal-cq my-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl [@media(max-height:560px)]:max-w-6xl h-auto max-h-[calc(100dvh-2.4rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:h-[min(840px,calc(100dvh-3.2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] [@media(max-height:560px)]:h-[calc(100dvh-1.3rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex flex-col overflow-hidden rounded-2xl bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.08] shadow-2xl p-2.5 sm:p-4 [@media(max-height:560px)]:p-2.5 gap-1.5 sm:gap-2.5 [@media(max-height:560px)]:gap-1.5 animate-modal-sheet"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="econ-modal-title font-bold tracking-tight text-neutral-900 dark:text-neutral-50 leading-tight truncate">
              {copy.title}
            </h2>
            <p className="text-[10.5px] sm:text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
              {copy.subtitle} · {latestLabel}
              {totalUnpublishedCount > 0 ? ` · ${totalUnpublishedCount}${copy.unpublishedSuffix}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void handleSyncLive()}
              disabled={isSyncing}
              title={isZh ? '实时同步数据' : 'Sync Live Data'}
              aria-label={isZh ? '实时同步数据' : 'Sync Live Data'}
              className="w-8 h-8 sm:w-9 sm:h-9 [@media(max-height:560px)]:w-8 [@media(max-height:560px)]:h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>
            <CircleCloseButton
              onClick={onClose}
              dataBack={!suspendBackLayer}
              ariaLabel="关闭"
            />
          </div>
        </div>

        {/* 4 Sub-Indicator Cards: strictly 2x2 田字格 adaptive layout across portrait, landscape, tablet & desktop */}
        <div className="econ-loans-grid flex-1 min-h-0 overflow-y-auto overscroll-contain pe-0.5 gap-1.5 sm:gap-2.5 [@media(max-height:560px)]:gap-1.5">
          {HOUSEHOLD_LOAN_SUB_INDICATORS.map((item) => (
            <HouseholdLoanSubCard
              key={item.id}
              item={item}
              displayName={copy.names[item.id] || item.title}
              latestWord={copy.latestWord}
              lowestSince2016Label={copy.lowestSince2016}
              highestSince2016Label={copy.highestSince2016}
              peakWord={copy.peakWord}
              avgWord={copy.avgWord}
              isZh={isZh}
              onSelect={onSelectSubIndicator}
            />
          ))}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
