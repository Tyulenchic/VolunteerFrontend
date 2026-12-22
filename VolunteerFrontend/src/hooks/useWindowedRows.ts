import { useCallback, useEffect, useRef, useState } from 'react';

/** С какого числа строк список рисуется окном (виртуализация); меньшие списки рисуются целиком, как раньше. */
export const WINDOW_FROM = 150;

/**
 * Виртуализация длинного списка (режим «Все»): в DOM только строки, попадающие в область прокрутки, плюс запас;
 * вместо остальных — распорки высотой «средняя строка × количество». Средняя высота измеряется по нарисованным
 * строкам, поэтому подходят и таблицы, и списки с разной высотой строк.
 *
 * Возвращает [ref, окно]. Контейнер (tbody / ul) получает ref; распорки рисует сам список: `<Spacer height={padTop} />` в начале и в конце.
 */
export function useWindowedRows<E extends HTMLElement>(count: number, { enabled = true, estimate = 64, overscan = 10 } = {}) {
  const ref = useRef<E>(null);
  const avg = useRef(estimate);
  const on = enabled && count > WINDOW_FROM;
  const [range, setRange] = useState({ start: 0, end: Math.min(count, 50), row: estimate });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const scroller = (el.closest('[data-scroll-root]') as HTMLElement | null) ?? document.documentElement;
    const rows = Array.from(el.children).filter(c => !(c as HTMLElement).dataset.spacer) as HTMLElement[];
    if (rows.length > 0) {
      const h = rows.reduce((s, r) => s + r.offsetHeight, 0) / rows.length;
      if (h > 0) avg.current = h;
    }
    const top = el.getBoundingClientRect().top - (scroller === document.documentElement ? 0 : scroller.getBoundingClientRect().top);
    const viewport = scroller === document.documentElement ? window.innerHeight : scroller.clientHeight;
    const from = Math.max(0, -top);
    const start = Math.max(0, Math.floor(from / avg.current) - overscan);
    const end = Math.min(count, Math.ceil((from + viewport) / avg.current) + overscan);
    const row = avg.current;
    setRange(r => (r.start === start && r.end === end && Math.abs(r.row - row) < 1 ? r : { start, end, row }));
  }, [count, overscan]);

  useEffect(() => {
    if (!on) return;
    const el = ref.current;
    if (!el) return;
    const scroller = (el.closest('[data-scroll-root]') as HTMLElement | null) ?? window;
    let frame = 0;
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    schedule();
    scroller.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => { cancelAnimationFrame(frame); scroller.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule); };
  }, [on, measure]);

  if (!on) return [ref, { on: false, start: 0, end: count, padTop: 0, padBottom: 0 }] as const;
  const start = Math.min(range.start, count);
  const end = Math.min(Math.max(range.end, start), count);
  return [ref, { on: true, start, end, padTop: start * range.row, padBottom: (count - end) * range.row }] as const;
}
