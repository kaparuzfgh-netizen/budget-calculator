# AGENTS.md — заметки для ИИ-агентов и автоматизации

## Проект

Мультипользовательский Telegram-бот + Mini App личных финансов на
Cloudflare (миграция v1→v2 завершена шагом 9 — legacy-стек удалён,
см. [ADR-0001](docs/adr/0001-platform-and-architecture.md)):

- **`apps/api`** — Cloudflare Worker: TypeScript strict, Hono, D1
  (`wrangler d1 migrations`), cron (напоминания, автопроводки, FX-алерты),
  vision-провайдеры (Gemini → Groq), FX-аналитика (Frankfurter).
- **`apps/web`** — Mini App на Vite + Preact; раздаётся тем же воркером
  через Workers Static Assets.
- Разработка — `docs/v2-development.md`.

## Команды

- `npm ci` — все зависимости (workspaces: apps/*).
- `npm run check` — lint + typecheck + тесты API и web + сборка web.
  **Обязательно перед коммитом.**
- `npm test` — тесты API (vitest в workerd с локальной D1) + тесты web
  (`npm run test:api` / `npm run test:web` по отдельности).
- `npm run typecheck` — `tsc --noEmit` по `apps/*`.
- `npm run build:web` — сборка `apps/web` → `dist`.
- `npm run release` — релиз: check → web → миграции D1 → deploy → /health.
- `npm run setup` — мастер подключения бота (токен BotFather один раз,
  дальше всё само; `--dry-run` печатает план). Суффикс `:staging` —
  то же для стейджинг-окружения (`--env staging`, свой воркер/D1/бот;
  docs/v2-development.md «Стейджинг-окружение`).
- `npm run dev -w apps/api` — wrangler dev (локальный воркер + D1).
- `npm run wrangler -- <команда>` — wrangler workspace apps/api.
- `npm run wrangler -- login` — только пользователь (браузер).

## Жёсткие правила

1. **Никогда не коммитить секреты**: `secrets.json`, `.env`, `.dev.vars`,
   `.clasp.json`, `.deploy.json` — всё в `.gitignore`. Секреты воркера —
   `wrangler secret put`, локально — `.dev.vars` (в .gitignore).
2. **Workers ≠ Node**: в коде `apps/api` — только Web API (fetch, Web Crypto,
   `crypto`, `URL`, `URLSearchParams` здесь ЕСТЬ), никаких `process`, `fs`,
   `Buffer`, `node:*`. Тесты идут в workerd — но статически такие ошибки линтер
   не ловит, будь внимателен.
3. **Изоляция tenant (S5):** доступ к БД — только через `scoped(env.DB, userId)`
   (`apps/api/src/db/repo.ts` — фасад; части по доменам — `db/scoped/*.ts`,
   `this` между частями не использовать); каждый запрос обязан содержать
   `WHERE user_id = ?` (или join через таблицу с user_id). Сырые
   `db.prepare(...)` вне `db/repo.ts` и `db/scoped/*` запрещены; тест «A не видит B» обязателен.
   `user.id` — последовательный и НЕ должен быть клиентским входом:
   эндпоинт, принимающий user_id параметром, = тривиальный IDOR
   (обязателен предикат + тест, либо UUID-ссылки).
4. **Никаких токенов в URL** — только `Authorization: Bearer <JWT>` после
   проверки `initData`. Секреты — `wrangler secret put`, локально — `.dev.vars`.
5. Миграции — только новые файлы `migrations/NNNN_name.sql` (иммутабельны);
   применение — `wrangler d1 migrations apply DB [--local|--remote]`.
6. Zod-схемы на каждом входе; домен в `src/domain/` — чистые функции без I/O
   («сегодня» — параметром; числа-эталоны — `test/domain/golden.legacy.json`,
   фикстура заморожена, генератор удалён вместе с v1).
7. Деплой выполняет агент сам: `npm run release` (check → web → миграции
   D1 → deploy → /health) при зелёном `npm run check`, если нет отдельного
   уточнения пользователя. Интерактивные `wrangler login`/`logout` и
   `wrangler secret put` — только владелец (браузерная авторизация и
   прод-секреты). Секреты CI (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`)
   настраивает владелец — docs/v2-development.md.
8. `node_modules/`, `dist/`, `.wrangler/`, `dist-check/` — не трекаются.
9. **Mini App API:** `/api/tma/*` — Bearer-JWT, только scoped(user.id), суммы
   minor units, идемпотентность `client_id`; правила — как у бота
   (та же валидация).
10. **Вебхук:** никогда не логировать текст сообщений, токены, коды инвайтов
    и их хэши, байты изображений и тела ответов провайдеров (в логах — только
    `update_id` и код ошибки). Незнакомым отправителям — тишина и ноль записей
    в БД. Код приглашения хранится только как SHA-256 hex; в audit_log —
    `expires_at`, не код.
11. **Деньги:** в D1 — INTEGER minor units (копейки); домен — float,
    конвертация `toMinor/fromMinor` на границе repo. Курсы — только через
    `getFxRates` (D1-кэш 6ч + provider). Онбординг — чистый редьюсер
    `bot/onboarding.ts` (эффекты исполняет services/access.ts). Мастера бота
    (pf/debt/loan/fx) — реестр `services/flows.ts` (`Flow`: шаги, текстовые
    шаги, редьюсер, рендер, эффекты); новый мастер — новая запись реестра,
    маршрутизация в access.ts не дублируется.
12. **Навигация бота:** источник истины — `docs/ux/navigation.md` +
    `src/bot/nav/screens.json` (zod-реестр). Любое изменение экранов
    сначала вносится в оба; нав-ряды только через `navRow()` (R1–R4),
    колбэки `nv:home`/`nv:back:<id>`/`nv:go:<id>` whitelist-ятся реестром.
    Тест `nav.test.ts` сверяет реестр, mermaid-схему и ряды.
13. **Профиль:** `income_minor` — «базовый доход»: >0 — явный, 0 — база
    вычисляется из обязательств (активные платежи + бюджет + месячные
    платежи кредитов; `services/baseline.ts` → `computedBaselineUsd`,
    личные займы не входят); факт — `income_entries` по месяцам (`/income`).
    Источник дохода — `resolveIncome` в `bot/features.ts` (аргумент →
    факт → explicit → computed → none). Правки профиля — редьюсер
    `bot/profile.ts` (`advancePf`); колбэки `pf:*`/`in:*` step-aware
    (`PF_STEPS`), CAS-запись состояния; ВСЕ мутации по id —
    `WHERE id=? AND user_id=?` (чужие id молча игнорируются).
14. Проверка `X-Telegram-Bot-Api-Secret-Token` — fail-closed (нет секрета в
    env → 503) и константная по времени (`src/http/security.ts`).
15. **Mini App:** SPA — Workers Static Assets в том же воркере
    (`wrangler.toml [assets]` → `../web/dist`, SPA-fallback;
    `run_worker_first = ["/api/*", "/telegram/*", "/health"]`, иначе
    SPA перехватит эти пути). Перед `wrangler deploy` — сборка `apps/web`
    (в `scripts/release.mjs` и CI уже есть). Auth: `POST /api/tma/auth
    {initData}` — HMAC «WebAppData» по токену бота (Web Crypto),
    `auth_date` ≤ 24ч, юзер onboarded → JWT HS256 `{tg_id}` на 12ч
    (`src/tma/auth.ts`); дальше `Authorization: Bearer` на `/api/tma/*`
    (любой не-валидный → 401). Запуск Mini App — menu-button у поля ввода
    (`setChatMenuButton`, `web_app` → `MINI_APP_URL` из `[vars]`): ставится
    в `npm run setup` или `node scripts/telegram-webhook.mjs menu <url>`.
    Inline-кнопки «📱 Приложение» в экранах бота нет.
    Темы dark/light — CSS-переменные палитры (`html.light` в index.css):
    полупрозрачные оверлеи — только через токены line/fill/scrim/shade
    (@theme), literal `white|black/<alpha>` в классах запрещён
    (`text-white` на акцентных кнопках — исключение).
16. **Vision (шаг 7):** `profiles.vision_enabled` — opt-in (DEFAULT 0);
    без флага фото провайдеру не уходит. Провайдеры: Gemini (`GEMINI_API_KEY`,
    модель `GEMINI_MODEL`, дефолт `gemini-3.5-flash-lite`) → резерв Groq
    (`GROQ_API_KEY`, `GROQ_MODEL`). Лимит 20 скринов/день, фото ≤10 МБ.
17. **FX (шаг 8, T12):** алерты (`checkFxAlerts`): перцентиль ≥85 → `hi`, иначе лучший
    курс месяца → `local` (оба — раз в ISO-неделю), иначе ≤15 → `lo` (раз в 28 дней);
    размах за полгода <0,5% — молчим. «Как сейчас» — `compare_` (`domain/fx.ts`, поле
    `now`): сравнение по ДАТАМ, не по индексу. `signal_` (эталоны v1) не менять. Флаг
    `profiles.fx_alerts_enabled` (DEFAULT 1). Журнал обменов — `exchanges`,
    rate/market_rate в единицах to за 1 from.

19. **Шифрование at rest:** чувствительные текстовые/денежные колонки
    пользовательских таблиц — шифртекст `enc1:` (per-user AES-GCM, src/db/crypto.ts,
    спек `FIELDS`). Работа с ними — только через хелперы crypto.ts внутри repo.ts;
    сырые запросы по ним не писать и в WHERE не использовать. Новая пользовательская
    текстовая/amount-колонка ОБЯЗАТЕЛЬНО добавляется в `FIELDS`.
    О человеке храним только Telegram ID и роль: имя берём из апдейта/`initData`
    лишь для приветствия, `users.display_name` не пишем и не читаем (legacy-колонка).
    `households` — self-keyed (ключ от `households.id`), колонки лимита не используются.
    **`/delete_me` — очистка данных, не доступа:** `users`, `invites`, членство в паре и
    `audit_log` остаются; «Данные удалены» пишем только ПОСЛЕ успешного batch.
20. **Общий просмотр трат пары:** `households` + `household_members` (≤2 члена,
    юзер — максимум в одном). Членство проверяется на КАЖДЫЙ запрос
    (`householdFor(user.id)`), наружу — только агрегаты по людям
    (`householdSummary`): только суммы трат; лимиты, имена, строки трат и категории
    партнёра не отдаются. Лимит у каждого свой (`profiles`), общего нет.
    Приглашение — `invites.kind='household'` + `household_id`, код
    `hh_<hex>` (хэш хранится от полного кода с префиксом); связывает только уже
    допущенных людей — в бота впускает лишь `/invite` владельца. Выход члена
    удаляет только ЕГО опустевший household (+ зануляет
    `invites.household_id` — FK), чужие пустые не трогает.
21. **Инвестиции (T3a — ручной портфель, T3b — автоцены крипты, T10 — форма «количество + потрачено всего», T3d1 — журнал покупок/продаж):** таблица `holdings` (миграция 0023; `auto_price` — миграция 0024; `invested` — миграция 0025; журнал — миграция 0026),
    колонка `profiles.invest_targets`. Количество, «потрачено» и цены — канонические десятичные
    строки (`domain/decimal.ts`: до 12 цифр до точки и до 8 после, больше нуля);
    арифметика — на BigInt (`mulToMinor`, округление half-up до minor units).
    Их НЕЛЬЗЯ переводить через `toMinor` или float: это теряет 8-й знак количества
    и обнуляет цены мелких токенов. Суммы вкладов и «другого» — `amount_minor`
    (minor units валюты позиции). Все текстовые, денежные и процентные поля позиции
    и `invest_targets` — в `FIELDS` (`db/crypto.ts`): `name`, `ticker`, `quantity`,
    `avg_price`, `invested`, `price`, `amount_minor`, `rate`, `note`, `invest_targets`, `realized_minor` (T3d1). По ним не
    пишем сырые WHERE и SQL-агрегаты: суммы и доли считаются в JS после дешифровки
    (`listHoldings`). `currency`, `price_on`, даты — plaintext. Партнёру по household
    позиции и цели не отдаются (`householdSummary` их не содержит). Ручная цена вводится
    с датой `price_on`; старше 30 дней — «цена устарела».
    **Схема ввода позиции (T10):** пользователь вводит количество и «Потрачено всего»
    (`holdings.invested`, десятичная строка в валюте позиции, `enc1:`, в `FIELDS`).
    Цена сейчас обязательна, кроме крипты из белого списка `domain/coins.ts` — там цену
    ведёт автоцена (`shapeError` в `tma/holdings.ts`). Если цены нет совсем, позиция
    оценивается по сумме покупки: `valued_at_cost: true`, P&L = 0 (`valuation` в
    `domain/portfolio.ts`). `avg_price` оставлен только для совместимости: API его ещё
    принимает, форма не отправляет; у строк без `invested` при чтении
    invested = quantity × avg_price (`investedMinor`, `investedStr`). P&L = стоимость
    сейчас − потрачено (`pnlMinor`). Суммы и P&L считаются в JS, не SQL.
    **Автоцены крипты (T3b):** только для `kind='crypto'` с тикером из белого списка
    `domain/coins.ts` (тикер → id монеты CoinGecko; символы на CoinGecko не уникальны,
    поэтому вне списка — только ручная цена). Провайдер — CoinGecko Demo (`prices/coingecko.ts`,
    секрет `COINGECKO_API_KEY`, ключ только заголовком `x-cg-demo-api-key`; без ключа — ноль
    внешних запросов). Включается opt-in-флагом профиля `profiles.auto_prices_enabled`
    (DEFAULT 0) и флагом позиции `holdings.auto_price` (DEFAULT 1; 0 — всегда ручная).
    Наружу уходят только id монет и валюта котировки — без имён, сумм и количеств.
    Общий кэш `price_quotes` (PK `source, asset_id, vs_currency`, миграция 0024) — без
    `user_id`, как `fx_rates`; доступ — `priceRepo` в `db/repo.ts`; TTL 15 мин; один пакетный
    запрос по ненайденным монетам. Пауза провайдера — `price_provider_state` (429 → 10 мин,
    401/403 → 6 ч, 5xx/таймаут/кривой ответ → 2 мин); при сбое — запасной кэш не старше 7 дней.
    Приоритет (`domain/portfolio.ts`, `effectivePrice`): свежая автоцена (≤24 ч) бьёт ручную;
    автоцена 1–7 дней — только если новее ручной; **ручная цена никогда не перезаписывается**
    (автоцена не пишется в `holdings`, а вычисляется при чтении). Атрибуция «Data provided by
    CoinGecko» со ссылкой https://www.coingecko.com/en/api обязательна в Mini App и в боте.
    **Автоцены акций и облигаций Мосбиржи (T3c):** провайдер MOEX ISS — `prices/moex.ts` (без ключа),
    сборка провайдеров — `prices/providers.ts` (`resolveProviders`); `source='moex'`; SECID — в `holdings.ticker`
    (`priceRefFor` в `domain/price-ref.ts`). `vs_currency` в `price_quotes` — родная валюта бумаги
    (`quoteCurrency: 'native'`, кэш и карта — по id), в другую валюту цену не переводим. Белый список бордов —
    `domain/moex.ts`: акции TQBR/TQTF/TQIF; облигации TQOB/TQCB/TQIR/TQOD/TQOY; бумага вне бордов автоцены не получает.
    Облигацию борд пропускает, если расчётная валюта борда ≠ валюте номинала. Цена облигации =
    `% × номинал / 100 + НКД` на BigInt (`bondUnitPrice`), без конвертации; при несовпадении валюты позиции и
    котировки — `auto_note: ccy_mismatch`, котировка не используется: остаётся ручная цена, а если её нет —
    оценка по сумме покупки. Время котировки — дата из SYSTIME + UPDATETIME (не голый SYSTIME). Политики:
    `MOEX_POLICY` (свежая ≤96 ч, запасной кэш ≤14 дн) и `CRYPTO_POLICY` (≤24 ч, ≤7 дн); TTL 15 мин.
    Тумблер — общий `profiles.auto_prices_enabled` («Автоцены»); аварийный выключатель — `[vars] MOEX_PRICES="on"`
    (иное значение — ноль запросов к бирже). Поиск бумаги для формы — `GET /api/tma/holdings/lookup?kind=stock|bond&q=`
    (≥2 символа; без включённых автоцен — 409; в БД не пишет и не кэширует). Атрибуция «Цены акций и облигаций:
    Московская биржа, задержка 15 мин» (`MOEX_ATTRIBUTION`) обязательна в Mini App и в боте. Наружу уходят только
    коды бумаг (SECID) и строка поиска — без имён, сумм и количеств. Перед коммерческим использованием обязательно
    перечитать «Порядок использования биржевой информации» (https://fs.moex.com/files/7064/46216).
    **Журнал покупок/продаж (T3d1):** таблица `holding_trades` (миграция 0026): `side` (`buy`/`sell`), `is_initial` (начальная запись старой позиции), `traded_on` — plaintext `YYYY-MM-DD`, `source_key` (`tma:<client_id>` / `init:<holding_id>`, уникальность по `(user_id, source_key)`). `quantity`, `amount` (сумма **с комиссией**, в валюте позиции), `note` — `enc1:` и в `FIELDS` (`holding_trades`); по ним не пишем WHERE и SQL-агрегаты, свёртка — в JS.
    **Журнал — источник истины, `holdings` — кэш свёртки:** `quantity`, `invested`, `realized_minor` (enc1 num, зафиксированный результат в minor units валюты позиции), `closed_on` (дата полной продажи, plaintext; NULL — открыта), `hidden` (скрыта из списка; только у закрытой, снимается при новой покупке), `trade_rev` (версия для CAS). Кэш пишется ТОЛЬКО через `repo.commitTrades` (CAS по `trade_rev`, один `db.batch`). Свёртка — `domain/trades.ts` (чистые функции).
    **Правила учёта:** прибыль при продаже — по **средней цене**: себестоимость продаваемого куска = q × invested / quantity; `realized` — сумма − себестоимость. Продажа больше остатка → 409 `oversell`. Позиция без журнала: первая сделка создаёт начальную запись из `invested` (или quantity × avg_price); если «потрачено» неизвестно → 409 `invested_required`. Начальную запись нельзя удалить, пока есть другие сделки (`initial_locked`). Лимит — 200 сделок на позицию (`MAX_TRADES_PER_HOLDING`, ошибка `limit`). Сделки — только для крипты, акций и облигаций (`trades_unsupported`); валюта сделки — валюта позиции.
    **Блокировка ручных правок:** при наличии сделок `PATCH /api/tma/holdings/:id` с `quantity`/`invested`/`avg_price`/`currency` → 409 `trades_locked` (меняются только сделками). `hidden: true` — только у закрытой позиции (иначе 409 `not_closed`).
    **Маршруты:** `GET /api/tma/holdings/:id/trades`, `POST /api/tma/holdings/:id/trades` (`client_id` — идемпотентность, дубль → `duplicate: true`), `DELETE /api/tma/holdings/:id/trades/:tradeId` (`tma/trades.ts`, регистрируются в `http/router.ts`). Только `scoped(user.id)`, чужая позиция/сделка → 404; тест «A не видит B» — `test/trades.test.ts`.
    **Экспорт и удаление:** `/export` — `schema_version` 11 (раздел `transfer_options` — T13a; раздел `holding_trades`, служебные `source_key` и `trade_rev` не экспортируются); `/delete_me` удаляет сделки раньше позиций. Бот сделок не ведёт (`/invest` показывает число закрытых позиций). Журнал — учёт, а не рекомендация.
    Итог считает `services/portfolio.ts`: курс запрашивается по каждой валюте толерантно;
    валюта без курса — позиция видна, в итог не входит, код в `missing_rates`.
    Тест «A не видит B» для `holdings` обязателен.
22. **Переводы (T13a — ручной расчёт «сколько дойдёт»; T13b — курсы двух банков, впереди, не включено):** направления — реестр `domain/corridors.ts` (константа без I/O; сейчас одно — `KG_KGS-RU_RUB`; поля `enabled`, `rateOp` (`divide` — «сомов за 1 рубль», `multiply` — наоборот), `sources`). Новое направление — строка в реестре и подписи стран и валют в web; миграции, `FIELDS` и маршруты не меняются. Валюты направления — с 2 знаками после запятой (`toMinor` умножает на 100).
    Домен `domain/transfer.ts` — чистые функции на BigInt без I/O: не знает ни стран, ни банков, ни валют, всё приходит параметрами. Округления — по формулам домена (`divDec`/`mulDec` не используются). «Комиссия не указана» (`fee_side` или `fee_checked_on` = NULL) ≠ 0: такой вариант виден, но в сравнение не входит (`fee_unknown`); «комиссии нет» — подтверждённый ноль с датой проверки.
    Таблица `transfer_options` (миграция 0028): `name`, `rate_source`, `manual_rate`, `fee_pct`, `fee_min_minor`, `fee_fixed_minor` — `enc1:`, перечислены в `FIELDS.transfer_options`; по ним нет WHERE и SQL-агрегатов. `corridor`, `rate_on`, `fee_side`, `fee_checked_on`, `source_key` — plaintext. Введённая сумма и результаты расчёта **не сохраняются**. Курс в T13a только ручной (`rate_source='manual'`); автокурсы банков — отдельным решением владельца. Внешних запросов в T13a нет: справочный курс — обычный `getFxRates`.
    Маршруты `/api/tma/transfers*` (`tma/transfers.ts`, регистрация в `http/router.ts`): только `scoped(user.id)`; `user_id` из тела не принимается (zod `strict`); чужой id → 404; тест «A не видит B» — `test/transfers.test.ts`. Лимит — 20 вариантов на пользователя (`LIMITS.maxTransferOptions`, 409 `limit`). `rate` и `fee` меняются только целым блоком; направление не меняется.
    **Экспорт и удаление:** раздел `transfer_options` в `/export` (`source_key` не экспортируется); `/delete_me` очищает таблицу. Партнёру по household варианты не отдаются. Бот переводов не считает.
