/**
 * transfers.tsx — «Переводы: сколько дойдёт» (T13a): способы перевода
 * пользователя и расчёт по сумме списания. GET /api/tma/transfers,
 * POST /api/tma/transfers/quote. Сумма нигде не сохраняется на сервере.
 */
import { useEffect, useState } from 'preact/hooks';
import { Pencil, Plus, Send } from 'lucide-preact';
import { ApiError } from '../api';
import type { TransferCorridor, TransferOption, TransferQuote, TransferQuoteItem, TransfersData } from '../api';
import type { ScreenProps } from '../app';
import { amountError, fmtDay, fmtMinor, fmtPct, parseAmount } from '../fmt';
import {
  cardCls,
  ErrorView,
  errorView,
  Field,
  FormError,
  inputCls,
  Loading,
  mutedCls,
  primaryBtnCls,
  rowBtnCls,
  rowCls,
  smBtnCls,
  useData,
} from '../ui';
import { corridorTitle, feeSummary, NOTE_TEXT, rateUnit, sortQuotes, STATUS_TEXT } from './transfers-common';

/** Только в памяти вкладки: вернувшись из формы, не вводить сумму заново. */
let lastAmount = '';

export function TransfersScreen({ api, nav, onFatal }: ScreenProps) {
  const q = useData(() => api.get<TransfersData>('/api/tma/transfers'), onFatal, []);
  if (q.loading) return <Loading />;
  if (q.error || !q.data) {
    const v = errorView(q.error);
    return <ErrorView title={v.title} text={v.text} onRetry={q.reload} />;
  }
  const corridor = q.data.corridors.find((c) => c.enabled);
  if (!corridor) return <ErrorView title="Переводы недоступны" text="Сейчас нет доступных направлений." />;
  return <TransfersView api={api} nav={nav} data={q.data} corridor={corridor} />;
}

function TransfersView({
  api,
  nav,
  data,
  corridor,
}: Pick<ScreenProps, 'api' | 'nav'> & { data: TransfersData; corridor: TransferCorridor }) {
  const items = data.items.filter((o) => o.corridor === corridor.id);
  const [amount, setAmount] = useState(lastAmount);
  const [quote, setQuote] = useState<TransferQuote | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (raw: string) => {
    const bad = amountError(raw);
    if (bad) return setErr(bad);
    lastAmount = raw;
    setBusy(true);
    setErr(null);
    try {
      setQuote(await api.post<TransferQuote>('/api/tma/transfers/quote', { corridor: corridor.id, amount: parseAmount(raw) }));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Не удалось посчитать — проверьте соединение');
    }
    setBusy(false);
    return undefined;
  };
  useEffect(() => {
    if (lastAmount && items.length) void run(lastAmount);
  }, []);

  // результат показываем, только пока он соответствует сумме в поле
  const shown = quote && Math.round((parseAmount(amount) ?? 0) * 100) === quote.amount_minor ? quote : null;
  const byId = new Map(items.map((o) => [o.id, o]));
  const edit = (id: number) => nav.push({ id: 'transfer-form', optionId: id });

  return (
    <>
      <div class="mb-2 flex items-center justify-between gap-2">
        <h1 class="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <Send size={20} strokeWidth={1.5} class="text-sky-400" /> Переводы
        </h1>
        {items.length > 0 && data.items.length < data.limit && (
          <button type="button" class={smBtnCls} onClick={() => nav.push({ id: 'transfer-form' })}>
            <Plus size={14} strokeWidth={1.5} /> Способ
          </button>
        )}
      </div>
      <p class={`${mutedCls} mb-4`}>{corridorTitle(corridor)}</p>

      {items.length === 0 ? (
        <div class={cardCls}>
          <p class={`${mutedCls} mb-3`}>
            Добавьте свои способы перевода — название, курс и комиссию. Затем введите сумму и сравните, сколько дойдёт.
          </p>
          <button type="button" class={primaryBtnCls} onClick={() => nav.push({ id: 'transfer-form' })}>
            <Plus size={16} strokeWidth={1.5} /> Добавить способ
          </button>
        </div>
      ) : (
        <form
          class={cardCls}
          onSubmit={(e) => {
            e.preventDefault();
            void run(amount);
          }}
        >
          <Field label={`Сколько всего спишут (${corridor.from.ccy})`}>
            <input
              class={inputCls}
              inputMode="decimal"
              placeholder="10 000"
              value={amount}
              onInput={(e) => {
                setAmount((e.target as HTMLInputElement).value);
                setErr(null);
              }}
            />
          </Field>
          <FormError msg={err} />
          <button type="submit" class={primaryBtnCls} disabled={busy}>
            {busy ? 'Считаю…' : 'Посчитать'}
          </button>
        </form>
      )}

      {shown && (
        <p class={`${mutedCls} mt-3`}>
          {shown.reference
            ? `Справочный курс, около ${shown.reference.rate} ${rateUnit(corridor)}` +
              (shown.reference.as_of ? ` · ${fmtDay(shown.reference.as_of)}` : '') +
              (shown.reference.stale ? ' · может быть устаревшим' : '')
            : 'Справочный курс сейчас недоступен — потерю посчитать не из чего.'}
        </p>
      )}

      {shown
        ? sortQuotes(shown.items).map((r) => {
            const o = byId.get(r.id);
            return o ? <ResultCard key={r.id} o={o} r={r} corridor={corridor} onEdit={() => edit(o.id)} /> : null;
          })
        : items.map((o) => (
            <div key={o.id} class={`${cardCls} mt-2`}>
              <CardHead name={o.name} onEdit={() => edit(o.id)} />
              <p class={mutedCls}>
                {o.rate.value} {rateUnit(corridor)}
                {o.rate.on ? ` · проверен ${fmtDay(o.rate.on)}` : ''}
              </p>
              <p class={mutedCls}>{feeSummary(o, corridor)}</p>
            </div>
          ))}

      <p class={`${mutedCls} mt-4`}>{data.disclaimer}</p>
    </>
  );
}

function CardHead({ name, best, onEdit }: { name: string; best?: boolean; onEdit: () => void }) {
  return (
    <div class={rowCls}>
      <span class="flex min-w-0 items-center gap-2">
        <span class="min-w-0 break-words text-[15px] font-medium text-zinc-100">{name}</span>
        {best && <span class="flex-none rounded-full border border-line bg-fill px-2 py-0.5 text-[12px] text-emerald-400">лучший</span>}
      </span>
      <button type="button" class={`${rowBtnCls} flex-none`} aria-label={`Изменить: ${name}`} onClick={onEdit}>
        <Pencil size={15} strokeWidth={1.5} />
      </button>
    </div>
  );
}

function ResultCard({
  o,
  r,
  corridor,
  onEdit,
}: {
  o: TransferOption;
  r: TransferQuoteItem;
  corridor: TransferCorridor;
  onEdit: () => void;
}) {
  const to = corridor.to.ccy;
  return (
    <div class={`${cardCls} mt-2`}>
      <CardHead name={o.name} best={r.best} onEdit={onEdit} />
      {r.status === 'ok' && r.received_minor !== null ? (
        <>
          <p class="mt-1">
            <span class="text-2xl font-semibold tabular-nums">{fmtMinor(r.received_minor, to)}</span>{' '}
            <span class={mutedCls}>дойдёт</span>
          </p>
          <p class={mutedCls}>
            {r.fee_minor && r.fee_ccy ? `Комиссия ${fmtMinor(r.fee_minor, r.fee_ccy)}` : 'Без комиссии'} · курс {r.rate}
          </p>
          {r.loss_minor !== null && r.loss_pct !== null && (
            <p class={mutedCls}>
              {r.loss_minor >= 0
                ? `Потеря к справочному: ${fmtMinor(r.loss_minor, to)} (${fmtPct(r.loss_pct / 100)})`
                : `Выгоднее справочного на ${fmtMinor(-r.loss_minor, to)}`}
            </p>
          )}
        </>
      ) : (
        <>
          <p class="mt-1 text-[14px] text-amber-400">{r.status !== 'ok' && STATUS_TEXT[r.status]}</p>
          {r.before_fee_minor !== null && <p class={mutedCls}>До вычета комиссии: {fmtMinor(r.before_fee_minor, to)}</p>}
        </>
      )}
      {r.notes.map((n) => (
        <p key={n} class="mt-1 text-[13px] text-amber-400">
          {NOTE_TEXT[n]}
        </p>
      ))}
    </div>
  );
}
