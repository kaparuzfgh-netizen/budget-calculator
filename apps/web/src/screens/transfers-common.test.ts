import { describe, expect, it } from 'vitest';
import type { TransferCorridor, TransferOption, TransferQuoteItem } from '../api';
import {
  buildTransferBody,
  corridorTitle,
  emptyTransferForm,
  feeSummary,
  formFromOption,
  rateUnit,
  sortQuotes,
  transferFormError,
} from './transfers-common';

const TODAY = '2026-12-27';
const corridor: TransferCorridor = {
  id: 'KG_KGS-RU_RUB', from: { country: 'KG', ccy: 'KGS' }, to: { country: 'RU', ccy: 'RUB' }, enabled: true, rateOp: 'divide',
};
const form = { ...emptyTransferForm(TODAY), name: ' Мой способ ', rate: '1,11' };
const has = { ...form, feeMode: 'has' as const, pct: '1', min: '50', checkedOn: '2026-12-20' };

describe('transfers-common', () => {
  it('подписи направления и курса', () => {
    expect(corridorTitle(corridor)).toBe('Кыргызстан → Россия · сомы → рубли');
    expect(rateUnit(corridor)).toBe('сомов за 1 рубль');
    expect(rateUnit({ ...corridor, rateOp: 'multiply' })).toBe('рублей за 1 сом');
  });

  it('три режима комиссии дают верное тело; курс — строкой, суммы — числами', () => {
    expect(buildTransferBody(form).fee).toBeNull();
    expect(buildTransferBody({ ...has, feeMode: 'none' }).fee).toEqual({ side: 'send', pct: null, min: null, fixed: null, checked_on: '2026-12-20' });
    const b = buildTransferBody(has);
    expect(b.fee).toEqual({ side: 'send', pct: '1', min: 50, fixed: null, checked_on: '2026-12-20' });
    expect(b.rate).toEqual({ source: 'manual', value: '1.11', on: TODAY });
    expect(b.name).toBe('Мой способ');
  });

  it('client_id и corridor — только при создании и те же при повторе', () => {
    const create = { corridor: corridor.id, clientId: 'cid-1' };
    expect(buildTransferBody(form, create)).toMatchObject({ corridor: corridor.id, client_id: 'cid-1' });
    expect(buildTransferBody(form, create)).toEqual(buildTransferBody(form, create));
    const edit = buildTransferBody(form);
    expect('client_id' in edit).toBe(false);
    expect('corridor' in edit).toBe(false);
  });

  it('валидация', () => {
    expect(transferFormError(form, TODAY)).toBeNull();
    expect(transferFormError(has, TODAY)).toBeNull();
    expect(transferFormError({ ...form, rate: '0' }, TODAY)).toMatch(/Курс/);
    expect(transferFormError({ ...form, rateOn: '2027-01-01' }, TODAY)).toMatch(/дата/);
    expect(transferFormError({ ...has, pct: '', min: '' }, TODAY)).toMatch(/Без комиссии/);
    expect(transferFormError({ ...has, pct: '100' }, TODAY)).toMatch(/Процент/);
    expect(transferFormError({ ...has, checkedOn: '' }, TODAY)).toMatch(/Комиссия проверена/);
  });

  it('правка: три состояния комиссии восстанавливаются из ответа', () => {
    const o: TransferOption = { id: 1, corridor: corridor.id, name: 'A', rate: { source: 'manual', value: '1.11', on: '2026-12-01' }, fee: null };
    expect(formFromOption(o, TODAY)).toMatchObject({ feeMode: 'unknown', rate: '1.11', rateOn: '2026-12-01' });
    const fee = { side: 'receive' as const, pct: null, min_minor: null, fixed_minor: null, checked_on: '2026-12-02' };
    expect(formFromOption({ ...o, fee }, TODAY)).toMatchObject({ feeMode: 'none', side: 'receive', checkedOn: '2026-12-02' });
    expect(formFromOption({ ...o, fee: { ...fee, min_minor: 5050 } }, TODAY)).toMatchObject({ feeMode: 'has', min: '50.5' });
    expect(feeSummary(o, corridor)).toBe('комиссия не указана');
    expect(feeSummary({ ...o, fee }, corridor)).toBe('без комиссии');
  });

  it('порядок результатов: по убыванию «дойдёт», остальные — в конце', () => {
    const item = (id: number, status: TransferQuoteItem['status'], received: number | null) =>
      ({ id, status, received_minor: received }) as TransferQuoteItem;
    const out = sortQuotes([item(1, 'fee_unknown', null), item(2, 'ok', 100), item(3, 'fee_exceeds_amount', null), item(4, 'ok', 200)]);
    expect(out.map((i) => i.id)).toEqual([4, 2, 1, 3]);
  });
});
