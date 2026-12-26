/**
 * tma/transfers.ts — REST «Переводы: сколько дойдёт» Mini App (T13a): способы
 * перевода пользователя и расчёт по введённой сумме. Только scoped(user.id);
 * user_id — никогда не вход клиента (zod strict); чужой id → 404. Сумма — в теле
 * POST (не в URL и не в логах) и не сохраняется. Курс — только ручной.
 */
import { z } from 'zod';
import type { Hono, Next } from 'hono';
import type { Env } from '../env';
import type { TransferOptionRow, UserRow } from '../db/repo';
import type { FxProvider } from '../fx/provider';
import { CORRIDORS, corridorById } from '../domain/corridors';
import { compareDecStr } from '../domain/decimal';
import { toMinor } from '../domain/money';
import { todayInTz } from '../bot/parse';
import { quoteTransfers, TRANSFER_DISCLAIMER } from '../services/transfers';
import {
  bad,
  dayInRange,
  dupResult,
  err,
  fail,
  fxGet,
  idOf,
  LIMITS,
  needProfile,
  notFound,
  okJson,
  repoOf,
  zAmount,
  zClientId,
  zDec,
  zIso,
  type TmaContext as C,
} from './common';

const zName = z.string().trim().min(1).max(LIMITS.maxName);
const zRate = z.object({ source: z.literal('manual'), value: zDec, on: zIso }).strict();
/** null — комиссия не указана; все три значения null с датой — подтверждённый ноль. */
const zFee = z
  .object({
    side: z.enum(['send', 'receive']),
    pct: zDec.refine((v) => compareDecStr(v, '100') < 0, 'процент меньше 100').nullable(),
    min: zAmount.nullable(),
    fixed: zAmount.nullable(),
    checked_on: zIso,
  })
  .strict()
  .nullable();

const createSchema = z
  .object({ corridor: z.string().max(40), name: zName, rate: zRate, fee: zFee, client_id: zClientId })
  .strict();
// corridor не меняется; rate и fee — только целым блоком (иначе минимум молча сменил бы валюту)
const patchSchema = z.object({ name: zName.optional(), rate: zRate.optional(), fee: zFee.optional() }).strict();
const quoteSchema = z.object({ corridor: z.string().max(40), amount: zAmount }).strict();

const rateCols = (r: z.infer<typeof zRate>) => ({ rate_source: r.source, manual_rate: r.value, rate_on: r.on });
const feeCols = (f: z.infer<typeof zFee>) => ({
  fee_side: f?.side ?? null,
  fee_pct: f?.pct ?? null,
  fee_min_minor: f && f.min !== null ? toMinor(f.min) : null,
  fee_fixed_minor: f && f.fixed !== null ? toMinor(f.fixed) : null,
  fee_checked_on: f?.checked_on ?? null,
});

const itemView = (o: TransferOptionRow) => ({
  id: o.id,
  corridor: o.corridor,
  name: o.name,
  rate: { source: o.rate_source, value: o.manual_rate, on: o.rate_on },
  fee:
    o.fee_side && o.fee_checked_on
      ? { side: o.fee_side, pct: o.fee_pct, min_minor: o.fee_min_minor, fixed_minor: o.fee_fixed_minor, checked_on: o.fee_checked_on }
      : null,
});

export function registerTmaTransfers(
  app: Hono<{ Bindings: Env; Variables: { tmaUser: UserRow } }>,
  tmaAuth: (c: C, next: Next) => Promise<Response | void>,
  fx: FxProvider,
): void {
  const wrap =
    (h: (c: C) => Promise<Response>) =>
    async (c: C) => {
      try {
        return await h(c);
      } catch (e) {
        const f = fail(e);
        if (!f) throw e;
        return c.json(f.body, f.status as 400);
      }
    };
  const invalid = (c: C) => c.json(bad('проверьте поля: направление, название, курс и комиссию').body, 400);
  const datesOk = (today: string, ...dates: (string | null | undefined)[]) => dates.every((d) => !d || dayInRange(d, today));
  const badDate = (c: C) => c.json(bad('дата: 2000-01-01 … сегодня').body, 400);

  app.get(
    '/api/tma/transfers',
    tmaAuth,
    wrap(async (c) => {
      await needProfile(c);
      const rows = await repoOf(c).listTransferOptions();
      return okJson(c, {
        corridors: CORRIDORS,
        items: rows.results.map(itemView),
        sources: [], // автокурсы банков — T13b
        limit: LIMITS.maxTransferOptions,
        disclaimer: TRANSFER_DISCLAIMER,
      });
    }),
  );

  app.post(
    '/api/tma/transfers/quote',
    tmaAuth,
    wrap(async (c) => {
      const p = await needProfile(c);
      const parsed = quoteSchema.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success) return c.json(bad('проверьте сумму и направление').body, 400);
      const corridor = corridorById(parsed.data.corridor);
      if (!corridor?.enabled) return c.json(bad('направление недоступно').body, 400);
      const amountMinor = toMinor(parsed.data.amount);
      if (amountMinor < 1) return c.json(bad('сумма слишком мала').body, 400);
      return okJson(c, await quoteTransfers(repoOf(c), corridor, amountMinor, fxGet(c, fx), todayInTz(p.timezone, new Date())));
    }),
  );

  app.post(
    '/api/tma/transfers',
    tmaAuth,
    wrap(async (c) => {
      const p = await needProfile(c);
      const parsed = createSchema.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success) return invalid(c);
      const b = parsed.data;
      if (!corridorById(b.corridor)?.enabled) return c.json(bad('направление недоступно').body, 400);
      if (!datesOk(todayInTz(p.timezone, new Date()), b.rate.on, b.fee?.checked_on)) return badDate(c);

      const repo = repoOf(c);
      const key = b.client_id ? `tma:${b.client_id}` : null;
      if (key) {
        const dup = await repo.findTransferOptionByKey(key);
        if (dup) return okJson(c, { id: dup.id, duplicate: true });
      }
      if ((await repo.countTransferOptions()) >= LIMITS.maxTransferOptions)
        return c.json(err('limit', `Максимум ${LIMITS.maxTransferOptions} способов перевода`, 409).body, 409);
      const r = await repo.addTransferOption({
        corridor: b.corridor,
        name: b.name,
        ...rateCols(b.rate),
        ...feeCols(b.fee),
        source_key: key,
      });
      if (r.meta.changes === 0) return dupResult(c, key ? await repo.findTransferOptionByKey(key) : null);
      return okJson(c, { id: Number(r.meta.last_row_id) }, 201);
    }),
  );

  app.patch(
    '/api/tma/transfers/:id',
    tmaAuth,
    wrap(async (c) => {
      const id = idOf(c);
      if (!id) return c.json(notFound().body, 404);
      const p = await needProfile(c);
      const parsed = patchSchema.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success || !Object.keys(parsed.data).length) return invalid(c);
      const b = parsed.data;
      if (!datesOk(todayInTz(p.timezone, new Date()), b.rate?.on, b.fee?.checked_on)) return badDate(c);
      const w = await repoOf(c).patchTransferOption(id, {
        ...(b.name !== undefined ? { name: b.name } : {}),
        ...(b.rate ? rateCols(b.rate) : {}),
        ...(b.fee !== undefined ? feeCols(b.fee) : {}),
      });
      if (w.meta.changes === 0) return c.json(notFound().body, 404);
      return okJson(c, { ok: true });
    }),
  );

  app.delete(
    '/api/tma/transfers/:id',
    tmaAuth,
    wrap(async (c) => {
      const id = idOf(c);
      if (!id) return c.json(notFound().body, 404);
      await needProfile(c);
      const w = await repoOf(c).deleteTransferOption(id);
      if (w.meta.changes === 0) return c.json(notFound().body, 404);
      return okJson(c, { ok: true });
    }),
  );
}
