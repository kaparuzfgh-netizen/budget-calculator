/** transfer.test.ts — T13a: расчёт «сколько дойдёт» (эталонные числа) и реестр направлений. */
import { describe, expect, it } from 'vitest';
import { CORRIDORS, corridorById, enabledCorridors } from '../../src/domain/corridors';
import {
  FEE_STALE_DAYS,
  isOffReference,
  isStale,
  pickBest,
  RATE_STALE_DAYS,
  transferLoss,
  transferQuote,
  type TransferFee,
} from '../../src/domain/transfer';

const send: TransferFee = { side: 'send', pct: '1', minMinor: 5000, fixedMinor: null };
const receive: TransferFee = { side: 'receive', pct: '1', minMinor: null, fixedMinor: null };
const q = (amountMinor: number, fee: TransferFee | null, rate = '1.11', op: 'divide' | 'multiply' = 'divide') =>
  transferQuote({ amountMinor, rate, op, fee });

describe('эталон KGS → RUB', () => {
  it('send 1%, минимум 50: комиссия 99.01, дойдёт 8 919.81, потеря 461.05 (4.9%)', () => {
    expect(q(1_000_000, send)).toEqual({ status: 'ok', feeMinor: 9901, receivedMinor: 891981, beforeFeeMinor: null });
    expect(1_000_000 - 9901).toBe(990099); // обмен
    expect(transferLoss(1_000_000, '1.066', 'divide', 891981)).toEqual({ lossMinor: 938086 - 891981, lossPct: 4.9 });
    expect(938086 - 891981).toBe(46105);
  });

  it('минимум: 1 000 → комиссия 50, дойдёт 855.85', () => {
    expect(q(100_000, send)).toMatchObject({ status: 'ok', feeMinor: 5000, receivedMinor: 85585 });
  });

  it('receive 1% без минимума: 10 000 → комиссия 90.09, дойдёт 8 918.91', () => {
    expect(q(1_000_000, receive)).toMatchObject({ status: 'ok', feeMinor: 9009, receivedMinor: 891891 });
  });
});

describe('вымышленная пара AAA → BBB (multiply)', () => {
  it('100 × 2.5, receive 1% + фикс 1 → комиссия 3.50, дойдёт 246.50', () => {
    const fee: TransferFee = { side: 'receive', pct: '1', minMinor: null, fixedMinor: 100 };
    expect(q(10_000, fee, '2.5', 'multiply')).toMatchObject({ status: 'ok', feeMinor: 350, receivedMinor: 24650 });
    expect(q(10_000, { ...fee, pct: null, fixedMinor: null }, '2.5', 'multiply')).toMatchObject({ feeMinor: 0, receivedMinor: 25000 });
  });
});

describe('инварианты и статусы', () => {
  it('send: обмениваемое + комиссия = сумме, комиссия не меньше процента и минимума', () => {
    const fee: TransferFee = { side: 'send', pct: '1.5', minMinor: 3000, fixedMinor: 700 };
    for (const t of [3701, 3702, 10_000, 99_999, 100_000, 1_234_567, 99_999_999_999]) {
      const r = q(t, fee, '1');
      expect(r.status, String(t)).toBe('ok');
      expect(r.receivedMinor! + r.feeMinor!, String(t)).toBe(t); // курс 1 → дойдёт = X
      expect(r.feeMinor!).toBeGreaterThanOrEqual(Math.max(3000, Math.ceil(r.receivedMinor! * 0.015)) + 700);
    }
  });

  it('комиссия ≥ суммы → fee_exceeds_amount', () => {
    expect(q(5000, send).status).toBe('fee_exceeds_amount');
    expect(q(100, { ...send, minMinor: null, fixedMinor: 200 }).status).toBe('fee_exceeds_amount');
    expect(q(1_000, { ...receive, fixedMinor: 901 }).status).toBe('fee_exceeds_amount');
    expect(q(1, { ...send, pct: null, minMinor: null }, '100').status).toBe('fee_exceeds_amount'); // дойдёт 0
  });

  it('результат больше 1e9 major → out_of_range', () => {
    const big = 100_000_000_000;
    expect(q(big, receive, '0.5').status).toBe('out_of_range');
    expect(q(big, null, '0.5').status).toBe('out_of_range');
    expect(q(big, { ...send, minMinor: null }, '0.5').status).toBe('out_of_range');
  });

  it('неизвестная комиссия — fee_unknown и сумма до вычета, не «дойдёт»', () => {
    expect(q(1_000_000, null)).toEqual({ status: 'fee_unknown', feeMinor: null, receivedMinor: null, beforeFeeMinor: 900900 });
  });

  it('отрицательная потеря не обнуляется', () => {
    expect(transferLoss(1_000_000, '1.11', 'divide', 910000)).toEqual({ lossMinor: -9100, lossPct: -1 });
  });

  it('отклонение от справочного больше 15%', () => {
    expect(isOffReference('1.15', '1')).toBe(false);
    expect(isOffReference('1.150001', '1')).toBe(true);
    expect(isOffReference('0.85', '1')).toBe(false);
    expect(isOffReference('0.9', '1.11')).toBe(true); // курс введён наоборот
  });

  it('свежесть: границы 3 и 30 дней', () => {
    expect(RATE_STALE_DAYS).toBe(3);
    expect(FEE_STALE_DAYS).toBe(30);
    expect(isStale('2026-12-24', '2026-12-27', RATE_STALE_DAYS)).toBe(false);
    expect(isStale('2026-12-23', '2026-12-27', RATE_STALE_DAYS)).toBe(true);
    expect(isStale('2026-11-27', '2026-12-27', FEE_STALE_DAYS)).toBe(false);
    expect(isStale('2026-11-26', '2026-12-27', FEE_STALE_DAYS)).toBe(true);
  });

  it('pickBest: только свежие ok без подозрительного курса и минимум два', () => {
    const c = (id: number, receivedMinor: number, p: Partial<Parameters<typeof pickBest>[0][number]> = {}) => ({
      id, status: 'ok', receivedMinor, stale: false, suspicious: false, ...p,
    });
    expect(pickBest([c(1, 100), c(2, 200)])).toBe(2);
    expect(pickBest([c(1, 100)])).toBeNull();
    expect(pickBest([c(1, 100), c(2, 200, { stale: true }), c(3, 300, { suspicious: true }), c(4, 400, { status: 'fee_unknown' })])).toBeNull();
    expect(pickBest([c(1, 100), c(2, 50), c(3, 300, { stale: true })])).toBe(1);
  });
});

describe('реестр направлений', () => {
  it('id уникальны, валюты только с 2 знаками, включено ровно одно направление', () => {
    const TWO_DECIMALS = ['KGS', 'RUB'];
    expect(new Set(CORRIDORS.map((c) => c.id)).size).toBe(CORRIDORS.length);
    for (const c of CORRIDORS) {
      expect(TWO_DECIMALS).toContain(c.from.ccy);
      expect(TWO_DECIMALS).toContain(c.to.ccy);
    }
    expect(enabledCorridors().map((c) => c.id)).toEqual(['KG_KGS-RU_RUB']);
    expect(corridorById('KG_KGS-RU_RUB')!.sources).toEqual(['manual']);
    expect(corridorById('нет')).toBeNull();
  });
});
