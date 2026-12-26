/**
 * transfers-common.ts — чистая логика экрана «Переводы» (без Preact): подписи
 * стран и валют, форма способа, тело POST/PATCH, порядок результатов.
 * Курс и процент уходят СТРОКАМИ, суммы комиссии — числами.
 */
import type { TransferCorridor, TransferOption, TransferQuoteItem, TransferFeeSide } from '../api';
import { amountError, fmtMinor, nameError, parseAmount } from '../fmt';
import { normDec } from './invest-common';

// новая страна в реестре сервера → подписи здесь; без подписи показывается код
const COUNTRY: Record<string, string> = { KG: 'Кыргызстан', RU: 'Россия' };
const CCY: Record<string, { many: string; of: string; one: string }> = {
  KGS: { many: 'сомы', of: 'сомов', one: 'сом' },
  RUB: { many: 'рубли', of: 'рублей', one: 'рубль' },
};

export const corridorTitle = (c: TransferCorridor): string =>
  `${COUNTRY[c.from.country] ?? c.from.country} → ${COUNTRY[c.to.country] ?? c.to.country} · ` +
  `${CCY[c.from.ccy]?.many ?? c.from.ccy} → ${CCY[c.to.ccy]?.many ?? c.to.ccy}`;

/** В чём задан курс: «сомов за 1 рубль». */
export function rateUnit(c: TransferCorridor): string {
  const [of, one] = c.rateOp === 'divide' ? [c.from.ccy, c.to.ccy] : [c.to.ccy, c.from.ccy];
  return `${CCY[of]?.of ?? of} за 1 ${CCY[one]?.one ?? one}`;
}

export type FeeMode = 'unknown' | 'none' | 'has';
export interface TransferForm {
  name: string;
  rate: string;
  rateOn: string;
  feeMode: FeeMode;
  side: TransferFeeSide;
  pct: string;
  min: string;
  fixed: string;
  checkedOn: string;
}

export const emptyTransferForm = (today: string): TransferForm => ({
  name: '', rate: '', rateOn: today, feeMode: 'unknown', side: 'send', pct: '', min: '', fixed: '', checkedOn: today,
});

const major = (minor: number | null): string => (minor === null ? '' : String(minor / 100));

export function formFromOption(o: TransferOption, today: string): TransferForm {
  const base = { ...emptyTransferForm(today), name: o.name, rate: o.rate.value ?? '', rateOn: o.rate.on ?? today };
  const f = o.fee;
  if (!f) return base;
  const zero = f.pct === null && f.min_minor === null && f.fixed_minor === null;
  return {
    ...base,
    feeMode: zero ? 'none' : 'has',
    side: f.side,
    pct: f.pct ?? '',
    min: major(f.min_minor),
    fixed: major(f.fixed_minor),
    checkedOn: f.checked_on,
  };
}

const dateError = (d: string, today: string, what: string): string | null =>
  !d || d < '2000-01-01' || d > today ? `${what}: дата от 2000-01-01 до сегодня` : null;

export function transferFormError(f: TransferForm, today: string): string | null {
  const n = nameError(f.name);
  if (n) return n;
  if (normDec(f.rate) === null) return 'Курс: число больше нуля, до 8 знаков после запятой';
  const d = dateError(f.rateOn, today, 'Курс проверен');
  if (d) return d;
  if (f.feeMode === 'unknown') return null;
  if (f.feeMode === 'has') {
    // пустая «есть комиссия» молча стала бы нулевой
    if (!f.pct.trim() && !f.min.trim() && !f.fixed.trim()) return 'Заполните комиссию или выберите «Без комиссии»';
    if (f.pct.trim()) {
      const p = normDec(f.pct);
      if (p === null || Number(p) >= 100) return 'Процент: больше 0 и меньше 100';
    }
    for (const v of [f.min, f.fixed])
      if (v.trim()) {
        const e = amountError(v);
        if (e) return e;
      }
  }
  return dateError(f.checkedOn, today, 'Комиссия проверена');
}

function feeBody(f: TransferForm) {
  if (f.feeMode === 'unknown') return null;
  const has = f.feeMode === 'has';
  const amount = (v: string) => (has && v.trim() ? parseAmount(v) : null);
  return {
    side: f.side,
    pct: has && f.pct.trim() ? normDec(f.pct) : null,
    min: amount(f.min),
    fixed: amount(f.fixed),
    checked_on: f.checkedOn,
  };
}

/** create: corridor + client_id (один на попытку); edit: без них. */
export function buildTransferBody(f: TransferForm, create?: { corridor: string; clientId: string }): Record<string, unknown> {
  return {
    name: f.name.trim(),
    rate: { source: 'manual', value: normDec(f.rate), on: f.rateOn },
    fee: feeBody(f),
    ...(create ? { corridor: create.corridor, client_id: create.clientId } : {}),
  };
}

/** Комиссия одной строкой для списка способов. */
export function feeSummary(o: TransferOption, c: TransferCorridor): string {
  const f = o.fee;
  if (!f) return 'комиссия не указана';
  const ccy = f.side === 'send' ? c.from.ccy : c.to.ccy;
  const parts = [
    f.pct !== null ? `${f.pct}%` : '',
    f.min_minor !== null ? `минимум ${fmtMinor(f.min_minor, ccy)}` : '',
    f.fixed_minor !== null ? `+ ${fmtMinor(f.fixed_minor, ccy)}` : '',
  ].filter(Boolean);
  if (!parts.length) return 'без комиссии';
  return `комиссия ${parts.join(', ')} ${f.side === 'send' ? 'при отправке' : 'из полученного'}`;
}

/** Сначала посчитанные по убыванию «дойдёт», затем остальные (с причиной) в прежнем порядке. */
export function sortQuotes(items: readonly TransferQuoteItem[]): TransferQuoteItem[] {
  const ok = items.filter((i) => i.status === 'ok').sort((a, b) => (b.received_minor ?? 0) - (a.received_minor ?? 0));
  return [...ok, ...items.filter((i) => i.status !== 'ok')];
}

export const STATUS_TEXT: Record<Exclude<TransferQuoteItem['status'], 'ok'>, string> = {
  fee_unknown: 'Комиссия не указана — в сравнении не участвует',
  fee_exceeds_amount: 'Комиссия не меньше суммы — ничего не дойдёт',
  out_of_range: 'Слишком большая сумма — не посчитать',
  rate_missing: 'Нет курса',
};
export const NOTE_TEXT: Record<TransferQuoteItem['notes'][number], string> = {
  rate_stale: 'Проверьте курс: ему больше 3 дней',
  rate_off: 'Проверьте курс: отличается от справочного больше чем на 15%',
  fee_stale: 'Проверьте комиссию: ей больше 30 дней',
};
