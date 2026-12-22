import { useCallback, useSyncExternalStore } from 'react';
import { useAuth } from '../context/AuthContext';

/**
 * Личные настройки администратора в браузере: размер страницы списков, скрытые пункты меню.
 * У каждого администратора своя запись (по id), поэтому на общем компьютере настройки не смешиваются.
 * Это только вид интерфейса: права и маршруты от этих настроек не зависят.
 */
const PREFIX = 'admin.prefs.v1.';
const listeners = new Set<() => void>();
const cache = new Map<string, Record<string, unknown>>();

const storageKey = (userId: string) => PREFIX + userId;

function readAll(userId: string): Record<string, unknown> {
  const hit = cache.get(userId);
  if (hit) return hit;
  let value: Record<string, unknown> = {};
  try {
    const raw = localStorage.getItem(storageKey(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) value = parsed as Record<string, unknown>;
  } catch { /* повреждённая запись или хранилище недоступно: начинаем с умолчаний */ }
  cache.set(userId, value);
  return value;
}

export function readPref<T>(userId: string | undefined, key: string, fallback: T, valid?: (v: unknown) => v is T): T {
  if (!userId) return fallback;
  const v = readAll(userId)[key];
  if (v === undefined) return fallback;
  return valid && !valid(v) ? fallback : (v as T);
}

export function writePref(userId: string | undefined, key: string, value: unknown) {
  if (!userId) return;
  const next = { ...readAll(userId), [key]: value };
  cache.set(userId, next);
  try { localStorage.setItem(storageKey(userId), JSON.stringify(next)); } catch { /* не запомнится, но работает */ }
  listeners.forEach(l => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  // Другая вкладка изменила настройки — перечитываем.
  const onStorage = (e: StorageEvent) => { if (e.key?.startsWith(PREFIX)) { cache.clear(); l(); } };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(l); window.removeEventListener('storage', onStorage); };
};

/** Настройка текущего администратора; меняется сразу во всех местах, где используется. */
export function useAdminPref<T>(key: string, fallback: T, valid?: (v: unknown) => v is T): [T, (v: T) => void] {
  const userId = useCurrentUserId();
  // Снимок — сырой объект настроек (стабильная ссылка), значение достаём после.
  const all = useSyncExternalStore(subscribe, () => (userId ? readAll(userId) : EMPTY), () => EMPTY);
  const raw = all[key];
  const value = raw === undefined || (valid && !valid(raw)) ? fallback : (raw as T);
  const set = useCallback((v: T) => writePref(userId, key, v), [userId, key]);
  return [value, set];
}

const EMPTY: Record<string, unknown> = {};
/** Без пользователя (вне провайдера входа, например в тестах страницы) настройки берутся «в памяти». */
const ANON = 'anonymous';

function useCurrentUserId(): string {
  try { return useAuth().user?.id ?? ANON; } catch { return ANON; }
}

/** Только для тестов. */
export function resetAdminPrefsCache() { cache.clear(); }
