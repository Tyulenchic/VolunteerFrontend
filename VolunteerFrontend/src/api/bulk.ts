import { apiClient } from './client';

export type BulkList = 'events' | 'users' | 'participations' | 'organizations' | 'feedback';

export interface BulkResult { done: number; skipped: number; reasons: { id: string; reason: string }[]; }

/** Сервер принимает не больше 200 id за запрос (AdminBulkService::MAX_IDS). */
export const BULK_BATCH = 200;

/**
 * Массовое действие над выбранными записями: только по переданным id, порциями по 200, последовательно.
 * Каждая запись проверяется сервером теми же правилами, что и одиночное действие; неподходящие пропускаются с причиной.
 */
export async function runBulk(list: BulkList, action: string, ids: string[], onProgress?: (handled: number) => void): Promise<BulkResult> {
  const total: BulkResult = { done: 0, skipped: 0, reasons: [] };
  for (let i = 0; i < ids.length; i += BULK_BATCH) {
    const batch = ids.slice(i, i + BULK_BATCH);
    const { data } = await apiClient.post<BulkResult>(`/api/admin/bulk/${list}`, { action, ids: batch });
    total.done += data.done;
    total.skipped += data.skipped;
    total.reasons.push(...data.reasons);
    onProgress?.(Math.min(ids.length, i + batch.length));
  }
  return total;
}
