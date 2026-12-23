import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}
const isOffline = () => navigator.onLine === false;

/**
 * Полоса «нет сети» на всём сайте: появляется и исчезает сама по событиям браузера.
 * Это только подсказка: кнопки не блокируются, ведь браузер может ошибаться.
 * Область role="status" есть на странице всегда, иначе программа чтения с экрана не объявит появившийся текст.
 */
export function OfflineBanner() {
  const offline = useSyncExternalStore(subscribe, isOffline);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 max-md:bottom-[calc(5.25rem+env(safe-area-inset-bottom))]">
      {offline && (
        <p className="m-0 rounded-xl bg-gray-900 px-4 py-2.5 text-center text-sm font-medium text-white shadow-lg">
          <i className="fas fa-wifi mr-2" aria-hidden />Нет подключения к интернету
        </p>
      )}
    </div>
  );
}
