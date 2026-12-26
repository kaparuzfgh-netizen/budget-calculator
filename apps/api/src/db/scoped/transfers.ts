/** Часть scoped-репозитория (см. db/scoped/index.ts) — каждый запрос с WHERE user_id = ?. */
import { decRow, decRows } from '../crypto';
import type { TransferOptionRow } from './types';
import type { Ctx } from './ctx';

/** Поля варианта, доступные для создания/правки (id, user_id, source_key, метки времени — нет). */
export type TransferOptionInput = Omit<TransferOptionRow, 'id' | 'user_id' | 'source_key' | 'created_at' | 'updated_at'>;

// corridor не меняется: валюты и смысл курса заданы направлением
const PATCHABLE = [
  'name',
  'rate_source',
  'manual_rate',
  'rate_on',
  'fee_side',
  'fee_pct',
  'fee_min_minor',
  'fee_fixed_minor',
  'fee_checked_on',
] as const;

export function transfersRepo({ db, userId, en }: Ctx) {
  return {
    /** Все варианты (≤20): порядок по id; по шифрованным полям — только в JS. */
    listTransferOptions() {
      return db
        .prepare('SELECT * FROM transfer_options WHERE user_id = ? ORDER BY id')
        .bind(userId)
        .all<TransferOptionRow>()
        .then((r) => decRows('transfer_options', r));
    },
    getTransferOption(id: number) {
      return db.prepare('SELECT * FROM transfer_options WHERE id = ? AND user_id = ?').bind(id, userId).first<TransferOptionRow>().then((r) => decRow('transfer_options', r));
    },
    /** Создание; source_key ('tma:<client_id>') — OR IGNORE + partial UNIQUE (идемпотентность). */
    async addTransferOption(o: TransferOptionInput & { source_key?: string | null }) {
      return db
        .prepare(
          `INSERT OR IGNORE INTO transfer_options (user_id, corridor, name, rate_source, manual_rate, rate_on,
             fee_side, fee_pct, fee_min_minor, fee_fixed_minor, fee_checked_on, source_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          userId,
          o.corridor,
          await en('transfer_options', 'name', o.name),
          await en('transfer_options', 'rate_source', o.rate_source),
          await en('transfer_options', 'manual_rate', o.manual_rate),
          o.rate_on,
          o.fee_side,
          await en('transfer_options', 'fee_pct', o.fee_pct),
          await en('transfer_options', 'fee_min_minor', o.fee_min_minor),
          await en('transfer_options', 'fee_fixed_minor', o.fee_fixed_minor),
          o.fee_checked_on,
          o.source_key ?? null,
        )
        .run();
    },
    findTransferOptionByKey(sourceKey: string) {
      return db.prepare('SELECT * FROM transfer_options WHERE user_id = ? AND source_key = ?').bind(userId, sourceKey).first<TransferOptionRow>().then((r) => decRow('transfer_options', r));
    },
    async countTransferOptions(): Promise<number> {
      const r = await db.prepare('SELECT COUNT(*) AS n FROM transfer_options WHERE user_id = ?').bind(userId).first<{ n: number }>();
      return r?.n ?? 0;
    },
    /** Точечная правка — WHERE id=? AND user_id=? (чужие id молча: changes=0). */
    async patchTransferOption(id: number, patch: Partial<TransferOptionInput>) {
      const sets: string[] = ["updated_at = datetime('now')"];
      const binds: (number | string | null)[] = [];
      for (const k of PATCHABLE)
        if (patch[k] !== undefined) {
          sets.push(`${k} = ?`);
          binds.push(await en('transfer_options', k, patch[k] as string | number | null));
        }
      binds.push(id, userId);
      return db.prepare(`UPDATE transfer_options SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).bind(...binds).run();
    },
    deleteTransferOption(id: number) {
      return db.prepare('DELETE FROM transfer_options WHERE id = ? AND user_id = ?').bind(id, userId).run();
    },
  };
}
