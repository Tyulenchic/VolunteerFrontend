/**
 * После выкладки новой версии старые файлы assets/ удаляются, и у открытой вкладки ленивая страница не догружается:
 * Vite бросает событие `vite:preloadError`. Без обработки — ошибка чанка и экран ошибки вместо страницы.
 * Обработчик один раз перезагружает вкладку, чтобы она получила новый index.html и новые чанки.
 *
 * Защита от бесконечного цикла, если файл действительно недоступен (тогда ошибка уходит дальше, в ErrorBoundary):
 *  - тот же файл повторно вкладку не перезагружает никогда за сессию вкладки — сколько бы ни длилась загрузка
 *    (если браузер не называет файл, как Safari, — одна перезагрузка на сессию вкладки);
 *  - другой файл — не раньше чем через PRELOAD_RELOAD_WINDOW_MS после прошлой перезагрузки.
 * Без sessionStorage (заблокирован браузером) защиты нет — перезагрузки не делаем.
 */
export const PRELOAD_RELOAD_WINDOW_MS = 60_000;
const RELOADED_KEY = 'vol:preload-error-reloaded';

interface Deps {
  /** По умолчанию window.sessionStorage — берётся лениво и внутри try: сам доступ к нему может бросить SecurityError. */
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  reload?: () => void;
  now?: () => number;
}

interface LastReload { at: number; url: string | null; }

/** Адрес файла из ошибки Vite («Failed to fetch dynamically imported module: …», «Unable to preload CSS for …»). */
function failedUrl(payload: unknown): string | null {
  const text = payload instanceof Error ? payload.message : typeof payload === 'string' ? payload : '';
  const match = /(?:https?:\/\/|\/)[^\s'"]+\.(?:m?js|css)\b/.exec(text);
  return match ? match[0] : null;
}

function readLast(raw: string | null): LastReload | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<LastReload>;
    return typeof value.at === 'number' ? { at: value.at, url: typeof value.url === 'string' ? value.url : null } : null;
  } catch { return null; }
}

export function installPreloadErrorReload({
  storage,
  reload = () => window.location.reload(),
  now = Date.now,
}: Deps = {}): () => void {
  const onPreloadError = (event: Event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    const url = failedUrl(payload);
    try {
      const store = storage ?? window.sessionStorage;
      const last = readLast(store.getItem(RELOADED_KEY));
      // Адреса нет (Safari: «Importing a module script failed.») — считаем тем же файлом: одна перезагрузка на сессию вкладки.
      const sameFile = last !== null && last.url === url;
      const tooSoon = last !== null && now() - last.at < PRELOAD_RELOAD_WINDOW_MS;
      if (sameFile || tooSoon) {
        console.error('[preload] Чанк не загрузился и после перезагрузки — показываем ошибку:', payload);
        return;
      }
      store.setItem(RELOADED_KEY, JSON.stringify({ at: now(), url }));
    } catch (storageError) {
      // Без sessionStorage нельзя защититься от цикла перезагрузок — оставляем ошибку ErrorBoundary.
      console.error('[preload] Чанк не загрузился, sessionStorage недоступен — без перезагрузки:', payload, storageError);
      return;
    }
    console.warn('[preload] Чанк не загрузился (вероятно, вышла новая версия) — перезагружаем вкладку:', payload);
    event.preventDefault(); // не бросать ошибку импорта: страница сейчас перезагрузится
    reload();
  };
  window.addEventListener('vite:preloadError', onPreloadError);
  return () => window.removeEventListener('vite:preloadError', onPreloadError);
}
