import { Button } from './ui/Button';

/** Пустой список и ошибка на светлых публичных страницах: общие EmptyState и ErrorState рассчитаны на тёмные кабинеты. */
export function PublicEmpty({ title, hint, icon = 'fa-inbox' }: { title: string; hint?: string; icon?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-blue-50 text-blue-700"><i className={`fas ${icon}`} aria-hidden /></div>
      <p className="vol-h3 mt-1">{title}</p>
      {hint && <p className="vol-text-sm max-w-sm">{hint}</p>}
    </div>
  );
}

export function PublicError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 py-12 text-center" role="alert">
      <p className="vol-text">{message}</p>
      <Button onClick={onRetry}>Повторить</Button>
    </div>
  );
}
