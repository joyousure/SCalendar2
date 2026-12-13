import type { Language } from '../types/calendar';

export type LoanMethod = 'equal_pi' | 'equal_p' | 'interest_first';
export type LoanPortfolioType = 'commercial' | 'provident' | 'combined';
export type PrepayStrategy = 'shorten_term' | 'reduce_payment';
export type DepositModeType = 'lump' | 'recurring';
export type DepositDayCountRule = 'pboc_2027_365';

export const DAY_MS = 86_400_000;
export const MAX_SIM_DAYS = 18_262; // 50-year daily traversal safety ceiling
export const PBOC_DAY_COUNT_BASIS = 365;
export const MAX_PRINCIPAL_YUAN = 100_000_000_000; // 1e11

export interface LoanScheduleRow {
  month: number;
  payment: number;
  principal: number;
  interest: number;
  remaining: number;
}

export interface LoanYearlyRow {
  year: number;
  totalPayment: number;
  principalPaid: number;
  interestPaid: number;
  endingBalance: number;
}

export interface CombinedLoanStageInfo {
  stage1StartYear: number;
  stage1EndYear: number;
  stage1FirstMonthly: number;
  stage1LastMonthly: number;
  stage2StartYear: number;
  stage2EndYear: number;
  stage2FirstMonthly: number;
  stage2LastMonthly: number;
}

export interface LoanCalcSummary {
  principalTotal: number;
  firstMonthPayment: number;
  lastMonthPayment: number;
  decreasePerMonth: number;
  totalInterest: number;
  totalPayment: number;
  isDecreasing: boolean;
  principalRatioPct: number;
  interestRatioPct: number;
  interestMultiplierPct: number;
  monthlySchedule: LoanScheduleRow[];
  yearlySchedule: LoanYearlyRow[];
  combinedStageInfo?: CombinedLoanStageInfo | null;
}

export interface PrepaymentSimulationResult {
  valid: boolean;
  remainingPrincipalBefore: number;
  effectivePrepayAmount: number;
  remainingPrincipalAfter: number;
  oldMonthlyPayment: number;
  newMonthlyPayment: number;
  newMonthsRemaining: number;
  monthsSaved: number;
  interestSaved: number;
}

export interface DualPrepaymentPlanResult {
  valid: boolean;
  prepayMonth: number;
  remainingPrincipalBefore: number;
  requestedPrepayYuan: number;
  effectivePrepayAmount: number;
  isFullPayoff: boolean;
  oldMonthlyPayment: number;
  originalRemainingMonths: number;
  originalPayoffDateStr: string;
  planA: PrepaymentSimulationResult & { estimatedPayoffDateStr: string };
  planB: PrepaymentSimulationResult & {
    estimatedPayoffDateStr: string;
    monthlyReduction: number;
  };
}

export interface LoanPartConfig {
  amountWan: number;
  years: number;
  annualRatePct: number;
}

export interface DepositCycleSnapshot {
  cycle: number;
  startDateStr: string;
  endDateStr: string;
  openingPrincipal: number;
  closingTotal: number;
}

export interface DepositCalcResult {
  principalTotal: number;
  interest: number;
  total: number;
  dailyInterest: string;
  dailyRatePct: number;
  monthlyRatePct: number;
  compoundAnnualizedPct: number;
  dayCountBasis: 365;
  depositProduct: 'time' | 'demand' | 'cd';
  settlementCount: number;
  settledQuarterlyInterest: number;
  quarterDatesPreview: string[];
  earlyWithdrawInterest: number;
  earlyWithdrawUnwithdrawnInterest: number;
  earlyWithdrawLoss: number;
  cdMinThresholdYuan: number;
  annualizedYieldPct: number;
  compoundExtraInterest: number;
  startDateStr: string;
  maturityDateStr: string;
  totalMonths: number;
  actualTotalDays: number;
  isRolloverLocked: boolean;
  isSpanTruncated: boolean;
  cycles: number;
  cycleSnapshots: DepositCycleSnapshot[];
}

export interface FixedWithdrawalSimResult {
  mode: 'early' | 'overdue';
  activeCycleIndex: number;
  totalCycles: number;
  isRolloverProtected: boolean;
  isExactMaturity: boolean;
  effectiveDateStr: string;
  cycleStartDateStr: string;
  cycleEndDateStr: string;
  effectivePeriodPrincipal: number;
  withdrawnAmount: number;
  retainedAmount: number;
  heldDaysInCycle: number;
  overdueDays: number;
  withdrawnDemandInterest: number;
  todayPayoutTotal: number;
  retainedFutureInterest: number;
  totalActualInterest: number;
  fullTermInterest: number;
  earlyWithdrawLoss: number;
  overdueDemandInterest: number;
  overdueTotalPayout: number;
}

/**
 * Guard against floating-point negative zero (-0.00 / -¥0.00).
 */
export function cleanNegZero(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.abs(val) < 1e-6 ? 0 : val;
}

const roundCents = (val: number): number => {
  if (!Number.isFinite(val)) return 0;
  const rounded = Math.round((val + Number.EPSILON) * 100) / 100;
  return cleanNegZero(rounded);
};

/**
 * Local-timezone today YYYY-MM-DD (immune to UTC midnight offset).
 */
export function getLocalTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * Strictly validate `<input type="date">` strings (`YYYY-MM-DD`, year in `[1970, 2100]`).
 * Returns `fallback` cleanly on empty string or invalid intermediate browser inputs (e.g. `0002-01-01`).
 */
export function validateDateInputStr(raw: string, fallback = getLocalTodayStr()): string {
  const trimmed = (raw || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!m) return fallback;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const rawDay = Number(m[3]);
  if (!Number.isFinite(year) || year < 1970 || year > 2100 || month < 1 || month > 12 || rawDay < 1 || rawDay > 31) {
    return fallback;
  }
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.max(1, Math.min(maxDay, rawDay));
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Normalize or fall back to today's local YYYY-MM-DD string cleanly.
 */
export function normalizeIsoDateStr(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((raw || '').trim());
  if (m) {
    const year = Math.max(1970, Math.min(2100, Number(m[1])));
    const month = Math.max(1, Math.min(12, Number(m[2])));
    const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const day = Math.max(1, Math.min(maxDay, Number(m[3])));
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return getLocalTodayStr();
}

/**
 * Parse YYYY-MM-DD to UTC 12:00:00 (noon) epoch milliseconds to eliminate DST & timezone drift.
 */
export function parseUtcNoonMs(dateStr: string): number {
  const normalized = normalizeIsoDateStr(dateStr);
  const [y, m, d] = normalized.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0);
}

/**
 * Format UTC epoch milliseconds strictly using UTC components (getUTCFullYear / getUTCMonth / getUTCDate).
 */
export function formatUtcNoonDateStr(utcMs: number): string {
  const dt = new Date(utcMs);
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  const d = dt.getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Add exact calendar days in UTC noon coordinates (step = 86400000 ms).
 */
export function addBankDaysUtc(startDateStr: string, addDays: number): string {
  const baseMs = parseUtcNoonMs(startDateStr);
  const safeDays = Number.isFinite(addDays) ? Math.trunc(addDays) : 0;
  return formatUtcNoonDateStr(baseMs + safeDays * DAY_MS);
}

/**
 * Clamp a YYYY-MM-DD string inside `[minDateStr, maxDateStr]` in UTC noon coordinates.
 */
export function clampIsoDateStr(targetDateStr: string, minDateStr: string, maxDateStr?: string): string {
  const minMs = parseUtcNoonMs(minDateStr);
  const targetMs = parseUtcNoonMs(targetDateStr);
  if (targetMs < minMs) return formatUtcNoonDateStr(minMs);
  if (maxDateStr) {
    const maxMs = parseUtcNoonMs(maxDateStr);
    if (targetMs > maxMs) return formatUtcNoonDateStr(maxMs);
  }
  return formatUtcNoonDateStr(targetMs);
}

/**
 * Bank core-accounting month-end clamped addition (对年对月不溢出).
 * Strictly anchored to original start date day and UTC month lengths:
 * `2027-01-31 + 3m -> 2027-04-30`, `2027-01-31 + 6m -> 2027-07-31`, `2028-02-29 + 12m -> 2029-02-28`.
 */
export function addBankMonthsClamped(startDateStr: string, addMonths: number): string {
  const normalized = normalizeIsoDateStr(startDateStr);
  const [yStr, mStr, dStr] = normalized.split('-');
  const origYear = Number(yStr);
  const origMonth1 = Number(mStr); // 1..12
  const origDay = Number(dStr);
  const safeAdd = Number.isFinite(addMonths) ? Math.trunc(addMonths) : 0;

  const totalMonthsFromZero = origYear * 12 + (origMonth1 - 1) + safeAdd;
  const targetYear = Math.floor(totalMonthsFromZero / 12);
  const targetMonth0 = ((totalMonthsFromZero % 12) + 12) % 12; // 0..11
  const targetMonth1 = targetMonth0 + 1;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth1, 0)).getUTCDate();
  const targetDay = Math.min(origDay, daysInTargetMonth);

  return `${targetYear}-${String(targetMonth1).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
}

/**
 * Count exact calendar days between two YYYY-MM-DD dates in UTC noon (non-negative).
 */
export function countBankCalendarDays(startDateStr: string, endDateStr: string): number {
  const startUtc = parseUtcNoonMs(startDateStr);
  const endUtc = parseUtcNoonMs(endDateStr);
  return Math.max(0, Math.round((endUtc - startUtc) / DAY_MS));
}

/**
 * Signed calendar days delta (`end - start`) in UTC noon.
 */
export function diffBankCalendarDaysSigned(startDateStr: string, endDateStr: string): number {
  const startUtc = parseUtcNoonMs(startDateStr);
  const endUtc = parseUtcNoonMs(endDateStr);
  return Math.round((endUtc - startUtc) / DAY_MS);
}

/**
 * PBOC 2027-03-21 Standard 365-day conversions.
 */
export function calcDailyRatePct365(annualRatePct: number): number {
  const safeRate = Math.max(0, Math.min(100, Number.isFinite(annualRatePct) ? annualRatePct : 0));
  return cleanNegZero(safeRate / PBOC_DAY_COUNT_BASIS);
}

export function calcSimpleAnnualized365Pct(dailyRateDec: number): number {
  if (!Number.isFinite(dailyRateDec) || dailyRateDec <= 0) return 0;
  return cleanNegZero(dailyRateDec * PBOC_DAY_COUNT_BASIS * 100);
}

export function calcCompoundAnnualized365Pct(dailyRateDec: number): number {
  if (!Number.isFinite(dailyRateDec) || dailyRateDec <= 0) return 0;
  return cleanNegZero((Math.pow(1 + dailyRateDec, PBOC_DAY_COUNT_BASIS) - 1) * 100);
}

export function calculateSingleLoanSchedule(
  amountWan: number,
  years: number,
  annualRatePct: number,
  method: LoanMethod
): LoanCalcSummary {
  const safeWan = Math.max(0, Math.min(10_000_000, Number.isFinite(amountWan) ? amountWan : 0));
  const P = roundCents(safeWan * 10000);
  const safeYears = Math.max(1, Math.min(100, Math.round(Number.isFinite(years) ? years : 1)));
  const n = safeYears * 12;
  const safeRate = Math.max(0, Math.min(100, Number.isFinite(annualRatePct) ? annualRatePct : 0));
  const r = safeRate / 100 / 12;

  if (P <= 0) {
    return {
      principalTotal: 0,
      firstMonthPayment: 0,
      lastMonthPayment: 0,
      decreasePerMonth: 0,
      totalInterest: 0,
      totalPayment: 0,
      isDecreasing: false,
      principalRatioPct: 100,
      interestRatioPct: 0,
      interestMultiplierPct: 0,
      monthlySchedule: [],
      yearlySchedule: [],
      combinedStageInfo: null,
    };
  }

  const monthlySchedule: LoanScheduleRow[] = [];
  let balance = P;
  let totalInterestAcc = 0;

  if (r === 0) {
    // Explicit 0% zero-interest branch (never computes 0/0)
    const baseMonthlyPrincipal = roundCents(P / n);
    for (let m = 1; m <= n; m++) {
      const principalPaid =
        method === 'interest_first'
          ? m === n
            ? roundCents(balance)
            : 0
          : m === n
          ? roundCents(balance) // Tail-plugging ensures cumulative principal == P exactly
          : Math.min(roundCents(balance), baseMonthlyPrincipal);
      const payment = principalPaid;
      balance = roundCents(Math.max(0, balance - principalPaid));
      monthlySchedule.push({
        month: m,
        payment,
        principal: principalPaid,
        interest: 0,
        remaining: balance,
      });
    }
  } else if (method === 'equal_pi') {
    const pow = Math.pow(1 + r, n);
    const denom = pow - 1;
    const rawMonthlyPayment = Number.isFinite(pow) && denom > 0 ? (P * r * pow) / denom : P / n;
    const targetMonthlyPayment = roundCents(rawMonthlyPayment);
    for (let m = 1; m <= n; m++) {
      const interest = roundCents(balance * r);
      const principal =
        m === n
          ? roundCents(balance) // Final period tail-plugging (末期本金尾差倒挤)
          : Math.min(roundCents(balance), Math.max(0, roundCents(targetMonthlyPayment - interest)));
      const actualPayment = roundCents(principal + interest);
      balance = roundCents(Math.max(0, balance - principal));
      totalInterestAcc = roundCents(totalInterestAcc + interest);
      monthlySchedule.push({
        month: m,
        payment: actualPayment,
        principal,
        interest,
        remaining: balance,
      });
    }
  } else if (method === 'equal_p') {
    const baseMonthlyPrincipal = roundCents(P / n);
    for (let m = 1; m <= n; m++) {
      const interest = roundCents(balance * r);
      const principal =
        m === n
          ? roundCents(balance) // Final period tail-plugging
          : Math.min(roundCents(balance), baseMonthlyPrincipal);
      const payment = roundCents(principal + interest);
      balance = roundCents(Math.max(0, balance - principal));
      totalInterestAcc = roundCents(totalInterestAcc + interest);
      monthlySchedule.push({
        month: m,
        payment,
        principal,
        interest,
        remaining: balance,
      });
    }
  } else {
    // interest_first (先息后本：每月仅还利息，末期归还全部本金与最后一期利息)
    const monthlyInterest = roundCents(P * r);
    for (let m = 1; m <= n; m++) {
      const principal = m === n ? roundCents(balance) : 0;
      const payment = roundCents(principal + monthlyInterest);
      balance = roundCents(Math.max(0, balance - principal));
      totalInterestAcc = roundCents(totalInterestAcc + monthlyInterest);
      monthlySchedule.push({
        month: m,
        payment,
        principal,
        interest: monthlyInterest,
        remaining: balance,
      });
    }
  }

  const totalInterest = cleanNegZero(totalInterestAcc);
  const totalPayment = roundCents(P + totalInterest);
  const firstMonthPayment = cleanNegZero(monthlySchedule[0]?.payment ?? 0);
  const lastMonthPayment = cleanNegZero(monthlySchedule[monthlySchedule.length - 1]?.payment ?? 0);
  const decreasePerMonth = method === 'equal_p' && n > 1 && r > 0 ? roundCents((P / n) * r) : 0;

  const yearlySchedule: LoanYearlyRow[] = [];
  for (let y = 0; y < safeYears; y++) {
    const slice = monthlySchedule.slice(y * 12, (y + 1) * 12);
    if (slice.length === 0) break;
    yearlySchedule.push({
      year: y + 1,
      totalPayment: roundCents(slice.reduce((acc, row) => acc + row.payment, 0)),
      principalPaid: roundCents(slice.reduce((acc, row) => acc + row.principal, 0)),
      interestPaid: roundCents(slice.reduce((acc, row) => acc + row.interest, 0)),
      endingBalance: slice[slice.length - 1].remaining,
    });
  }

  const principalRatioPct = totalPayment > 0 ? Math.round((P / totalPayment) * 1000) / 10 : 100;
  const interestRatioPct = cleanNegZero(Math.round((100 - principalRatioPct) * 10) / 10);
  const interestMultiplierPct = P > 0 ? cleanNegZero(Math.round((totalInterest / P) * 1000) / 10) : 0;

  return {
    principalTotal: P,
    firstMonthPayment,
    lastMonthPayment,
    decreasePerMonth,
    totalInterest,
    totalPayment,
    isDecreasing: method === 'equal_p' && r > 0,
    principalRatioPct,
    interestRatioPct,
    interestMultiplierPct,
    monthlySchedule,
    yearlySchedule,
    combinedStageInfo: null,
  };
}

export function mergeLoanSummaries(a: LoanCalcSummary, b: LoanCalcSummary): LoanCalcSummary {
  const P = roundCents(a.principalTotal + b.principalTotal);
  const monthsA = a.monthlySchedule.length;
  const monthsB = b.monthlySchedule.length;
  const maxMonths = Math.max(monthsA, monthsB);
  const monthlySchedule: LoanScheduleRow[] = [];

  for (let i = 0; i < maxMonths; i++) {
    const ra = a.monthlySchedule[i];
    const rb = b.monthlySchedule[i];
    monthlySchedule.push({
      month: i + 1,
      payment: roundCents((ra?.payment ?? 0) + (rb?.payment ?? 0)),
      principal: roundCents((ra?.principal ?? 0) + (rb?.principal ?? 0)),
      interest: roundCents((ra?.interest ?? 0) + (rb?.interest ?? 0)),
      remaining: roundCents((ra?.remaining ?? 0) + (rb?.remaining ?? 0)),
    });
  }

  const totalYears = Math.ceil(maxMonths / 12);
  const yearlySchedule: LoanYearlyRow[] = [];
  for (let y = 0; y < totalYears; y++) {
    const slice = monthlySchedule.slice(y * 12, (y + 1) * 12);
    if (slice.length === 0) break;
    yearlySchedule.push({
      year: y + 1,
      totalPayment: roundCents(slice.reduce((acc, row) => acc + row.payment, 0)),
      principalPaid: roundCents(slice.reduce((acc, row) => acc + row.principal, 0)),
      interestPaid: roundCents(slice.reduce((acc, row) => acc + row.interest, 0)),
      endingBalance: slice[slice.length - 1].remaining,
    });
  }

  const totalInterest = roundCents(a.totalInterest + b.totalInterest);
  const totalPayment = roundCents(P + totalInterest);
  const principalRatioPct = totalPayment > 0 ? Math.round((P / totalPayment) * 1000) / 10 : 100;

  let combinedStageInfo: CombinedLoanStageInfo | null = null;
  if (monthsA > 0 && monthsB > 0 && monthsA !== monthsB) {
    const minMonths = Math.min(monthsA, monthsB);
    const minYears = Math.round(minMonths / 12);
    const maxYears = Math.round(maxMonths / 12);
    const stage1Rows = monthlySchedule.slice(0, minMonths);
    const stage2Rows = monthlySchedule.slice(minMonths);
    if (stage1Rows.length > 0 && stage2Rows.length > 0 && minYears >= 1 && maxYears > minYears) {
      combinedStageInfo = {
        stage1StartYear: 1,
        stage1EndYear: minYears,
        stage1FirstMonthly: stage1Rows[0].payment,
        stage1LastMonthly: stage1Rows[stage1Rows.length - 1].payment,
        stage2StartYear: minYears + 1,
        stage2EndYear: maxYears,
        stage2FirstMonthly: stage2Rows[0].payment,
        stage2LastMonthly: stage2Rows[stage2Rows.length - 1].payment,
      };
    }
  }

  return {
    principalTotal: P,
    firstMonthPayment: roundCents(a.firstMonthPayment + b.firstMonthPayment),
    lastMonthPayment: roundCents(a.lastMonthPayment + b.lastMonthPayment),
    decreasePerMonth: roundCents(a.decreasePerMonth + b.decreasePerMonth),
    totalInterest,
    totalPayment,
    isDecreasing: a.isDecreasing || b.isDecreasing,
    principalRatioPct,
    interestRatioPct: cleanNegZero(Math.round((100 - principalRatioPct) * 10) / 10),
    interestMultiplierPct: P > 0 ? cleanNegZero(Math.round((totalInterest / P) * 1000) / 10) : 0,
    monthlySchedule,
    yearlySchedule,
    combinedStageInfo,
  };
}

export function simulatePrepayment(
  summary: LoanCalcSummary,
  annualRatePct: number,
  method: LoanMethod,
  prepayAtMonth: number,
  prepayAmountWan: number,
  strategy: PrepayStrategy
): PrepaymentSimulationResult {
  const totalMonths = summary.monthlySchedule.length;
  const safeMonth = Math.max(1, Math.min(Math.max(1, totalMonths - 1), prepayAtMonth));
  const rowAtMonth = summary.monthlySchedule[safeMonth - 1];
  if (!rowAtMonth || totalMonths <= 1 || rowAtMonth.remaining <= 0) {
    return {
      valid: false,
      remainingPrincipalBefore: 0,
      effectivePrepayAmount: 0,
      remainingPrincipalAfter: 0,
      oldMonthlyPayment: 0,
      newMonthlyPayment: 0,
      newMonthsRemaining: 0,
      monthsSaved: 0,
      interestSaved: 0,
    };
  }

  const remainingPrincipalBefore = rowAtMonth.remaining;
  const prepayYuan = roundCents(Math.max(0, Number.isFinite(prepayAmountWan) ? prepayAmountWan : 0) * 10000);
  const effectivePrepayAmount = roundCents(Math.min(remainingPrincipalBefore, prepayYuan));
  const remainingPrincipalAfter = roundCents(Math.max(0, remainingPrincipalBefore - effectivePrepayAmount));

  const originalFutureRows = summary.monthlySchedule.slice(safeMonth);
  const originalFutureInterest = roundCents(originalFutureRows.reduce((acc, row) => acc + row.interest, 0));
  const remainingMonthsOriginal = originalFutureRows.length;
  const oldMonthlyPayment = originalFutureRows[0]?.payment ?? summary.firstMonthPayment;

  if (effectivePrepayAmount <= 0 || remainingMonthsOriginal <= 0) {
    return {
      valid: false,
      remainingPrincipalBefore,
      effectivePrepayAmount: 0,
      remainingPrincipalAfter: remainingPrincipalBefore,
      oldMonthlyPayment,
      newMonthlyPayment: oldMonthlyPayment,
      newMonthsRemaining: remainingMonthsOriginal,
      monthsSaved: 0,
      interestSaved: 0,
    };
  }

  if (remainingPrincipalAfter <= 0.01) {
    return {
      valid: true,
      remainingPrincipalBefore,
      effectivePrepayAmount: remainingPrincipalBefore,
      remainingPrincipalAfter: 0,
      oldMonthlyPayment,
      newMonthlyPayment: 0,
      newMonthsRemaining: 0,
      monthsSaved: remainingMonthsOriginal,
      interestSaved: Math.max(0, originalFutureInterest),
    };
  }

  const safeRate = Math.max(0, Math.min(100, Number.isFinite(annualRatePct) ? annualRatePct : 0));
  const r = safeRate / 100 / 12;

  if (strategy === 'reduce_payment' || method === 'interest_first') {
    let newInterestTotal = 0;
    let newMonthlyPayment = 0;
    if (r === 0) {
      newMonthlyPayment =
        method === 'interest_first' ? 0 : roundCents(remainingPrincipalAfter / remainingMonthsOriginal);
      newInterestTotal = 0;
    } else if (method === 'equal_pi') {
      const pow = Math.pow(1 + r, remainingMonthsOriginal);
      newMonthlyPayment = roundCents((remainingPrincipalAfter * r * pow) / (pow - 1));
      let bal = remainingPrincipalAfter;
      for (let i = 1; i <= remainingMonthsOriginal; i++) {
        const interest = roundCents(bal * r);
        const principal =
          i === remainingMonthsOriginal
            ? roundCents(bal)
            : Math.min(roundCents(bal), Math.max(0, roundCents(newMonthlyPayment - interest)));
        newInterestTotal = roundCents(newInterestTotal + interest);
        bal = roundCents(Math.max(0, bal - principal));
      }
    } else if (method === 'equal_p') {
      const monthlyPrincipal = roundCents(remainingPrincipalAfter / remainingMonthsOriginal);
      newMonthlyPayment = roundCents(monthlyPrincipal + remainingPrincipalAfter * r);
      let bal = remainingPrincipalAfter;
      for (let i = 1; i <= remainingMonthsOriginal; i++) {
        const interest = roundCents(bal * r);
        const principal = i === remainingMonthsOriginal ? roundCents(bal) : Math.min(roundCents(bal), monthlyPrincipal);
        newInterestTotal = roundCents(newInterestTotal + interest);
        bal = roundCents(Math.max(0, bal - principal));
      }
    } else {
      newMonthlyPayment = roundCents(remainingPrincipalAfter * r);
      newInterestTotal = roundCents(newMonthlyPayment * remainingMonthsOriginal);
    }

    return {
      valid: true,
      remainingPrincipalBefore,
      effectivePrepayAmount,
      remainingPrincipalAfter,
      oldMonthlyPayment,
      newMonthlyPayment,
      newMonthsRemaining: remainingMonthsOriginal,
      monthsSaved: 0,
      interestSaved: roundCents(Math.max(0, originalFutureInterest - newInterestTotal)),
    };
  }

  // shorten_term (月供基本保持不变 · 缩短还款年限)
  let newMonthsRemaining = 0;
  let newInterestTotal = 0;
  let bal = remainingPrincipalAfter;

  if (r === 0) {
    const targetPay = Math.max(1, oldMonthlyPayment);
    newMonthsRemaining = Math.min(remainingMonthsOriginal, Math.max(1, Math.ceil(bal / targetPay)));
  } else if (method === 'equal_pi') {
    const targetPay = Math.max(oldMonthlyPayment, bal * r + 1);
    while (bal > 0.01 && newMonthsRemaining < remainingMonthsOriginal) {
      newMonthsRemaining++;
      const interest = roundCents(bal * r);
      const principal = Math.min(
        bal,
        Math.max(roundCents(targetPay - interest), roundCents(bal / Math.max(1, remainingMonthsOriginal - newMonthsRemaining + 1)))
      );
      newInterestTotal = roundCents(newInterestTotal + interest);
      bal = roundCents(Math.max(0, bal - principal));
    }
  } else {
    const oldPrincipalStep = summary.principalTotal / totalMonths;
    newMonthsRemaining = Math.min(
      remainingMonthsOriginal,
      Math.max(1, Math.ceil(bal / Math.max(1, oldPrincipalStep)))
    );
    const step = roundCents(bal / newMonthsRemaining);
    for (let i = 1; i <= newMonthsRemaining; i++) {
      const interest = roundCents(bal * r);
      const principal = i === newMonthsRemaining ? roundCents(bal) : Math.min(roundCents(bal), step);
      newInterestTotal = roundCents(newInterestTotal + interest);
      bal = roundCents(Math.max(0, bal - principal));
    }
  }

  const newMonthlyPayment =
    r === 0
      ? roundCents(remainingPrincipalAfter / Math.max(1, newMonthsRemaining))
      : method === 'equal_pi'
      ? roundCents(
          (remainingPrincipalAfter * r * Math.pow(1 + r, Math.max(1, newMonthsRemaining))) /
            Math.max(1e-9, Math.pow(1 + r, Math.max(1, newMonthsRemaining)) - 1)
        )
      : roundCents(remainingPrincipalAfter / Math.max(1, newMonthsRemaining) + remainingPrincipalAfter * r);

  return {
    valid: true,
    remainingPrincipalBefore,
    effectivePrepayAmount,
    remainingPrincipalAfter,
    oldMonthlyPayment,
    newMonthlyPayment,
    newMonthsRemaining,
    monthsSaved: Math.max(0, remainingMonthsOriginal - newMonthsRemaining),
    interestSaved: roundCents(Math.max(0, originalFutureInterest - newInterestTotal)),
  };
}

/**
 * Dual-plan prepayment simulation for both single loans and combined (Commercial + HPF) loans
 * with independent terms, automatic full-payoff clamping, and estimated payoff dates (YYYY-MM-DD).
 */
export function simulateDualPrepaymentPlans(params: {
  parts: LoanPartConfig[];
  method: LoanMethod;
  prepayAtMonth: number;
  prepayAmountWan: number;
  startDateStr: string;
}): DualPrepaymentPlanResult {
  const { parts, method, prepayAtMonth, prepayAmountWan, startDateStr } = params;
  const normalizedStart = normalizeIsoDateStr(startDateStr);

  const activeParts = parts
    .filter((p) => p.amountWan > 0 && p.years >= 1)
    .map((p) => ({
      config: p,
      summary: calculateSingleLoanSchedule(p.amountWan, p.years, p.annualRatePct, method),
    }));

  const emptyResult: DualPrepaymentPlanResult = {
    valid: false,
    prepayMonth: Math.max(1, prepayAtMonth),
    remainingPrincipalBefore: 0,
    requestedPrepayYuan: 0,
    effectivePrepayAmount: 0,
    isFullPayoff: false,
    oldMonthlyPayment: 0,
    originalRemainingMonths: 0,
    originalPayoffDateStr: normalizedStart,
    planA: {
      valid: false,
      remainingPrincipalBefore: 0,
      effectivePrepayAmount: 0,
      remainingPrincipalAfter: 0,
      oldMonthlyPayment: 0,
      newMonthlyPayment: 0,
      newMonthsRemaining: 0,
      monthsSaved: 0,
      interestSaved: 0,
      estimatedPayoffDateStr: normalizedStart,
    },
    planB: {
      valid: false,
      remainingPrincipalBefore: 0,
      effectivePrepayAmount: 0,
      remainingPrincipalAfter: 0,
      oldMonthlyPayment: 0,
      newMonthlyPayment: 0,
      newMonthsRemaining: 0,
      monthsSaved: 0,
      interestSaved: 0,
      estimatedPayoffDateStr: normalizedStart,
      monthlyReduction: 0,
    },
  };

  if (activeParts.length === 0) return emptyResult;

  const maxMonths = Math.max(...activeParts.map((p) => p.summary.monthlySchedule.length));
  if (maxMonths <= 1) return emptyResult;

  const safeMonth = Math.max(1, Math.min(maxMonths - 1, Math.round(prepayAtMonth)));
  const requestedPrepayYuan = roundCents(Math.max(0, Number.isFinite(prepayAmountWan) ? prepayAmountWan : 0) * 10000);

  // Determine remaining principal before prepayment across parts at safeMonth
  const remByPart = activeParts.map((p) => {
    const row = p.summary.monthlySchedule[safeMonth - 1];
    const futureRows = p.summary.monthlySchedule.slice(safeMonth);
    return {
      ...p,
      rem: row ? row.remaining : 0,
      futureInterest: roundCents(futureRows.reduce((acc, r) => acc + r.interest, 0)),
      futureMonths: futureRows.length,
      nextMonthPay: futureRows[0]?.payment ?? 0,
    };
  });

  const remainingPrincipalBefore = roundCents(remByPart.reduce((acc, p) => acc + p.rem, 0));
  const originalRemainingMonths = Math.max(...remByPart.map((p) => p.futureMonths));
  const oldMonthlyPayment = roundCents(remByPart.reduce((acc, p) => acc + p.nextMonthPay, 0));
  const originalFutureInterest = roundCents(remByPart.reduce((acc, p) => acc + p.futureInterest, 0));
  const originalPayoffDateStr = addBankMonthsClamped(normalizedStart, safeMonth + originalRemainingMonths);

  if (remainingPrincipalBefore <= 0 || originalRemainingMonths <= 0 || requestedPrepayYuan <= 0) {
    return {
      ...emptyResult,
      prepayMonth: safeMonth,
      remainingPrincipalBefore,
      requestedPrepayYuan,
      oldMonthlyPayment,
      originalRemainingMonths,
      originalPayoffDateStr,
    };
  }

  const effectivePrepayAmount = roundCents(Math.min(remainingPrincipalBefore, requestedPrepayYuan));
  const isFullPayoff = requestedPrepayYuan >= remainingPrincipalBefore - 0.01;

  if (isFullPayoff) {
    const payoffDateStr = addBankMonthsClamped(normalizedStart, safeMonth);
    const fullPlan: PrepaymentSimulationResult = {
      valid: true,
      remainingPrincipalBefore,
      effectivePrepayAmount: remainingPrincipalBefore,
      remainingPrincipalAfter: 0,
      oldMonthlyPayment,
      newMonthlyPayment: 0,
      newMonthsRemaining: 0,
      monthsSaved: originalRemainingMonths,
      interestSaved: originalFutureInterest,
    };
    return {
      valid: true,
      prepayMonth: safeMonth,
      remainingPrincipalBefore,
      requestedPrepayYuan,
      effectivePrepayAmount: remainingPrincipalBefore,
      isFullPayoff: true,
      oldMonthlyPayment,
      originalRemainingMonths,
      originalPayoffDateStr,
      planA: { ...fullPlan, estimatedPayoffDateStr: payoffDateStr },
      planB: { ...fullPlan, estimatedPayoffDateStr: payoffDateStr, monthlyReduction: oldMonthlyPayment },
    };
  }

  // Allocate prepayment across parts: prioritize higher interest rate part first (commercial before HPF)
  const indexedWithOrder = remByPart
    .map((p, idx) => ({ ...p, origIdx: idx }))
    .sort((x, y) => y.config.annualRatePct - x.config.annualRatePct);

  let budgetLeft = effectivePrepayAmount;
  const allocatedYuanByIdx = new Map<number, number>();
  for (const item of indexedWithOrder) {
    const alloc = roundCents(Math.min(item.rem, budgetLeft));
    allocatedYuanByIdx.set(item.origIdx, alloc);
    budgetLeft = roundCents(Math.max(0, budgetLeft - alloc));
  }

  const runStrategy = (strategy: PrepayStrategy) => {
    let totalNewMonthly = 0;
    let maxNewMonthsRemaining = 0;
    let totalInterestSaved = 0;
    let totalAfter = 0;

    remByPart.forEach((part, idx) => {
      if (part.rem <= 0 || part.futureMonths <= 0) return;
      const allocYuan = allocatedYuanByIdx.get(idx) || 0;
      if (allocYuan <= 0) {
        totalNewMonthly = roundCents(totalNewMonthly + part.nextMonthPay);
        maxNewMonthsRemaining = Math.max(maxNewMonthsRemaining, part.futureMonths);
        totalAfter = roundCents(totalAfter + part.rem);
        return;
      }
      const res = simulatePrepayment(
        part.summary,
        part.config.annualRatePct,
        method,
        safeMonth,
        allocYuan / 10000,
        strategy
      );
      totalNewMonthly = roundCents(totalNewMonthly + res.newMonthlyPayment);
      maxNewMonthsRemaining = Math.max(maxNewMonthsRemaining, res.newMonthsRemaining);
      totalInterestSaved = roundCents(totalInterestSaved + res.interestSaved);
      totalAfter = roundCents(totalAfter + res.remainingPrincipalAfter);
    });

    const monthsSaved = Math.max(0, originalRemainingMonths - maxNewMonthsRemaining);
    const estimatedPayoffDateStr = addBankMonthsClamped(normalizedStart, safeMonth + maxNewMonthsRemaining);

    return {
      valid: true,
      remainingPrincipalBefore,
      effectivePrepayAmount,
      remainingPrincipalAfter: totalAfter,
      oldMonthlyPayment,
      newMonthlyPayment: totalNewMonthly,
      newMonthsRemaining: maxNewMonthsRemaining,
      monthsSaved,
      interestSaved: totalInterestSaved,
      estimatedPayoffDateStr,
    };
  };

  const planA = runStrategy('shorten_term');
  const planBBase = runStrategy('reduce_payment');
  const planB = {
    ...planBBase,
    monthlyReduction: roundCents(Math.max(0, oldMonthlyPayment - planBBase.newMonthlyPayment)),
  };

  return {
    valid: true,
    prepayMonth: safeMonth,
    remainingPrincipalBefore,
    requestedPrepayYuan,
    effectivePrepayAmount,
    isFullPayoff: false,
    oldMonthlyPayment,
    originalRemainingMonths,
    originalPayoffDateStr,
    planA,
    planB,
  };
}

/**
 * PBOC 2027-03-21 《人民币存贷款利率管理规定》 core-accounting deposit actuarial engine:
 * - Universal 365-day natural year standard across demand, fixed early/overdue, & loans
 * - UTC noon calendar math (no timezone/DST drift, anchor-day month-end clamping)
 * - Demand (`demand`) day-by-day traversal `[startDate, endDate - 1d]` with integer-cents
 *   accrual & quarterly compounding on 03-20 / 06-20 / 09-20 / 12-20 end-of-day (max 50y cap)
 * - Fixed & CD per-cycle fen rounding ($P_k = \text{roundCents}(P_{k-1} \times (1 + r \times T))$),
 *   CD (`cd`) locked to 1 cycle
 */
export function calculateAdvancedDeposit(params: {
  mode?: DepositModeType;
  principalOrMonthly: number;
  months: number;
  annualRatePct: number;
  rolloverCycles: number; // 1 = 不转存(1期), 2..4 = 转存1..3次(共2..4期)
  startDateStr: string;
  demandEndDateStr?: string;
  depositProduct?: 'time' | 'demand' | 'cd';
  demandRatePct?: number;
  dayCountRule?: DepositDayCountRule;
}): DepositCalcResult {
  const {
    mode = 'lump',
    principalOrMonthly,
    months,
    annualRatePct,
    rolloverCycles,
    startDateStr,
    demandEndDateStr,
    depositProduct = 'time',
  } = params;

  const safeAmt = Math.max(0, Math.min(MAX_PRINCIPAL_YUAN, Number.isFinite(principalOrMonthly) ? principalOrMonthly : 0));
  const safeMonths = Math.max(1, Math.min(360, Math.round(Number.isFinite(months) ? months : 12)));
  const isRolloverLocked = depositProduct === 'demand' || depositProduct === 'cd' || mode !== 'lump';
  const cycles = isRolloverLocked ? 1 : Math.max(1, Math.min(4, Math.round(rolloverCycles || 1)));
  const safeAnnualPct = Math.max(0, Math.min(100, Number.isFinite(annualRatePct) ? annualRatePct : 0));
  const safeRate = safeAnnualPct / 100;
  const totalMonths = safeMonths * cycles;

  const normalizedStartStr = normalizeIsoDateStr(startDateStr);
  const dayCountBasis: 365 = PBOC_DAY_COUNT_BASIS;
  const dailyRatePct = calcDailyRatePct365(safeAnnualPct);
  const dailyRateDec = dailyRatePct / 100;
  const monthlyRatePct = cleanNegZero(safeAnnualPct / 12);
  const compoundAnnualizedPct = calcCompoundAnnualized365Pct(dailyRateDec);

  const principalTotal = roundCents(safeAmt);

  if (depositProduct === 'demand') {
    const rawTargetEndStr = demandEndDateStr ? normalizeIsoDateStr(demandEndDateStr) : addBankMonthsClamped(normalizedStartStr, 12);
    const signedDays = diffBankCalendarDaysSigned(normalizedStartStr, rawTargetEndStr);
    const actualTotalDays = Math.max(0, signedDays);
    const isSpanTruncated = actualTotalDays > MAX_SIM_DAYS;
    const simDays = Math.min(actualTotalDays, MAX_SIM_DAYS);
    const effectiveEndStr = actualTotalDays <= 0 ? normalizedStartStr : addBankDaysUtc(normalizedStartStr, simDays);

    let settlementCount = 0;
    let settledQuarterlyInterest = 0;
    const quarterDatesPreview: string[] = [];
    let interest = 0;
    let total = principalTotal;
    let compoundExtraInterest = 0;

    if (simDays > 0 && principalTotal > 0) {
      const startMs = parseUtcNoonMs(normalizedStartStr);
      const origPrincipalCents = Math.round(principalTotal * 100);
      let principalCents = origPrincipalCents;
      let accruedCents = 0;
      let settledQuarterlyCents = 0;

      for (let d = 0; d < simDays; d++) {
        const dayMs = startMs + d * DAY_MS;
        const dt = new Date(dayMs);
        const m = dt.getUTCMonth() + 1;
        const day = dt.getUTCDate();

        // Accumulate daily balance (积数每日累加)
        accruedCents += principalCents;

        // End-of-day quarterly settlement on 03-20, 06-20, 09-20, 12-20
        if (day === 20 && (m === 3 || m === 6 || m === 9 || m === 12)) {
          const qIntCents = Math.round((accruedCents * safeRate) / PBOC_DAY_COUNT_BASIS);
          principalCents += qIntCents;
          settledQuarterlyCents += qIntCents;
          accruedCents = 0;
          settlementCount += 1;
          quarterDatesPreview.push(formatUtcNoonDateStr(dayMs));
        }
      }

      const closingIntCents =
        accruedCents > 0 ? Math.round((accruedCents * safeRate) / PBOC_DAY_COUNT_BASIS) : 0;
      const totalInterestCents = settledQuarterlyCents + closingIntCents;
      settledQuarterlyInterest = roundCents(settledQuarterlyCents / 100);
      interest = roundCents(totalInterestCents / 100);
      total = roundCents((origPrincipalCents + totalInterestCents) / 100);

      const simpleBenchmarkCents = Math.round((origPrincipalCents * simDays * safeRate) / PBOC_DAY_COUNT_BASIS);
      compoundExtraInterest = roundCents(Math.max(0, (totalInterestCents - simpleBenchmarkCents) / 100));
    }

    const annualizedYieldPct =
      principalTotal > 0 && simDays > 0
        ? cleanNegZero(Math.round(((interest / principalTotal) / (simDays / PBOC_DAY_COUNT_BASIS)) * 10000) / 100)
        : 0;
    const dailyInterestVal = cleanNegZero((principalTotal * safeRate) / PBOC_DAY_COUNT_BASIS);

    return {
      principalTotal,
      interest,
      total,
      dailyInterest: dailyInterestVal.toFixed(2),
      dailyRatePct,
      monthlyRatePct,
      compoundAnnualizedPct,
      dayCountBasis,
      depositProduct,
      settlementCount,
      settledQuarterlyInterest,
      quarterDatesPreview,
      earlyWithdrawInterest: 0,
      earlyWithdrawUnwithdrawnInterest: 0,
      earlyWithdrawLoss: 0,
      cdMinThresholdYuan: 100000,
      annualizedYieldPct,
      compoundExtraInterest,
      startDateStr: normalizedStartStr,
      maturityDateStr: effectiveEndStr,
      totalMonths: Math.max(0, Math.round(simDays / 30)),
      actualTotalDays: simDays,
      isRolloverLocked: true,
      isSpanTruncated,
      cycles: 1,
      cycleSnapshots: [
        {
          cycle: 1,
          startDateStr: normalizedStartStr,
          endDateStr: effectiveEndStr,
          openingPrincipal: principalTotal,
          closingTotal: total,
        },
      ],
    };
  }

  // Fixed-term & CD per-cycle settlement from anchor start date
  const singlePeriodFactor = safeRate * (safeMonths / 12);
  let runningPrincipal = principalTotal;
  const cycleSnapshots: DepositCycleSnapshot[] = [];

  for (let c = 1; c <= cycles; c++) {
    const cStart = c === 1 ? normalizedStartStr : addBankMonthsClamped(normalizedStartStr, safeMonths * (c - 1));
    const cEnd = addBankMonthsClamped(normalizedStartStr, safeMonths * c);
    const closingTotal = roundCents(runningPrincipal * (1 + singlePeriodFactor));
    cycleSnapshots.push({
      cycle: c,
      startDateStr: cStart,
      endDateStr: cEnd,
      openingPrincipal: runningPrincipal,
      closingTotal,
    });
    runningPrincipal = closingTotal;
  }

  const maturityDateStr = cycleSnapshots[cycleSnapshots.length - 1]?.endDateStr || addBankMonthsClamped(normalizedStartStr, totalMonths);
  const actualTotalDays = Math.max(1, countBankCalendarDays(normalizedStartStr, maturityDateStr));

  const total = runningPrincipal;
  const interest = roundCents(Math.max(0, total - principalTotal));
  const simpleInterestTotal = roundCents(principalTotal * singlePeriodFactor * cycles);
  const compoundExtraInterest = cycles > 1 ? roundCents(Math.max(0, interest - simpleInterestTotal)) : 0;

  const totalYears = totalMonths / 12;
  const annualizedYieldPct =
    principalTotal > 0 && totalYears > 0 && actualTotalDays > 0
      ? cleanNegZero(Math.round(((interest / principalTotal) / totalYears) * 10000) / 100)
      : 0;

  const dailyInterestVal =
    actualTotalDays > 0 ? cleanNegZero(interest / actualTotalDays) : cleanNegZero((principalTotal * safeRate) / PBOC_DAY_COUNT_BASIS);

  return {
    principalTotal,
    interest,
    total,
    dailyInterest: dailyInterestVal.toFixed(2),
    dailyRatePct,
    monthlyRatePct,
    compoundAnnualizedPct,
    dayCountBasis,
    depositProduct,
    settlementCount: 0,
    settledQuarterlyInterest: 0,
    quarterDatesPreview: [],
    earlyWithdrawInterest: 0,
    earlyWithdrawUnwithdrawnInterest: 0,
    earlyWithdrawLoss: 0,
    cdMinThresholdYuan: 100000,
    annualizedYieldPct,
    compoundExtraInterest,
    startDateStr: normalizedStartStr,
    maturityDateStr,
    totalMonths,
    actualTotalDays,
    isRolloverLocked,
    isSpanTruncated: false,
    cycles,
    cycleSnapshots,
  };
}

/**
 * Simulate early withdrawal or overdue withdrawal on a fixed-term or CD deposit under
 * the PBOC 2027-03-21 365-day natural year standard.
 */
export function simulateFixedDepositAction(params: {
  depositResult: DepositCalcResult;
  monthsPerCycle: number;
  fixedAnnualRatePct: number;
  simMode: 'early' | 'overdue';
  targetDateStr: string;
  withdrawAmountYuan: number;
  withdrawDemandRatePct: number;
}): FixedWithdrawalSimResult {
  const {
    depositResult,
    monthsPerCycle,
    fixedAnnualRatePct,
    simMode,
    targetDateStr,
    withdrawAmountYuan,
    withdrawDemandRatePct,
  } = params;

  const safeDemandRate = Math.max(0, Math.min(100, Number.isFinite(withdrawDemandRatePct) ? withdrawDemandRatePct : 0)) / 100;
  const safeFixedRate = Math.max(0, Math.min(100, Number.isFinite(fixedAnnualRatePct) ? fixedAnnualRatePct : 0)) / 100;
  const safeMonths = Math.max(1, Math.min(360, Math.round(monthsPerCycle || 12)));
  const singlePeriodFactor = safeFixedRate * (safeMonths / 12);
  const snapshots = depositResult.cycleSnapshots;
  const totalCycles = Math.max(1, snapshots.length);
  const fullTermInterest = depositResult.interest;

  if (simMode === 'overdue') {
    const isRolloverProtected = totalCycles > 1 && !depositResult.isRolloverLocked;
    const minDate = depositResult.maturityDateStr;
    const maxOverdueDate = addBankDaysUtc(minDate, MAX_SIM_DAYS);
    const effectiveDateStr = clampIsoDateStr(targetDateStr || minDate, minDate, maxOverdueDate);
    const overdueDays = countBankCalendarDays(minDate, effectiveDateStr);
    const overdueDemandInterest = roundCents(
      depositResult.principalTotal * overdueDays * (safeDemandRate / PBOC_DAY_COUNT_BASIS)
    );
    const overdueTotalPayout = roundCents(depositResult.total + overdueDemandInterest);

    return {
      mode: 'overdue',
      activeCycleIndex: totalCycles,
      totalCycles,
      isRolloverProtected,
      isExactMaturity: overdueDays === 0,
      effectiveDateStr,
      cycleStartDateStr: depositResult.startDateStr,
      cycleEndDateStr: minDate,
      effectivePeriodPrincipal: depositResult.principalTotal,
      withdrawnAmount: depositResult.principalTotal,
      retainedAmount: 0,
      heldDaysInCycle: depositResult.actualTotalDays,
      overdueDays,
      withdrawnDemandInterest: overdueDemandInterest,
      todayPayoutTotal: overdueTotalPayout,
      retainedFutureInterest: 0,
      totalActualInterest: roundCents(fullTermInterest + overdueDemandInterest),
      fullTermInterest,
      earlyWithdrawLoss: 0,
      overdueDemandInterest,
      overdueTotalPayout,
    };
  }

  // Early withdrawal mode: clamp into [startDateStr, maturityDateStr]
  const effectiveDateStr = clampIsoDateStr(
    targetDateStr || depositResult.startDateStr,
    depositResult.startDateStr,
    depositResult.maturityDateStr
  );
  const isExactMaturity = effectiveDateStr === depositResult.maturityDateStr;

  let activeSnapshot = snapshots[totalCycles - 1];
  if (!isExactMaturity && snapshots.length > 1) {
    const effMs = parseUtcNoonMs(effectiveDateStr);
    for (const snap of snapshots) {
      const endMs = parseUtcNoonMs(snap.endDateStr);
      if (effMs < endMs) {
        activeSnapshot = snap;
        break;
      }
    }
  }

  const activeCycleIndex = activeSnapshot?.cycle ?? 1;
  const cycleStartDateStr = activeSnapshot?.startDateStr ?? depositResult.startDateStr;
  const cycleEndDateStr = activeSnapshot?.endDateStr ?? depositResult.maturityDateStr;
  const effectivePeriodPrincipal = roundCents(activeSnapshot?.openingPrincipal ?? depositResult.principalTotal);

  const safeRequestedWithdraw = roundCents(
    Math.max(0, Math.min(effectivePeriodPrincipal, Number.isFinite(withdrawAmountYuan) ? withdrawAmountYuan : 0))
  );
  const retainedAmount = roundCents(Math.max(0, effectivePeriodPrincipal - safeRequestedWithdraw));

  if (isExactMaturity) {
    const heldDaysInCycle = countBankCalendarDays(cycleStartDateStr, cycleEndDateStr);
    const fullCycleInterest = roundCents(Math.max(0, (activeSnapshot?.closingTotal ?? depositResult.total) - effectivePeriodPrincipal));
    const withdrawnFixedInterest =
      effectivePeriodPrincipal > 0
        ? roundCents(fullCycleInterest * (safeRequestedWithdraw / effectivePeriodPrincipal))
        : 0;
    const retainedFixedInterest = roundCents(Math.max(0, fullCycleInterest - withdrawnFixedInterest));
    const todayPayoutTotal = roundCents(safeRequestedWithdraw + withdrawnFixedInterest);

    return {
      mode: 'early',
      activeCycleIndex,
      totalCycles,
      isRolloverProtected: false,
      isExactMaturity: true,
      effectiveDateStr,
      cycleStartDateStr,
      cycleEndDateStr,
      effectivePeriodPrincipal,
      withdrawnAmount: safeRequestedWithdraw,
      retainedAmount,
      heldDaysInCycle,
      overdueDays: 0,
      withdrawnDemandInterest: withdrawnFixedInterest,
      todayPayoutTotal,
      retainedFutureInterest: retainedFixedInterest,
      totalActualInterest: fullTermInterest,
      fullTermInterest,
      earlyWithdrawLoss: 0,
      overdueDemandInterest: 0,
      overdueTotalPayout: depositResult.total,
    };
  }

  const heldDaysInCycle = countBankCalendarDays(cycleStartDateStr, effectiveDateStr);
  const withdrawnDemandInterest = roundCents(
    safeRequestedWithdraw * heldDaysInCycle * (safeDemandRate / PBOC_DAY_COUNT_BASIS)
  );
  const todayPayoutTotal = roundCents(safeRequestedWithdraw + withdrawnDemandInterest);

  // Retained portion earns full fixed interest across activeCycle .. totalCycles
  let bal = retainedAmount;
  for (let c = activeCycleIndex; c <= totalCycles; c++) {
    bal = roundCents(bal * (1 + singlePeriodFactor));
  }
  const retainedFutureInterest = roundCents(Math.max(0, bal - retainedAmount));
  const priorCompletedCyclesInterest = roundCents(Math.max(0, effectivePeriodPrincipal - depositResult.principalTotal));
  const totalActualInterest = roundCents(
    priorCompletedCyclesInterest + withdrawnDemandInterest + retainedFutureInterest
  );
  const earlyWithdrawLoss = roundCents(Math.max(0, fullTermInterest - totalActualInterest));

  return {
    mode: 'early',
    activeCycleIndex,
    totalCycles,
    isRolloverProtected: false,
    isExactMaturity: false,
    effectiveDateStr,
    cycleStartDateStr,
    cycleEndDateStr,
    effectivePeriodPrincipal,
    withdrawnAmount: safeRequestedWithdraw,
    retainedAmount,
    heldDaysInCycle,
    overdueDays: 0,
    withdrawnDemandInterest,
    todayPayoutTotal,
    retainedFutureInterest,
    totalActualInterest,
    fullTermInterest,
    earlyWithdrawLoss,
    overdueDemandInterest: 0,
    overdueTotalPayout: depositResult.total,
  };
}


export interface RatesProLabels {
  portfolioCommercial: string;
  portfolioProvident: string;
  portfolioCombined: string;
  commercialAmountLabel: string;
  providentAmountLabel: string;
  providentRateLabel: string;
  bpOffsetLabel: string;
  principalRatioLabel: string;
  interestRatioLabel: string;
  compareTipEqualP: string;
  compareTipEqualPi: string;
  prepayTitle: string;
  prepayMonthLabel: string;
  prepayAmountLabel: string;
  prepayShortenTerm: string;
  prepayReducePay: string;
  prepayNewMonthly: string;
  prepayMonthsSaved: string;
  prepayInterestSaved: string;
  scheduleTitle: string;
  scheduleByYear: string;
  scheduleFirst24: string;
  colPeriod: string;
  colPayment: string;
  colPrincipal: string;
  colInterest: string;
  colRemaining: string;
  yearUnit: string;
  monthUnit: string;
  exportCsvBtn: string;
  exportCsvToast: string;
  addPaymentReminder: string;
  addedLoanEventToast: string;
  depositModeLump: string;
  depositModeRecurring: string;
  monthlyDepositLabel: string;
  customRateLabel: string;
  rolloverCyclesLabel: string;
  rolloverBonusLabel: string;
  maturityDateLabel: string;
  annualYieldLabel: string;
  addMaturityReminder: string;
  addedMaturityToast: string;
  monthsUnit: string;
  hpfShort: string;
}

const RATES_PRO_LABELS: Record<Language, RatesProLabels> = {
  'zh-CN': {
    portfolioCommercial: '商业贷款',
    portfolioProvident: '公积金贷',
    portfolioCombined: '组合贷款',
    commercialAmountLabel: '商贷金额',
    providentAmountLabel: '公积金金额',
    providentRateLabel: '公积金利率',
    bpOffsetLabel: 'LPR 基点微调',
    principalRatioLabel: '本金占比',
    interestRatioLabel: '利息占比',
    compareTipEqualP: '切换「等额本金」总利息可省',
    compareTipEqualPi: '切换「等额本息」首月少还',
    prepayTitle: '提前还款精算',
    prepayMonthLabel: '第 N 期后提前还',
    prepayAmountLabel: '提前还款额',
    prepayShortenTerm: '月供不变 · 缩短还款年限',
    prepayReducePay: '年限不变 · 减少每月月供',
    prepayNewMonthly: '调整后月供',
    prepayMonthsSaved: '缩短期数',
    prepayInterestSaved: '节省总利息',
    scheduleTitle: '分期还款明细',
    scheduleByYear: '按年折叠汇总',
    scheduleFirst24: '逐月明细',
    colPeriod: '期数',
    colPayment: '本期还款',
    colPrincipal: '偿还本金',
    colInterest: '支付利息',
    colRemaining: '剩余本金',
    yearUnit: '第{n}年',
    monthUnit: '第{n}期',
    exportCsvBtn: '导出对账单',
    exportCsvToast: '还款计划明细 CSV 已下载',
    addPaymentReminder: '月供记入日历',
    addedLoanEventToast: '已将月供还款计划写入日历',
    depositModeLump: '整存整取',
    depositModeRecurring: '零存整取(定投)',
    monthlyDepositLabel: '每月定存金额',
    customRateLabel: '年利率(%)',
    rolloverCyclesLabel: '复利自动转存',
    rolloverBonusLabel: '复利多赚',
    maturityDateLabel: '预计到期日',
    annualYieldLabel: '折合年化',
    addMaturityReminder: '到期日加日历',
    addedMaturityToast: '已添加存款到期提醒至 {date}',
    monthsUnit: '个月',
    hpfShort: '公积金',
  },
  'zh-TW': {
    portfolioCommercial: '商業貸款',
    portfolioProvident: '公積金貸',
    portfolioCombined: '組合貸款',
    commercialAmountLabel: '商貸金額',
    providentAmountLabel: '公積金金額',
    providentRateLabel: '公積金利率',
    bpOffsetLabel: 'LPR 基點微調',
    principalRatioLabel: '本金佔比',
    interestRatioLabel: '利息佔比',
    compareTipEqualP: '切換「等額本金」總利息可省',
    compareTipEqualPi: '切換「等額本息」首月少還',
    prepayTitle: '提前還款精算',
    prepayMonthLabel: '第 N 期後提前還',
    prepayAmountLabel: '提前還款額',
    prepayShortenTerm: '月供不變 · 縮短還款年限',
    prepayReducePay: '年限不變 · 減少每月月供',
    prepayNewMonthly: '調整後月供',
    prepayMonthsSaved: '縮短期數',
    prepayInterestSaved: '節省總利息',
    scheduleTitle: '分期還款明細',
    scheduleByYear: '按年摺疊彙總',
    scheduleFirst24: '逐月明細',
    colPeriod: '期數',
    colPayment: '本期還款',
    colPrincipal: '償還本金',
    colInterest: '支付利息',
    colRemaining: '剩餘本金',
    yearUnit: '第{n}年',
    monthUnit: '第{n}期',
    exportCsvBtn: '匯出對帳單',
    exportCsvToast: '還款計劃明細 CSV 已下載',
    addPaymentReminder: '月供記入日曆',
    addedLoanEventToast: '已將月供還款計劃寫入日曆',
    depositModeLump: '整存整取',
    depositModeRecurring: '零存整取(定投)',
    monthlyDepositLabel: '每月定存金額',
    customRateLabel: '年利率(%)',
    rolloverCyclesLabel: '複利自動轉存',
    rolloverBonusLabel: '複利多賺',
    maturityDateLabel: '預計到期日',
    annualYieldLabel: '折合年化',
    addMaturityReminder: '到期日加日曆',
    addedMaturityToast: '已新增存款到期提醒至 {date}',
    monthsUnit: '個月',
    hpfShort: '公積金',
  },
  en: {
    portfolioCommercial: 'Commercial',
    portfolioProvident: 'Provident Fund',
    portfolioCombined: 'Combined',
    commercialAmountLabel: 'Commercial Loan',
    providentAmountLabel: 'HPF Loan',
    providentRateLabel: 'HPF Rate',
    bpOffsetLabel: 'LPR BP Adjust',
    principalRatioLabel: 'Principal',
    interestRatioLabel: 'Interest',
    compareTipEqualP: 'Equal Principal saves',
    compareTipEqualPi: 'Equal P&I lowers 1st mo by',
    prepayTitle: 'Prepayment Simulator',
    prepayMonthLabel: 'Prepay after month',
    prepayAmountLabel: 'Prepay Amount',
    prepayShortenTerm: 'Same Payment · Shorten Term',
    prepayReducePay: 'Same Term · Lower Payment',
    prepayNewMonthly: 'New Monthly',
    prepayMonthsSaved: 'Months Saved',
    prepayInterestSaved: 'Interest Saved',
    scheduleTitle: 'Amortization Schedule',
    scheduleByYear: 'Yearly Accordion',
    scheduleFirst24: 'Monthly Rows',
    colPeriod: 'Period',
    colPayment: 'Payment',
    colPrincipal: 'Principal',
    colInterest: 'Interest',
    colRemaining: 'Balance',
    yearUnit: 'Yr {n}',
    monthUnit: 'Mo {n}',
    exportCsvBtn: 'Export CSV',
    exportCsvToast: 'Amortization CSV exported',
    addPaymentReminder: 'Add Payment Reminder',
    addedLoanEventToast: 'Loan payment reminder added to calendar',
    depositModeLump: 'Lump Sum',
    depositModeRecurring: 'Monthly Recurring',
    monthlyDepositLabel: 'Monthly Deposit',
    customRateLabel: 'Rate (%)',
    rolloverCyclesLabel: 'Auto-Rollover',
    rolloverBonusLabel: 'Compound Bonus',
    maturityDateLabel: 'Maturity Date',
    annualYieldLabel: 'Eff. Yield',
    addMaturityReminder: 'Add Maturity Alert',
    addedMaturityToast: 'Deposit maturity reminder added for {date}',
    monthsUnit: 'mos',
    hpfShort: 'HPF',
  },
  ja: {
    portfolioCommercial: '銀行ローン',
    portfolioProvident: '公的融資',
    portfolioCombined: '併用ローン',
    commercialAmountLabel: '銀行融資額',
    providentAmountLabel: '公的融資額',
    providentRateLabel: '公的金利',
    bpOffsetLabel: 'LPR BP 調整',
    principalRatioLabel: '元本比率',
    interestRatioLabel: '利息比率',
    compareTipEqualP: '元金均等に変更で利息節約',
    compareTipEqualPi: '元利均等に変更で初回軽減',
    prepayTitle: '繰上返済試算',
    prepayMonthLabel: 'N回目後に繰上',
    prepayAmountLabel: '繰上返済額',
    prepayShortenTerm: '期間短縮型',
    prepayReducePay: '返済額軽減型',
    prepayNewMonthly: '変更後月額',
    prepayMonthsSaved: '短縮回数',
    prepayInterestSaved: '節約利息',
    scheduleTitle: '返済明細表',
    scheduleByYear: '年別集計',
    scheduleFirst24: '月別明細',
    colPeriod: '回次',
    colPayment: '返済額',
    colPrincipal: '元本',
    colInterest: '利息',
    colRemaining: '残高',
    yearUnit: '{n}年目',
    monthUnit: '{n}回',
    exportCsvBtn: 'CSV出力',
    exportCsvToast: '返済明細CSVを出力しました',
    addPaymentReminder: 'カレンダー登録',
    addedLoanEventToast: '返済リマインダーをカレンダーに追加しました',
    depositModeLump: '一括定期',
    depositModeRecurring: '積立定期',
    monthlyDepositLabel: '毎月積立額',
    customRateLabel: '年利率(%)',
    rolloverCyclesLabel: '自動複利継続',
    rolloverBonusLabel: '複利上乗せ',
    maturityDateLabel: '満期予定日',
    annualYieldLabel: '実効利回り',
    addMaturityReminder: '満期日を登録',
    addedMaturityToast: '{date} に預金満期通知を追加しました',
    monthsUnit: 'ヶ月',
    hpfShort: '公的',
  },
  ko: {
    portfolioCommercial: '시중 대출',
    portfolioProvident: '주택기금',
    portfolioCombined: '혼합 대출',
    commercialAmountLabel: '시중 대출액',
    providentAmountLabel: '기금 대출액',
    providentRateLabel: '기금 금리',
    bpOffsetLabel: 'LPR BP 조정',
    principalRatioLabel: '원금 비중',
    interestRatioLabel: '이자 비중',
    compareTipEqualP: '원금균등 전환 시 이자 절약',
    compareTipEqualPi: '원리금균등 전환 시 첫 달 절감',
    prepayTitle: '중도상환 시뮬레이션',
    prepayMonthLabel: 'N회차 후 상환',
    prepayAmountLabel: '중도상환액',
    prepayShortenTerm: '기간 단축형',
    prepayReducePay: '월 납입액 감축',
    prepayNewMonthly: '변경 후 월납입',
    prepayMonthsSaved: '단축 회차',
    prepayInterestSaved: '총 절감 이자',
    scheduleTitle: '상환 일정표',
    scheduleByYear: '연도별 요약',
    scheduleFirst24: '월별 내역',
    colPeriod: '회차',
    colPayment: '납입액',
    colPrincipal: '원금',
    colInterest: '이자',
    colRemaining: '잔여 원금',
    yearUnit: '{n}년차',
    monthUnit: '{n}회',
    exportCsvBtn: 'CSV 내보내기',
    exportCsvToast: '상환 계획 CSV가 다운로드되었습니다',
    addPaymentReminder: '일정 등록',
    addedLoanEventToast: '월 상환 알림이 캘린더에 추가되었습니다',
    depositModeLump: '거치식 예금',
    depositModeRecurring: '월 적립식',
    monthlyDepositLabel: '월 납입 금액',
    customRateLabel: '연이율(%)',
    rolloverCyclesLabel: '복리 자동재예치',
    rolloverBonusLabel: '복리 추가수익',
    maturityDateLabel: '만기 예정일',
    annualYieldLabel: '연환산 수익률',
    addMaturityReminder: '만기일 등록',
    addedMaturityToast: '{date} 예금 만기 알림을 추가했습니다',
    monthsUnit: '개월',
    hpfShort: '기금',
  },
  fr: {
    portfolioCommercial: 'Commercial',
    portfolioProvident: 'Fonds Logement',
    portfolioCombined: 'Combiné',
    commercialAmountLabel: 'Prêt commercial',
    providentAmountLabel: 'Prêt Fonds',
    providentRateLabel: 'Taux Fonds',
    bpOffsetLabel: 'Ajustement LPR (pb)',
    principalRatioLabel: 'Capital',
    interestRatioLabel: 'Intérêts',
    compareTipEqualP: 'Amortissement constant économise',
    compareTipEqualPi: 'Mensualité fixe réduit 1er mois de',
    prepayTitle: 'Simulateur de remboursement anticipé',
    prepayMonthLabel: 'Après mois N',
    prepayAmountLabel: 'Montant anticipé',
    prepayShortenTerm: 'Réduire la durée',
    prepayReducePay: 'Réduire la mensualité',
    prepayNewMonthly: 'Nouvelle mensualité',
    prepayMonthsSaved: 'Mois gagnés',
    prepayInterestSaved: 'Intérêts économisés',
    scheduleTitle: 'Tableau d’amortissement',
    scheduleByYear: 'Synthèse annuelle',
    scheduleFirst24: 'Détails mensuels',
    colPeriod: 'Période',
    colPayment: 'Échéance',
    colPrincipal: 'Capital',
    colInterest: 'Intérêts',
    colRemaining: 'Restant dû',
    yearUnit: 'An {n}',
    monthUnit: 'M{n}',
    exportCsvBtn: 'Exporter CSV',
    exportCsvToast: 'Échéancier CSV téléchargé',
    addPaymentReminder: 'Ajouter rappel',
    addedLoanEventToast: 'Rappel d’échéance ajouté au calendrier',
    depositModeLump: 'Dépôt à terme',
    depositModeRecurring: 'Épargne mensuelle',
    monthlyDepositLabel: 'Versement mensuel',
    customRateLabel: 'Taux (%)',
    rolloverCyclesLabel: 'Reconduction composée',
    rolloverBonusLabel: 'Gain composé',
    maturityDateLabel: 'Date d’échéance',
    annualYieldLabel: 'Rendement annuel',
    addMaturityReminder: 'Alerte échéance',
    addedMaturityToast: 'Rappel d’échéance ajouté le {date}',
    monthsUnit: 'mois',
    hpfShort: 'Fonds',
  },
  ru: {
    portfolioCommercial: 'Коммерческий',
    portfolioProvident: 'Льготный фонд',
    portfolioCombined: 'Смешанный',
    commercialAmountLabel: 'Коммерч. кредит',
    providentAmountLabel: 'Льготный кредит',
    providentRateLabel: 'Льготн. ставка',
    bpOffsetLabel: 'Сдвиг LPR (б.п.)',
    principalRatioLabel: 'Основной долг',
    interestRatioLabel: 'Проценты',
    compareTipEqualP: 'Дифф. платежи сэкономят',
    compareTipEqualPi: 'Аннуитет снизит 1-й платёж на',
    prepayTitle: 'Досрочное погашение',
    prepayMonthLabel: 'После месяца №',
    prepayAmountLabel: 'Сумма досрочно',
    prepayShortenTerm: 'Сократить срок',
    prepayReducePay: 'Снизить платёж',
    prepayNewMonthly: 'Новый платёж',
    prepayMonthsSaved: 'Срок короче на',
    prepayInterestSaved: 'Экономия %',
    scheduleTitle: 'График платежей',
    scheduleByYear: 'По годам',
    scheduleFirst24: 'По месяцам',
    colPeriod: 'Период',
    colPayment: 'Платёж',
    colPrincipal: 'Долг',
    colInterest: 'Проценты',
    colRemaining: 'Остаток',
    yearUnit: '{n} год',
    monthUnit: '{n} мес.',
    exportCsvBtn: 'Скачать CSV',
    exportCsvToast: 'График платежей (CSV) загружен',
    addPaymentReminder: 'В календарь',
    addedLoanEventToast: 'Напоминание о платеже добавлено',
    depositModeLump: 'Срочный вклад',
    depositModeRecurring: 'Пополняемый',
    monthlyDepositLabel: 'Взнос в месяц',
    customRateLabel: 'Ставка (%)',
    rolloverCyclesLabel: 'Капитализация',
    rolloverBonusLabel: 'Бонус сложн. %',
    maturityDateLabel: 'Дата закрытия',
    annualYieldLabel: 'Эффект. доход',
    addMaturityReminder: 'Напомнить о сроке',
    addedMaturityToast: 'Напоминание о вкладе на {date}',
    monthsUnit: 'мес.',
    hpfShort: 'Фонд',
  },
  fa: {
    portfolioCommercial: 'تجاری',
    portfolioProvident: 'صندوق مسکن',
    portfolioCombined: 'ترکیبی',
    commercialAmountLabel: 'وام تجاری',
    providentAmountLabel: 'وام صندوق',
    providentRateLabel: 'نرخ صندوق',
    bpOffsetLabel: 'تنظیم BP',
    principalRatioLabel: 'اصل وام',
    interestRatioLabel: 'بهره',
    compareTipEqualP: 'روش اصل برابر صرفه‌جویی می‌کند',
    compareTipEqualPi: 'قسط مساوی ماه اول را کم می‌کند',
    prepayTitle: 'شبیه‌ساز بازپرداخت زودهنگام',
    prepayMonthLabel: 'پس از قسط شماره',
    prepayAmountLabel: 'مبلغ تسویه زودهنگام',
    prepayShortenTerm: 'کاهش مدت',
    prepayReducePay: 'کاهش قسط',
    prepayNewMonthly: 'قسط جدید',
    prepayMonthsSaved: 'کاهش اقساط',
    prepayInterestSaved: 'صرفه‌جویی سود',
    scheduleTitle: 'جدول بازپرداخت',
    scheduleByYear: 'خلاصه سالانه',
    scheduleFirst24: 'اقساط ماهانه',
    colPeriod: 'دوره',
    colPayment: 'مبلغ قسط',
    colPrincipal: 'اصل',
    colInterest: 'سود',
    colRemaining: 'مانده',
    yearUnit: 'سال {n}',
    monthUnit: 'ماه {n}',
    exportCsvBtn: 'خروجی CSV',
    exportCsvToast: 'فایل جدول اقساط ذخیره شد',
    addPaymentReminder: 'افزودن یادآور',
    addedLoanEventToast: 'یادآور قسط در تقویم ثبت شد',
    depositModeLump: 'سپرده یکجا',
    depositModeRecurring: 'سپرده ماهانه',
    monthlyDepositLabel: 'واریز ماهانه',
    customRateLabel: 'نرخ سود(%)',
    rolloverCyclesLabel: 'تمدید مرکب',
    rolloverBonusLabel: 'سود مرکب اضافه',
    maturityDateLabel: 'تاریخ سررسید',
    annualYieldLabel: 'بازده سالانه',
    addMaturityReminder: 'ثبت سررسید',
    addedMaturityToast: 'یادآور سررسید برای {date} ثبت شد',
    monthsUnit: 'ماه',
    hpfShort: 'صندوق',
  },
  mn: {
    portfolioCommercial: 'Арилжааны',
    portfolioProvident: 'Орон сууцны сан',
    portfolioCombined: 'Хосолсон',
    commercialAmountLabel: 'Арилжааны зээл',
    providentAmountLabel: 'Сангийн зээл',
    providentRateLabel: 'Сангийн хүү',
    bpOffsetLabel: 'LPR BP тохиргоо',
    principalRatioLabel: 'Үндсэн төлбөр',
    interestRatioLabel: 'Хүүгийн дүн',
    compareTipEqualP: 'Тэнцүү үндсэн төлбөрөөр хэмнэнэ',
    compareTipEqualPi: 'Тэнцүү төлөлтөөр эхний сар хөнгөрнө',
    prepayTitle: 'Урьдчилсан төлөлтийн тооцоо',
    prepayMonthLabel: 'N-р сарын дараа',
    prepayAmountLabel: 'Урьдчилан төлөх',
    prepayShortenTerm: 'Хугацаа богиносгох',
    prepayReducePay: 'Төлөлт багасгах',
    prepayNewMonthly: 'Шинэ сарын төлөлт',
    prepayMonthsSaved: 'Хэмнэсэн сар',
    prepayInterestSaved: 'Хэмнэсэн хүү',
    scheduleTitle: 'Эргэн төлөлтийн хуваарь',
    scheduleByYear: 'Жилийн хураангуй',
    scheduleFirst24: 'Сарын хуваарь',
    colPeriod: 'Үе',
    colPayment: 'Төлбөр',
    colPrincipal: 'Үндсэн',
    colInterest: 'Хүү',
    colRemaining: 'Үлдэгдэл',
    yearUnit: '{n}-р жил',
    monthUnit: '{n}-р сар',
    exportCsvBtn: 'CSV татах',
    exportCsvToast: 'Зээлийн хуваарь CSV татагдлаа',
    addPaymentReminder: 'Хуваарь нэмэх',
    addedLoanEventToast: 'Зээлийн сануулга хуанлид нэмэгдлээ',
    depositModeLump: 'Хугацаатай',
    depositModeRecurring: 'Сар бүрийн хуримтлал',
    monthlyDepositLabel: 'Сард хийх дүн',
    customRateLabel: 'Хүү (%)',
    rolloverCyclesLabel: 'Нийлмэл сунгалт',
    rolloverBonusLabel: 'Нийлмэл нэмэгдэл',
    maturityDateLabel: 'Дуусах огноо',
    annualYieldLabel: 'Жилийн өгөөж',
    addMaturityReminder: 'Дуусах өдөр нэмэх',
    addedMaturityToast: '{date} хадгаламжийн сануулга нэмэгдлээ',
    monthsUnit: 'сар',
    hpfShort: 'Сан',
  },
  ug: {
    portfolioCommercial: 'سودا قەرزى',
    portfolioProvident: 'ئۆي فوندى',
    portfolioCombined: 'بىرىكمە قەرز',
    commercialAmountLabel: 'سودا قەرز سوممىسى',
    providentAmountLabel: 'فوند قەرز سوممىسى',
    providentRateLabel: 'فوند ئۆسۈمى',
    bpOffsetLabel: 'LPR BP تەڭشەش',
    principalRatioLabel: 'ئەسلى مەبلەغ',
    interestRatioLabel: 'ئۆسۈم نىسبىتى',
    compareTipEqualP: 'تەڭ دىرى بويىچە تېجەيدۇ',
    compareTipEqualPi: 'تەڭ سومما بويىچە تۇنجى ئاي يېنىكلەيدۇ',
    prepayTitle: 'مۇددەتتىن بۇرۇن قايتۇرۇش',
    prepayMonthLabel: 'N-ئايدىن كېيىن',
    prepayAmountLabel: 'قايتۇرۇش سوممىسى',
    prepayShortenTerm: 'مۇددەت قىسقارتىش',
    prepayReducePay: 'ئايلىقنى ئازايتىش',
    prepayNewMonthly: 'يېڭى ئايلىق',
    prepayMonthsSaved: 'قىسقارغان ئاي',
    prepayInterestSaved: 'تېجەلگەن ئۆسۈم',
    scheduleTitle: 'قايتۇرۇش جەدۋىلى',
    scheduleByYear: 'يىللىق خۇلاسە',
    scheduleFirst24: 'ئايلىق تەپسىلات',
    colPeriod: 'قېتىم',
    colPayment: 'قايتۇرۇش',
    colPrincipal: 'ئەسلى مەبلەغ',
    colInterest: 'ئۆسۈم',
    colRemaining: 'قالدۇق',
    yearUnit: '{n}-يىل',
    monthUnit: '{n}-ئاي',
    exportCsvBtn: 'CSV چىقىرىش',
    exportCsvToast: 'قەرز جەدۋىلى CSV چۈشۈرۈلدى',
    addPaymentReminder: 'كالېندارغا قوشۇش',
    addedLoanEventToast: 'قەرز ئەسكەرتمىسى كالېندارغا قوشۇلدى',
    depositModeLump: 'قەرەللىك ئامانەت',
    depositModeRecurring: 'ئايلىق تۇراقلىق',
    monthlyDepositLabel: 'ئايلىق سېلىنما',
    customRateLabel: 'ئۆسۈم (%)',
    rolloverCyclesLabel: 'مۇرەككەپ ئۇزارتىش',
    rolloverBonusLabel: 'قوشۇمچە ئۆسۈم',
    maturityDateLabel: 'مۇددەت توشۇش',
    annualYieldLabel: 'يىللىق نىسبەت',
    addMaturityReminder: 'توشۇش كۈنى قوشۇش',
    addedMaturityToast: '{date} ئامانەت ئەسكەرتمىسى قوشۇلدى',
    monthsUnit: 'ئاي',
    hpfShort: 'فوند',
  },
};

export function getRatesProLabels(lang: Language): RatesProLabels {
  return RATES_PRO_LABELS[lang] || RATES_PRO_LABELS.en;
}
