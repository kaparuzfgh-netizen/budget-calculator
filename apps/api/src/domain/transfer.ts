/**
 * transfer.ts — расчёт «сколько дойдёт» (T13a). Чистые функции на BigInt, без I/O
 * и float; не знает стран, банков и валют. Суммы — целые minor units, курс и
 * процент — десятичные строки, «сегодня» — параметром.
 */
import { parseDec, type Dec } from './decimal';
import type { RateOp } from './corridors';

export type FeeSide = 'send' | 'receive';
export interface TransferFee {
  side: FeeSide;
  /** Процент («1» = 1%); null — процента нет. */
  pct: string | null;
  /** Минимум процентной части и фиксированная часть — в валюте стороны комиссии. */
  minMinor: number | null;
  fixedMinor: number | null;
}

export type TransferStatus = 'ok' | 'fee_unknown' | 'fee_exceeds_amount' | 'out_of_range';
export interface TransferResult {
  status: TransferStatus;
  /** В валюте стороны комиссии. */
  feeMinor: number | null;
  receivedMinor: number | null;
  /** Только при fee_unknown: сумма до вычета комиссии (это не «дойдёт»). */
  beforeFeeMinor: number | null;
}

export const RATE_STALE_DAYS = 3;
export const FEE_STALE_DAYS = 30;
export const RATE_OFF_PCT = 15;
/** Потолок результата: 1e9 major units. */
const MAX_MINOR = 100_000_000_000n;

const pow10 = (n: number): bigint => 10n ** BigInt(n);
const maxB = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const minB = (a: bigint, b: bigint): bigint => (a < b ? a : b);

/** Сумма в получаемой валюте по курсу, округление вниз. */
const applyRate = (minor: bigint, rate: Dec, op: RateOp): bigint =>
  op === 'divide' ? (minor * pow10(rate.scale)) / rate.units : (minor * rate.units) / pow10(rate.scale);

const result = (status: TransferStatus, patch: Partial<TransferResult> = {}): TransferResult => ({
  status,
  feeMinor: null,
  receivedMinor: null,
  beforeFeeMinor: null,
  ...patch,
});

export function transferQuote(input: {
  amountMinor: number;
  rate: string;
  op: RateOp;
  fee: TransferFee | null;
}): TransferResult {
  const total = BigInt(input.amountMinor);
  const rate = parseDec(input.rate);
  const fee = input.fee;
  if (!fee) {
    const before = applyRate(total, rate, input.op);
    return before > MAX_MINOR ? result('out_of_range') : result('fee_unknown', { beforeFeeMinor: Number(before) });
  }
  const min = BigInt(fee.minMinor ?? 0);
  const fixed = BigInt(fee.fixedMinor ?? 0);
  const pct = fee.pct === null ? { units: 0n, scale: 0 } : parseDec(fee.pct);
  const hundred = 100n * pow10(pct.scale); // p = pct.units / hundred

  if (fee.side === 'send') {
    const rest = total - fixed;
    // min(…) — то же условие «если X×p меньше минимума»; остаток округления уходит в комиссию
    const x = rest > 0n ? minB((rest * hundred) / (hundred + pct.units), rest - min) : 0n;
    if (x <= 0n) return result('fee_exceeds_amount');
    const received = applyRate(x, rate, input.op);
    if (received > MAX_MINOR) return result('out_of_range');
    if (received <= 0n) return result('fee_exceeds_amount');
    return result('ok', { feeMinor: Number(total - x), receivedMinor: Number(received) });
  }

  const gross = applyRate(total, rate, input.op);
  if (gross > MAX_MINOR) return result('out_of_range');
  const percent = (gross * pct.units + hundred - 1n) / hundred; // вверх
  const feeSum = maxB(percent, min) + fixed;
  const received = gross - feeSum;
  if (received <= 0n) return result('fee_exceeds_amount');
  return result('ok', { feeMinor: Number(feeSum), receivedMinor: Number(received) });
}

/** Деление с округлением до ближайшего (половина — от нуля); den > 0. */
const divRound = (num: bigint, den: bigint): bigint => {
  const q = ((num < 0n ? -num : num) * 2n + den) / (den * 2n);
  return num < 0n ? -q : q;
};

/**
 * Потеря против справочного курса. Отрицательная не обнуляется («выгоднее
 * справочного»); процент — от справочной суммы, до 0.1.
 */
export function transferLoss(
  amountMinor: number,
  reference: string,
  op: RateOp,
  receivedMinor: number,
): { lossMinor: number; lossPct: number } | null {
  const ref = applyRate(BigInt(amountMinor), parseDec(reference), op);
  if (ref <= 0n || ref > MAX_MINOR) return null;
  const loss = ref - BigInt(receivedMinor);
  return { lossMinor: Number(loss), lossPct: Number(divRound(loss * 1000n, ref)) / 10 };
}

/** Курс отличается от справочного больше чем на RATE_OFF_PCT процентов. */
export function isOffReference(rate: string, reference: string): boolean {
  const a = parseDec(rate);
  const b = parseDec(reference);
  const x = a.units * pow10(b.scale);
  const y = b.units * pow10(a.scale);
  const diff = x > y ? x - y : y - x;
  return diff * 100n > y * BigInt(RATE_OFF_PCT);
}

/** Старше days дней; обе даты 'YYYY-MM-DD'. */
export function isStale(date: string, today: string, days: number): boolean {
  return (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000 > days;
}

export interface BestCandidate {
  id: number;
  status: string;
  receivedMinor: number | null;
  stale: boolean;
  suspicious: boolean;
}

/** id лучшего варианта; метка только если сравнимых вариантов хотя бы два. */
export function pickBest(items: readonly BestCandidate[]): number | null {
  const ok = items.filter((i) => i.status === 'ok' && i.receivedMinor !== null && !i.stale && !i.suspicious);
  if (ok.length < 2) return null;
  return ok.reduce((best, i) => (i.receivedMinor! > best.receivedMinor! ? i : best)).id;
}
