import type { ReactNode } from 'react';
import type { Tone } from './ui/StatusBadge';

/** Значок состояния для светлых публичных страниц: StatusBadge рассчитан на тёмные кабинеты и здесь выглядит чёрным. */
const LIGHT: Record<Tone, string> = {
  success: 'bg-green-50 text-green-800 border-green-200',
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  cancelled: 'bg-red-50 text-red-800 border-red-200',
  error: 'bg-red-50 text-red-800 border-red-200',
  draft: 'bg-gray-100 text-gray-700 border-gray-200',
  neutral: 'bg-gray-100 text-gray-700 border-gray-200',
  completed: 'bg-sky-50 text-sky-800 border-sky-200',
  brand: 'bg-blue-50 text-blue-800 border-blue-200',
};

export function PublicStatus({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-meta font-medium whitespace-nowrap ${LIGHT[tone]}`}>{children}</span>;
}
