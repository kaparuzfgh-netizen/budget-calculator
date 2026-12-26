/**
 * corridors.ts — реестр направлений переводов (T13a). Константа без I/O: новая
 * страна — новая строка здесь (плюс подписи в web), без миграций и правок домена.
 * Валюты направления — только с 2 знаками после запятой (toMinor умножает на 100).
 */

/** divide — курс «отдаваемой валюты за 1 получаемую»; multiply — «получаемой за 1 отдаваемую». */
export type RateOp = 'divide' | 'multiply';

export interface Corridor {
  id: string;
  from: { country: string; ccy: string };
  to: { country: string; ccy: string };
  enabled: boolean;
  rateOp: RateOp;
  sources: readonly string[];
}

export const CORRIDORS: readonly Corridor[] = [
  {
    id: 'KG_KGS-RU_RUB',
    from: { country: 'KG', ccy: 'KGS' },
    to: { country: 'RU', ccy: 'RUB' },
    enabled: true,
    rateOp: 'divide',
    sources: ['manual'],
  },
];

export const corridorById = (id: string): Corridor | null => CORRIDORS.find((c) => c.id === id) ?? null;
export const enabledCorridors = (): Corridor[] => CORRIDORS.filter((c) => c.enabled);
