/**
 * services/transfers.ts — «сколько дойдёт» (T13a): варианты пользователя +
 * справочный курс + домен → ответ /quote. Курс вариантов только ручной; наружу
 * уходит лишь обычный запрос справочного курса пары валют (getFxRates).
 * Введённая сумма и результаты не сохраняются.
 */
import type { ScopedRepo, TransferOptionRow } from '../db/repo';
import type { FxResult } from '../fx/service';
import { FxUnavailable } from '../fx/provider';
import type { Corridor } from '../domain/corridors';
import { decFromProviderNumber } from '../domain/decimal';
import {
  FEE_STALE_DAYS,
  isOffReference,
  isStale,
  pickBest,
  RATE_STALE_DAYS,
  transferLoss,
  transferQuote,
  type TransferFee,
} from '../domain/transfer';

export const TRANSFER_DISCLAIMER =
  'Это расчёт по вашим данным, не рекомендация. Курс и надёжность сервиса мы не проверяем.';

export interface TransferReference {
  rate: string;
  as_of: string | null;
  stale: boolean;
}

/** rate_stale / rate_off — «проверьте курс», fee_stale — «проверьте комиссию». */
export type TransferNote = 'rate_stale' | 'rate_off' | 'fee_stale';

/** Справочный курс в смысле направления; сбой курсов → null (расчёт идёт без потери). */
async function referenceFor(
  corridor: Corridor,
  fxGet: (ccys: string[]) => Promise<FxResult>,
): Promise<TransferReference | null> {
  const { from, to, rateOp } = corridor;
  let r: FxResult;
  try {
    r = await fxGet([from.ccy, to.ccy]);
  } catch (e) {
    if (e instanceof FxUnavailable) return null;
    throw e;
  }
  const [num, den] = rateOp === 'divide' ? [from.ccy, to.ccy] : [to.ccy, from.ccy];
  const rate = decFromProviderNumber(r.perUsd[num]! / r.perUsd[den]!);
  return rate ? { rate, as_of: r.asOf || null, stale: r.stale } : null;
}

const feeOf = (o: TransferOptionRow): TransferFee | null =>
  o.fee_side && o.fee_checked_on
    ? { side: o.fee_side, pct: o.fee_pct, minMinor: o.fee_min_minor, fixedMinor: o.fee_fixed_minor }
    : null;

export async function quoteTransfers(
  repo: ScopedRepo,
  corridor: Corridor,
  amountMinor: number,
  fxGet: (ccys: string[]) => Promise<FxResult>,
  today: string,
) {
  const rows = (await repo.listTransferOptions()).results.filter((o) => o.corridor === corridor.id);
  const reference = await referenceFor(corridor, fxGet);

  const items = rows.map((o) => {
    const fee = feeOf(o);
    const rate = o.rate_source === 'manual' ? o.manual_rate : null;
    const notes: TransferNote[] = [];
    let rateStale = false;
    let suspicious = false;
    if (rate) {
      rateStale = !o.rate_on || isStale(o.rate_on, today, RATE_STALE_DAYS);
      if (rateStale) notes.push('rate_stale');
      suspicious = !!reference && isOffReference(rate, reference.rate);
      if (suspicious) notes.push('rate_off');
    }
    const feeStale = !!fee && isStale(o.fee_checked_on!, today, FEE_STALE_DAYS);
    if (feeStale) notes.push('fee_stale');

    const r = rate
      ? transferQuote({ amountMinor, rate, op: corridor.rateOp, fee })
      : { status: 'rate_missing' as const, feeMinor: null, receivedMinor: null, beforeFeeMinor: null };
    const loss =
      reference && r.receivedMinor !== null
        ? transferLoss(amountMinor, reference.rate, corridor.rateOp, r.receivedMinor)
        : null;
    return {
      view: {
        id: o.id,
        status: r.status,
        rate,
        rate_on: o.rate_on,
        checked_at: null,
        fee_minor: r.feeMinor,
        fee_ccy: r.feeMinor === null || !fee ? null : fee.side === 'send' ? corridor.from.ccy : corridor.to.ccy,
        received_minor: r.receivedMinor,
        before_fee_minor: r.beforeFeeMinor,
        loss_minor: loss?.lossMinor ?? null,
        loss_pct: loss?.lossPct ?? null,
        notes,
      },
      candidate: { id: o.id, status: r.status, receivedMinor: r.receivedMinor, stale: rateStale || feeStale, suspicious },
    };
  });

  const best = pickBest(items.map((i) => i.candidate));
  return { amount_minor: amountMinor, reference, items: items.map((i) => ({ ...i.view, best: i.view.id === best })) };
}
