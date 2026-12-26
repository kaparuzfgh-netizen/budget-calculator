# Changelog

Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/).

## [Unreleased]

### Добавлено
- **Переводы, этап 1 (T13a) — «сколько дойдёт»:** в Mini App на экране «💱 Курсы» кнопка «Переводы». Вводите сумму, которую спишут, и видите по своим способам перевода, сколько дойдёт, комиссию и потерю к справочному курсу. Курс вводится вручную; комиссия может быть не указана — такой способ виден, но в сравнении не участвует. Направления — реестр `domain/corridors.ts`; сейчас Кыргызстан → Россия (сомы → рубли). Миграция 0028 (`transfer_options`); `/export` — `schema_version` 11; до 20 способов на пользователя. Введённая сумма не сохраняется. Автокурсы банков (T13b) не включены; в боте переводы не считаются.
- **Инвестиции, этап 4 (T3d1) — журнал покупок и продаж:** для крипты, акций и облигаций в Mini App
  блок «Сделки» («Купить ещё» / «Продать»). Сумма сделки — с комиссией; прибыль от продажи — по средней
  цене покупки. Таблица `holding_trades` (миграция 0026): журнал — источник истины, `holdings` хранит кэш
  свёртки (количество, «потрачено», зафиксированный результат, дату полной продажи). При наличии сделок
  ручные правки количества, «потрачено» и валюты закрыты (409 `trades_locked`). Полностью проданная позиция
  становится «закрытой» и её можно скрыть. Лимит 200 сделок на позицию; `/export` — `schema_version` 10.
  Бот сделок не ведёт; `/invest` показывает число закрытых позиций.
- **Инвестиции, этап 3 (T3c) — автоцены акций и облигаций Мосбиржи:** позиции «Акции» и «Облигации»
  с кодом бумаги (SECID) получают цену с Московской биржи (MOEX ISS, без ключа, задержка 15 мин).
  Поиск бумаги в форме позиции — `GET /api/tma/holdings/lookup` (ничего не сохраняет). Торгуемые борды —
  белый список (акции TQBR/TQTF/TQIF, облигации TQOB/TQCB/TQIR/TQOD/TQOY); у облигаций цена =
  % от номинала + НКД (без конвертации валюты). Если валюта позиции не совпадает с валютой бумаги,
  автоцена не используется (ручная цена или оценка по сумме покупки). Включается общим тумблером
  «Автоцены» в профиле и переменной `[vars] MOEX_PRICES="on"` (аварийный выключатель). Атрибуция
  «Цены акций и облигаций: Московская биржа, задержка 15 мин» — в Mini App и `/invest`. Миграций нет.
  Переключатель профиля переименован: «Автоцены крипты» → «Автоцены»; в `/api/tma/profile` добавлено
  поле `auto_sources` (какие источники настроены).
- **Инвестиции, этап 2 (T3b) — автоцены крипты:** позиции «Крипта» с тикером из белого
  списка (`domain/coins.ts`) получают цену с CoinGecko Demo API. Opt-in: переключатель
  «Автоцены крипты» в профиле Mini App (`profiles.auto_prices_enabled`, DEFAULT 0) и флаг
  позиции «Обновлять цену автоматически» (`holdings.auto_price`, DEFAULT 1). Миграция 0024:
  общий кэш `price_quotes` без `user_id` (TTL 15 мин) и `price_provider_state` (пауза после
  429/401/5xx). Свежая автоцена (≤24 ч) показывается вместо ручной, ручная цена не
  перезаписывается; старше 7 дней автоцена не используется. Ключ — секрет `COINGECKO_API_KEY`;
  без него внешних запросов нет, тумблер неактивен. Атрибуция «Data provided by CoinGecko»
  в Mini App и `/invest`. `/export` — `schema_version` 8 (`auto_price` у позиций,
  `auto_prices_enabled` в профиле). Облигации и акции (MOEX) — T3c.
- **Инвестиции, этап 1 (T3a) — ручной портфель:** таблица `holdings` и колонка
  `profiles.invest_targets` (миграция 0023; текстовые и денежные поля — `enc1:`;
  количество и цены — десятичные строки на BigInt, не `toMinor`). Виды: вклад,
  облигация, крипта, акции, другое; до 50 позиций. Ввод и правка — в Mini App
  («Инвестиции»); в боте `/invest` — итог и доли по видам, только просмотр.
  Итог — в валюте бюджета по курсам; позиция без курса в итог не входит (пометка).
  Цели распределения: `bonus.dca_split` в плане Mini App и строка «DCA → …» в `/plan`
  вместо заглушки `{USD:1}`. `/export` — `schema_version` 7, раздел `holdings`;
  `/delete_me` стирает позиции. Цены только вручную (автоцены — T3b).
- **Дайджест месяца:** в последний локальный день месяца (≥ часа окна, после
  автопроводки; catch-up 1-го числа до 12:00) бот присылает итог — доход
  план/факт, «оплачено N из M», % бюджета повседневных, норма сбережений
  (`domain/digest.ts`; без дохода — «—», по плановому — «оценка») и топ-2
  категории по росту к прошлому месяцу. Флаг `profiles.reminders_digest`
  (миграция 0022, DEFAULT 1), тумблер в профиле Mini App; 403 гасит флаг.
- **История изменений платежей:** append-only `commitment_changes` (миграция
  0021, значения `enc1:`); `patchCommitment` пишет «было → стало» только для
  реально изменившихся полей (name/amount/currency/due_day/active/cadence);
  `GET /api/tma/commitments/:id/changes`, блок «История изменений» в карточке
  платежа Mini App; журнал входит в `/export` (`schema_version` 6) и чистится
  при удалении платежа и `/delete_me`.
- **«Базовый доход», вычисляемый из обязательств:** `profiles.income_minor = 0`
  теперь означает не «доход не задан», а расчёт базы: активные регулярные
  платежи + бюджет повседневных + месячный платёж каждого активного кредита
  (`domain/cashflow.computedBaselineUsd`, `services/baseline.ts`; личные займы
  не входят — выплаты нерегулярные). `resolveIncome` возвращает источник
  `computed`; в `/plan`, `GET /api/tma/overview` и `GET /api/tma/plan` он
  помечен «расчёт: платежи + бюджет + кредиты» / `income_source: "computed"`.
  Явный доход (`income_minor > 0`) работает как раньше; факт месяца и
  `/plan <сумма>` по-прежнему в приоритете. В онбординге доход опционален:
  `0` или «Пропустить» → база вычисляется; в профиле бота «Изменить базовый»
  принимает `0`/«Убрать».
- **Mini App: профиль — напоминания и данные:** `GET /api/tma/profile`
  отдаёт `baseline_income_minor` + `baseline_source` (explicit/computed/none)
  и флаги `reminders_weekly` / `reminders_payments` / `fx_alerts_enabled` /
  `vision_enabled`; `PATCH /api/tma/profile` принимает их же (boolean).
  Новый `GET /api/tma/export` — JSON-файл со всеми данными пользователя
  (attachment `budget-export-<дата>.json`, tenant-scoped). Экран «Профиль»
  перестроен секциями ДОХОД / БЮДЖЕТ / ЧАСОВОЙ ПОЯС / НАПОМИНАНИЯ / ДАННЫЕ:
  iOS-стиль свитчи напоминаний, кнопка скачивания экспорта, подсказка
  «удаление — в боте».

### Изменено
- **Инвестиции — форма позиции (T10): «количество + потрачено всего».** В форме вместо
  «Цена за единицу» и «Цена покупки» — поля «Количество» и «Потрачено всего» (сколько заплатили
  за всё количество, в валюте позиции). «Цена сейчас» показывается, только если автоцены у
  позиции нет (акции, облигации, монета вне списка); для крипты из белого списка цену ведёт
  автоцена. Галочка «Обновлять цену автоматически» из формы убрана (поле `auto_price` в API
  осталось). Если цены нет совсем, позиция оценивается по сумме покупки (`valued_at_cost`, P&L = 0,
  пометка «по цене покупки» в Mini App и строка в `/invest`). P&L = стоимость сейчас − потрачено.
  `avg_price` — только для совместимости: у старых строк «потрачено» = количество × цена покупки.
  Миграция 0025: колонка `holdings.invested` (`enc1:`, в `FIELDS`); `/export` — `schema_version` 9.
- **Терминология:** «типичный доход» → «Базовый доход», «норма/лимит
  повседневных» → «Бюджет» (повседневные остаются именем потока трат),
  «обязательные платежи» → «Регулярные платежи» — в боте, Mini App,
  онбординге и документации. Идентификаторы БД/API (`income_minor`,
  `living_*`, `typical_income` в PATCH) не менялись.

### Добавлено
- **Даты записей и валюта отчётов (фаза 1c):** `POST/PATCH /api/tma/expenses`
  принимают `spent_on`, `POST /api/tma/income` — `received_on`, новый
  `PATCH /api/tma/income/:id` (`received_on`, `note`; `month` пересчитывается
  из даты). Валидация — реальный календарный день 2000-01-01…сегодня в
  таймзоне пользователя; умолчание — сегодня. В Mini App формы трат и дохода
  — раскрываемый ряд «Ещё ▸» с датой; дата показана в списках и правится в
  карточке траты.
- **`profiles.expense_currency` (миграция 0015):** валюта повседневных трат
  по умолчанию — `GET/PATCH /api/tma/profile`, дефолт валюты новых трат в
  Mini App и в `/spent` бота (`expense_currency ?? living_currency`);
  «Валюта повседневных трат» на экране «Профиль».
- **Отчёты в выбранной валюте:** `GET /api/tma/report?ccy=` — все суммы
  (включая норму) конвертируются в целевую валюту; по умолчанию — валюта
  дохода (раньше — валюта повседневных). Чипы валют на экране «Отчёты»
  (USD/EUR/RUB/KGS/KZT + валюты профиля и кредитов, ≤7).

### Изменено
- **«Лимит жизни» → «Повседневные»:** переименовано в боте, Mini App и
  документации («норма повседневных», «перерасход», «80% нормы»);
  внутренние идентификаторы `living_*` не менялись. Профиль Mini App:
  подпись «Сумма в месяц» + подсказка «0 — не задан» (двухколоночная
  раскладка влезает в 320px). Восстановлены побитые эмодзи (U+FFFD)
  в интерфейсах бота и Mini App.

### Добавлено
- **Mini App фаза 1b:** новый `GET /api/tma/upcoming` (оплаты месяца: платежи +
  monthly-кредиты, paid/overdue, изоляция). Главная «Обзор»: хедер с аватаром
  профиля, быстрые действия, карточка «К оплате» с inline-подтверждением оплаты,
  прогресс-бары лимита жизни. Экраны «📈 Отчёты» (периоды, стек-бар, категории,
  динамика по бакетам, топ трат) и «🏷 Категории» (CRUD, архив). Чипы категорий
  в форме траты и карточке траты; эмодзи категории в списке недели.

### Добавлено
- **Категории расходов + отчёты (фаза 1a):** таблица `categories` (10 пресетов
  + свои, name/emoji — enc1:), `weekly_expenses.category_id`,
  `income_entries.received_on`. Автоматчинг по заметке (алиасы пресетов,
  совпавшее первое слово вырезается). Быстрый ввод в боте: «500 кафе» пишет
  трату без команды; пикер категории inline (ex:cg/ex:sc с правкой сообщения).
  Новый экран REPORT (/report, «📈 Отчёт» в меню): неделя/месяц/квартал/
  полгода/год с навигацией rp:* — получено/потрачено по потокам, категории,
  сравнение с прошлым периодом. TMA: CRUD /api/tma/categories,
  GET /api/tma/report, category_id в expenses.

### Добавлено
- **Шифрование данных at rest (вариант A):** per-user AES-GCM ключи из `DATA_KEY`
  (HKDF-SHA256), формат `enc1:` + AAD `<table>.<col>:<userId>`. Покрыты суммы,
  названия/контрагенты/заметки и `conversation_state.data` во всех пользовательских
  таблицах; чтение/запись — только через `repo.ts` (`src/db/crypto.ts`), толерантное
  чтение legacy-plaintext; cron-тик выполняет идемпотентный CAS-бэкфилл.
  Fail-closed: без валидного `DATA_KEY` /telegram/* и /api/tma/* → 503.
  Операционно: `setup.mjs` генерирует ключ один раз (не ротирует), `release.mjs`
  требует его наличие до деплоя.

### Удалено
- **Шаг 9: legacy-стек v1 полностью удалён** — миграция завершена
  ([ADR-0001](docs/adr/0001-platform-and-architecture.md)). Убраны:
  `apps-script/` (14 модулей + appsscript.json), `mini-app/` (статичный
  index.html на Pages), скрипты `build-bundle`/`smoke-test`/`gen-golden`/
  `deploy`/`bootstrap`, workflow `deploy-apps-script.yml` и
  `deploy-mini-app.yml`, `.claspignore`, `secrets.example.json`,
  v1-доки (`docs/BOT_SETUP.md`, `docs/PRODUCT_AUDIT.md`, `docs/audits/`),
  dev-зависимость `@google/clasp` (+ override). Данных для переноса
  не было — весь учёт в v1 вёлся на бумаге.
- `package.json`: `lint` = `eslint scripts apps` (без сборки бандла),
  `check` = lint + typecheck + test:api + build:web, `test` = test:api;
  `eslint.config.mjs` переписан без gasGlobals и `dist/*.gs`; CI — без
  smoke-шага; `deploy-v2.yml` чинит порядок (сборка web ДО deploy воркера)
  и убирает устаревший Pages-шаг (SPA отдаётся [assets] воркера).
- Эталонные числа v1 сохранены как фикстура
  `apps/api/test/domain/golden.legacy.json` (golden-тесты живы,
  генератор удалён — фикстура заморожена).
- `AGENTS.md`, `README.md`, `SETUP.md`, `CONTRIBUTING.md`, `SECURITY.md`
  переписаны под единственный стек.

### Добавлено
- **Шаг 8: обмен валют — аналитика, алерты и журнал обменов.** Порт v1
  `FXAnalytics.gs` один-в-один в `src/domain/fx.ts` (кросс через USD по
  совпадающим датам, SMA20/50, RSI-14 простым средним, линейная регрессия,
  перцентиль/вперед-прогноз 7·30д, сигналы convert/split/wait/hold по
  порогам v1). `FxProvider` + `Frankfurter` получили опциональный
  `history()` (фейк-провайдеры совместимы). Миграция `0013_fx.sql`:
  `exchanges` (minor units, `rate`=to/from, `market_rate` по кэшу
  Frankfurter, `source_key` идемпотентность) и `profiles.fx_alerts_enabled`.
  Бот `/fx` + `💱 Курсы` в меню: `FX_HUB` с текстом анализа как в v1,
  журнал `FX_LIST→FX_ITEM`, мастер записи `FX_ADD_*`, правки/удаление —
  редьюсер `bot/fxan.ts`, `fxa:*` step-aware. Cron-алерты в окне
  10:00–21:59: перцентиль ≥85 → «выгодное окно», ≤15 → «нижняя зона»,
  кулдаун ISO-неделя через `claimReminder('fx', …)`, тумблер в
  Профиль→Напоминания. Mini App: `GET /api/tma/fx` (анализ+журнал) и
  `/api/tma/exchanges` CRUD за Bearer-JWT (`client_id` → duplicate,
  чужой id → 404), экран `screens/fx.tsx` + кнопка на главной. Экспорт
  (schema 4) и `/delete_me` включают обмены. Тесты: золотые значения
  домена (`domain/fx.test.ts`), сквозные бот/repo/TMA/алерты/напоминания
  (`fx.test.ts`), nav-реестр и privacy-таблицы расширены.
- **Mini App: ядро экранов на Preact (веха G, продолжение).** `apps/web`
  переписан с чистого DOM на Preact 10 (зависимость `preact@10.26.9`,
  tsconfig: `jsx: react-jsx` + `jsxImportSource: preact`, без react-compat).
  Стек экранов в state с панелью «← Назад»/«🏠 На главную»: Обзор (доход
  с источником, платежи, неделя, месяц, burn rate из /week), План
  (итоги в USD + «доход вручную» через query income&currency), Неделя
  (сводка + список трат; карточка — PATCH сумма/валюта/заметка и DELETE
  с подтверждением), +Трата (`client_id=crypto.randomUUID()` один раз на
  открытие формы — идемпотентность), Доход (итог, добавить, удалить с
  подтверждением), Профиль (PATCH типичный доход/лимит/таймзона с пресетами
  и IANA-вводом; платежи: список, карточка PATCH amount·due_day·active,
  DELETE с подтверждением, добавление). JWT только в памяти; при 401 —
  один повторный auth и один повтор запроса. Сохранены экраны «не из
  Telegram»/«нет доступа»/сеть+retry; fmtMoney — копия формата бота;
  клиентская валидация тех же лимитов, что у API.
- **Шаг 5: Telegram Mini App на Cloudflare — экран «Обзор».** SPA из
  `apps/web` (Vite, тёмная тема из `themeParams`, `telegram-web-app.js`)
  раздаётся тем же воркером через Workers Static Assets
  (`wrangler.toml [assets]`, SPA-fallback, `run_worker_first` для
  `/api/*`, `/telegram/*`, `/health`). Аутентификация: `POST /api/tma/auth`
  — верификация `initData` (HMAC-SHA256 «WebAppData», Web Crypto,
  `auth_date` ≤ 24ч, `user` обязателен, пользователь онбоарден) → JWT HS256
  (`{tg_id}`, TTL 12ч). `GET /api/tma/overview` по Bearer-JWT: доход
  месяца (факт/типичный через `resolveIncome`), обязательные платежи,
  недельный бюджет + потрачено за неделю/месяц (`weeklyStatus`),
  `fx_note` при устаревших курсах. Кнопка `[📱 Приложение]` (`web_app` →
  `MINI_APP_URL` из `[vars]`) на экране HOME; в реестре — `external: true`.
  `release.mjs`: шаг сборки `apps/web` перед `wrangler deploy` (план [1..6]).
  Тесты: фикстура-подпись initData, отказы (подделка/старый/без user/чужой
  токен), JWT-гейт (roundtrip, expired, чужой секрет), изоляция overview,
  SPA-smoke через SELF.
- **Веха E: REST API Mini App (паритет бота, ч.1).** `src/tma/api.ts` —
  `/api/tma/plan|week|expenses|income|profile|commitments` за Bearer-JWT;
  та же валидация (суммы ≤1e9, платежи ≤30, день 1-31, tz, zod); идемпотентность
  `client_id` → `source_key=tma:<id>`; чужие id → 404; PATCH профиля пересчитывает
  недельный бюджет ×12/52. Репо: `findExpenseByKey`, `findIncomeByKey`,
  `patchCommitment` +`name`.
- **Веха E: харденинг Mini App (шаг 5).** Миграция `0006` (`rate_limit`);
  20 попыток/10 мин на `POST /api/tma/auth` по хэшу `CF-Connecting-IP`
  (429 + `Retry-After`); security-заголовки на все ответы (nosniff,
  no-referrer, no-store на API, CSP на SPA с `frame-ancestors telegram.org`);
  одинаковый текст 403 для «нет пользователя»/«не онбоарден»; тесты
  rate-limit/заголовков/JWT-незнакомца/replay.
- **Веха E: правка и удаление трат.** `SPENT_DONE` получил
  `[↩ Отменить] [✏️ Изменить]` (`ex:undo:<id>` — мгновенное удаление своей строки;
  `ex:e:<id>` → промпт новой суммы). `WEEK` получил `[📋 Траты недели]` → новый экран
  `EXPENSES_LIST` (≤20 записей недели, кнопка-строка → `EXPENSE` карточка с
  `[✏️ Изменить] [🗑 Удалить]` → confirm `EXPENSE_DEL`). Команда `/expenses` открывает
  список. Все id проверяются на владельца (`WHERE id=? AND user_id=?`, чужой/устаревший
  колбэк — молча), `ex:*` принимаются и без разговора (conv очищен после записи),
  рендеры через `render`-эффект — список всегда свежий. Репо: `getExpense`,
  `patchExpense`, `deleteExpense`. `weekStartInTz` в parse.ts. Нав-тест проверяет,
  что каждое ребро menu/result экрана имеет кнопку в разметке.
- **Шаг 4б: напоминания и приватность (веха D):** миграция `0005`
  (`reminder_log` + `profiles.reminders_weekly/reminders_payments`); cron `0 * * * *`
  → `runReminders` — воскресный итог недели 20:00 локально и напоминания о платежах
  за 2 дня 10:00 локально (idem claim через reminder_log; 403 → флаги выкл;
  прочие ошибки → ретрай на следующем часе). Экраны `PF_REMINDERS` (тоглы),
  `PF_DATA`, `PF_DELETE_ASK` в реестре навигации; `/export` — JSON собственных
  строк как документ (rate-limit 1/мин через claimReminder); `/delete_me` —
  batch-удаление всех `user_id`-строк + users. `sendDocument` в клиенте (FormData+Blob).
- **Единая навигация (веха C3):** реестр `src/bot/nav/screens.json` +
  `docs/ux/navigation.md` (тест doc-sync сверяет mermaid-схему с реестром);
  экран HOME (`/menu`, `🏠 Меню`, `nv:home`); обязательные нав-ряды R1–R4
  через `navRow()`; `[✖ Отмена]` на промптах; `[🏠 Меню]` на результатах
  /plan, /week, трата, доход; R8 — честный ответ «Что-то пошло не так» +
  🏠 при падении обработчика. `npm run release` — проверки → миграции →
  deploy → /health (деплой отменяется при неприменённых миграциях).
- **Шаг 4в: редактируемый профиль и переменный доход:** миграция `0004`
  (`income_entries` — факт дохода по месяцам в таймзоне юзера, `commitments.updated_at`);
  `income_minor` профиля = «типичный доход» (0 — не задан). `/income` — запись/список/
  удаление с подтверждением; `/plan` резолвит доход: override → факт месяца → типичный →
  «без дохода». Профиль — меню разделов (`pf:*` колбэки, step-aware + CAS): доход,
  лимит жизни, платежи (сумма/день/вкл-выкл/удалить/добавить), валюта+таймзона
  (предупреждение «суммы не пересчитываются»). «Пропустить» на шаге дохода онбординга;
  кнопка «заново» и `ob:reset` удалены. Меню клавиатуры + кнопка «💵 Доход».
- **Онбординг и бюджет (шаг 4):** миграция `0003` (profiles, commitments,
  weekly_expenses, conversation_state, fx_rates; деньги — INTEGER minor);
  онбординг как чистый редьюсер (согласие → валюта/доход/лимит/таймзона/
  платежи → профиль + персистентное меню); команды `/plan`, `/spent` (и
  кнопка «➕ Трата» + голая сумма), `/week`, `/profile`, `/cancel`;
  inline-кнопки и `callback_query` в webhook; FX-провайдер Frankfurter
  с D1-кэшем 6ч и stale-fallback; изоляция tenant на всех новых таблицах.
- **`npm run setup` — интерактивный мастер подключения бота v2:** владельцу
  нужен только токен @BotFather (скрытый ввод, поддерживает вставку);
  остальное автоматизировано — getMe, username в `wrangler.toml`,
  миграции D1 + `wrangler deploy`, секреты через stdin
  (`TELEGRAM_WEBHOOK_SECRET` генерируется заново при каждом запуске,
  `JWT_SECRET` — если отсутствует или `--rotate`), поиск владельца через
  getUpdates с подтверждением, `setWebhook` + проверка `getWebhookInfo`
  и `/health`. Флаги `--dry-run`, `--skip-deploy`, `--rotate`; идемпотентен;
  ошибки — понятными русскими сообщениями. Ручной путь сохранён в docs
  как fallback.
- **Webhook бота v2** (шаг 3 миграции): `POST /telegram/webhook` с проверкой
  `X-Telegram-Bot-Api-Secret-Token` (fail-closed, константное сравнение через
  SHA-256), дедуп `update_id` (миграция `0002_processed_updates.sql`),
  авто-бутстрап владельца по `OWNER_TELEGRAM_ID`, одноразовые инвайты
  `/invite` (в БД — только SHA-256 кода, TTL 48ч, лимит 10 активных),
  `/start <code>` с атомарным погашением одним D1 batch, команды
  `/start /help /id`, молчание для незнакомцев. Клиент Telegram
  `sendMessage` с HTML-экранированием имён. Скрипт
  `scripts/telegram-webhook.mjs` (`webhook:set|info|delete`, скрытый ввод
  секретов). В тестах — гонка двух sender'ов на один код, отсутствие
  открытого кода в БД, отсутствие секретов в логах ошибок.
- **Каркас v2** (шаг 1 миграции, [ADR-0001](docs/adr/0001-platform-and-architecture.md)):
  npm-workspaces `apps/*`; `apps/api` — Cloudflare Worker (TypeScript strict,
  Hono, zod) с `GET /health`, биндингами D1 `DB` и секретами
  (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `JWT_SECRET`), миграцией
  `0001_init.sql` (users/invites/consents/audit_log) и репозиторным слоем
  `scoped(db, userId)` с принудительным `WHERE user_id = ?`; `apps/web` —
  placeholder на Vite + TypeScript. Тесты vitest исполняются в workerd
  (@cloudflare/vitest-plugin) с локальной D1: /health, миграции, изоляция
  tenant «A не видит B», проверка рантайма.
- CI: в `ci.yml` добавлены typecheck, тесты API и сборка web;
  `deploy-v2.yml` — деплой в Cloudflare (миграции D1 → wrangler deploy →
  Pages) по секретам `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`,
  до их настройки пропускается без ошибки.
- `docs/v2-development.md` — локальный запуск, миграции, настройка деплоя.
- Правила v2 в AGENTS.md (только Workers-совместимые API, изоляция через
  репозиторий, без токенов в URL, секреты через `wrangler secret`).

### Изменено
- Разработка и деплой — только через clasp: `npm run bootstrap` (первый раз)
  и `npm run deploy` (push → версия → развёртывание → URL). `apps-script/`
  содержит теперь только пушаемые файлы (15 `*.gs` + `appsscript.json`);
  `.clasp.json.example` и `secrets.example.json` вынесены в корень,
  `.claspignore` явно запрещает пуш всего остального.
- `BUNDLE.gs` больше не хранится в репозитории: при желании собирается
  командой `npm run build:bundle` → `dist/BUNDLE.gs` (в `.gitignore`,
  в Apps Script не пушится). Порядок модулей — массив `ORDER`
  в `scripts/build-bundle.js`, общий с smoke-тестами.
- Установка в SETUP.md переписана под clasp-цикл; убран быстрый путь
  «вставить один файл» — вся установка и обновление идут одинаково.
- **v2: нижняя reply-клавиатура выведена из контракта навигации (R5).**
  Навигация — только inline-кнопки + `/menu`/`🏠 Меню`: финал онбординга шлёт
  сводку с inline HOME вместо `keyboard`; `helpOnboarded` указывает на `/menu`.
  Одноразовая миграция `kb_removed` (claim в `reminder_log`, миграций БД нет):
  перед первым сообщением бот шлёт служебное «·» с `remove_keyboard` — у
  старых пользователей клавиатура скрывается ровно один раз, при сбое —
  ретрай на следующем сообщении. Все исходящие тексты (вебхук и cron) идут
  через `tgWithKeyboardMigration`; `ReplyMarkup.remove_keyboard` в клиенте.
- **v2: голая сумма больше не записывает трату.** Удалён fallback
  «не команда → parseAmount → runSpent»: некомандный текст вне активного
  шага отвечает «Не знаю такую команду — попробуй /help». Расход — только
  через «➕ Трата» / `/spent` (промпт `spent_ask`).

### Добавлено
- Tooling: `package.json` (dev: @google/clasp, eslint flat-config, prettier),
  `npm run check` = lint + тесты; `node_modules/.bin/clasp` — локальный.
- `scripts/deploy.js` (`--dry-run`), `scripts/bootstrap.js`,
  `scripts/install-hooks.js` (prepare-hook при `npm install`),
  `scripts/lint-sh.js` (опциональный shellcheck).
- CI/CD: `ci.yml` (lint, тесты, сборка бандла, shellcheck, gitleaks),
  `deploy-apps-script.yml` (main + apps-script/** → clasp deploy через секреты
  CLASPRC_JSON/CLASP_JSON/DEPLOYMENT_ID, environment production),
  `deploy-mini-app.yml` (GitHub Pages с подстановкой `WEBAPP_URL`),
  `dependabot.yml`, шаблон PR.
- `eslint.config.mjs` — линт `scripts/` и собранного `dist/BUNDLE.gs`
  с глобалами Apps Script; `.editorconfig`, `.nvmrc` (Node 22),
  `.prettierrc.json` + `.prettierignore`, `LICENSE`, `CHANGELOG.md`,
  `CONTRIBUTING.md`, `AGENTS.md`, `.deploy.json.example`.

### Удалено
- `apps-script/BUNDLE.gs` (артефакт сборки — теперь генерируется в `dist/`).
- `scripts/build-bundle.sh` (заменён кроссплатформенным `scripts/build-bundle.js`).
