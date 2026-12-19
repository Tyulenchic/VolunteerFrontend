/**
 * После выкладки новой версии старые файлы assets/ удаляются, и у открытой вкладки ленивая страница не догружается:
 * Vite бросает событие `vite:preloadError`. Без обработки — ошибка чанка и экран ошибки вместо страницы.
 * Обработчик один раз перезагружает вкладку, чтобы она получила новый index.html и новые чанки.
 * Повторная перезагрузка в течение PRELOAD_RELOAD_WINDOW_MS не делается (защита от бесконечного цикла, если файл
 * действительно недоступен): тогда ошибка уходит дальше, в ErrorBoundary, который показывает понятное сообщение.
 */
export const PRELOAD_RELOAD_WINDOW_MS = 10_000;
const RELOADED_AT_KEY = 'vol:preload-error-reloaded-at';

interface Deps {
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  reload?: () => void;
  now?: () => number;
}

export function installPreloadErrorReload({
  storage = window.sessionStorage,
  reload = () => window.location.reload(),
  now = Date.now,
}: Deps = {}): () => void {
  const onPreloadError = (event: Event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    try {
      const last = Number(storage.getItem(RELOADED_AT_KEY));
      if (Number.isFinite(last) && last > 0 && now() - last < PRELOAD_RELOAD_WINDOW_MS) {
        console.error('[preload] Чанк не загрузился и после перезагрузки — показываем ошибку:', payload);
        return;
      }
      storage.setItem(RELOADED_AT_KEY, String(now()));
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
