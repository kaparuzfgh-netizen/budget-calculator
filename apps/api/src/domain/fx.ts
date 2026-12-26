/**
 * domain/fx.ts — статистика валютных серий. Порт apps-script/FXAnalytics.gs
 * ОДИН-В-ОДИН (имена с подчёркиванием сохранены, чтобы дифф с v1 читался
 * построчно). Чистые функции, без I/O.
 *
 * Серия — [{date:'YYYY-MM-DD', v:число}] дневных закрытий (180 дней).
 * Для конвертации A→B «высокий курс» = выгодно продавать A за B:
 *   перцентиль ≥ 70 → конвертировать; 45–69 → дробить 50/50;
 *   30–44 → отложить; < 30 → отложить (кроме регулярных платежей).
 */

export interface FxPoint {
  date: string;
  v: number;
}

export interface FxForecast {
  low: number;
  mid: number;
  high: number;
}

export interface FxStats {
  current: number;
  digits: number;
  min: number;
  max: number;
  percentile: number;
  z180: number;
  move30: number;
  band30: number;
  sma20: number;
  sma50: number;
  trendUp: boolean;
  change30dPct: number;
  rsi14: number;
  vol30dPct: number;
  forecast7d: FxForecast;
  forecast30d: FxForecast;
  series: number[];
}

export type FxSignalKind = 'convert' | 'split' | 'wait' | 'hold';

export interface FxSignal {
  signal: FxSignalKind;
  text: string;
}

/** «Как сейчас» — курс против прошлых дней (T12), в дополнение к полугодовой модели. */
export interface FxNow {
  /** Дата последнего курса — курсы дневные, не биржевые «в моменте». */
  as_of: string;
  /** Изменение к курсу N дней назад, %; null — истории на ту дату нет. */
  changes: { days: number; pct: number | null }[];
  min30: number;
  max30: number;
  /** Место курса среди последних 30 дней, 0..100. */
  pct30: number;
  verdict: 'good' | 'ok' | 'bad';
  text: string;
  /** Повод для пуша: лучший курс месяца и заметный рост за неделю. */
  local_high: boolean;
}

export interface FxAction {
  key: string;
  label: string;
  purpose: string;
  emoji: string;
  current: number;
  digits: number;
  min: number;
  max: number;
  percentile: number;
  rsi14: number;
  change30d_pct: number;
  vol30d_pct: number;
  trend_up: boolean;
  signal: FxSignalKind;
  signal_text: string;
  forecast7d: FxForecast;
  forecast30d: FxForecast;
  series: number[];
  now: FxNow;
  /** Курс низкий за полгода → обратный обмен выгоднее обычного; иначе null. */
  reverse_hint: string | null;
}

/** Кросс-курс a×b по совпадающим датам (напр. EURKGS = EURUSD × USDKGS). */
export function cross_(a: FxPoint[], b: FxPoint[]): FxPoint[] {
  const mapB = new Map<string, number>();
  for (const x of b) mapB.set(x.date, x.v);
  const out: FxPoint[] = [];
  for (const x of a) {
    const bv = mapB.get(x.date);
    if (bv !== undefined) out.push({ date: x.date, v: x.v * bv });
  }
  return out;
}

export function mean_(a: number[]): number {
  return a.reduce((s, x) => s + x, 0) / a.length;
}

/** Выборочная σ (деление на n−1), как в v1. */
export function std_(a: number[]): number {
  if (a.length < 2) return 0;
  const m = mean_(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1));
}

export function sma_(closes: number[], n: number): number {
  return mean_(closes.slice(-Math.min(n, closes.length)));
}

/** RSI(14), простое усреднение за последние period диффов (НЕ Wilder). */
export function rsi_(closes: number[], period = 14): number {
  if (closes.length < period + 1) return 50;
  let gains = 0,
    losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const d = closes[i]! - closes[i - 1]!;
    if (d >= 0) gains += d;
    else losses -= d;
  }
  if (losses === 0) return 100;
  const rs = gains / period / (losses / period);
  return 100 - 100 / (1 + rs);
}

/** Наклон линейной регрессии за последние n точек, в относительном выражении/день. */
export function slopeRel_(closes: number[], n: number): number {
  const win = closes.slice(-Math.min(n, closes.length));
  const len = win.length;
  if (len < 3) return 0;
  const cur = win[len - 1]!;
  let sx = 0,
    sy = 0,
    sxy = 0,
    sxx = 0;
  for (let i = 0; i < len; i++) {
    sx += i;
    sy += win[i]!;
    sxy += i * win[i]!;
    sxx += i * i;
  }
  const denom = len * sxx - sx * sx;
  if (denom === 0 || cur === 0) return 0;
  return (len * sxy - sx * sy) / denom / cur;
}

/** Прогноз: середина = тренд, границы = ±σ√h (σ — дневная доходность за 30д). */
export function forecast_(closes: number[], horizonDays: number): FxForecast {
  const cur = closes[closes.length - 1]!;
  const rets: number[] = [];
  for (let i = 1; i < closes.length; i++) rets.push(closes[i]! / closes[i - 1]! - 1);
  const sigma = std_(rets.slice(-30));
  const slope = slopeRel_(closes, 30);
  const h = horizonDays;
  const mid = cur * (1 + slope * h);
  const band = sigma * Math.sqrt(h);
  return {
    low: Math.round(cur * (1 + slope * h - band) * 1e4) / 1e4,
    mid: Math.round(mid * 1e4) / 1e4,
    high: Math.round(cur * (1 + slope * h + band) * 1e4) / 1e4,
  };
}

/** Полный набор статистик серии; < 30 точек → null (пара пропускается). */
export function stats_(series: FxPoint[]): FxStats | null {
  const closes = series.map((x) => x.v);
  const n = closes.length;
  if (n < 30) return null;
  const cur = closes[n - 1]!;
  const sorted = closes.slice().sort((a, b) => a - b);
  const percentile = Math.round((100 * sorted.filter((v) => v <= cur).length) / n);
  const mean180 = mean_(closes);
  const std180 = std_(closes);
  const rets: number[] = [];
  for (let i = 1; i < closes.length; i++) rets.push(closes[i]! / closes[i - 1]! - 1);
  const sigma = std_(rets.slice(-30));
  const slope30 = slopeRel_(closes, 30);
  const band30 = sigma * Math.sqrt(30);
  return {
    current: cur,
    digits: cur > 20 ? 2 : 4,
    min: sorted[0]!,
    max: sorted[n - 1]!,
    percentile,
    z180: std180 > 0 ? (cur - mean180) / std180 : 0,
    move30: slope30 * 30, // ожидаемое смещение за 30д по тренду
    band30, // собственный шум за 30д (±σ)
    sma20: mean_(closes.slice(-20)),
    sma50: mean_(closes.slice(-50)),
    trendUp: sma_(closes, 20) > sma_(closes, 50),
    change30dPct: n > 30 ? cur / closes[n - 31]! - 1 : 0,
    rsi14: Math.round(rsi_(closes, 14)),
    vol30dPct: Math.round(sigma * Math.sqrt(30) * 10000) / 100,
    forecast7d: forecast_(closes, 7),
    forecast30d: forecast_(closes, 30),
    series: closes.slice(-90),
  };
}

/** Рекомендация: высокий курс = выгодно продавать «from» за «to». */
export function signal_(st: {
  z180: number;
  band30: number;
  move30: number;
  percentile: number;
  rsi14: number;
}): FxSignal {
  // боковик: тренд за 30д тише собственного шума, курс у среднего —
  // тайминг не имеет смысла, всегда нейтрально
  const sideways = Math.abs(st.z180) < 0.5 || (st.band30 > 0 && Math.abs(st.move30) < 0.5 * st.band30);
  if (sideways) return { signal: 'split', text: 'Нейтрально (боковик) — меняйте частями 50/50' };
  let score = st.percentile;
  if (st.rsi14 >= 65) score += 5; // сильный импульс вверх
  if (st.rsi14 <= 35) score -= 5; // перепроданность — вероятен откат вверх
  if (score >= 70) return { signal: 'convert', text: 'Курс высокий — конвертируйте сейчас' };
  if (score >= 45) return { signal: 'split', text: 'Нейтрально — меняйте частями 50/50' };
  if (score >= 30) return { signal: 'wait', text: 'Ниже среднего — по возможности отложите' };
  return { signal: 'hold', text: 'Низкий диапазон — отложите (кроме регулярных платежей)' };
}

/** Меньше этого размаха (0,5%) — курс «стоит»: советы и пуши о нём были бы шумом. */
export const FLAT_REL = 0.005;
const daysBefore = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86400_000).toISOString().slice(0, 10);

/** Последняя точка не позже даты (серия отсортирована по возрастанию). */
function lastOnOrBefore(series: FxPoint[], iso: string): FxPoint | undefined {
  for (let i = series.length - 1; i >= 0; i--) if (series[i]!.date <= iso) return series[i];
  return undefined;
}

/**
 * Сравнение последнего курса с прошлыми днями. Опорная точка — последняя
 * НЕ ПОЗЖЕ нужной даты (в серии бывают пропуски, индекс ≠ день).
 * percentile180 — из stats_, чтобы вывод не спорил с полугодовой картиной.
 */
export function compare_(series: FxPoint[], percentile180: number): FxNow {
  const last = series[series.length - 1]!;
  const cur = last.v;
  const changes = [1, 7, 30, 90].map((days) => {
    const ref = lastOnOrBefore(series, daysBefore(last.date, days));
    return { days, pct: ref && ref.v > 0 ? Math.round((cur / ref.v - 1) * 1000) / 10 : null };
  });
  const from = daysBefore(last.date, 30);
  const month = series.filter((p) => p.date > from).map((p) => p.v);
  const min30 = Math.min(...month);
  const max30 = Math.max(...month);
  const pct30 = Math.round((100 * month.filter((v) => v <= cur).length) / month.length);
  const base = { as_of: last.date, changes, min30, max30, pct30 };
  const out = (verdict: FxNow['verdict'], text: string, local_high = false): FxNow => ({ ...base, verdict, text, local_high });

  if ((max30 - min30) / cur < FLAT_REL) return out('ok', 'Курс месяц почти стоит на месте — день обмена не важен');
  if (pct30 >= 80) {
    const week = lastOnOrBefore(series, daysBefore(last.date, 7));
    const local = pct30 >= 95 && week !== undefined && cur / week.v - 1 >= FLAT_REL;
    return percentile180 >= 70
      ? out('good', 'Высокий и за месяц, и за полгода — хороший момент менять', local)
      : out('good', 'Один из лучших за месяц — если обмен нужен, момент удачный. Но за полгода курс бывал выше', local);
  }
  if (pct30 <= 20) {
    return percentile180 >= 70
      ? out('ok', 'Для этого месяца низковат, но за полгода всё ещё высокий')
      : out('bad', 'Один из худших за месяц — если не срочно, можно подождать');
  }
  return out('ok', 'Обычный курс для этого месяца');
}

/** stats_ + signal_ + метаданные пары → карточка; < 30 точек → null. */
export function makeAction_(series: FxPoint[], key: string, label: string, purpose: string, emoji: string): FxAction | null {
  const st = stats_(series);
  if (!st) return null;
  const sig = signal_(st);
  return {
    key,
    label,
    purpose,
    emoji,
    current: st.current,
    digits: st.digits,
    min: st.min,
    max: st.max,
    percentile: st.percentile,
    rsi14: st.rsi14,
    change30d_pct: Math.round(st.change30dPct * 1000) / 10,
    vol30d_pct: st.vol30dPct,
    trend_up: st.trendUp,
    signal: sig.signal,
    signal_text: sig.text,
    forecast7d: st.forecast7d,
    forecast30d: st.forecast30d,
    series: st.series,
    now: compare_(series, st.percentile),
    reverse_hint:
      st.percentile <= 30 ? `Обратный обмен ${label.split('→').map((s) => s.trim()).reverse().join(' → ')} сейчас выгоднее обычного` : null,
  };
}
