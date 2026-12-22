import type { ReactNode } from 'react';
import { useSecureSrc } from '../SecureImage';

/**
 * Обложка мероприятия или новости в списках админки (сетка и список). Фото заполняет рамку (`object-cover`), рамка
 * задаётся классами снаружи, поэтому карточки одной высоты. Фото черновика не публичное: useSecureSrc повторяет
 * запрос с токеном. Нет фото или оно не загрузилось — спокойная заглушка тёмной темы, без «сломанной картинки».
 * `children` ложатся поверх фото (дата, статус, галочка выбора).
 */
export function AdminCover({ src, alt = '', icon = 'fa-image', className = '', children }: {
  src?: string | null; alt?: string; icon?: string; className?: string; children?: ReactNode;
}) {
  const resolved = useSecureSrc(src);
  const ok = !!resolved.src && !resolved.failed;
  return (
    <div className={`admin-cover relative overflow-hidden bg-surface-3 ${className}`}>
      {ok
        ? <img src={resolved.src!} alt={alt} loading="lazy" decoding="async" onError={resolved.onError}
            className="absolute inset-0 w-full h-full object-cover" />
        : <span className="admin-cover-empty absolute inset-0 grid place-items-center text-ink-400" role={alt ? 'img' : undefined}
            aria-label={alt ? `${alt}: фото не добавлено` : undefined} aria-hidden={alt ? undefined : true}>
            <i className={`far ${icon} text-2xl opacity-70`} aria-hidden />
          </span>}
      {children}
    </div>
  );
}
