/**
 * transfers-form.tsx — добавление и правка способа перевода (T13a).
 * POST/PATCH/DELETE /api/tma/transfers; client_id один на попытку формы.
 * Курс и комиссия уходят целыми блоками. «Не знаю» ≠ «Без комиссии».
 */
import { useState } from 'preact/hooks';
import { Send, Trash2 } from 'lucide-preact';
import { ApiError } from '../api';
import type { TransferCorridor, TransferOption, TransfersData } from '../api';
import type { ScreenProps } from '../app';
import { todayIso } from '../fmt';
import {
  cardCls,
  confirmCls,
  dangerBtnCls,
  ErrorView,
  errorView,
  Field,
  FormError,
  h1Cls,
  inputCls,
  Loading,
  mutedCls,
  primaryBtnCls,
  smDangerFillBtnCls,
  smGhostBtnCls,
  useData,
} from '../ui';
import {
  buildTransferBody,
  emptyTransferForm,
  formFromOption,
  rateUnit,
  transferFormError,
  type FeeMode,
  type TransferForm,
} from './transfers-common';

export function TransferFormScreen({ api, nav, onFatal, optionId }: ScreenProps & { optionId?: number }) {
  const q = useData(() => api.get<TransfersData>('/api/tma/transfers'), onFatal, []);
  if (q.loading) return <Loading />;
  if (q.error || !q.data) {
    const v = errorView(q.error);
    return <ErrorView title={v.title} text={v.text} onRetry={q.reload} />;
  }
  const option = q.data.items.find((o) => o.id === optionId);
  const corridor = q.data.corridors.find((c) => (option ? c.id === option.corridor : c.enabled));
  if ((optionId !== undefined && !option) || !corridor)
    return <ErrorView title="Способ не найден" text="Возможно, он уже удалён." />;
  return <FormView api={api} nav={nav} corridor={corridor} {...(option ? { option } : {})} />;
}

/** Ряд взаимоисключающих кнопок. */
function Choice<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  return (
    <div class="mb-3 flex gap-1.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          class={`min-w-0 flex-1 rounded-lg px-2 py-2 text-[13px] leading-tight transition ${
            v === value ? 'bg-sky-600 font-medium text-white' : 'bg-fill text-zinc-300 hover:bg-fill-2'
          }`}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function FormView({
  api,
  nav,
  corridor,
  option,
}: Pick<ScreenProps, 'api' | 'nav'> & { corridor: TransferCorridor; option?: TransferOption }) {
  const today = todayIso();
  const [f, setF] = useState<TransferForm>(() => (option ? formFromOption(option, today) : emptyTransferForm(today)));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [cid] = useState(() => crypto.randomUUID());

  const set = (patch: Partial<TransferForm>) => setF((s) => ({ ...s, ...patch }));
  // новое значение — значит проверено сегодня; дату можно поправить
  const setFee = (patch: Partial<TransferForm>) => set({ ...patch, checkedOn: today });
  const val = (e: Event) => (e.target as HTMLInputElement).value;
  const feeCcy = f.side === 'send' ? corridor.from.ccy : corridor.to.ccy;

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      nav.flash(done);
      nav.back();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Не удалось сохранить — проверьте соединение');
      setBusy(false);
    }
  };
  const submit = (ev: Event) => {
    ev.preventDefault();
    const bad = transferFormError(f, today);
    if (bad) return setErr(bad);
    void act(
      () =>
        option
          ? api.patch(`/api/tma/transfers/${option.id}`, buildTransferBody(f))
          : api.post('/api/tma/transfers', buildTransferBody(f, { corridor: corridor.id, clientId: cid })),
      option ? 'Способ обновлён' : 'Способ добавлен',
    );
    return undefined;
  };

  return (
    <>
      <h1 class={h1Cls}>
        <Send size={20} strokeWidth={1.5} class="text-sky-400" /> {option ? 'Способ перевода' : 'Новый способ'}
      </h1>
      <div class={cardCls}>
        <form onSubmit={submit}>
          <Field label="Название">
            <input class={inputCls} maxLength={60} placeholder="Как вам удобно" value={f.name} onInput={(e) => set({ name: val(e) })} />
          </Field>
          <Field label={`Курс: ${rateUnit(corridor)}`}>
            <input
              class={inputCls}
              inputMode="decimal"
              placeholder="0"
              value={f.rate}
              onInput={(e) => set({ rate: val(e), rateOn: today })}
            />
          </Field>
          <Field label="Когда проверен курс">
            <input class={inputCls} type="date" max={today} value={f.rateOn} onInput={(e) => set({ rateOn: val(e) })} />
          </Field>

          <span class="mb-1.5 block text-[13px] text-zinc-400">Комиссия</span>
          <Choice<FeeMode>
            value={f.feeMode}
            options={[
              ['unknown', 'Не знаю'],
              ['none', 'Без комиссии'],
              ['has', 'Есть комиссия'],
            ]}
            onChange={(feeMode) => setFee({ feeMode })}
          />
          {f.feeMode === 'unknown' && <p class={`${mutedCls} mb-3`}>Способ будет виден, но в сравнении не участвует.</p>}
          {f.feeMode === 'has' && (
            <>
              <span class="mb-1.5 block text-[13px] text-zinc-400">Где берут</span>
              <Choice
                value={f.side}
                options={[
                  ['send', `При отправке (${corridor.from.ccy})`],
                  ['receive', `Из полученного (${corridor.to.ccy})`],
                ]}
                // другая валюта — минимум и фикс вводятся заново
                onChange={(side) => side !== f.side && setFee({ side, min: '', fixed: '' })}
              />
              <Field label="Процент, %">
                <input class={inputCls} inputMode="decimal" placeholder="нет" value={f.pct} onInput={(e) => setFee({ pct: val(e) })} />
              </Field>
              <div class="flex gap-3">
                <Field label={`Минимум (${feeCcy})`}>
                  <input class={inputCls} inputMode="decimal" placeholder="нет" value={f.min} onInput={(e) => setFee({ min: val(e) })} />
                </Field>
                <Field label={`Фиксированная часть (${feeCcy})`}>
                  <input class={inputCls} inputMode="decimal" placeholder="нет" value={f.fixed} onInput={(e) => setFee({ fixed: val(e) })} />
                </Field>
              </div>
            </>
          )}
          {f.feeMode !== 'unknown' && (
            <Field label="Когда проверена комиссия">
              <input class={inputCls} type="date" max={today} value={f.checkedOn} onInput={(e) => set({ checkedOn: val(e) })} />
            </Field>
          )}

          <FormError msg={err} />
          <button type="submit" class={primaryBtnCls} disabled={busy}>
            {busy ? 'Сохраняю…' : option ? 'Сохранить' : 'Добавить'}
          </button>
        </form>
      </div>

      {option &&
        (confirmDel ? (
          <div class={confirmCls}>
            <p class="mb-2 text-sm text-zinc-100">Удалить «{option.name}»?</p>
            <div class="flex gap-2">
              <button
                type="button"
                class={smDangerFillBtnCls}
                disabled={busy}
                onClick={() => void act(() => api.del(`/api/tma/transfers/${option.id}`), 'Способ удалён')}
              >
                Да, удалить
              </button>
              <button type="button" class={smGhostBtnCls} onClick={() => setConfirmDel(false)}>
                Отмена
              </button>
            </div>
          </div>
        ) : (
          <button type="button" class={`${dangerBtnCls} mt-3`} disabled={busy} onClick={() => setConfirmDel(true)}>
            <Trash2 size={16} strokeWidth={1.5} /> Удалить способ
          </button>
        ))}
    </>
  );
}
