import React, { useState, useEffect, useRef, useMemo } from 'react';
import { AppSettings, CalendarEvent } from '../types/calendar';
import { getExtraLabels, isChineseLocale } from '../utils/i18n';
import { LiveBenchmarkRates, Big4DepositRatesSnapshot } from '../utils/financeService';
import { saveFileToDevice } from '../utils/fileTransfer';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { upsertCalendarEventIdb } from '../utils/offlineDb';
import {
  LoanMethod,
  LoanPortfolioType,
  LoanPartConfig,
  MAX_PRINCIPAL_YUAN,
  cleanNegZero,
  getLocalTodayStr,
  validateDateInputStr,
  addBankDaysUtc,
  addBankMonthsClamped,
  clampIsoDateStr,
  calcDailyRatePct365,
  calculateSingleLoanSchedule,
  mergeLoanSummaries,
  simulateDualPrepaymentPlans,
  calculateAdvancedDeposit,
  simulateFixedDepositAction,
  getRatesProLabels,
} from '../utils/ratesCalculator';
import { CircleCloseButton } from './IosNavChrome';
import {
  DollarSign,
  Landmark,
  Home,
  RefreshCw,
  CalendarPlus,
  FileText,
  Download,
  SlidersHorizontal,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Check,
} from 'lucide-react';

type DepositTermKey = 'demand' | '3m' | '6m' | '1y' | '2y' | '3y' | '5y' | 'cd3y';
type SelectedBig4BankKey = 'consensus' | 'ICBC' | 'ABC' | 'CCB' | 'BOC';

export interface RatesPanelProps {
  settings: AppSettings;
  todayStr: string;
  events?: CalendarEvent[];
  onUpdateEvent: (event: CalendarEvent) => void;
  showToast: (msg: string) => void;
  onClose: () => void;
  benchmarkRates: LiveBenchmarkRates;
  big4RatesSnapshot: Big4DepositRatesSnapshot;
  isRatesRefreshing: boolean;
  isGlobalSyncing: boolean;
  onRefreshRates: () => void;
}

/**
 * Decimal-safe input sanitizer: allows "", "3", "3.", "3.15", "0." cleanly
 * without cursor jumps or swallowing decimal points while typing.
 */
function sanitizeRawDecimalInput(raw: string, maxDecimals = 2, maxIntDigits = 11): string {
  const cleaned = raw.replace(/[^\d.]/g, '');
  if (!cleaned) return '';
  let result = '';
  let hasDot = false;
  for (const ch of cleaned) {
    if (ch >= '0' && ch <= '9') {
      result += ch;
    } else if (ch === '.' && !hasDot) {
      hasDot = true;
      result += result === '' ? '0.' : '.';
    }
  }
  if (!result) return '';
  const dotIdx = result.indexOf('.');
  if (dotIdx === -1) {
    const trimmed = result.replace(/^0+(?=\d)/, '');
    return trimmed.slice(0, maxIntDigits);
  }
  const intPart = (result.slice(0, dotIdx).replace(/^0+(?=\d)/, '') || '0').slice(0, maxIntDigits);
  const decPart = result.slice(dotIdx + 1, dotIdx + 1 + maxDecimals);
  return `${intPart}.${decPart}`;
}

function parseSafeFloat(raw: string): number {
  if (!raw || raw === '.') return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function formatCny(val: number, decimals = 2): string {
  const safe = cleanNegZero(val);
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function handleEnterKeyBlur(e: React.KeyboardEvent<HTMLInputElement>): void {
  if (e.key === 'Enter') {
    e.preventDefault();
    e.currentTarget.blur();
  }
}

export const RatesPanel: React.FC<RatesPanelProps> = ({
  settings,
  todayStr,
  events = [],
  onUpdateEvent,
  showToast,
  onClose,
  benchmarkRates,
  big4RatesSnapshot,
  isRatesRefreshing,
  isGlobalSyncing,
  onRefreshRates,
}) => {
  const ui = getExtraLabels(settings.language);
  const isChinese = isChineseLocale(settings.language);
  const isTw = settings.language === 'zh-TW';
  const ratesPro = useMemo(() => getRatesProLabels(settings.language), [settings.language]);

  const [rateCalcType, setRateCalcType] = useState<'deposit' | 'loan'>('deposit');

  // ---------------- Big-4 & Deposit State ----------------
  const [selectedBig4Bank, setSelectedBig4Bank] = useState<SelectedBig4BankKey>(() => {
    try {
      const saved = localStorage.getItem('tools_selected_big4_bank_v1');
      if (saved === 'consensus' || saved === 'ICBC' || saved === 'ABC' || saved === 'CCB' || saved === 'BOC') {
        return saved;
      }
    } catch {}
    return 'consensus';
  });
  const selectedBig4BankRef = useRef<SelectedBig4BankKey>(selectedBig4Bank);
  selectedBig4BankRef.current = selectedBig4Bank;

  useEffect(() => {
    try {
      localStorage.setItem('tools_selected_big4_bank_v1', selectedBig4Bank);
    } catch {}
  }, [selectedBig4Bank]);

  const [depositTerm, setDepositTerm] = useState<DepositTermKey>('3y');
  const depositTermRef = useRef<DepositTermKey>('3y');
  depositTermRef.current = depositTerm;

  const hasCustomDepositRateRef = useRef(false);
  const initialDepRate = useMemo(() => {
    const bankHit = big4RatesSnapshot.banks.find((b) => b.bankCode === selectedBig4Bank);
    return (bankHit ? bankHit.rates['3y'] : big4RatesSnapshot.consensusRates['3y']) ?? 1.25;
  }, [big4RatesSnapshot, selectedBig4Bank]);

  const [depositAmountInput, setDepositAmountInput] = useState('100000');
  const [depositAmount, setDepositAmount] = useState(100000);
  const [depositCustomRateInput, setDepositCustomRateInput] = useState(() => initialDepRate.toFixed(2));
  const [depositCustomRate, setDepositCustomRate] = useState(initialDepRate);
  const [depositRolloverCycles, setDepositRolloverCycles] = useState(1); // 1..4
  const validInitialToday = useMemo(() => validateDateInputStr(todayStr, getLocalTodayStr()), [todayStr]);
  const [depositStartDate, setDepositStartDate] = useState<string>(() => validateDateInputStr(todayStr, getLocalTodayStr()));
  const [demandEndDate, setDemandEndDate] = useState<string>(() =>
    addBankMonthsClamped(validateDateInputStr(todayStr, getLocalTodayStr()), 12)
  );

  // Withdrawal simulator state (fixed & CD early/overdue withdrawal)
  const [isWithdrawalSimOpen, setIsWithdrawalSimOpen] = useState(false);
  const [withdrawalSimMode, setWithdrawalSimMode] = useState<'early' | 'overdue'>('early');
  const [earlyWithdrawDate, setEarlyWithdrawDate] = useState<string>(() =>
    addBankMonthsClamped(validateDateInputStr(todayStr, getLocalTodayStr()), 6)
  );
  const [overdueWithdrawDate, setOverdueWithdrawDate] = useState<string>(() =>
    addBankDaysUtc(addBankMonthsClamped(validateDateInputStr(todayStr, getLocalTodayStr()), 36), 30)
  );
  const [earlyWithdrawAmountInput, setEarlyWithdrawAmountInput] = useState('50000');
  const [earlyWithdrawAmount, setEarlyWithdrawAmount] = useState(50000);

  const hasCustomWithdrawDemandRateRef = useRef(false);
  const initialDemandRate = useMemo(() => {
    const bankHit = big4RatesSnapshot.banks.find((b) => b.bankCode === selectedBig4Bank);
    return (bankHit ? bankHit.rates.demand : big4RatesSnapshot.consensusRates.demand) ?? 0.05;
  }, [big4RatesSnapshot, selectedBig4Bank]);
  const [withdrawDemandRateInput, setWithdrawDemandRateInput] = useState(() => initialDemandRate.toFixed(2));
  const [withdrawDemandRate, setWithdrawDemandRate] = useState(initialDemandRate);

  const withdrawalSimRef = useRef<HTMLDivElement | null>(null);
  const [isCalendarAdded, setIsCalendarAdded] = useState(false);
  const calendarAddLockRef = useRef(false);

  // Sync live deposit rate & demand benchmark rate unless manually overridden
  useEffect(() => {
    const bankHit = big4RatesSnapshot.banks.find((b) => b.bankCode === selectedBig4BankRef.current);
    const sourceMap = bankHit ? bankHit.rates : big4RatesSnapshot.consensusRates || benchmarkRates.depositRates;
    if (!hasCustomDepositRateRef.current) {
      const autoRate =
        depositTermRef.current === 'cd3y'
          ? bankHit?.cd3y ?? sourceMap?.cd3y ?? 1.55
          : sourceMap?.[depositTermRef.current] ?? 1.25;
      setDepositCustomRate(autoRate);
      setDepositCustomRateInput(autoRate.toFixed(2));
    }
    if (!hasCustomWithdrawDemandRateRef.current) {
      const autoDemand = sourceMap?.demand ?? 0.05;
      setWithdrawDemandRate(autoDemand);
      setWithdrawDemandRateInput(autoDemand.toFixed(2));
    }
  }, [big4RatesSnapshot, benchmarkRates.depositRates]);

  // Smoothly scroll expanded simulation accordion into view
  useEffect(() => {
    if (!isWithdrawalSimOpen) return;
    const raf = requestAnimationFrame(() => {
      withdrawalSimRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => cancelAnimationFrame(raf);
  }, [isWithdrawalSimOpen]);

  // Reset "✓ 已加入日历" feedback whenever deposit calculation parameters change
  useEffect(() => {
    setIsCalendarAdded(false);
  }, [
    depositAmount,
    depositTerm,
    depositCustomRate,
    depositRolloverCycles,
    depositStartDate,
    demandEndDate,
    selectedBig4Bank,
  ]);

  // Lock rollover to 1 cycle when cd3y or demand is active
  useEffect(() => {
    if ((depositTerm === 'cd3y' || depositTerm === 'demand') && depositRolloverCycles !== 1) {
      setDepositRolloverCycles(1);
    }
  }, [depositTerm, depositRolloverCycles]);

  // ---------------- Loan State ----------------
  const [loanPortfolioType, setLoanPortfolioType] = useState<LoanPortfolioType>('commercial');
  const [loanMethod, setLoanMethod] = useState<LoanMethod>('equal_pi');

  const [loanAmountInput, setLoanAmountInput] = useState('100');
  const [loanAmountWan, setLoanAmountWan] = useState(100);
  const [loanYearsInput, setLoanYearsInput] = useState('30');
  const [loanYears, setLoanYears] = useState(30);

  const hasCustomLoanRateRef = useRef(false);
  const [loanRateInput, setLoanRateInput] = useState(() => benchmarkRates.lpr5Y.toFixed(2));
  const [loanRatePct, setLoanRatePct] = useState(() => benchmarkRates.lpr5Y);

  // Combined / HPF independent amount, years, rate
  const [hpfAmountInput, setHpfAmountInput] = useState('80');
  const [hpfAmountWan, setHpfAmountWan] = useState(80);
  const [hpfYearsInput, setHpfYearsInput] = useState('20');
  const [hpfYears, setHpfYears] = useState(20);

  const hasCustomHpfRateRef = useRef(false);
  const [hpfRateInput, setHpfRateInput] = useState(() => benchmarkRates.providentFundRate.toFixed(2));
  const [hpfRatePct, setHpfRatePct] = useState(() => benchmarkRates.providentFundRate);

  useEffect(() => {
    if (!hasCustomLoanRateRef.current) {
      const autoRate = loanYears > 5 ? benchmarkRates.lpr5Y : benchmarkRates.lpr1Y;
      setLoanRatePct(autoRate);
      setLoanRateInput(autoRate.toFixed(2));
    }
  }, [loanYears, benchmarkRates.lpr1Y, benchmarkRates.lpr5Y]);

  useEffect(() => {
    if (!hasCustomHpfRateRef.current) {
      setHpfRatePct(benchmarkRates.providentFundRate);
      setHpfRateInput(benchmarkRates.providentFundRate.toFixed(2));
    }
  }, [benchmarkRates.providentFundRate]);

  // ---------------- Modals & Accordion State ----------------
  const [isPrepayOpen, setIsPrepayOpen] = useState(false);
  const [prepayMonthInput, setPrepayMonthInput] = useState('12');
  const [prepayMonth, setPrepayMonth] = useState(12);
  const [prepayAmountInput, setPrepayAmountInput] = useState('20');
  const [prepayAmountWan, setPrepayAmountWan] = useState(20);

  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  const [expandedScheduleYears, setExpandedScheduleYears] = useState<Set<number>>(() => new Set([1]));

  const [isLoanCalendarOpen, setIsLoanCalendarOpen] = useState(false);

  const anyModalOpen = isPrepayOpen || isScheduleOpen || isLoanCalendarOpen;

  useSystemBackLayer(isPrepayOpen, () => setIsPrepayOpen(false), BACK_PRIORITY.MODAL, 'rates-prepay-modal');
  useSystemBackLayer(isScheduleOpen, () => setIsScheduleOpen(false), BACK_PRIORITY.MODAL, 'rates-schedule-modal');
  useSystemBackLayer(
    isLoanCalendarOpen,
    () => setIsLoanCalendarOpen(false),
    BACK_PRIORITY.MODAL,
    'rates-loan-calendar-modal'
  );

  // ---------------- Deposit Actuarial Computations ----------------
  const activeBig4Entry = useMemo(
    () => big4RatesSnapshot.banks.find((b) => b.bankCode === selectedBig4Bank) || null,
    [big4RatesSnapshot.banks, selectedBig4Bank]
  );

  const activeDepositRates = useMemo(
    () => activeBig4Entry?.rates || big4RatesSnapshot.consensusRates || benchmarkRates.depositRates,
    [activeBig4Entry, big4RatesSnapshot.consensusRates, benchmarkRates.depositRates]
  );

  const depositRateTable: Record<DepositTermKey, { label: string; shortLabel: string; rate: number; months: number }> =
    useMemo(() => {
      const dr = activeDepositRates;
      const cnLabels: Record<DepositTermKey, [string, string]> = {
        demand: ['活期存款', '活期'],
        '3m': ['三个月定存', '三个月'],
        '6m': ['半年定存', '半年'],
        '1y': ['一年期定存', '一年期'],
        '2y': ['二年期定存', '二年期'],
        '3y': ['三年期定存', '三年期'],
        '5y': ['五年期定存', '五年期'],
        cd3y: ['大额存单(3年)', '3年大额单'],
      };
      const twLabels: Record<DepositTermKey, [string, string]> = {
        demand: ['活期存款', '活期'],
        '3m': ['三個月定存', '三個月'],
        '6m': ['半年定存', '半年'],
        '1y': ['一年期定存', '一年期'],
        '2y': ['二年期定存', '二年期'],
        '3y': ['三年期定存', '三年期'],
        '5y': ['五年期定存', '五年期'],
        cd3y: ['大額存單(3年)', '3年大額單'],
      };
      const enLabels: Record<DepositTermKey, [string, string]> = {
        demand: ['Demand', 'Demand'],
        '3m': ['3M Fixed', '3M'],
        '6m': ['6M Fixed', '6M'],
        '1y': ['1Y Fixed', '1Y'],
        '2y': ['2Y Fixed', '2Y'],
        '3y': ['3Y Fixed', '3Y'],
        '5y': ['5Y Fixed', '5Y'],
        cd3y: ['3Y CD', '3Y CD'],
      };
      const dict = isTw ? twLabels : isChinese ? cnLabels : enLabels;
      const cdRate = activeBig4Entry?.cd3y ?? dr?.cd3y ?? 1.55;
      return {
        demand: { label: dict.demand[0], shortLabel: dict.demand[1], rate: dr?.demand ?? 0.05, months: 12 },
        '3m': { label: dict['3m'][0], shortLabel: dict['3m'][1], rate: dr?.['3m'] ?? 0.65, months: 3 },
        '6m': { label: dict['6m'][0], shortLabel: dict['6m'][1], rate: dr?.['6m'] ?? 0.85, months: 6 },
        '1y': { label: dict['1y'][0], shortLabel: dict['1y'][1], rate: dr?.['1y'] ?? 0.95, months: 12 },
        '2y': { label: dict['2y'][0], shortLabel: dict['2y'][1], rate: dr?.['2y'] ?? 1.05, months: 24 },
        '3y': { label: dict['3y'][0], shortLabel: dict['3y'][1], rate: dr?.['3y'] ?? 1.25, months: 36 },
        '5y': { label: dict['5y'][0], shortLabel: dict['5y'][1], rate: dr?.['5y'] ?? 1.3, months: 60 },
        cd3y: { label: dict.cd3y[0], shortLabel: dict.cd3y[1], rate: cdRate, months: 36 },
      };
    }, [isTw, isChinese, activeDepositRates, activeBig4Entry]);

  const depositCalculationResult = useMemo(() => {
    const item = depositRateTable[depositTerm];
    return calculateAdvancedDeposit({
      mode: 'lump',
      depositProduct: depositTerm === 'demand' ? 'demand' : depositTerm === 'cd3y' ? 'cd' : 'time',
      principalOrMonthly: depositAmount,
      months: item.months,
      annualRatePct: depositCustomRate,
      demandRatePct: activeDepositRates?.demand ?? 0.05,
      rolloverCycles: depositRolloverCycles,
      startDateStr: depositStartDate || validInitialToday,
      demandEndDateStr: demandEndDate || validInitialToday,
    });
  }, [
    depositAmount,
    depositRateTable,
    depositTerm,
    depositCustomRate,
    activeDepositRates,
    depositRolloverCycles,
    depositStartDate,
    demandEndDate,
    validInitialToday,
  ]);

  useEffect(() => {
    setEarlyWithdrawDate((prev) =>
      clampIsoDateStr(prev, depositCalculationResult.startDateStr, depositCalculationResult.maturityDateStr)
    );
    setOverdueWithdrawDate((prev) =>
      clampIsoDateStr(prev, depositCalculationResult.maturityDateStr)
    );
  }, [depositCalculationResult.startDateStr, depositCalculationResult.maturityDateStr]);

  const fixedWithdrawalSim = useMemo(() => {
    if (depositTerm === 'demand') return null;
    const item = depositRateTable[depositTerm];
    return simulateFixedDepositAction({
      depositResult: depositCalculationResult,
      monthsPerCycle: item.months,
      fixedAnnualRatePct: depositCustomRate,
      simMode: withdrawalSimMode,
      targetDateStr: withdrawalSimMode === 'early' ? earlyWithdrawDate : overdueWithdrawDate,
      withdrawAmountYuan: Math.round(earlyWithdrawAmount * 100) / 100,
      withdrawDemandRatePct: withdrawDemandRate,
    });
  }, [
    depositTerm,
    depositRateTable,
    depositCalculationResult,
    depositCustomRate,
    withdrawalSimMode,
    earlyWithdrawDate,
    overdueWithdrawDate,
    earlyWithdrawAmount,
    withdrawDemandRate,
  ]);

  const depositTermComparisons = useMemo(() => {
    const compareKeys: DepositTermKey[] = ['1y', '2y', '3y', '5y', 'cd3y'];
    return compareKeys.map((key) => {
      const cfg = depositRateTable[key];
      const res = calculateAdvancedDeposit({
        mode: 'lump',
        depositProduct: key === 'cd3y' ? 'cd' : 'time',
        principalOrMonthly: depositAmount,
        months: cfg.months,
        annualRatePct: cfg.rate,
        demandRatePct: activeDepositRates?.demand ?? 0.05,
        rolloverCycles: key === 'cd3y' ? 1 : depositRolloverCycles,
        startDateStr: depositStartDate || validInitialToday,
      });
      return {
        key,
        shortLabel: cfg.shortLabel,
        rate: cfg.rate,
        interest: res.interest,
        total: res.total,
      };
    });
  }, [depositAmount, depositRateTable, activeDepositRates, depositRolloverCycles, depositStartDate, validInitialToday]);

  // ---------------- Loan Actuarial Computations ----------------
  const loanParts: LoanPartConfig[] = useMemo(() => {
    if (loanPortfolioType === 'commercial') {
      return [{ amountWan: loanAmountWan, years: loanYears, annualRatePct: loanRatePct }];
    }
    if (loanPortfolioType === 'provident') {
      return [{ amountWan: loanAmountWan, years: loanYears, annualRatePct: hpfRatePct }];
    }
    return [
      { amountWan: loanAmountWan, years: loanYears, annualRatePct: loanRatePct },
      { amountWan: hpfAmountWan, years: hpfYears, annualRatePct: hpfRatePct },
    ];
  }, [loanPortfolioType, loanAmountWan, loanYears, loanRatePct, hpfAmountWan, hpfYears, hpfRatePct]);

  const loanSummary = useMemo(() => {
    if (loanPortfolioType === 'commercial') {
      return calculateSingleLoanSchedule(loanAmountWan, loanYears, loanRatePct, loanMethod);
    }
    if (loanPortfolioType === 'provident') {
      return calculateSingleLoanSchedule(loanAmountWan, loanYears, hpfRatePct, loanMethod);
    }
    const commPart = calculateSingleLoanSchedule(loanAmountWan, loanYears, loanRatePct, loanMethod);
    const hpfPart = calculateSingleLoanSchedule(hpfAmountWan, hpfYears, hpfRatePct, loanMethod);
    return mergeLoanSummaries(commPart, hpfPart);
  }, [loanPortfolioType, loanAmountWan, hpfAmountWan, loanYears, hpfYears, loanRatePct, hpfRatePct, loanMethod]);

  const effectiveAnnualRatePct = useMemo(() => {
    if (loanPortfolioType === 'commercial') return loanRatePct;
    if (loanPortfolioType === 'provident') return hpfRatePct;
    const totalWan = loanAmountWan + hpfAmountWan;
    if (totalWan <= 0) return loanRatePct;
    return (loanAmountWan * loanRatePct + hpfAmountWan * hpfRatePct) / totalWan;
  }, [loanPortfolioType, loanAmountWan, hpfAmountWan, loanRatePct, hpfRatePct]);

  const maxLoanYears = useMemo(
    () => (loanPortfolioType === 'combined' ? Math.max(loanYears, hpfYears) : loanYears),
    [loanPortfolioType, loanYears, hpfYears]
  );

  const loanComparisonDiff = useMemo(() => {
    if (loanMethod === 'interest_first') return 0;
    const altMethod: LoanMethod = loanMethod === 'equal_pi' ? 'equal_p' : 'equal_pi';
    const altSummary =
      loanPortfolioType === 'commercial'
        ? calculateSingleLoanSchedule(loanAmountWan, loanYears, loanRatePct, altMethod)
        : loanPortfolioType === 'provident'
        ? calculateSingleLoanSchedule(loanAmountWan, loanYears, hpfRatePct, altMethod)
        : mergeLoanSummaries(
            calculateSingleLoanSchedule(loanAmountWan, loanYears, loanRatePct, altMethod),
            calculateSingleLoanSchedule(hpfAmountWan, hpfYears, hpfRatePct, altMethod)
          );
    if (loanMethod === 'equal_pi') {
      return Math.max(0, loanSummary.totalInterest - altSummary.totalInterest);
    }
    return Math.max(0, loanSummary.firstMonthPayment - altSummary.firstMonthPayment);
  }, [loanMethod, loanPortfolioType, loanAmountWan, hpfAmountWan, loanYears, hpfYears, loanRatePct, hpfRatePct, loanSummary]);

  const dualPrepayResult = useMemo(() => {
    return simulateDualPrepaymentPlans({
      parts: loanParts,
      method: loanMethod,
      prepayAtMonth: prepayMonth,
      prepayAmountWan,
      startDateStr: todayStr,
    });
  }, [loanParts, loanMethod, prepayMonth, prepayAmountWan, todayStr]);

  // ---------------- Decimal-Safe Input Handlers ----------------
  const handleDepositAmountChange = (raw: string) => {
    const clean = sanitizeRawDecimalInput(raw, 2, 11);
    setDepositAmountInput(clean);
    setDepositAmount(Math.max(0, Math.min(MAX_PRINCIPAL_YUAN, parseSafeFloat(clean))));
  };

  const handleDepositAmountBlur = () => {
    const clamped = Math.max(0, Math.min(MAX_PRINCIPAL_YUAN, parseSafeFloat(depositAmountInput)));
    setDepositAmount(clamped);
    setDepositAmountInput(clamped === 0 ? '0' : clamped % 1 === 0 ? String(clamped) : clamped.toFixed(2));
  };

  const handleDepositRateChange = (raw: string) => {
    hasCustomDepositRateRef.current = true;
    const clean = sanitizeRawDecimalInput(raw, 2, 3);
    setDepositCustomRateInput(clean);
    setDepositCustomRate(Math.max(0, Math.min(100, parseSafeFloat(clean))));
  };

  const handleDepositRateBlur = () => {
    const clamped = Math.max(0, Math.min(100, parseSafeFloat(depositCustomRateInput)));
    setDepositCustomRate(clamped);
    setDepositCustomRateInput(clamped.toFixed(2));
  };

  const handleEarlyWithdrawAmountChange = (raw: string) => {
    const clean = sanitizeRawDecimalInput(raw, 2, 11);
    setEarlyWithdrawAmountInput(clean);
    const maxCap = fixedWithdrawalSim?.effectivePeriodPrincipal ?? MAX_PRINCIPAL_YUAN;
    const parsed = Math.round(Math.max(0, Math.min(maxCap, parseSafeFloat(clean))) * 100) / 100;
    setEarlyWithdrawAmount(parsed);
  };

  const handleEarlyWithdrawAmountBlur = () => {
    const maxCap = fixedWithdrawalSim?.effectivePeriodPrincipal ?? MAX_PRINCIPAL_YUAN;
    const clamped = Math.round(Math.max(0, Math.min(maxCap, parseSafeFloat(earlyWithdrawAmountInput))) * 100) / 100;
    setEarlyWithdrawAmount(clamped);
    setEarlyWithdrawAmountInput(clamped === 0 ? '0' : clamped % 1 === 0 ? String(clamped) : clamped.toFixed(2));
  };

  const handleWithdrawDemandRateChange = (raw: string) => {
    hasCustomWithdrawDemandRateRef.current = true;
    const clean = sanitizeRawDecimalInput(raw, 2, 3);
    setWithdrawDemandRateInput(clean);
    setWithdrawDemandRate(Math.max(0, Math.min(100, parseSafeFloat(clean))));
  };

  const handleWithdrawDemandRateBlur = () => {
    const clamped = Math.max(0, Math.min(100, parseSafeFloat(withdrawDemandRateInput)));
    setWithdrawDemandRate(clamped);
    setWithdrawDemandRateInput(clamped.toFixed(2));
  };

  const handleLoanAmountChange = (raw: string) => {
    const clean = sanitizeRawDecimalInput(raw, 2, 7);
    setLoanAmountInput(clean);
    setLoanAmountWan(Math.max(0, Math.min(10_000_000, parseSafeFloat(clean))));
  };

  const handleLoanAmountBlur = () => {
    const clamped = Math.max(0, Math.min(10_000_000, parseSafeFloat(loanAmountInput)));
    setLoanAmountWan(clamped);
    setLoanAmountInput(clamped % 1 === 0 ? String(clamped) : clamped.toFixed(2));
  };

  const handleHpfAmountChange = (raw: string) => {
    const clean = sanitizeRawDecimalInput(raw, 2, 7);
    setHpfAmountInput(clean);
    setHpfAmountWan(Math.max(0, Math.min(10_000_000, parseSafeFloat(clean))));
  };

  const handleHpfAmountBlur = () => {
    const clamped = Math.max(0, Math.min(10_000_000, parseSafeFloat(hpfAmountInput)));
    setHpfAmountWan(clamped);
    setHpfAmountInput(clamped % 1 === 0 ? String(clamped) : clamped.toFixed(2));
  };

  const handleLoanYearsChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 3);
    setLoanYearsInput(digits);
    const parsed = parseInt(digits, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      setLoanYears(Math.min(100, parsed));
    }
  };

  const handleLoanYearsBlur = () => {
    const parsed = parseInt(loanYearsInput, 10);
    const clamped = Number.isFinite(parsed) ? Math.max(1, Math.min(100, parsed)) : 1;
    setLoanYears(clamped);
    setLoanYearsInput(String(clamped));
  };

  const handleHpfYearsChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 3);
    setHpfYearsInput(digits);
    const parsed = parseInt(digits, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      setHpfYears(Math.min(100, parsed));
    }
  };

  const handleHpfYearsBlur = () => {
    const parsed = parseInt(hpfYearsInput, 10);
    const clamped = Number.isFinite(parsed) ? Math.max(1, Math.min(100, parsed)) : 1;
    setHpfYears(clamped);
    setHpfYearsInput(String(clamped));
  };

  const handleLoanRateChange = (raw: string) => {
    hasCustomLoanRateRef.current = true;
    const clean = sanitizeRawDecimalInput(raw, 2, 3);
    setLoanRateInput(clean);
    setLoanRatePct(Math.max(0, Math.min(100, parseSafeFloat(clean))));
  };

  const handleLoanRateBlur = () => {
    const clamped = Math.max(0, Math.min(100, parseSafeFloat(loanRateInput)));
    setLoanRatePct(clamped);
    setLoanRateInput(clamped.toFixed(2));
  };

  const handleHpfRateChange = (raw: string) => {
    hasCustomHpfRateRef.current = true;
    const clean = sanitizeRawDecimalInput(raw, 2, 3);
    setHpfRateInput(clean);
    setHpfRatePct(Math.max(0, Math.min(100, parseSafeFloat(clean))));
  };

  const handleHpfRateBlur = () => {
    const clamped = Math.max(0, Math.min(100, parseSafeFloat(hpfRateInput)));
    setHpfRatePct(clamped);
    setHpfRateInput(clamped.toFixed(2));
  };

  const handlePrepayMonthChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4);
    setPrepayMonthInput(digits);
    const maxM = Math.max(1, maxLoanYears * 12 - 1);
    const parsed = parseInt(digits, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      setPrepayMonth(Math.min(maxM, parsed));
    }
  };

  const handlePrepayMonthBlur = () => {
    const maxM = Math.max(1, maxLoanYears * 12 - 1);
    const parsed = parseInt(prepayMonthInput, 10);
    const clamped = Number.isFinite(parsed) ? Math.max(1, Math.min(maxM, parsed)) : 1;
    setPrepayMonth(clamped);
    setPrepayMonthInput(String(clamped));
  };

  const handlePrepayAmountChange = (raw: string) => {
    const clean = sanitizeRawDecimalInput(raw, 2, 7);
    setPrepayAmountInput(clean);
    setPrepayAmountWan(Math.max(0, Math.min(10_000_000, parseSafeFloat(clean))));
  };

  const handlePrepayAmountBlur = () => {
    const clamped = Math.max(0, Math.min(10_000_000, parseSafeFloat(prepayAmountInput)));
    setPrepayAmountWan(clamped);
    setPrepayAmountInput(clamped % 1 === 0 ? String(clamped) : clamped.toFixed(2));
  };

  // ---------------- Export CSV & Idempotent Calendar Actions ----------------
  const handleExportLoanCsv = () => {
    if (loanSummary.monthlySchedule.length === 0) return;
    const headers = [
      ratesPro.colPeriod,
      ratesPro.colPayment,
      ratesPro.colPrincipal,
      ratesPro.colInterest,
      ratesPro.colRemaining,
    ];
    const rows = loanSummary.monthlySchedule.map((r) => [
      String(r.month),
      cleanNegZero(r.payment).toFixed(2),
      cleanNegZero(r.principal).toFixed(2),
      cleanNegZero(r.interest).toFixed(2),
      cleanNegZero(r.remaining).toFixed(2),
    ]);
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    void saveFileToDevice(`loan-schedule-${todayStr}.csv`, csvContent, 'text/csv;charset=utf-8;').then((res) => {
      if (res.ok) showToast(ratesPro.exportCsvToast);
    });
  };

  const handleAddDepositMaturityToCalendar = async () => {
    if (calendarAddLockRef.current) return;
    calendarAddLockRef.current = true;
    try {
      const { startDateStr, maturityDateStr, principalTotal, total, interest } = depositCalculationResult;
      const deterministicId = `evt-rates-deposit-${depositTerm}-${startDateStr}-${maturityDateStr}-${depositRolloverCycles}c`;
      const existsAlready = events.some((e) => e.id === deterministicId);
      const nowTs = Date.now();
      const newEvent: CalendarEvent = {
        id: deterministicId,
        title: `💰 ${depositRateTable[depositTerm].label}${depositTerm === 'demand' ? '支取' : '到期'} · ¥${formatCny(total)}`,
        startDate: maturityDateStr,
        endDate: maturityDateStr,
        startTime: '09:30',
        endTime: '10:00',
        isAllDay: false,
        categoryId: 'finance',
        recurrence: 'none',
        location: activeBig4Entry ? activeBig4Entry.bankName : depositRateTable[depositTerm].label,
        description: `起存 ${startDateStr} · 本金 ¥${formatCny(principalTotal)} · 预计利息 +¥${formatCny(interest)} · 到期本息 ¥${formatCny(total)} · 年利率 ${cleanNegZero(depositCustomRate).toFixed(2)}%`,
        reminder: '1d',
        createdAt: nowTs,
        updatedAt: nowTs,
      };
      try {
        await upsertCalendarEventIdb(newEvent);
      } catch {}
      onUpdateEvent(newEvent);
      try {
        window.dispatchEvent(new CustomEvent('events-updated'));
        window.dispatchEvent(new CustomEvent('calendar-events-updated'));
      } catch {}
      setIsCalendarAdded(true);
      if (existsAlready) {
        showToast(isTw ? '已存在該日程，已為您更新' : isChinese ? '已存在该日程，已为您更新' : 'Event already exists, updated');
      } else {
        showToast(ratesPro.addedMaturityToast.replace('{date}', maturityDateStr));
      }
    } finally {
      window.setTimeout(() => {
        calendarAddLockRef.current = false;
      }, 350);
    }
  };

  const handleCommitLoanReminders = (countMonths: 1 | 12) => {
    const methodLabel =
      loanMethod === 'equal_pi'
        ? ui.toolRatesEqualPi
        : loanMethod === 'equal_p'
        ? ui.toolRatesEqualP
        : ui.toolRatesInterestFirst;

    const existingIds = new Set(events.map((e) => e.id));
    let anyUpdated = false;
    const nowTs = Date.now();

    for (let offset = 1; offset <= countMonths; offset++) {
      const dueDateStr = addBankMonthsClamped(todayStr, offset);
      const scheduleRow = loanSummary.monthlySchedule[offset - 1];
      const payAmt = scheduleRow?.payment ?? loanSummary.firstMonthPayment;
      const deterministicId = `evt-rates-loan-${loanPortfolioType}-${loanMethod}-${dueDateStr}`;
      if (existingIds.has(deterministicId)) {
        anyUpdated = true;
      }
      const evt: CalendarEvent = {
        id: deterministicId,
        title: `🏦 ${methodLabel}月供 · ¥${formatCny(payAmt)}`,
        startDate: dueDateStr,
        endDate: dueDateStr,
        startTime: '09:00',
        endTime: '09:30',
        isAllDay: false,
        categoryId: 'finance',
        recurrence: 'none',
        location:
          loanPortfolioType === 'combined'
            ? ratesPro.portfolioCombined
            : loanPortfolioType === 'provident'
            ? ratesPro.portfolioProvident
            : ratesPro.portfolioCommercial,
        description: `${methodLabel} · 第${offset}期 · 年利率 ${cleanNegZero(effectiveAnnualRatePct).toFixed(2)}%`,
        reminder: '1d',
        createdAt: nowTs,
        updatedAt: nowTs,
      };
      void upsertCalendarEventIdb(evt).catch(() => {});
      onUpdateEvent(evt);
    }

    try {
      window.dispatchEvent(new CustomEvent('events-updated'));
      window.dispatchEvent(new CustomEvent('calendar-events-updated'));
    } catch {}
    setIsLoanCalendarOpen(false);
    if (anyUpdated) {
      showToast(isTw ? '已存在該日程，已為您更新' : isChinese ? '已存在该日程，已为您更新' : 'Event already exists, updated');
    } else if (countMonths === 12) {
      showToast(
        isTw
          ? '已將未來 12 個月還款提醒寫入日曆'
          : isChinese
          ? '已将未来 12 个月还款提醒写入日历'
          : 'Next 12 monthly payment reminders added'
      );
    } else {
      showToast(
        isTw
          ? '已將下月首期還款提醒寫入日曆'
          : isChinese
          ? '已将下月首期还款提醒写入日历'
          : 'Next month payment reminder added'
      );
    }
  };

  const rolloverOptions: Array<{ cycles: number; label: string }> = [
    { cycles: 1, label: isTw ? '不轉存(1期)' : isChinese ? '不转存(1期)' : 'None (1x)' },
    { cycles: 2, label: isTw ? '轉存1次(共2期)' : isChinese ? '转存1次(共2期)' : '1x Roll (2)' },
    { cycles: 3, label: isTw ? '轉存2次(共3期)' : isChinese ? '转存2次(共3期)' : '2x Roll (3)' },
    { cycles: 4, label: isTw ? '轉存3次(共4期)' : isChinese ? '转存3次(共4期)' : '3x Roll (4)' },
  ];

  const isDepositRolloverDisabled = depositTerm === 'cd3y' || depositTerm === 'demand';
  const showInterestFirstLongWarning = loanMethod === 'interest_first' && maxLoanYears > 3;

  return (
    <div className="h-full flex flex-col overflow-hidden gap-2.5">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-2 border-b border-black/[0.06] dark:border-white/[0.08] pb-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-base font-black text-neutral-900 dark:text-neutral-100 flex items-center gap-2 truncate">
            <DollarSign className="w-4 h-4 text-[var(--ios-accent)] shrink-0" strokeWidth={1.75} />
            <span className="truncate">{ui.toolTabRates}</span>
          </h2>
          <button
            type="button"
            onClick={onRefreshRates}
            disabled={isRatesRefreshing}
            title={ui.toolRefreshLive}
            aria-label={ui.toolRefreshLive}
            className="relative w-9 h-9 rounded-full bg-[var(--ios-accent)]/12 hover:bg-[var(--ios-accent)]/20 text-[var(--ios-accent)] border border-[var(--ios-accent)]/20 flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
          >
            {(isRatesRefreshing || isGlobalSyncing) && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-1 rounded-full border border-[var(--ios-accent)]/55 animate-sync-halo"
              />
            )}
            <RefreshCw className={`w-3.5 h-3.5 ${isRatesRefreshing || isGlobalSyncing ? 'animate-spin' : ''}`} strokeWidth={1.75} />
          </button>
        </div>

        <CircleCloseButton
          onClick={onClose}
          ariaLabel="关闭"
          dataBack={!anyModalOpen}
        />
      </div>

      {/* 2-Segment Mode Switcher: 存款 | 贷款 */}
      <div className="max-w-6xl mx-auto w-full shrink-0">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] w-full">
          <button
            type="button"
            onClick={() => setRateCalcType('deposit')}
            className={`min-h-[40px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
              rateCalcType === 'deposit'
                ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
            }`}
          >
            <Landmark className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
            <span className="truncate">{ui.toolRatesDepositMode}</span>
          </button>
          <button
            type="button"
            onClick={() => setRateCalcType('loan')}
            className={`min-h-[40px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-full text-xs sm:text-sm transition-all cursor-pointer min-w-0 ${
              rateCalcType === 'loan'
                ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
            }`}
          >
            <Home className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
            <span className="truncate">{ui.toolRatesLoanMode}</span>
          </button>
        </div>
      </div>

      {/* Main Scrollable Content (Responsive Dual-Column on Tablet/Desktop/Landscape + Safe Area Dock clearance) */}
      <div className="flex-1 min-h-0 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+84px)] pe-0.5">
        <div className="max-w-6xl mx-auto w-full space-y-3">
          {rateCalcType === 'deposit' ? (
            <div className="grid grid-cols-1 md:grid-cols-12 [@media(orientation:landscape)_and_(min-width:640px)]:grid-cols-12 gap-3.5 items-start">
              {/* Left Column: Big-4 Benchmark + Principal + Term + 4-Tier Rollover + YYYY-MM-DD Date */}
              <div className="md:col-span-5 [@media(orientation:landscape)_and_(min-width:640px)]:col-span-5 p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] space-y-3 shadow-2xs">
                {/* Big-4 Rate Switcher */}
                <div className="grid grid-cols-5 gap-1">
                  {(
                    [
                      { id: 'consensus' as const, label: isChinese ? '四大行均价' : 'Avg' },
                      { id: 'ICBC' as const, label: isChinese ? '工商银行' : 'ICBC' },
                      { id: 'ABC' as const, label: isChinese ? '农业银行' : 'ABC' },
                      { id: 'CCB' as const, label: isChinese ? '建设银行' : 'CCB' },
                      { id: 'BOC' as const, label: isChinese ? '中国银行' : 'BOC' },
                    ] as const
                  ).map((bankOpt) => {
                    const isBankActive = selectedBig4Bank === bankOpt.id;
                    return (
                      <button
                        key={bankOpt.id}
                        type="button"
                        onClick={() => {
                          setSelectedBig4Bank(bankOpt.id);
                          hasCustomDepositRateRef.current = false;
                          const hit = big4RatesSnapshot.banks.find((b) => b.bankCode === bankOpt.id);
                          const nextRate =
                            depositTerm === 'cd3y'
                              ? hit?.cd3y ?? hit?.rates.cd3y ?? big4RatesSnapshot.consensusRates.cd3y
                              : hit
                              ? hit.rates[depositTerm]
                              : big4RatesSnapshot.consensusRates[depositTerm];
                          if (typeof nextRate === 'number') {
                            setDepositCustomRate(nextRate);
                            setDepositCustomRateInput(nextRate.toFixed(2));
                          }
                        }}
                        className={`min-h-[38px] px-1 py-1.5 rounded-xl border text-[11px] whitespace-nowrap text-center truncate transition-all cursor-pointer ${
                          isBankActive
                            ? 'bg-[var(--ios-accent)] text-white border-transparent font-bold shadow-[0_2px_8px_var(--ios-accent-ring)]'
                            : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200 border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25 font-semibold'
                        }`}
                      >
                        {bankOpt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Principal & Custom Rate */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-xs font-bold">
                    <span className="text-neutral-700 dark:text-neutral-200">{ui.toolRatesDepositPrincipal}</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-mono tabular-nums font-black">
                        ¥{formatCny(depositAmount, depositAmount % 1 !== 0 ? 2 : 0)}
                      </span>
                    </div>
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-7 relative">
                      <span className="absolute start-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-neutral-400">
                        ¥
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={depositAmountInput}
                        onChange={(e) => handleDepositAmountChange(e.target.value)}
                        onBlur={handleDepositAmountBlur}
                        onKeyDown={handleEnterKeyBlur}
                        placeholder="0"
                        aria-label={ui.toolRatesDepositPrincipal}
                        className="w-full min-h-[42px] ps-7 pe-2.5 py-2 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-sm font-bold font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div className="col-span-5 flex items-center gap-1 min-h-[42px] bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl px-2.5 py-2 focus-within:border-emerald-500">
                      <span className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400 whitespace-nowrap shrink-0">
                        {ratesPro.customRateLabel}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={depositCustomRateInput}
                        onChange={(e) => handleDepositRateChange(e.target.value)}
                        onBlur={handleDepositRateBlur}
                        onKeyDown={handleEnterKeyBlur}
                        aria-label={ratesPro.customRateLabel}
                        className="w-full min-w-0 text-end font-mono font-black text-emerald-600 dark:text-emerald-400 text-base sm:text-sm bg-transparent focus:outline-none tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                {/* Term Grid */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    <span>{ui.toolRatesDepositTermRef}</span>
                    <span className="text-[10.5px] font-mono tabular-nums text-neutral-400">
                      {activeBig4Entry ? activeBig4Entry.shortName : isChinese ? '工农建中均价' : 'Big-4 Avg'}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(Object.keys(depositRateTable) as DepositTermKey[]).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          hasCustomDepositRateRef.current = false;
                          setDepositTerm(k);
                          if (k === 'cd3y' || k === 'demand') {
                            setDepositRolloverCycles(1);
                          }
                          const r = depositRateTable[k].rate;
                          setDepositCustomRate(r);
                          setDepositCustomRateInput(r.toFixed(2));
                        }}
                        className={`min-h-[46px] min-w-0 px-1.5 py-1.5 rounded-xl text-center border transition-all cursor-pointer ${
                          depositTerm === k
                            ? 'bg-[var(--ios-accent)] text-white font-bold border-transparent shadow-[0_2px_8px_var(--ios-accent-ring)]'
                            : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200 border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25'
                        }`}
                      >
                        <div className="text-[10.5px] font-bold truncate">{depositRateTable[k].label}</div>
                        <div className="text-xs font-mono tabular-nums font-black">{depositRateTable[k].rate}%</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 4-Tier Wide Touch Rollover Capsules (Hidden progressively in Demand mode) */}
                {depositTerm !== 'demand' && (
                  <div className="space-y-1.5 pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
                    <div className="flex items-center justify-between text-xs font-bold text-neutral-600 dark:text-neutral-300">
                      <span>{ratesPro.rolloverCyclesLabel}</span>
                      <span className="text-[11px] font-mono tabular-nums text-[#34C759] dark:text-[#32D74B] font-bold">
                        {`${depositCalculationResult.totalMonths} ${ratesPro.monthsUnit}`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {rolloverOptions.map((opt) => {
                        const active = depositRolloverCycles === opt.cycles && !isDepositRolloverDisabled;
                        const isLockedFirst = isDepositRolloverDisabled && opt.cycles === 1;
                        return (
                          <button
                            key={opt.cycles}
                            type="button"
                            disabled={isDepositRolloverDisabled}
                            onClick={() => setDepositRolloverCycles(opt.cycles)}
                            className={`min-h-[42px] px-2 py-1.5 rounded-xl border text-[11px] font-bold text-center transition-all min-w-0 truncate ${
                              isDepositRolloverDisabled
                                ? isLockedFirst
                                  ? 'bg-black/[0.06] dark:bg-white/[0.12] text-neutral-800 dark:text-neutral-100 border-black/[0.10] dark:border-white/[0.18] cursor-not-allowed'
                                  : 'bg-[#F2F2F7]/80 dark:bg-[#2C2C2E]/50 text-neutral-400 dark:text-neutral-500 border-black/[0.04] dark:border-white/[0.06] cursor-not-allowed opacity-60'
                                : active
                                ? 'bg-[var(--ios-accent)] text-white border-transparent shadow-[0_2px_8px_var(--ios-accent-ring)] cursor-pointer'
                                : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200 border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25 cursor-pointer'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    {depositTerm === 'cd3y' && (
                      <div className="px-2.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                        {isTw
                          ? '大額存單到期自動轉入活期帳戶，不支持約定自動轉存'
                          : isChinese
                          ? '大额存单到期自动转入活期账户，不支持约定自动转存'
                          : '3Y CDs settle to demand account on maturity; auto-rollover is unavailable.'}
                      </div>
                    )}
                  </div>
                )}

                {/* Deposit Start Date & Optional Demand Closure Date (Strict 1970-2100 YYYY-MM-DD) */}
                <div className="pt-1 border-t border-neutral-200/70 dark:border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <label
                        htmlFor="rates-deposit-start-date"
                        className="block text-xs font-bold text-neutral-700 dark:text-neutral-200"
                      >
                        {isChinese ? '起存日期' : 'Start Date'}
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                        {depositCalculationResult.startDateStr}
                      </span>
                    </div>
                    <input
                      id="rates-deposit-start-date"
                      type="date"
                      min="1970-01-01"
                      max="2100-12-31"
                      value={depositCalculationResult.startDateStr}
                      onChange={(e) => setDepositStartDate(validateDateInputStr(e.target.value, getLocalTodayStr()))}
                      className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono tabular-nums font-bold text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  {depositTerm === 'demand' && (
                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-neutral-200/60 dark:border-white/10">
                      <div>
                        <label
                          htmlFor="rates-demand-end-date"
                          className="block text-xs font-bold text-neutral-700 dark:text-neutral-200"
                        >
                          {isChinese ? '预计支取/销户日期' : 'Close Date'}
                        </label>
                        <span className="text-[11px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                          {isChinese
                            ? '按每季末20日积数结息(365天)'
                            : 'Quarterly settle 20th (/365)'}
                        </span>
                      </div>
                      <input
                        id="rates-demand-end-date"
                        type="date"
                        min="1970-01-01"
                        max="2100-12-31"
                        value={demandEndDate}
                        onChange={(e) => setDemandEndDate(validateDateInputStr(e.target.value, getLocalTodayStr()))}
                        className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono tabular-nums font-bold text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Sticky Deposit Yield Breakdown, Early/Overdue Sim & Calendar Integration */}
              <div className="md:col-span-7 [@media(orientation:landscape)_and_(min-width:640px)]:col-span-7 md:sticky md:top-4 [@media(orientation:landscape)_and_(min-width:640px)]:sticky [@media(orientation:landscape)_and_(min-width:640px)]:top-4 p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] flex flex-col justify-between gap-3 shadow-2xs">
                <div className="text-center space-y-1 py-1">
                  <div className="text-xs font-bold text-neutral-600 dark:text-neutral-300">
                    {ui.toolRatesDepositTotalInterest}
                  </div>
                  <div className="text-3xl sm:text-4xl font-black font-mono tabular-nums text-[#34C759] dark:text-[#32D74B] tracking-tight">
                    ¥{formatCny(depositCalculationResult.interest)}
                  </div>
                  <div className="text-xs text-neutral-600 dark:text-neutral-300 font-mono tabular-nums">
                    {depositCalculationResult.actualTotalDays}{' '}
                    {isChinese ? '天存期' : 'days'} · {ui.toolRatesDepositDailyEst.replace('{amount}', depositCalculationResult.dailyInterest)} · {isChinese ? '365天自然年' : '365d'}
                  </div>
                  {depositCalculationResult.depositProduct === 'demand' && (
                    <div className="text-[11.5px] font-bold font-mono tabular-nums text-[#34C759] dark:text-[#32D74B]">
                      {isChinese
                        ? `季度结息 ${depositCalculationResult.settlementCount} 次（03/06/09/12月20日）`
                        : `${depositCalculationResult.settlementCount} quarterly settlements`}
                      {depositCalculationResult.compoundExtraInterest > 0
                        ? ` · ${isChinese ? '复利滚动' : 'Compound'} +¥${formatCny(depositCalculationResult.compoundExtraInterest)}`
                        : ''}
                    </div>
                  )}
                  {depositCalculationResult.depositProduct !== 'demand' &&
                    depositCalculationResult.compoundExtraInterest > 0 && (
                      <div className="text-xs font-bold font-mono tabular-nums text-[#34C759] dark:text-[#32D74B]">
                        {ratesPro.rolloverBonusLabel}：+¥{formatCny(depositCalculationResult.compoundExtraInterest)}
                      </div>
                    )}
                  {depositCalculationResult.isSpanTruncated && (
                    <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      {isChinese ? '日遍历已安全截断至 50 年（18,262 天）上限' : 'Daily simulation safely capped at 50 years (18,262 days)'}
                    </div>
                  )}
                </div>

                {/* Principal vs Interest SVG Ratio Bar */}
                {(() => {
                  const totalVal = Math.max(1, depositCalculationResult.total);
                  const principalPct = cleanNegZero(Math.round((depositCalculationResult.principalTotal / totalVal) * 1000) / 10);
                  const interestPct = cleanNegZero(Math.max(0, Math.round((100 - principalPct) * 10) / 10));
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-neutral-600 dark:text-neutral-300 tabular-nums">
                        <span>
                          {ratesPro.principalRatioLabel} {principalPct}%
                        </span>
                        <span className="text-[#34C759] dark:text-[#32D74B]">
                          {ratesPro.interestRatioLabel} {interestPct}%
                        </span>
                      </div>
                      <svg
                        viewBox="0 0 100 6"
                        preserveAspectRatio="none"
                        className="w-full h-2 rounded-full overflow-hidden bg-black/[0.06] dark:bg-white/[0.10]"
                      >
                        <rect x="0" y="0" width={principalPct} height="6" className="fill-neutral-500/75" />
                        <rect x={principalPct} y="0" width={interestPct} height="6" className="fill-[#34C759]" />
                      </svg>
                    </div>
                  );
                })()}

                {/* Standardized YYYY-MM-DD Dates & Annualized Yield */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] min-w-0">
                    <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 font-bold truncate">
                      {isChinese ? '起存日期' : 'Start Date'}
                    </div>
                    <div className="text-xs font-black font-mono tabular-nums text-neutral-800 dark:text-neutral-100 truncate mt-0.5">
                      {depositCalculationResult.startDateStr}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] min-w-0">
                    <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 font-bold truncate">
                      {depositTerm === 'demand' ? (isChinese ? '销户支取日' : 'Close Date') : ratesPro.maturityDateLabel}
                    </div>
                    <div className="text-xs font-black font-mono tabular-nums text-neutral-900 dark:text-white truncate mt-0.5">
                      {depositCalculationResult.maturityDateStr}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] min-w-0">
                    <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 font-bold truncate">
                      {ratesPro.annualYieldLabel}
                    </div>
                    <div className="text-xs font-black font-mono tabular-nums text-[#34C759] dark:text-[#32D74B] truncate mt-0.5">
                      {cleanNegZero(depositCalculationResult.annualizedYieldPct).toFixed(2)}%
                    </div>
                  </div>
                </div>

                {/* Collapsible Segmented Early / Overdue Withdrawal Practical Simulator (Fixed & CD only) */}
                {depositTerm !== 'demand' && fixedWithdrawalSim && (
                  <div
                    ref={withdrawalSimRef}
                    className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setIsWithdrawalSimOpen((prev) => !prev)}
                      aria-expanded={isWithdrawalSimOpen}
                      className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-start cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0" strokeWidth={1.75} />
                        <span className="text-xs font-bold text-neutral-800 dark:text-neutral-100 truncate">
                          {isTw
                            ? '提前支取 / 逾期支取實務模擬'
                            : isChinese
                            ? '提前支取 / 逾期支取实务模拟'
                            : 'Early / Overdue Withdrawal Simulator'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isWithdrawalSimOpen && (
                          <span className="text-[10.5px] font-mono tabular-nums font-bold text-neutral-600 dark:text-neutral-300">
                            365d
                          </span>
                        )}
                        <ChevronDown
                          className={`w-4 h-4 text-neutral-500 transition-transform duration-200 ${
                            isWithdrawalSimOpen ? 'rotate-180' : ''
                          }`}
                          strokeWidth={1.75}
                        />
                      </div>
                    </button>

                    {isWithdrawalSimOpen && (
                      <div className="p-3 pt-2.5 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2.5">
                        {/* iOS Segmented Controller: 提前支取模拟 | 逾期支取模拟 */}
                        <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.08]">
                          <button
                            type="button"
                            onClick={() => setWithdrawalSimMode('early')}
                            className={`min-h-[34px] px-2.5 py-1 rounded-full text-xs transition-all cursor-pointer ${
                              withdrawalSimMode === 'early'
                                ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                            }`}
                          >
                            {isChinese ? '提前支取模拟' : 'Early Withdrawal'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setWithdrawalSimMode('overdue')}
                            className={`min-h-[34px] px-2.5 py-1 rounded-full text-xs transition-all cursor-pointer ${
                              withdrawalSimMode === 'overdue'
                                ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                            }`}
                          >
                            {isChinese ? '逾期支取模拟' : 'Overdue'}
                          </button>
                        </div>

                        {/* Shared Demand Rate on Withdrawal Day Input */}
                        <div className="flex items-center justify-between gap-2 bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-200/75 dark:border-neutral-700 rounded-xl px-2.5 py-1.5">
                          <label
                            htmlFor="rates-withdraw-demand-rate"
                            className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 truncate"
                          >
                            {isChinese ? '支取日挂牌活期利率 (%)' : 'Withdrawal Demand Rate (%)'}
                          </label>
                          <input
                            id="rates-withdraw-demand-rate"
                            type="text"
                            inputMode="decimal"
                            value={withdrawDemandRateInput}
                            onChange={(e) => handleWithdrawDemandRateChange(e.target.value)}
                            onBlur={handleWithdrawDemandRateBlur}
                            onKeyDown={handleEnterKeyBlur}
                            className="w-20 min-h-[34px] px-2 text-end font-mono tabular-nums font-black text-base sm:text-xs text-emerald-600 dark:text-emerald-400 bg-white dark:bg-[#1C1C1E] rounded-lg border border-black/[0.06] dark:border-white/[0.08] focus:outline-none focus:border-emerald-500"
                          />
                        </div>

                        {withdrawalSimMode === 'early' ? (
                          <div className="space-y-2.5">
                            {/* Early Withdrawal Date + Cycle Context */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <label
                                  htmlFor="rates-early-withdraw-date"
                                  className="block text-[11px] font-bold text-neutral-700 dark:text-neutral-200"
                                >
                                  {isChinese ? '预计提前支取日' : 'Early Withdrawal Date'}
                                </label>
                                <span className="text-[10.5px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 block truncate">
                                  {isChinese
                                    ? `第${fixedWithdrawalSim.activeCycleIndex}/${fixedWithdrawalSim.totalCycles}期 · 当期实存 ${fixedWithdrawalSim.heldDaysInCycle} 天`
                                    : `Cycle ${fixedWithdrawalSim.activeCycleIndex}/${fixedWithdrawalSim.totalCycles} · ${fixedWithdrawalSim.heldDaysInCycle}d`}
                                </span>
                              </div>
                              <input
                                id="rates-early-withdraw-date"
                                type="date"
                                min="1970-01-01"
                                max="2100-12-31"
                                value={earlyWithdrawDate}
                                onChange={(e) =>
                                  setEarlyWithdrawDate(
                                    validateDateInputStr(e.target.value, getLocalTodayStr())
                                  )
                                }
                                onBlur={() =>
                                  setEarlyWithdrawDate(
                                    clampIsoDateStr(
                                      earlyWithdrawDate,
                                      depositCalculationResult.startDateStr,
                                      depositCalculationResult.maturityDateStr
                                    )
                                  )
                                }
                                className="min-h-[36px] px-2 py-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono tabular-nums font-bold text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-emerald-500 shrink-0"
                              />
                            </div>

                            {/* Early Withdrawal Amount + Effective-Principal Ratio Pills */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-[11px] font-bold">
                                <span className="text-neutral-600 dark:text-neutral-300">
                                  {isChinese ? '提前支取金额' : 'Withdraw Amount'}
                                </span>
                                <span className="font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                                  {isChinese ? '当期可用本金' : 'Available'} ¥
                                  {formatCny(fixedWithdrawalSim.effectivePeriodPrincipal)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <div className="relative flex-1 min-w-[120px]">
                                  <span className="absolute start-2.5 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-neutral-400">
                                    ¥
                                  </span>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={earlyWithdrawAmountInput}
                                    onChange={(e) => handleEarlyWithdrawAmountChange(e.target.value)}
                                    onBlur={handleEarlyWithdrawAmountBlur}
                                    onKeyDown={handleEnterKeyBlur}
                                    aria-label={isChinese ? '提前支取金额' : 'Withdraw Amount'}
                                    className="w-full min-h-[38px] ps-6 pe-2 py-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono tabular-nums font-bold focus:outline-none focus:border-emerald-500"
                                  />
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {(
                                    [
                                      { ratio: 0.25, label: '25%' },
                                      { ratio: 0.5, label: '50%' },
                                      { ratio: 0.75, label: '75%' },
                                      { ratio: 1, label: isChinese ? '全额' : '100%' },
                                    ] as const
                                  ).map((pill) => {
                                    const targetCents =
                                      Math.round(fixedWithdrawalSim.effectivePeriodPrincipal * pill.ratio * 100) / 100;
                                    const isPillActive =
                                      fixedWithdrawalSim.effectivePeriodPrincipal > 0 &&
                                      Math.abs(fixedWithdrawalSim.withdrawnAmount - targetCents) < 0.005;
                                    return (
                                      <button
                                        key={pill.label}
                                        type="button"
                                        onClick={() => {
                                          setEarlyWithdrawAmount(targetCents);
                                          setEarlyWithdrawAmountInput(
                                            targetCents === 0
                                              ? '0'
                                              : targetCents % 1 === 0
                                              ? String(targetCents)
                                              : targetCents.toFixed(2)
                                          );
                                        }}
                                        className={`min-h-[34px] px-2 py-1 rounded-lg border text-[11px] font-mono font-bold cursor-pointer transition-all ${
                                          isPillActive
                                            ? 'bg-[var(--ios-accent)] text-white border-transparent shadow-[0_2px_8px_var(--ios-accent-ring)]'
                                            : 'bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200 border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25'
                                        }`}
                                      >
                                        {pill.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>

                            {fixedWithdrawalSim.isExactMaturity && (
                              <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/12 border border-emerald-500/25 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                {isChinese
                                  ? '支取日恰为最终到期日 · 享受全额约定定期利息，无提前支取损失'
                                  : 'Exact maturity date · Full fixed interest applies with ¥0.00 early loss'}
                              </div>
                            )}

                            {/* 3-Column Early Simulation Output */}
                            <div className="grid grid-cols-3 gap-1.5 text-center">
                              <div className="p-2 rounded-xl bg-emerald-500/8 border border-emerald-500/20 min-w-0">
                                <div className="text-[10px] font-bold text-neutral-600 dark:text-neutral-300 truncate">
                                  {isChinese ? '今日支取实得（含活期息）' : 'Today Payout'}
                                </div>
                                <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5 truncate">
                                  ¥{formatCny(fixedWithdrawalSim.todayPayoutTotal)}
                                </div>
                                <div className="text-[9.5px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 truncate">
                                  {isChinese ? '息' : 'Int'} ¥{formatCny(fixedWithdrawalSim.withdrawnDemandInterest)}
                                </div>
                              </div>
                              <div className="p-2 rounded-xl bg-neutral-100/90 dark:bg-neutral-800/80 border border-neutral-200/75 dark:border-neutral-700 min-w-0">
                                <div className="text-[10px] font-bold text-neutral-600 dark:text-neutral-300 truncate">
                                  {isChinese ? '留存部分到期预计利息' : 'Retained Est. Int'}
                                </div>
                                <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-neutral-900 dark:text-white mt-0.5 truncate">
                                  ¥{formatCny(fixedWithdrawalSim.retainedFutureInterest)}
                                </div>
                                <div className="text-[9.5px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 truncate">
                                  {isChinese ? '留' : 'Ret'} ¥{formatCny(fixedWithdrawalSim.retainedAmount)}
                                </div>
                              </div>
                              <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/25 min-w-0">
                                <div className="text-[10px] font-bold text-amber-800 dark:text-amber-200 truncate">
                                  {isChinese ? '较原到期总利息损失' : 'Interest Loss'}
                                </div>
                                <div
                                  className={`text-xs sm:text-sm font-black font-mono tabular-nums mt-0.5 truncate ${
                                    fixedWithdrawalSim.earlyWithdrawLoss > 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  ¥{formatCny(fixedWithdrawalSim.earlyWithdrawLoss)}
                                </div>
                                <div className="text-[9.5px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 truncate">
                                  {isChinese ? '原息' : 'Orig'} ¥{formatCny(fixedWithdrawalSim.fullTermInterest)}
                                </div>
                              </div>
                            </div>
                          </div>
                        ) : fixedWithdrawalSim.isRolloverProtected ? (
                          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-bold text-emerald-700 dark:text-emerald-300 text-center">
                            {isChinese
                              ? '已开启自动转存，到期按新周期计息无逾期'
                              : 'Auto-rollover is enabled; funds roll into a new fixed cycle with no overdue penalty.'}
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <label
                                  htmlFor="rates-overdue-withdraw-date"
                                  className="block text-[11px] font-bold text-neutral-700 dark:text-neutral-200"
                                >
                                  {isChinese ? '实际支取日（逾期后）' : 'Overdue Withdrawal Date'}
                                </label>
                                <span className="text-[10.5px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                                  {isChinese
                                    ? `到期 ${depositCalculationResult.maturityDateStr} · 逾期 ${fixedWithdrawalSim.overdueDays} 天`
                                    : `${fixedWithdrawalSim.overdueDays} overdue days`}
                                </span>
                              </div>
                              <input
                                id="rates-overdue-withdraw-date"
                                type="date"
                                min="1970-01-01"
                                max="2100-12-31"
                                value={overdueWithdrawDate}
                                onChange={(e) =>
                                  setOverdueWithdrawDate(
                                    validateDateInputStr(e.target.value, getLocalTodayStr())
                                  )
                                }
                                onBlur={() =>
                                  setOverdueWithdrawDate(
                                    clampIsoDateStr(overdueWithdrawDate, depositCalculationResult.maturityDateStr)
                                  )
                                }
                                className="min-h-[36px] px-2 py-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs font-mono tabular-nums font-bold text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-emerald-500 shrink-0"
                              />
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {[7, 30, 90, 180].map((d) => {
                                const targetStr = addBankDaysUtc(depositCalculationResult.maturityDateStr, d);
                                const isActiveOverdue = fixedWithdrawalSim.overdueDays === d;
                                return (
                                  <button
                                    key={d}
                                    type="button"
                                    onClick={() => setOverdueWithdrawDate(targetStr)}
                                    className={`min-h-[30px] px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold cursor-pointer transition-all ${
                                      isActiveOverdue
                                        ? 'bg-[var(--ios-accent)] text-white border-transparent shadow-[0_2px_8px_var(--ios-accent-ring)]'
                                        : 'bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-neutral-300 border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25'
                                    }`}
                                  >
                                    {isChinese ? `逾期+${d}天` : `+${d}d`}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="grid grid-cols-3 gap-1.5 text-center">
                              <div className="p-2 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] min-w-0">
                                <div className="text-[10px] font-bold text-neutral-600 dark:text-neutral-300 truncate">
                                  {isChinese ? '原到期本息' : 'Maturity Total'}
                                </div>
                                <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-neutral-900 dark:text-white mt-0.5 truncate">
                                  ¥{formatCny(depositCalculationResult.total)}
                                </div>
                              </div>
                              <div className="p-2 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] min-w-0">
                                <div className="text-[10px] font-bold text-amber-700 dark:text-amber-300 truncate">
                                  {isChinese ? '逾期活期息 (/365)' : 'Overdue Int'}
                                </div>
                                <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-amber-700 dark:text-amber-300 mt-0.5 truncate">
                                  +¥{formatCny(fixedWithdrawalSim.overdueDemandInterest)}
                                </div>
                              </div>
                              <div className="p-2 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] min-w-0">
                                <div className="text-[10px] font-bold text-neutral-600 dark:text-neutral-300 truncate">
                                  {isChinese ? '逾期支取实得' : 'Total Payout'}
                                </div>
                                <div className="text-xs sm:text-sm font-black font-mono tabular-nums text-[#34C759] dark:text-[#32D74B] mt-0.5 truncate">
                                  ¥{formatCny(fixedWithdrawalSim.overdueTotalPayout)}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* 5-Column Quick Comparison Strip (Horizontal snap scroll on narrow screens + haptic feedback) */}
                <div className="flex sm:grid sm:grid-cols-5 gap-1.5 overflow-x-auto snap-x pb-0.5 scrollbar-none">
                  {depositTermComparisons.map((cmp) => {
                    const isCurrent = depositTerm === cmp.key;
                    const safeCmpInterest = cleanNegZero(cmp.interest);
                    return (
                      <button
                        key={cmp.key}
                        type="button"
                        onClick={() => {
                          try {
                            navigator.vibrate?.(8);
                          } catch {}
                          hasCustomDepositRateRef.current = false;
                          setDepositTerm(cmp.key);
                          if (cmp.key === 'cd3y') {
                            setDepositRolloverCycles(1);
                          }
                          setDepositCustomRate(cmp.rate);
                          setDepositCustomRateInput(cmp.rate.toFixed(2));
                        }}
                        className={`min-h-[50px] min-w-[64px] flex-1 shrink-0 snap-start p-1.5 rounded-xl text-center border transition-all cursor-pointer ${
                          isCurrent
                            ? 'bg-[var(--ios-accent)] text-white border-transparent shadow-[0_2px_8px_var(--ios-accent-ring)]'
                            : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200 border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25'
                        }`}
                      >
                        <div className="text-[10px] font-bold truncate">{cmp.shortLabel}</div>
                        <div
                          className={`text-[10.5px] font-mono tabular-nums font-black truncate mt-0.5 ${
                            isCurrent ? 'text-white/95' : 'text-[#34C759] dark:text-[#32D74B]'
                          }`}
                        >
                          +¥
                          {safeCmpInterest >= 10000
                            ? `${(safeCmpInterest / 10000).toFixed(2)}w`
                            : safeCmpInterest.toLocaleString('en-US', {
                                minimumFractionDigits: safeCmpInterest % 1 !== 0 ? 2 : 0,
                                maximumFractionDigits: 2,
                              })}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Maturity Total & Idempotent Closed-Loop Calendar Action */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                  <div className="font-mono tabular-nums font-black text-sm sm:text-base text-neutral-900 dark:text-neutral-100 truncate">
                    {ui.toolRatesDepositTotalMaturity.replace('{amount}', formatCny(depositCalculationResult.total))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleAddDepositMaturityToCalendar()}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap active:scale-[0.98] transition-all ${
                      isCalendarAdded
                        ? 'bg-[#34C759] hover:opacity-90'
                        : 'bg-[var(--ios-accent)] hover:opacity-90'
                    }`}
                  >
                    {isCalendarAdded ? (
                      <>
                        <Check className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                        <span>✓ 已加入日历</span>
                      </>
                    ) : (
                      <>
                        <CalendarPlus className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                        <span>{ratesPro.addMaturityReminder}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* ================= LOAN MODE ================= */
            <div className="grid grid-cols-1 md:grid-cols-12 [@media(orientation:landscape)_and_(min-width:640px)]:grid-cols-12 gap-3.5 items-start">
              {/* Left Column: Portfolio, Inputs, LPR Anchors, Repayment Method */}
              <div className="md:col-span-5 [@media(orientation:landscape)_and_(min-width:640px)]:col-span-5 p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] space-y-3 shadow-2xs">
                {/* 3-Column Portfolio Switcher */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#E5E5EA]/75 dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                  {[
                    { id: 'commercial' as LoanPortfolioType, label: ratesPro.portfolioCommercial },
                    { id: 'provident' as LoanPortfolioType, label: ratesPro.portfolioProvident },
                    { id: 'combined' as LoanPortfolioType, label: ratesPro.portfolioCombined },
                  ].map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => setLoanPortfolioType(pt.id)}
                      className={`min-h-[36px] flex items-center justify-center py-1.5 px-2 rounded-full text-xs transition-all cursor-pointer min-w-0 ${
                        loanPortfolioType === pt.id
                          ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                          : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                      }`}
                    >
                      <span className="truncate">{pt.label}</span>
                    </button>
                  ))}
                </div>

                {/* Primary Loan Row (Commercial or Provident standalone, OR Commercial part of Combined) */}
                <div className="space-y-2">
                  {loanPortfolioType === 'combined' && (
                    <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                      {ratesPro.portfolioCommercial}
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="flex items-center gap-1 min-w-0 min-h-[42px] bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl px-2 py-1.5 focus-within:border-emerald-500">
                      <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 shrink-0">
                        {loanPortfolioType === 'combined' ? (isChinese ? '商贷' : 'Comm') : ui.toolRatesLoanAmount}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={loanAmountInput}
                        onChange={(e) => handleLoanAmountChange(e.target.value)}
                        onBlur={handleLoanAmountBlur}
                        onKeyDown={handleEnterKeyBlur}
                        placeholder="0"
                        aria-label={loanPortfolioType === 'combined' ? ratesPro.commercialAmountLabel : ui.toolRatesLoanAmount}
                        className="flex-1 min-w-0 w-full text-end font-mono tabular-nums font-black text-emerald-700 dark:text-emerald-400 bg-transparent text-base sm:text-sm focus:outline-none"
                      />
                      <span className="text-[10.5px] text-neutral-500 font-bold shrink-0">{ui.toolRatesUnitWan}</span>
                    </div>

                    <div className="flex items-center gap-1 min-w-0 min-h-[42px] bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl px-2 py-1.5 focus-within:border-emerald-500">
                      <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 shrink-0">
                        {ui.toolRatesLoanYears}
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={loanYearsInput}
                        onChange={(e) => handleLoanYearsChange(e.target.value)}
                        onBlur={handleLoanYearsBlur}
                        onKeyDown={handleEnterKeyBlur}
                        placeholder="30"
                        aria-label={ui.toolRatesLoanYears}
                        className="flex-1 min-w-0 w-full text-end font-mono tabular-nums font-black text-emerald-700 dark:text-emerald-400 bg-transparent text-base sm:text-sm focus:outline-none"
                      />
                      <span className="text-[10.5px] text-neutral-500 font-bold shrink-0">{ui.toolRatesUnitYears}</span>
                    </div>

                    {loanPortfolioType === 'provident' ? (
                      <div className="flex items-center gap-1 min-w-0 min-h-[42px] bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl px-2 py-1.5 focus-within:border-emerald-500">
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {ui.toolRatesLoanRate}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={hpfRateInput}
                          onChange={(e) => handleHpfRateChange(e.target.value)}
                          onBlur={handleHpfRateBlur}
                          onKeyDown={handleEnterKeyBlur}
                          placeholder="2.85"
                          aria-label={ui.toolRatesLoanRate}
                          className="flex-1 min-w-0 w-full text-end font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400 bg-transparent text-base sm:text-sm focus:outline-none"
                        />
                        <span className="text-[10.5px] text-neutral-500 font-bold shrink-0">%</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 min-w-0 min-h-[42px] bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl px-2 py-1.5 focus-within:border-emerald-500">
                        <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 shrink-0">
                          {ui.toolRatesLoanRate}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={loanRateInput}
                          onChange={(e) => handleLoanRateChange(e.target.value)}
                          onBlur={handleLoanRateBlur}
                          onKeyDown={handleEnterKeyBlur}
                          placeholder="3.50"
                          aria-label={ui.toolRatesLoanRate}
                          className="flex-1 min-w-0 w-full text-end font-mono tabular-nums font-black text-emerald-700 dark:text-emerald-400 bg-transparent text-base sm:text-sm focus:outline-none"
                        />
                        <span className="text-[10.5px] text-neutral-500 font-bold shrink-0">%</span>
                      </div>
                    )}
                  </div>

                  {/* Quick LPR Anchor Chips for Commercial & Combined Loans */}
                  {loanPortfolioType !== 'provident' && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          hasCustomLoanRateRef.current = true;
                          setLoanRatePct(3.5);
                          setLoanRateInput('3.50');
                        }}
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-bold font-mono tabular-nums cursor-pointer transition-all ${
                          Math.abs(loanRatePct - 3.5) < 0.005
                            ? 'bg-[var(--ios-accent)] text-white border-transparent shadow-[0_2px_8px_var(--ios-accent-ring)]'
                            : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200 border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25'
                        }`}
                      >
                        LPR 3.50%
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          hasCustomLoanRateRef.current = true;
                          setLoanRatePct(3.15);
                          setLoanRateInput('3.15');
                        }}
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-bold font-mono tabular-nums cursor-pointer transition-all ${
                          Math.abs(loanRatePct - 3.15) < 0.005
                            ? 'bg-[var(--ios-accent)] text-white border-transparent shadow-[0_2px_8px_var(--ios-accent-ring)]'
                            : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200 border-black/[0.06] dark:border-white/[0.08] hover:border-black/20 dark:hover:border-white/25'
                        }`}
                      >
                        {isTw ? '首套 -35BP (3.15%)' : isChinese ? '首套 -35BP (3.15%)' : '1st Home -35BP (3.15%)'}
                      </button>
                      {Math.abs(benchmarkRates.lpr5Y - 3.5) >= 0.01 && (
                        <button
                          type="button"
                          onClick={() => {
                            hasCustomLoanRateRef.current = false;
                            const auto = loanYears > 5 ? benchmarkRates.lpr5Y : benchmarkRates.lpr1Y;
                            setLoanRatePct(auto);
                            setLoanRateInput(auto.toFixed(2));
                          }}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[11px] font-semibold font-mono tabular-nums text-neutral-600 dark:text-neutral-300 hover:border-black/20 dark:hover:border-white/25 cursor-pointer"
                        >
                          {isChinese ? '挂牌LPR' : 'Live LPR'} {(loanYears > 5 ? benchmarkRates.lpr5Y : benchmarkRates.lpr1Y).toFixed(2)}%
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Combined Loan: Independent HPF Amount, Years & Rate */}
                {loanPortfolioType === 'combined' && (
                  <div className="pt-2.5 border-t border-neutral-200/70 dark:border-white/10 space-y-2">
                    <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                      {ratesPro.portfolioProvident}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="flex items-center gap-1 min-w-0 min-h-[42px] bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl px-2 py-1.5 focus-within:border-emerald-500">
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {ratesPro.hpfShort}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={hpfAmountInput}
                          onChange={(e) => handleHpfAmountChange(e.target.value)}
                          onBlur={handleHpfAmountBlur}
                          onKeyDown={handleEnterKeyBlur}
                          placeholder="80"
                          aria-label={ratesPro.providentAmountLabel}
                          className="flex-1 min-w-0 w-full text-end font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400 bg-transparent text-base sm:text-sm focus:outline-none"
                        />
                        <span className="text-[10.5px] text-neutral-500 font-bold shrink-0">{ui.toolRatesUnitWan}</span>
                      </div>

                      <div className="flex items-center gap-1 min-w-0 min-h-[42px] bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl px-2 py-1.5 focus-within:border-emerald-500">
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {ui.toolRatesLoanYears}
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={hpfYearsInput}
                          onChange={(e) => handleHpfYearsChange(e.target.value)}
                          onBlur={handleHpfYearsBlur}
                          onKeyDown={handleEnterKeyBlur}
                          placeholder="20"
                          aria-label={`${ratesPro.hpfShort}${ui.toolRatesLoanYears}`}
                          className="flex-1 min-w-0 w-full text-end font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400 bg-transparent text-base sm:text-sm focus:outline-none"
                        />
                        <span className="text-[10.5px] text-neutral-500 font-bold shrink-0">{ui.toolRatesUnitYears}</span>
                      </div>

                      <div className="flex items-center gap-1 min-w-0 min-h-[42px] bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] rounded-xl px-2 py-1.5 focus-within:border-emerald-500">
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {ui.toolRatesLoanRate}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={hpfRateInput}
                          onChange={(e) => handleHpfRateChange(e.target.value)}
                          onBlur={handleHpfRateBlur}
                          onKeyDown={handleEnterKeyBlur}
                          placeholder="2.85"
                          aria-label={ratesPro.providentRateLabel}
                          className="flex-1 min-w-0 w-full text-end font-mono tabular-nums font-black text-emerald-600 dark:text-emerald-400 bg-transparent text-base sm:text-sm focus:outline-none"
                        />
                        <span className="text-[10.5px] text-neutral-500 font-bold shrink-0">%</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Repayment Method Switcher */}
                <div className="pt-1 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2">
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                    {[
                      { id: 'equal_pi' as LoanMethod, label: ui.toolRatesEqualPi },
                      { id: 'equal_p' as LoanMethod, label: ui.toolRatesEqualP },
                      { id: 'interest_first' as LoanMethod, label: ui.toolRatesInterestFirst },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setLoanMethod(m.id)}
                        className={`min-h-[38px] flex items-center justify-center py-1.5 px-2 rounded-full text-xs transition-all cursor-pointer min-w-0 ${
                          loanMethod === m.id
                            ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] font-bold'
                            : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                        }`}
                      >
                        <span className="truncate">{m.label}</span>
                      </button>
                    ))}
                  </div>

                  {showInterestFirstLongWarning && (
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2 text-[11px] font-semibold text-amber-800 dark:text-amber-200 leading-relaxed">
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" strokeWidth={1.75} />
                      <span>
                        {isTw
                          ? '先息後本通常適用於1-3年期經營/消費貸，每期僅還利息，最後一期需一次性歸還全部本金'
                          : isChinese
                          ? '先息后本通常适用于1-3年期经营/消费贷，每期仅还利息，最后一期需一次性归还全部本金'
                          : 'Interest-first is typically for 1–3Y business/consumer loans: each month covers interest only, and full principal is due on the final installment.'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Sticky Actuarial Summary, Two-Stage / Interest-First Breakdown, P&I Bar, 4 Actions */}
              <div className="md:col-span-7 [@media(orientation:landscape)_and_(min-width:640px)]:col-span-7 md:sticky md:top-4 [@media(orientation:landscape)_and_(min-width:640px)]:sticky [@media(orientation:landscape)_and_(min-width:640px)]:top-4 p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] space-y-3 shadow-2xs">
                {/* Summary KPI Display */}
                {loanMethod === 'interest_first' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] min-w-0">
                      <div className="text-[10.5px] text-neutral-600 dark:text-neutral-300 font-bold truncate">
                        {isChinese ? '常规月供(仅利息)' : 'Monthly (Interest)'}
                      </div>
                      <div className="text-sm sm:text-base font-black font-mono tabular-nums text-[#34C759] dark:text-[#32D74B] mt-0.5 truncate">
                        ¥{formatCny(loanSummary.firstMonthPayment)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] min-w-0">
                      <div className="text-[10.5px] text-neutral-600 dark:text-neutral-300 font-bold truncate">
                        {isChinese ? '末期本息合计' : 'Final Balloon'}
                      </div>
                      <div className="text-sm sm:text-base font-black font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5 truncate">
                        ¥{formatCny(loanSummary.lastMonthPayment)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] min-w-0">
                      <div className="text-[10.5px] text-neutral-600 dark:text-neutral-300 font-bold truncate">
                        {ui.toolRatesTotalInterest}
                      </div>
                      <div className="text-sm sm:text-base font-black font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5 truncate">
                        ¥{Math.round(loanSummary.totalInterest).toLocaleString('en-US')}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] min-w-0">
                      <div className="text-[10.5px] text-neutral-600 dark:text-neutral-300 font-bold truncate">
                        {ui.toolRatesTotalPayment}
                      </div>
                      <div className="text-sm sm:text-base font-black font-mono tabular-nums text-neutral-900 dark:text-white mt-0.5 truncate">
                        ¥{Math.round(loanSummary.totalPayment).toLocaleString('en-US')}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {/* Two-Stage Explicit Monthly Payment Split when Combined Loan terms differ */}
                    {loanPortfolioType === 'combined' && loanSummary.combinedStageInfo && (
                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] min-w-0">
                          <div className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 truncate">
                            {isChinese
                              ? `第${loanSummary.combinedStageInfo.stage1StartYear}–${loanSummary.combinedStageInfo.stage1EndYear}年月供`
                              : `Yr ${loanSummary.combinedStageInfo.stage1StartYear}–${loanSummary.combinedStageInfo.stage1EndYear} Monthly`}
                          </div>
                          <div className="text-base sm:text-lg font-black font-mono tabular-nums text-[#34C759] dark:text-[#32D74B] mt-0.5 truncate">
                            ¥{formatCny(loanSummary.combinedStageInfo.stage1FirstMonthly)}
                          </div>
                          {loanSummary.isDecreasing && (
                            <div className="text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 truncate">
                              {isChinese ? '段末' : 'End'} ¥{formatCny(loanSummary.combinedStageInfo.stage1LastMonthly, 0)}
                            </div>
                          )}
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] min-w-0">
                          <div className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 truncate">
                            {isChinese
                              ? `第${loanSummary.combinedStageInfo.stage2StartYear}–${loanSummary.combinedStageInfo.stage2EndYear}年月供`
                              : `Yr ${loanSummary.combinedStageInfo.stage2StartYear}–${loanSummary.combinedStageInfo.stage2EndYear} Monthly`}
                          </div>
                          <div className="text-base sm:text-lg font-black font-mono tabular-nums text-[#34C759] dark:text-[#32D74B] mt-0.5 truncate">
                            ¥{formatCny(loanSummary.combinedStageInfo.stage2FirstMonthly)}
                          </div>
                          {loanSummary.isDecreasing && (
                            <div className="text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 truncate">
                              {isChinese ? '末月' : 'Last'} ¥{formatCny(loanSummary.combinedStageInfo.stage2LastMonthly, 0)}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2 text-center">
                      <div className="p-3 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] min-w-0 flex flex-col justify-between">
                        <div className="text-[11px] text-neutral-600 dark:text-neutral-300 font-bold truncate">
                          {loanMethod === 'equal_pi' ? ui.toolRatesMonthlyPay : ui.toolRatesFirstMonthPay}
                        </div>
                        <div
                          className="text-[clamp(1.25rem,3vw,1.65rem)] font-black font-mono tabular-nums whitespace-nowrap text-[#34C759] dark:text-[#32D74B] my-0.5 truncate"
                          title={`¥${loanSummary.firstMonthPayment.toFixed(2)}`}
                        >
                          ¥{formatCny(loanSummary.firstMonthPayment)}
                        </div>
                        {loanSummary.isDecreasing ? (
                          <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums truncate">
                            {ui.toolRatesLastMonth} ¥{loanSummary.lastMonthPayment.toFixed(0)}
                          </div>
                        ) : (
                          <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums truncate">
                            {effectiveAnnualRatePct.toFixed(2)}%
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] min-w-0 flex flex-col justify-between">
                          <div className="text-[10.5px] text-neutral-600 dark:text-neutral-300 font-bold truncate">
                            {ui.toolRatesTotalInterest}
                          </div>
                          <div
                            className="text-[clamp(0.95rem,2vw,1.15rem)] font-black font-mono tabular-nums whitespace-nowrap text-rose-600 dark:text-rose-400 my-0.5 truncate"
                            title={`¥${loanSummary.totalInterest.toFixed(2)}`}
                          >
                            ¥{Math.round(loanSummary.totalInterest).toLocaleString('en-US')}
                          </div>
                          <div className="text-[10px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums truncate">
                            +{loanSummary.interestMultiplierPct}%
                          </div>
                        </div>

                        <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] min-w-0 flex flex-col justify-between">
                          <div className="text-[10.5px] text-neutral-700 dark:text-neutral-200 font-bold truncate">
                            {ui.toolRatesTotalPayment}
                          </div>
                          <div
                            className="text-[clamp(0.95rem,2vw,1.15rem)] font-black font-mono tabular-nums whitespace-nowrap text-neutral-900 dark:text-white my-0.5 truncate"
                            title={`¥${loanSummary.totalPayment.toFixed(2)}`}
                          >
                            ¥{Math.round(loanSummary.totalPayment).toLocaleString('en-US')}
                          </div>
                          <div className="text-[10px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums truncate">
                            ¥{(loanSummary.principalTotal / 10000).toFixed(0)}
                            {ui.toolRatesUnitWan}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Principal vs Interest SVG Stacked Ratio Bar */}
                <div className="space-y-1.5 px-0.5">
                  <div className="flex items-center justify-between text-[11px] font-bold tabular-nums">
                    <span className="text-[#34C759] dark:text-[#32D74B]">
                      {ratesPro.principalRatioLabel} {loanSummary.principalRatioPct}%
                    </span>
                    <span className="text-rose-500">
                      {ratesPro.interestRatioLabel} {loanSummary.interestRatioPct}%
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 100 6"
                    preserveAspectRatio="none"
                    className="w-full h-2 rounded-full overflow-hidden bg-black/[0.06] dark:bg-white/[0.10]"
                  >
                    <rect x="0" y="0" width={loanSummary.principalRatioPct} height="6" className="fill-[#34C759]" />
                    <rect
                      x={loanSummary.principalRatioPct}
                      y="0"
                      width={loanSummary.interestRatioPct}
                      height="6"
                      className="fill-rose-500"
                    />
                  </svg>
                </div>

                {/* Method Tip + 1st-Home Tax Deduction Info */}
                <div className="p-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] space-y-1.5 text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-[#34C759] dark:text-[#32D74B]">{ui.toolRatesPlanSummary}</span>
                      {loanMethod === 'equal_pi'
                        ? ui.toolRatesDescEqualPi
                        : loanMethod === 'equal_p'
                        ? ui.toolRatesDescEqualP
                        : ui.toolRatesDescInterestFirst}
                    </div>
                    {loanMethod !== 'interest_first' && loanComparisonDiff > 10 && (
                      <span className="text-[11px] font-bold text-[#34C759] dark:text-[#32D74B] font-mono tabular-nums">
                        {loanMethod === 'equal_pi' ? ratesPro.compareTipEqualP : ratesPro.compareTipEqualPi} ¥
                        {Math.round(loanComparisonDiff).toLocaleString('en-US')}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 pt-1 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {isTw
                        ? '首套房貸可享每月 1,000 元個稅專項附加扣除'
                        : isChinese
                        ? '首套房贷可享每月 1,000 元个税专项附加扣除'
                        : 'First-home mortgage qualifies for ¥1,000/month personal income tax special deduction.'}
                    </span>
                    <span className="font-mono tabular-nums text-[10.5px] text-neutral-500 dark:text-neutral-400">
                      {isChinese
                        ? `日利率 ${calcDailyRatePct365(effectiveAnnualRatePct).toFixed(4)}% (÷365)`
                        : `Daily ${calcDailyRatePct365(effectiveAnnualRatePct).toFixed(4)}% (/365)`}
                    </span>
                  </div>
                </div>

                {/* 4 Action Buttons (44px+ ergonomic touch targets) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
                  <button
                    type="button"
                    onClick={() => setIsPrepayOpen(true)}
                    className="min-h-[44px] px-2.5 py-2 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-900 dark:text-neutral-100 hover:border-black/20 dark:hover:border-white/25 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer min-w-0 active:scale-[0.98] transition-all"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{ratesPro.prepayTitle}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsScheduleOpen(true)}
                    className="min-h-[44px] px-2.5 py-2 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-900 dark:text-neutral-100 hover:border-black/20 dark:hover:border-white/25 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer min-w-0 active:scale-[0.98] transition-all"
                  >
                    <FileText className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{ratesPro.scheduleTitle}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportLoanCsv}
                    className="min-h-[44px] px-2.5 py-2 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-900 dark:text-neutral-100 hover:border-black/20 dark:hover:border-white/25 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer min-w-0 active:scale-[0.98] transition-all"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{ratesPro.exportCsvBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsLoanCalendarOpen(true)}
                    className="min-h-[44px] px-2.5 py-2 rounded-xl bg-[var(--ios-accent)] hover:opacity-90 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer min-w-0 active:scale-[0.98] transition-all"
                  >
                    <CalendarPlus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{ratesPro.addPaymentReminder}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Authoritative Footer */}
          <div className="text-[11px] text-neutral-400 flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="truncate">
              数据源：全国银行间同业拆借中心 (CFETS)
            </span>
            {benchmarkRates.publishDate && (
              <span className="font-mono tabular-nums shrink-0">{benchmarkRates.publishDate}</span>
            )}
          </div>
        </div>
      </div>

      {/* ================= MODAL 1: 提前还款精算 (双方案并行对比 + 一次性结清兜底) ================= */}
      {isPrepayOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsPrepayOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.08] dark:border-white/[0.12] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-black/[0.06] dark:border-white/10 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <SlidersHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-black text-neutral-900 dark:text-neutral-100 truncate">
                  {ratesPro.prepayTitle}
                </h3>
              </div>
              <CircleCloseButton
                onClick={() => setIsPrepayOpen(false)}
                ariaLabel="关闭"
                dataBack={!isLoanCalendarOpen && !isScheduleOpen}
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 pb-8 space-y-3.5">
              {/* Prepay Parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-2.5 rounded-xl border border-black/[0.06] dark:border-white/[0.08]">
                  <span className="font-bold text-neutral-600 dark:text-neutral-300">{ratesPro.prepayMonthLabel}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={prepayMonthInput}
                      onChange={(e) => handlePrepayMonthChange(e.target.value)}
                      onBlur={handlePrepayMonthBlur}
                      onKeyDown={handleEnterKeyBlur}
                      className="w-16 min-h-[34px] px-2 text-end font-mono tabular-nums font-black bg-white dark:bg-[#1C1C1E] rounded-lg border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs focus:outline-none focus:border-emerald-500"
                    />
                    <span className="text-[11px] text-neutral-500 font-bold">{ratesPro.monthsUnit}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-2.5 rounded-xl border border-black/[0.06] dark:border-white/[0.08]">
                  <span className="font-bold text-neutral-600 dark:text-neutral-300">{ratesPro.prepayAmountLabel}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={prepayAmountInput}
                      onChange={(e) => handlePrepayAmountChange(e.target.value)}
                      onBlur={handlePrepayAmountBlur}
                      onKeyDown={handleEnterKeyBlur}
                      className="w-20 min-h-[34px] px-2 text-end font-mono tabular-nums font-black bg-white dark:bg-[#1C1C1E] rounded-lg border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs focus:outline-none focus:border-emerald-500"
                    />
                    <span className="text-[11px] text-neutral-500 font-bold">{ui.toolRatesUnitWan}</span>
                  </div>
                </div>
              </div>

              {/* Remaining Principal Context + 365-day Daily Occupancy Rate */}
              {dualPrepayResult.remainingPrincipalBefore > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-neutral-100/80 dark:bg-neutral-800/60 text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                  <span>
                    {isChinese
                      ? `第 ${dualPrepayResult.prepayMonth} 期后剩余本金：¥${formatCny(dualPrepayResult.remainingPrincipalBefore)}`
                      : `Principal left after Mo ${dualPrepayResult.prepayMonth}: ¥${formatCny(dualPrepayResult.remainingPrincipalBefore)}`}
                  </span>
                  <span>
                    {isChinese
                      ? `占资日息 ¥${formatCny((dualPrepayResult.remainingPrincipalBefore * (effectiveAnnualRatePct / 100)) / 365)}/天 (÷365) · 原结清 ${dualPrepayResult.originalPayoffDateStr}`
                      : `Daily cost ¥${formatCny((dualPrepayResult.remainingPrincipalBefore * (effectiveAnnualRatePct / 100)) / 365)}/d (/365) · Orig: ${dualPrepayResult.originalPayoffDateStr}`}
                  </span>
                </div>
              )}

              {/* Full-Payoff Clamping Notice */}
              {dualPrepayResult.valid && dualPrepayResult.isFullPayoff ? (
                <div className="p-4 rounded-2xl bg-emerald-500/12 border border-emerald-500/35 space-y-2.5">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-black text-sm">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <span>
                      {isTw
                        ? '本次可一次性提前結清'
                        : isChinese
                        ? '本次可一次性提前结清'
                        : 'Full Early Payoff Eligible'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-xl bg-white/80 dark:bg-neutral-900/70">
                      <div className="text-[10.5px] text-neutral-500 font-bold">
                        {isChinese ? '实际结清本金' : 'Payoff Amount'}
                      </div>
                      <div className="text-sm font-black font-mono tabular-nums text-neutral-900 dark:text-white mt-0.5">
                        ¥{formatCny(dualPrepayResult.effectivePrepayAmount)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/80 dark:bg-neutral-900/70">
                      <div className="text-[10.5px] text-neutral-500 font-bold">{ratesPro.prepayInterestSaved}</div>
                      <div className="text-sm font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                        ¥{formatCny(dualPrepayResult.planA.interestSaved)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/80 dark:bg-neutral-900/70">
                      <div className="text-[10.5px] text-neutral-500 font-bold">
                        {isChinese ? '结清日期' : 'Payoff Date'}
                      </div>
                      <div className="text-xs font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-1">
                        {dualPrepayResult.planA.estimatedPayoffDateStr}
                      </div>
                    </div>
                  </div>
                </div>
              ) : dualPrepayResult.valid ? (
                /* Side-by-Side Dual Plan Comparison (Plan A vs Plan B) */
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Plan A: Shorten Term */}
                  <div className="p-3.5 rounded-2xl bg-emerald-500/8 border border-emerald-500/25 space-y-2.5">
                    <div className="text-xs font-black text-emerald-700 dark:text-emerald-300">
                      {isTw ? '方案 A：月供不變 · 縮短還款年限' : isChinese ? '方案 A：月供不变 · 缩短还款年限' : 'Plan A: Keep Payment · Shorten Term'}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                      <div className="p-2 rounded-xl bg-white/80 dark:bg-neutral-900/70">
                        <div className="text-[10px] font-sans text-neutral-500 font-bold">
                          {ratesPro.prepayNewMonthly}
                        </div>
                        <div className="text-sm font-black text-neutral-900 dark:text-white mt-0.5">
                          ¥{formatCny(dualPrepayResult.planA.newMonthlyPayment)}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white/80 dark:bg-neutral-900/70">
                        <div className="text-[10px] font-sans text-neutral-500 font-bold">
                          {ratesPro.prepayMonthsSaved}
                        </div>
                        <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {dualPrepayResult.planA.monthsSaved} {ratesPro.monthsUnit}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white/80 dark:bg-neutral-900/70">
                        <div className="text-[10px] font-sans text-neutral-500 font-bold">
                          {ratesPro.prepayInterestSaved}
                        </div>
                        <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                          ¥{Math.round(dualPrepayResult.planA.interestSaved).toLocaleString('en-US')}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white/80 dark:bg-neutral-900/70">
                        <div className="text-[10px] font-sans text-neutral-500 font-bold">
                          {isChinese ? '预计结清日期' : 'Est. Payoff'}
                        </div>
                        <div className="text-xs font-black text-neutral-800 dark:text-neutral-100 mt-1">
                          {dualPrepayResult.planA.estimatedPayoffDateStr}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Plan B: Reduce Payment */}
                  <div className="p-3.5 rounded-2xl bg-neutral-50 dark:bg-neutral-800/75 border border-neutral-200/80 dark:border-neutral-700 space-y-2.5">
                    <div className="text-xs font-black text-neutral-800 dark:text-neutral-100">
                      {isTw ? '方案 B：年限不變 · 減少每月月供' : isChinese ? '方案 B：年限不变 · 减少每月月供' : 'Plan B: Keep Term · Lower Payment'}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                      <div className="p-2 rounded-xl bg-white dark:bg-neutral-900/70">
                        <div className="text-[10px] font-sans text-neutral-500 font-bold">
                          {ratesPro.prepayNewMonthly}
                        </div>
                        <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                          ¥{formatCny(dualPrepayResult.planB.newMonthlyPayment)}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-neutral-900/70">
                        <div className="text-[10px] font-sans text-neutral-500 font-bold">
                          {isChinese ? '每月减负' : 'Monthly Saved'}
                        </div>
                        <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {cleanNegZero(dualPrepayResult.planB.monthlyReduction) > 0
                            ? `-¥${formatCny(dualPrepayResult.planB.monthlyReduction)}`
                            : '¥0.00'}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-neutral-900/70">
                        <div className="text-[10px] font-sans text-neutral-500 font-bold">
                          {ratesPro.prepayInterestSaved}
                        </div>
                        <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                          ¥{Math.round(dualPrepayResult.planB.interestSaved).toLocaleString('en-US')}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-neutral-900/70">
                        <div className="text-[10px] font-sans text-neutral-500 font-bold">
                          {isChinese ? '预计结清日期' : 'Est. Payoff'}
                        </div>
                        <div className="text-xs font-black text-neutral-800 dark:text-neutral-100 mt-1">
                          {dualPrepayResult.planB.estimatedPayoffDateStr}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-4 text-center text-xs text-neutral-500">
                  {isChinese ? '请输入大于 0 的提前还款金额以模拟对比双方案' : 'Enter a prepayment amount > 0 to compare both plans.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 2: 按年折叠手风琴分期明细 ================= */}
      {isScheduleOpen && loanSummary.monthlySchedule.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsScheduleOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.08] dark:border-white/[0.12] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-black/[0.06] dark:border-white/10 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-black text-neutral-900 dark:text-neutral-100 truncate">
                  {ratesPro.scheduleTitle}
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 shrink-0">
                  ({loanSummary.monthlySchedule.length}
                  {isChinese ? '期' : ' mos'})
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleExportLoanCsv}
                  className="min-h-[36px] px-2.5 py-1 rounded-full border border-black/[0.08] dark:border-white/12 text-xs font-bold text-neutral-700 dark:text-neutral-200 hover:border-emerald-500 flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="hidden sm:inline">{ratesPro.exportCsvBtn}</span>
                </button>
                <CircleCloseButton
                  onClick={() => setIsScheduleOpen(false)}
                  ariaLabel="关闭"
                  dataBack={!isLoanCalendarOpen}
                />
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 pb-8 space-y-2">
              {loanSummary.yearlySchedule.map((yrRow) => {
                const isExpanded = expandedScheduleYears.has(yrRow.year);
                const monthRows = loanSummary.monthlySchedule.slice((yrRow.year - 1) * 12, yrRow.year * 12);
                return (
                  <div
                    key={yrRow.year}
                    className="rounded-2xl border border-neutral-200/80 dark:border-neutral-700/80 bg-neutral-50/75 dark:bg-neutral-800/50 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedScheduleYears((prev) => {
                          const next = new Set(prev);
                          if (next.has(yrRow.year)) {
                            next.delete(yrRow.year);
                          } else {
                            next.add(yrRow.year);
                          }
                          return next;
                        });
                      }}
                      className="w-full min-h-[48px] px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-emerald-500/[0.05] transition-colors"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                        )}
                        <span className="text-xs sm:text-sm font-black text-neutral-900 dark:text-neutral-100 shrink-0">
                          {ratesPro.yearUnit.replace('{n}', String(yrRow.year))}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 sm:gap-4 text-right text-[11px] font-mono tabular-nums min-w-0 flex-1 max-w-lg">
                        <div className="truncate">
                          <span className="text-[10px] font-sans text-neutral-400 block">
                            {isChinese ? '当年还本' : 'Principal'}
                          </span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            ¥{Math.round(yrRow.principalPaid).toLocaleString('en-US')}
                          </span>
                        </div>
                        <div className="truncate">
                          <span className="text-[10px] font-sans text-neutral-400 block">
                            {isChinese ? '当年付息' : 'Interest'}
                          </span>
                          <span className="font-bold text-rose-500">
                            ¥{Math.round(yrRow.interestPaid).toLocaleString('en-US')}
                          </span>
                        </div>
                        <div className="truncate">
                          <span className="text-[10px] font-sans text-neutral-400 block">
                            {isChinese ? '年末余本' : 'Balance'}
                          </span>
                          <span className="font-bold text-neutral-700 dark:text-neutral-200">
                            ¥{Math.round(yrRow.endingBalance).toLocaleString('en-US')}
                          </span>
                        </div>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-neutral-200/70 dark:border-neutral-700/70 bg-white dark:bg-neutral-900/70 overflow-x-auto">
                        <table className="w-full text-[11px] font-mono tabular-nums text-end">
                          <thead className="bg-neutral-100/90 dark:bg-neutral-800/90 text-neutral-500 font-sans font-bold">
                            <tr>
                              <th className="py-1.5 px-2.5 text-start">{ratesPro.colPeriod}</th>
                              <th className="py-1.5 px-2">{ratesPro.colPayment}</th>
                              <th className="py-1.5 px-2">{ratesPro.colPrincipal}</th>
                              <th className="py-1.5 px-2">{ratesPro.colInterest}</th>
                              <th className="py-1.5 px-2.5">{ratesPro.colRemaining}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                            {monthRows.map((row) => (
                              <tr key={row.month} className="hover:bg-emerald-500/[0.04]">
                                <td className="py-1.5 px-2.5 text-start font-sans font-bold text-neutral-700 dark:text-neutral-200">
                                  {ratesPro.monthUnit.replace('{n}', String(row.month))}
                                </td>
                                <td className="py-1.5 px-2 font-bold text-neutral-900 dark:text-neutral-100">
                                  ¥{formatCny(row.payment)}
                                </td>
                                <td className="py-1.5 px-2 text-emerald-600 dark:text-emerald-400">
                                  ¥{formatCny(row.principal)}
                                </td>
                                <td className="py-1.5 px-2 text-rose-500">¥{formatCny(row.interest)}</td>
                                <td className="py-1.5 px-2.5 text-neutral-500 dark:text-neutral-400">
                                  ¥{formatCny(row.remaining)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 3: 月供记入日历选项（首期 vs 未来12个月） ================= */}
      {isLoanCalendarOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsLoanCalendarOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.08] dark:border-white/[0.12] shadow-2xl p-4 pb-8 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-black text-neutral-900 dark:text-neutral-100 truncate">
                  {ratesPro.addPaymentReminder}
                </h3>
              </div>
              <CircleCloseButton
                onClick={() => setIsLoanCalendarOpen(false)}
                ariaLabel="关闭"
                dataBack
              />
            </div>

            <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
              {isTw
                ? `選擇寫入日曆的還款提醒範圍（首期參考月供 ¥${formatCny(loanSummary.firstMonthPayment)}，將自動按同日期冪等覆蓋防重複）。`
                : isChinese
                ? `选择写入日历的还款提醒范围（首期参考月供 ¥${formatCny(loanSummary.firstMonthPayment)}，支持幂等校验防重复写入，并在日历格显示翡翠绿金融提醒徽标）。`
                : `Choose how many monthly payment reminders to write (idempotent calendar sync).`}
            </p>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => handleCommitLoanReminders(1)}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:border-black/20 dark:hover:border-white/25 border border-black/[0.06] dark:border-white/[0.08] text-neutral-900 dark:text-neutral-100 text-xs sm:text-sm font-bold flex items-center justify-between cursor-pointer transition-all"
              >
                <span>
                  {isTw ? '僅記入下月首期提醒' : isChinese ? '仅记入下月首期提醒' : 'Next month only (1 reminder)'}
                </span>
                <span className="font-mono tabular-nums text-xs text-[var(--ios-accent)]">
                  {addBankMonthsClamped(todayStr, 1)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleCommitLoanReminders(12)}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[var(--ios-accent)] hover:opacity-90 text-white text-xs sm:text-sm font-bold flex items-center justify-between cursor-pointer transition-all"
              >
                <span>
                  {isTw
                    ? '批量生成未來 12 個月還款提醒'
                    : isChinese
                    ? '批量生成未来 12 个月还款提醒'
                    : 'Generate next 12 months reminders'}
                </span>
                <span className="font-mono tabular-nums text-xs text-white/80">12x</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
