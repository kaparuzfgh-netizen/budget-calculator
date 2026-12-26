/**
 * commands.ts — тексты и ответы бота (все сообщения по-русски).
 * Вся логика доступа — в services/access.ts; здесь только формирование ответов.
 */
import { escapeHtml } from '../telegram/client';
import type { UserRow } from '../db/repo';

export const TEXT = {
  welcome: (name: string | null) =>
    `Привет${name ? `, <b>${escapeHtml(name)}</b>` : ''}! Это «Бюджет-компаньон» — ` +
    'личный трекер финансов. Начинаем короткую настройку.',
  welcomeOwner: (name: string | null) =>
    `Привет${name ? `, <b>${escapeHtml(name)}</b>` : ''}! Ты зарегистрирован как <b>владелец</b>. ` +
    'Начинаем короткую настройку.',
  help: (role: 'owner' | 'member') =>
    'Доступные команды:\n' +
    '/start — настройка профиля\n' +
    '/help — этот список\n' +
    '/id — твой Telegram ID' +
    (role === 'owner' ? '\n/invite — создать одноразовое приглашение' : ''),
  inviteCreated: (link: string | null, code: string) =>
    (link ? `Ссылка-приглашение:\n${link}` : `Отправь новому участнику:\n/start ${escapeHtml(code)}`) +
    '\n\nКод одноразовый и действует 48 часов.',
  inviteLimit: 'Достигнут лимит активных приглашений (10). Дождись их использования или истечения.',
  inviteForbidden: 'Команда /invite доступна только владельцу.',
  inviteInvalid: 'Приглашение недействительно или истекло. Попроси новое.',
  joined: (name: string | null) =>
    `Привет${name ? `, <b>${escapeHtml(name)}</b>` : ''}! Приглашение принято — ты участник. ` +
    'Сейчас короткая настройка:',
  myId: (tgId: number) => `Твой Telegram ID: <code>${tgId}</code>`,
  helpOnboarded: () =>
    'Команды:\n/plan [сумма [валюта]] — план месяца (водопад)\n' +
    '/spent сумма [валюта] [заметка] — записать трату\n' +
    '/income сумма [валюта] [заметка] — факт дохода за месяц\n' +
    '/week — неделя и месяц расходов\n' +
    '/report — отчёт за период (неделя…год)\n' +
    '/credits — кредиты и ипотеки\n' +
    '/loans — долги людям\n' +
    '/now — курс сейчас против прошлых дней: менять или подождать\n' +
    '/fx — то же + журнал обменов\n' +
    '/invest — итог инвестиций (ввод позиций — в приложении)\n' +
    '/family — общие траты на двоих\n' +
    '/profile — профиль: разделы, правки платежей\n' +
    '/menu — главное меню\n' +
    '/id — твой Telegram ID\n' +
    'Просто напишите сумму: «500 кафе» — запишется трата.\n' +
    'Категории — в приложении.\n' +
    'Навигация — inline-кнопки и /menu.',
  unknownCommand: 'Не знаю такую команду — попробуй /help.',
  // ── общий бюджет пары ──
  familyInvite: (link: string | null, code: string) =>
    'Общий просмотр создан. Перешлите ссылку партнёру — он уже должен быть в боте:\n' +
    (link ? link : `/start ${escapeHtml(code)}`) +
    '\n\nКод одноразовый и действует 48 часов. Нового человека в бота впускает только /invite владельца.',
  familyNeedAccess: 'Эта ссылка — для тех, кто уже в боте. Сначала попросите у владельца приглашение, затем откройте её снова.',
  familyAlready: 'Вы уже в общем просмотре. /family — статус, /family leave — выйти.',
  familyJoined:
    'Готово: теперь вы с партнёром видите общую сумму трат за неделю — в приложении («Обзор») и в /family. ' +
    'Лимит у каждого свой.',
  familyJoinedPartner: 'Партнёр подключился к общему просмотру трат.',
  familyLeft: 'Вы вышли из общего просмотра. Ваши траты и лимит не изменились.',
  familyLeftPartner: 'Партнёр вышел из общего просмотра. Ваши траты и лимит не изменились.',
  familyStatus: (line: string) => `Траты за неделю вместе: ${line}.\nЛимит у каждого свой — /week.`,
  familyNoPair: 'Общего просмотра нет. /family — создать и получить ссылку для партнёра.',
  familyInvalid: 'Приглашение недействительно, истекло или место занято.',
};

export const INVITE_TTL_MS = 48 * 3600 * 1000;
export const MAX_ACTIVE_INVITES = 10;

/** Ссылка t.me или текст-команда — зависит от настроенного username бота. */
export function inviteLink(code: string, botUsername: string | undefined): string | null {
  const u = (botUsername ?? '').trim();
  return u ? `https://t.me/${u}?start=${code}` : null;
}

export type { UserRow };
