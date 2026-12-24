import { API_BASE_URL } from '../config';
import { getAccessToken } from '../auth/session';
import { apiClient } from './client';

export interface SiteContentItem { key: string; value: string; updatedAt: string; }

/** Состояние текста, которое сервер отдаёт при занятии блока и при сохранении. version — непрозрачная отметка («none» — исходный текст). */
export interface SiteContentState {
  value: string | null;
  version: string;
  updatedAt: string | null;
  updatedByName: string | null;
}

/** Кто сейчас правит блок. isMe — блок занят этим же администратором (возможно, в другой вкладке). */
export interface SiteContentLock {
  key: string;
  editorName: string | null;
  isMe: boolean;
  expiresInSeconds: number;
}

/** Ошибка 409 с кодом: блок занят, текст изменился или блокировка потеряна. */
export interface SiteContentConflict {
  code: 'SiteContentLocked' | 'SiteContentChanged' | 'SiteContentLockLost';
  lock: SiteContentLock | null;
  current: SiteContentState | null;
}

export const SITE_CONTENT_LOCK_TTL_SECONDS = 180;
export const SITE_CONTENT_RENEW_SECONDS = 30;

const base = (key: string) => `/api/admin/site-content/${encodeURIComponent(key)}`;

/** Редактируемые тексты статических страниц. Чтение публично; изменение, блокировка и сброс — администратор. */
export const siteContentApi = {
  getAll: async (): Promise<SiteContentItem[]> =>
    (await apiClient.get<SiteContentItem[]>('/api/site-content')).data,

  /** Занимает блок (или продолжает своё занятие в этой вкладке). Возвращает текущий текст и его версию. */
  lock: async (key: string, lockKey: string, takeOver = false): Promise<SiteContentState> =>
    (await apiClient.post<SiteContentState>(`${base(key)}/lock`, { lockKey, takeOver })).data,

  /** Продлевает блокировку. Вызывается каждые SITE_CONTENT_RENEW_SECONDS, пока блок нужен. */
  renew: async (key: string, lockKey: string): Promise<void> => {
    await apiClient.put(`${base(key)}/lock`, { lockKey });
  },

  /** Освобождает блок, если его держит этот ключ вкладки. */
  release: async (key: string, lockKey: string): Promise<void> => {
    await apiClient.post(`${base(key)}/lock/release`, { lockKey });
  },

  /** Освобождение при закрытии вкладки: обычный запрос может не успеть, поэтому keepalive. */
  releaseOnLeave: (key: string, lockKey: string): void => {
    const token = getAccessToken();
    void fetch(`${API_BASE_URL}${base(key)}/lock/release`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ lockKey }),
    }).catch(() => undefined);
  },

  /** Кто что правит сейчас. Список видят только администраторы с разделом «Тексты сайта». */
  locks: async (): Promise<SiteContentLock[]> =>
    (await apiClient.get<{ locks?: SiteContentLock[] }>('/api/admin/site-content/locks')).data.locks ?? [],

  save: async (key: string, value: string, version: string, lockKey: string): Promise<SiteContentState> =>
    (await apiClient.put<SiteContentState>(base(key), { value, version, lockKey })).data,

  /** Возвращает исходный текст страницы (удаляет изменение). */
  reset: async (key: string, version: string, lockKey: string): Promise<void> => {
    await apiClient.delete(base(key), { params: { version, lockKey } });
  },
};

/** Код конфликта из ответа сервера (409) или null, если это не конфликт блокировки или версии. */
export function siteContentConflict(err: unknown): SiteContentConflict | null {
  const data = (err as { response?: { status?: number; data?: Record<string, unknown> } } | undefined)?.response;
  if (data?.status !== 409 || !data.data) return null;
  const code = data.data.code;
  if (code !== 'SiteContentLocked' && code !== 'SiteContentChanged' && code !== 'SiteContentLockLost') return null;
  return {
    code,
    lock: (data.data.lock as SiteContentLock | null | undefined) ?? null,
    current: (data.data.current as SiteContentState | null | undefined) ?? null,
  };
}
