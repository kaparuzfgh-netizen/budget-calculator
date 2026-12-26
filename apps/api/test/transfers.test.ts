/**
 * transfers.test.ts — T13a «Переводы: сколько дойдёт»: шифрование at rest,
 * изоляция tenant («A не видит B»), сервис расчёта, REST Mini App,
 * идемпотентность, лимит, экспорт, очистка, household.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { encryptBackfill, scoped } from '../src/db/repo';
import { FIELDS } from '../src/db/crypto';
import { quoteTransfers } from '../src/services/transfers';
import { corridorById } from '../src/domain/corridors';
import { FxUnavailable, type FxProvider } from '../src/fx/provider';
import { createRouter } from '../src/http/router';
import { signJwt } from '../src/tma/auth';
import { accessRepo } from '../src/db/repo';
import { householdSummary } from '../src/services/household';
import type { FxResult } from '../src/fx/service';

beforeAll(() => applyD1Migrations(env.DB, env.TEST_MIGRATIONS));
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM fx_rates').run();
  for (const t of ['transfer_options', 'household_members', 'households', 'profiles', 'users'])
    await env.DB.prepare(`DELETE FROM ${t}`).run();
});

async function user(tgId: number) {
  await env.DB.prepare("INSERT INTO users (telegram_id, role) VALUES (?, 'member')").bind(tgId).run();
  return Number((await env.DB.prepare('SELECT id FROM users WHERE telegram_id=?').bind(tgId).first<{ id: number }>())!.id);
}
const row = {
  corridor: 'KG_KGS-RU_RUB', name: 'Мой способ', rate_source: 'manual', manual_rate: '1.11', rate_on: '2026-12-27',
  fee_side: 'send' as const, fee_pct: '1', fee_min_minor: 5000, fee_fixed_minor: 100, fee_checked_on: '2026-12-27',
};

describe('transfer_options: шифрование', () => {
  it('сырой SELECT — все поля FIELDS с enc1:, чтение возвращает значения', async () => {
    const uid = await user(1);
    await scoped(env.DB, uid).addTransferOption(row);
    const raw = await env.DB.prepare('SELECT * FROM transfer_options').first<Record<string, unknown>>();
    const cols = Object.keys(FIELDS.transfer_options!);
    expect(cols.sort()).toEqual(['fee_fixed_minor', 'fee_min_minor', 'fee_pct', 'manual_rate', 'name', 'rate_source']);
    for (const k of cols) expect(String(raw![k]), k).toMatch(/^enc1:/);
    expect((await scoped(env.DB, uid).listTransferOptions()).results[0]).toMatchObject(row);
  });

  it('encryptBackfill подхватывает таблицу', async () => {
    const uid = await user(2);
    await env.DB.prepare(
      "INSERT INTO transfer_options (user_id, corridor, name, rate_source, manual_rate, fee_min_minor) VALUES (?, 'KG_KGS-RU_RUB', 'Plain', 'manual', '1.2', 500)",
    ).bind(uid).run();
    expect(await encryptBackfill(env.DB)).toBeGreaterThan(0);
    const raw = await env.DB.prepare('SELECT * FROM transfer_options').first<Record<string, unknown>>();
    for (const k of ['name', 'rate_source', 'manual_rate', 'fee_min_minor']) expect(String(raw![k]), k).toMatch(/^enc1:/);
    expect((await scoped(env.DB, uid).listTransferOptions()).results[0]).toMatchObject({ name: 'Plain', fee_min_minor: 500 });
  });
});

describe('transfer_options: A не видит B (repo)', () => {
  it('чтение/правка/удаление по чужому id — пусто; source_key независим', async () => {
    const a = await user(10);
    const b = await user(11);
    const rb = scoped(env.DB, b);
    const idB = Number((await rb.addTransferOption({ ...row, source_key: 'tma:k' })).meta.last_row_id);
    const ra = scoped(env.DB, a);
    expect((await ra.listTransferOptions()).results).toHaveLength(0);
    expect(await ra.getTransferOption(idB)).toBeNull();
    expect(await ra.findTransferOptionByKey('tma:k')).toBeNull();
    expect((await ra.patchTransferOption(idB, { name: 'x' })).meta.changes).toBe(0);
    expect((await ra.deleteTransferOption(idB)).meta.changes).toBe(0);
    expect(await ra.countTransferOptions()).toBe(0);
    expect((await rb.getTransferOption(idB))!.name).toBe('Мой способ');
    expect((await ra.addTransferOption({ ...row, source_key: 'tma:k' })).meta.changes).toBe(1);
    expect((await ra.addTransferOption({ ...row, source_key: 'tma:k' })).meta.changes).toBe(0);
  });
});

describe('экспорт и очистка данных', () => {
  it('schema_version 11: только свои варианты, без source_key; очистка A не трогает B', async () => {
    const a = await user(20);
    const b = await user(21);
    await scoped(env.DB, a).addTransferOption({ ...row, name: 'A-способ', source_key: 'tma:a' });
    await scoped(env.DB, b).addTransferOption({ ...row, name: 'B-способ', source_key: 'tma:b' });
    const ex = await scoped(env.DB, a).exportUserData();
    expect(ex.schema_version).toBe(11);
    expect(ex.transfer_options.map((o) => o.name)).toEqual(['A-способ']);
    expect(ex.transfer_options[0]).toMatchObject({ manual_rate: '1.11', fee_min_minor: 5000 });
    expect('source_key' in ex.transfer_options[0]!).toBe(false);
    expect(JSON.stringify(ex)).not.toContain('B-способ');

    await scoped(env.DB, a).deleteAllUserData();
    expect(await scoped(env.DB, a).countTransferOptions()).toBe(0);
    expect(await scoped(env.DB, b).countTransferOptions()).toBe(1);
  });
});

const corridor = corridorById('KG_KGS-RU_RUB')!;
// 106.6 KGS и 100 RUB за доллар → справочный 1.066 сома за рубль
const fxOk = async (): Promise<FxResult> => ({ perUsd: { USD: 1, KGS: 106.6, RUB: 100 }, asOf: '2026-12-27', stale: false });
const fxDown = async (): Promise<FxResult> => {
  throw new FxUnavailable('нет', 'KGS');
};
const TODAY = '2026-12-27';
const base = { ...row, fee_fixed_minor: null };

describe('quoteTransfers', () => {
  it('эталон: дойдёт, потеря от справочного, лучший из двух', async () => {
    const repo = scoped(env.DB, await user(30));
    await repo.addTransferOption(base);
    await repo.addTransferOption({ ...base, name: 'из полученного', fee_side: 'receive', fee_min_minor: null });
    const q = await quoteTransfers(repo, corridor, 1_000_000, fxOk, TODAY);
    expect(q.reference).toEqual({ rate: '1.066', as_of: '2026-12-27', stale: false });
    expect(q.items[0]).toMatchObject({
      status: 'ok', fee_minor: 9901, fee_ccy: 'KGS', received_minor: 891981, loss_minor: 46105, loss_pct: 4.9, notes: [], best: true,
    });
    expect(q.items[1]).toMatchObject({ status: 'ok', fee_minor: 9009, fee_ccy: 'RUB', received_minor: 891891, best: false });
  });

  it('неизвестная и устаревшая комиссия, старый и подозрительный курс — без «лучший»', async () => {
    const repo = scoped(env.DB, await user(31));
    await repo.addTransferOption(base);
    await repo.addTransferOption({ ...base, fee_side: null, fee_pct: null, fee_min_minor: null, fee_checked_on: null });
    await repo.addTransferOption({ ...base, fee_pct: null, fee_min_minor: null, fee_checked_on: '2026-11-01' });
    await repo.addTransferOption({ ...base, rate_on: '2026-12-01' });
    await repo.addTransferOption({ ...base, manual_rate: '0.9' });
    const q = await quoteTransfers(repo, corridor, 1_000_000, fxOk, TODAY);
    expect(q.items.map((i) => [i.status, i.notes])).toEqual([
      ['ok', []],
      ['fee_unknown', []],
      ['ok', ['fee_stale']],
      ['ok', ['rate_stale']],
      ['ok', ['rate_off']],
    ]);
    expect(q.items[1]).toMatchObject({ received_minor: null, before_fee_minor: 900900, loss_minor: null });
    expect(q.items.some((i) => i.best)).toBe(false); // сравнимый только один
  });

  it('нулевая подтверждённая комиссия участвует; один плохой вариант не ломает остальные', async () => {
    const repo = scoped(env.DB, await user(32));
    await repo.addTransferOption({ ...base, fee_pct: null, fee_min_minor: null });
    await repo.addTransferOption(base);
    await repo.addTransferOption({ ...base, fee_fixed_minor: 2_000_000 });
    const q = await quoteTransfers(repo, corridor, 1_000_000, fxOk, TODAY);
    expect(q.items[0]).toMatchObject({ fee_minor: 0, received_minor: 900900, best: true });
    expect(q.items[2]).toMatchObject({ status: 'fee_exceeds_amount', received_minor: null, fee_minor: null, fee_ccy: null });
  });

  it('сбой FX: «дойдёт» есть, reference null, потери нет', async () => {
    const repo = scoped(env.DB, await user(33));
    await repo.addTransferOption(base);
    const q = await quoteTransfers(repo, corridor, 1_000_000, fxDown, TODAY);
    expect(q.reference).toBeNull();
    expect(q.items[0]).toMatchObject({ status: 'ok', received_minor: 891981, loss_minor: null, loss_pct: null });
  });
});

// ── REST ──

const JWT_SECRET = 'transfers-secret';
const fx: FxProvider = { latest: async () => ({ perUsd: { USD: 1, KGS: 106.6, RUB: 100 }, asOf: '2026-12-27' }) };
const deadFx: FxProvider = {
  latest: async () => {
    throw new FxUnavailable('нет', 'KGS');
  },
};
const tenv = () => ({ ...env, JWT_SECRET, TELEGRAM_BOT_TOKEN: 't', TELEGRAM_WEBHOOK_SECRET: 's' }) as typeof env;
const app = createRouter({ fx });

const api = (path: string, opts: { method?: string; token?: string; body?: unknown; router?: typeof app } = {}) =>
  (opts.router ?? app).fetch(
    new Request(`https://t${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.method && opts.method !== 'GET' && opts.body !== undefined ? JSON.stringify(opts.body) : null,
    }),
    tenv(),
  );

async function member(tgId: number, onboarded = true) {
  const uid = await user(tgId);
  if (onboarded)
    await scoped(env.DB, uid).upsertProfile({
      base_currency: 'USD', income_currency: 'USD', living_currency: 'KGS', timezone: 'UTC',
      income_minor: 100000, living_cap_minor: 6000000, weekly_budget_minor: 1384615,
      bonus_prepay_share: 0, bonus_dca_share: 0, onboarded_at: 'x',
    });
  return { uid, token: await signJwt({ tg_id: tgId }, JWT_SECRET, 3600) };
}

/** Сегодня (таймзона тестового профиля — UTC): даты «свежие» независимо от дня запуска. */
const today = () => new Date().toISOString().slice(0, 10);
const fee = () => ({ side: 'send', pct: '1', min: 50, fixed: null, checked_on: today() });
const body = (patch: Record<string, unknown> = {}) => ({
  corridor: corridor.id,
  name: 'Мой способ',
  rate: { source: 'manual', value: '1,11', on: today() },
  fee: fee(),
  ...patch,
});
const post = (token: string, b: unknown) => api('/api/tma/transfers', { method: 'POST', token, body: b });
const patch = (token: string, id: number, b: unknown) => api(`/api/tma/transfers/${id}`, { method: 'PATCH', token, body: b });
const quote = async (token: string, router?: typeof app) => {
  const r = await api('/api/tma/transfers/quote', { method: 'POST', token, body: { corridor: corridor.id, amount: 10000 }, ...(router ? { router } : {}) });
  expect(r.status).toBe(200);
  return (await r.json()) as Awaited<ReturnType<typeof quoteTransfers>>;
};
interface List {
  items: { id: number; name: string; rate: { source: string; value: string; on: string }; fee: Record<string, unknown> | null }[];
  corridors: { id: string }[];
  sources: unknown[];
  limit: number;
  disclaimer: string;
}
const list = async (token: string) => (await (await api('/api/tma/transfers', { token })).json()) as List;
const idOfRes = async (r: Response) => ((await r.json()) as { id: number }).id;
const code = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;

const ROUTES = [
  ['GET', '/api/tma/transfers'],
  ['POST', '/api/tma/transfers'],
  ['PATCH', '/api/tma/transfers/1'],
  ['DELETE', '/api/tma/transfers/1'],
  ['POST', '/api/tma/transfers/quote'],
] as const;

describe('/api/tma/transfers — доступ и валидация', () => {
  it('401 без JWT и с битым; 403 без онбординга — все маршруты', async () => {
    const { token } = await member(100, false);
    for (const [method, path] of ROUTES) {
      expect((await api(path, { method, body: {} })).status, `${method} ${path}`).toBe(401);
      expect((await api(path, { method, body: {}, token: 'bad.jwt.token' })).status, `${method} ${path}`).toBe(401);
      expect((await api(path, { method, body: {}, token })).status, `${method} ${path}`).toBe(403);
    }
  });

  it('создание → список: курс нормализован, минимум в minor units, шифрование', async () => {
    const { token } = await member(101);
    expect((await post(token, body())).status).toBe(201);
    const l = await list(token);
    expect(l.items[0]).toMatchObject({
      name: 'Мой способ',
      rate: { source: 'manual', value: '1.11', on: today() },
      fee: { side: 'send', pct: '1', min_minor: 5000, fixed_minor: null, checked_on: today() },
    });
    expect(l.corridors.map((c) => c.id)).toEqual([corridor.id]);
    expect(l.sources).toEqual([]);
    expect(l.limit).toBe(20);
    expect(l.disclaimer).toContain('не рекомендация');
    const raw = await env.DB.prepare('SELECT name, rate_source, manual_rate, fee_pct, fee_min_minor FROM transfer_options').first<Record<string, unknown>>();
    for (const [k, v] of Object.entries(raw!)) expect(String(v), k).toMatch(/^enc1:/);
  });

  it('неверный ввод → 400 и ничего не записано', async () => {
    const { token } = await member(102);
    const cases: Record<string, unknown>[] = [
      body({ fee: { ...fee(), checked_on: undefined } }), // fee без даты
      body({ fee: { ...fee(), pct: '0' } }),
      body({ fee: { ...fee(), pct: '100' } }),
      body({ fee: { ...fee(), min: -1 } }),
      body({ fee: { side: 'send', checked_on: today() } }),
      body({ fee: undefined }),
      body({ rate: { source: 'bank:mbank' } }),
      body({ rate: { source: 'bank:mbank', value: '1.1', on: today() } }),
      body({ rate: { source: 'manual', value: 1.11, on: today() } }),
      body({ rate: { source: 'manual', value: '1.11', on: '2999-01-01' } }),
      body({ fee: { ...fee(), checked_on: '1999-12-31' } }),
      body({ corridor: 'XX_AAA-YY_BBB' }),
      body({ name: ' ' }),
      body({ user_id: 1 }),
    ];
    for (const c of cases) expect((await post(token, c)).status, JSON.stringify(c)).toBe(400);
    expect((await list(token)).items).toHaveLength(0);
    for (const b of [{ corridor: 'нет', amount: 100 }, { corridor: corridor.id, amount: 0 }, { corridor: corridor.id, amount: 0.001 }, { corridor: corridor.id, amount: 2e9 }, { corridor: corridor.id, amount: 10, user_id: 1 }])
      expect((await api('/api/tma/transfers/quote', { method: 'POST', token, body: b })).status, JSON.stringify(b)).toBe(400);
  });

  it('PATCH: блоки целиком, fee:null сбрасывает комиссию, corridor не меняется; DELETE', async () => {
    const { token } = await member(103);
    const id = await idOfRes(await post(token, body()));
    for (const b of [{}, { corridor: corridor.id }, { rate: { value: '1.2' } }, { fee: { side: 'receive' } }, { user_id: 1, name: 'x' }])
      expect((await patch(token, id, b)).status, JSON.stringify(b)).toBe(400);
    expect((await patch(token, id, { name: 'Другое имя' })).status).toBe(200);
    expect((await list(token)).items[0]).toMatchObject({ name: 'Другое имя', fee: { side: 'send', min_minor: 5000 } });
    expect((await patch(token, id, { fee: { side: 'receive', pct: null, min: null, fixed: null, checked_on: today() } })).status).toBe(200);
    expect((await list(token)).items[0]!.fee).toMatchObject({ side: 'receive', pct: null, min_minor: null });
    expect((await quote(token)).items[0]).toMatchObject({ status: 'ok', fee_minor: 0 });
    expect((await patch(token, id, { fee: null })).status).toBe(200);
    expect((await list(token)).items[0]!.fee).toBeNull();
    expect((await quote(token)).items[0]).toMatchObject({ status: 'fee_unknown', best: false });
    expect((await api(`/api/tma/transfers/${id}`, { method: 'DELETE', token })).status).toBe(200);
    expect((await api(`/api/tma/transfers/${id}`, { method: 'DELETE', token })).status).toBe(404);
    expect((await patch(token, id, { name: 'x' })).status).toBe(404);
  });

  it('/quote: эталон и лучший; сбой FX → 200 с «дойдёт» и reference:null', async () => {
    const { token } = await member(104);
    await post(token, body());
    await post(token, body({ fee: { side: 'receive', pct: '1', min: null, fixed: null, checked_on: today() } }));
    const q = await quote(token);
    expect(q.amount_minor).toBe(1_000_000);
    expect(q.reference!.rate).toBe('1.066');
    expect(q.items.map((i) => [i.received_minor, i.best])).toEqual([[891981, true], [891891, false]]);
    await env.DB.prepare('DELETE FROM fx_rates').run();
    const down = await quote(token, createRouter({ fx: deadFx }));
    expect(down.reference).toBeNull();
    expect(down.items[0]).toMatchObject({ received_minor: 891981, loss_minor: null });
  });
});

describe('/api/tma/transfers — идемпотентность и лимит', () => {
  it('один client_id → одна строка, повтор 200 duplicate; у A и B — две строки', async () => {
    const a = await member(110);
    const b = await member(111);
    const r1 = await post(a.token, body({ client_id: 'c1' }));
    expect(r1.status).toBe(201);
    const id = await idOfRes(r1);
    const r2 = await post(a.token, body({ client_id: 'c1' }));
    expect(r2.status).toBe(200);
    expect(await r2.json()).toEqual({ id, duplicate: true });
    expect((await post(b.token, body({ client_id: 'c1' }))).status).toBe(201);
    expect((await list(a.token)).items).toHaveLength(1);
    expect((await list(b.token)).items).toHaveLength(1);
  });

  it('21-й вариант → 409 limit', async () => {
    const { uid, token } = await member(112);
    for (let i = 0; i < 20; i++) await scoped(env.DB, uid).addTransferOption(row);
    const r = await post(token, body());
    expect(r.status).toBe(409);
    expect(await code(r)).toBe('limit');
  });
});

describe('/api/tma/transfers — A не видит B', () => {
  it('GET и /quote без чужого; PATCH/DELETE по id B → 404, строка B та же', async () => {
    const a = await member(120);
    const b = await member(121);
    const idB = await idOfRes(await post(b.token, body({ name: 'B-тайное' })));
    const before = await env.DB.prepare('SELECT * FROM transfer_options WHERE id=?').bind(idB).first();
    expect((await list(a.token)).items).toEqual([]);
    expect((await quote(a.token)).items).toEqual([]);
    expect((await patch(a.token, idB, { name: 'Взлом', fee: null })).status).toBe(404);
    expect((await api(`/api/tma/transfers/${idB}`, { method: 'DELETE', token: a.token })).status).toBe(404);
    expect((await post(a.token, body({ user_id: b.uid }))).status).toBe(400);
    expect(await env.DB.prepare('SELECT * FROM transfer_options WHERE id=?').bind(idB).first()).toEqual(before);

    const ex = await (await api('/api/tma/export', { token: a.token })).text();
    expect(ex).not.toContain('B-тайное');
  });

  it('householdSummary партнёра без переводов', async () => {
    const a = await member(130);
    const b = await member(131);
    const access = accessRepo(env.DB);
    const hh = await access.createHousehold(a.uid, 'USD');
    await access.createHouseholdInvite('h-tr', a.uid, hh, '2999-01-01T00:00:00.000Z');
    expect((await access.redeemHouseholdInvite('h-tr', b.uid, new Date().toISOString())).redeemed).toBe(true);
    await post(a.token, body({ name: 'A-тайный-перевод' }));
    const s = await householdSummary(env.DB, b.uid, fxOk, new Date());
    expect(s!.members).toHaveLength(2);
    expect(JSON.stringify(s)).not.toMatch(/transfer|A-тайный-перевод/);
    await env.DB.prepare('DELETE FROM invites').run();
  });
});
