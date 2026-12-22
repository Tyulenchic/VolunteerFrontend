import { useCallback, useSyncExternalStore } from 'react';

/**
 * Темы оформления. Две независимые настройки:
 *  - 'site'  — весь публичный сайт (html[data-theme]);
 *  - 'admin' — админка и кабинет организатора (html[data-admin-theme], действует внутри .admin-shell / .admin-modal).
 * Выбор хранится в localStorage. Пока пользователь ничего не выбрал, тема следует системной (prefers-color-scheme)
 * и меняется вместе с ней. Цвета обеих тем — src/theme.css. Начальная тема ставится ещё до загрузки React
 * скриптом public/theme-init.js (подключён в index.html), чтобы страница не мигала светлым при тёмной теме.
 */
export type Theme = 'light' | 'dark';
export type ThemeScope = 'site' | 'admin';

const KEYS: Record<ThemeScope, string> = { site: 'vol-theme', admin: 'vol-admin-theme' };
const ATTRS: Record<ThemeScope, string> = { site: 'data-theme', admin: 'data-admin-theme' };
/** Цвет адресной строки мобильного браузера: фон страницы сайта в каждой теме. */
const META_COLOR: Record<Theme, string> = { light: '#F1F6FD', dark: '#0B1220' };

/** Выбор, который не удалось записать в localStorage (приватный режим, переполненное хранилище): действует до перезагрузки. */
const unsaved: Partial<Record<ThemeScope, Theme>> = {};

const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

function mediaQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;
}

export function systemTheme(): Theme {
  return mediaQuery()?.matches ? 'dark' : 'light';
}

/** Явный выбор пользователя или null, если тема следует системной. */
export function storedTheme(scope: ThemeScope): Theme | null {
  const pending = unsaved[scope];
  if (pending) return pending;
  try {
    const v = localStorage.getItem(KEYS[scope]);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export function resolveTheme(scope: ThemeScope): Theme {
  return storedTheme(scope) ?? systemTheme();
}

/** Ставит атрибуты темы на <html>. Вызывается при старте и при каждом изменении. */
export function applyThemes(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const site = resolveTheme('site');
  root.setAttribute(ATTRS.site, site);
  root.setAttribute(ATTRS.admin, resolveTheme('admin'));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META_COLOR[site]);
}

export function setTheme(scope: ThemeScope, theme: Theme): void {
  try {
    localStorage.setItem(KEYS[scope], theme);
    delete unsaved[scope];
  } catch {
    unsaved[scope] = theme; // приватный режим или нет места: тема действует до перезагрузки
  }
  applyThemes();
  emit();
}

let installed = false;
/** Подписка на смену системной темы и на изменения из других вкладок. Идемпотентна. */
export function installThemes(): void {
  applyThemes();
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const onChange = () => { applyThemes(); emit(); };
  mediaQuery()?.addEventListener?.('change', onChange);
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === KEYS.site || e.key === KEYS.admin) onChange();
  });
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** Текущая тема области и переключатель. */
export function useTheme(scope: ThemeScope): { theme: Theme; toggle: () => void; set: (t: Theme) => void } {
  const theme = useSyncExternalStore(subscribe, () => resolveTheme(scope), () => 'light' as Theme);
  const set = useCallback((t: Theme) => setTheme(scope, t), [scope]);
  const toggle = useCallback(() => setTheme(scope, resolveTheme(scope) === 'dark' ? 'light' : 'dark'), [scope]);
  return { theme, toggle, set };
}
