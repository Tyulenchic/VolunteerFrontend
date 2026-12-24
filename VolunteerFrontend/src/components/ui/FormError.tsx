import type { ReactNode } from 'react';
import { useAdminScope } from './AdminScope';

// Форму можно отправить клавишей Enter из верхнего поля: тогда прокручиваем к причине. Функция одна на все рендеры,
// поэтому прокрутка происходит только при появлении сообщения, а не при каждом вводе.
const reveal = (el: HTMLDivElement | null) => { el?.scrollIntoView?.({ block: 'nearest' }); };

/** Причина отказа. Ставится прямо над кнопкой сохранения: вверху длинной формы её не видно. */
export function FormError({ children }: { children: ReactNode }) {
  const admin = useAdminScope();
  if (!children) return null;
  // Цвета danger-* рассчитаны на панели; на светлых публичных страницах текст ими нечитаем.
  const tone = admin ? 'bg-danger-50 text-danger-700 border-danger-200' : 'bg-red-50 text-red-700 border-red-200';
  return (
    <div ref={reveal} role="alert" className={`p-3 border rounded-lg text-sm break-words scroll-mb-32 ${tone}`}>
      {children}
    </div>
  );
}
