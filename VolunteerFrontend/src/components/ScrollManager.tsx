import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const STORE = 'scroll.v1';
const KEEP = 60;
/** Сколько ждать, пока список догрузится до сохранённой высоты. */
const WAIT_MS = 4000;

const read = (): Record<string, number> => {
  try { return JSON.parse(sessionStorage.getItem(STORE) ?? '{}') as Record<string, number>; } catch { return {}; }
};
const save = (key: string, y: number) => {
  try {
    const all = read();
    delete all[key];
    all[key] = Math.round(y);
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete all[k];
    sessionStorage.setItem(STORE, JSON.stringify(all));
  } catch { /* хранилище недоступно: прокрутка просто не восстановится */ }
};

/**
 * Прокрутка при переходах.
 *
 * - Новая страница (ссылка) открывается сверху, как раньше.
 * - «Назад» / «Вперёд» браузера возвращают ту позицию, на которой страницу оставили: она запоминается для каждой
 *   записи истории (location.key) в sessionStorage. Список грузится не сразу, поэтому позиция догоняется по мере
 *   роста страницы, пока пользователь сам не начнёт прокручивать.
 * - Смена только параметров адреса (страница списка, фильтр — с replace) прокрутку не трогает.
 */
export function ScrollManager() {
  const location = useLocation();
  const navType = useNavigationType();
  const prevPath = useRef<string | null>(null);

  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  }, []);

  // Позиция сохраняется постоянно, под ключом текущей записи истории.
  useEffect(() => {
    const key = location.key;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => save(key, window.scrollY));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); };
  }, [location.key]);

  useLayoutEffect(() => {
    const samePage = prevPath.current === location.pathname;
    prevPath.current = location.pathname;
    const target = navType === 'POP' ? read()[location.key] : undefined;

    if (target === undefined) {
      if (!samePage) window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    let frame = 0;
    let stopped = false;
    const started = performance.now();
    const stop = () => { stopped = true; cancelAnimationFrame(frame); };
    const step = () => {
      if (stopped) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo({ top: Math.min(target, Math.max(0, max)), behavior: 'instant' });
      if (max >= target - 1 || performance.now() - started > WAIT_MS) return;
      frame = requestAnimationFrame(step);
    };
    step();
    // Пользователь сам начал прокручивать — не мешаем.
    const opts = { passive: true, once: true } as const;
    window.addEventListener('wheel', stop, opts);
    window.addEventListener('touchstart', stop, opts);
    window.addEventListener('keydown', stop, opts);
    return () => {
      stop();
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [location.key, location.pathname, navType]);

  return null;
}
