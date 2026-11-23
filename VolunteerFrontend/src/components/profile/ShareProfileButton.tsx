import { useRef, useState } from 'react';
import { Modal } from '../Modal';
import { VolIcon } from '../afisha/VolIcon';
import { useNotification } from '../../context/NotificationContext';

/** Публичная ссылка на профиль. Сайт работает на HashRouter, поэтому адрес вида …/#/users/{id}. */
export function profileUrl(userId: string) {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#/users/${userId}`;
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Старые браузеры и http без secure context: копируем через скрытое поле.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

const SHARE_TARGETS = [
  { key: 'tg', label: 'Telegram', color: 'bg-[#229ED9]', icon: 'fab fa-telegram-plane',
    href: (url: string, text: string) => `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
  { key: 'vk', label: 'ВКонтакте', color: 'bg-[#0077FF]', icon: 'fab fa-vk',
    href: (url: string, text: string) => `https://vk.com/share.php?url=${encodeURIComponent(url)}&title=${encodeURIComponent(text)}` },
  { key: 'wa', label: 'WhatsApp', color: 'bg-[#25D366]', icon: 'fab fa-whatsapp',
    href: (url: string, text: string) => `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}` },
];

/**
 * «Поделиться профилем»: окно со ссылкой (копируется одной кнопкой) и быстрыми кнопками Telegram / ВКонтакте /
 * WhatsApp. На телефоне есть ещё системное «Поделиться» (navigator.share) — там же мессенджеры, которых нет в списке.
 */
export function ShareProfileButton({ userId, name, className = '' }: { userId: string; name: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`vol-profile-btn ${className}`}>
        <i className="fas fa-share-nodes" aria-hidden />
        <span>Поделиться профилем</span>
      </button>
      <ShareProfileDialog userId={userId} name={name} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Само окно «Поделиться профилем»: открывается и кнопкой в шапке профиля, и из меню карточки в списках людей. */
export function ShareProfileDialog({ userId, name, open, onClose }: { userId: string; name: string; open: boolean; onClose: () => void }) {
  const { notify } = useNotification();
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const url = profileUrl(userId);
  const text = `${name} — профиль на сайте «Волонтёры ПМР»`;
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copy = async () => {
    const ok = await copyText(url);
    if (ok) { setCopied(true); window.setTimeout(() => setCopied(false), 2200); }
    else { input.current?.select(); notify('Не получилось скопировать — выделите ссылку и скопируйте вручную', 'error'); }
  };

  const nativeShare = async () => {
    try { await navigator.share({ title: name, text, url }); }
    catch { /* пользователь закрыл системное окно — это не ошибка */ }
  };

  return (
    <Modal isOpen={open} onClose={onClose} title="Поделиться профилем" maxWidth="max-w-md">
      <p className="vol-text-sm mb-4">Отправьте ссылку друзьям или опубликуйте её в соцсетях — по ней откроется профиль с участием в мероприятиях.</p>

      <label htmlFor={`share-profile-url-${userId}`} className="mb-1.5 block text-ctrl font-medium text-vol-fg">Ссылка на профиль</label>
      <div className="flex gap-2">
        <input id={`share-profile-url-${userId}`} ref={input} readOnly value={url} onFocus={e => e.currentTarget.select()}
          className="h-11 min-w-0 flex-1 rounded-control border border-vol-ctrl bg-vol-bg px-3.5 text-body-sm text-vol-fg outline-none focus:border-primary focus:ring-2 focus:ring-primary/40" />
        <button type="button" onClick={copy}
          className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-control px-4 text-ctrl font-semibold text-white transition ${copied ? 'bg-vol-green' : 'bg-primary hover:bg-primary-dark'}`}>
          {copied ? <><VolIcon n="check" size={16} />Скопировано</> : <><i className="far fa-copy" aria-hidden />Копировать</>}
        </button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">{copied ? 'Ссылка скопирована' : ''}</p>

      <p className="mb-2 mt-5 text-ctrl font-medium text-vol-fg">Отправить в</p>
      <div className="grid grid-cols-3 gap-2">
        {SHARE_TARGETS.map(t => (
          <a key={t.key} href={t.href(url, text)} target="_blank" rel="noopener noreferrer"
            className="group flex flex-col items-center gap-1.5 rounded-xl border border-vol-line bg-vol-surface px-2 py-3 text-meta font-medium text-vol-fg transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm">
            <span className={`grid h-10 w-10 place-items-center rounded-full text-lg text-white ${t.color}`} aria-hidden><i className={t.icon} /></span>
            {t.label}
          </a>
        ))}
      </div>
      {canNativeShare && (
        <button type="button" onClick={nativeShare}
          className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-control border border-vol-line text-ctrl font-medium text-vol-fg hover:bg-vol-bg">
          <i className="fas fa-arrow-up-from-bracket" aria-hidden />Другие приложения
        </button>
      )}
    </Modal>
  );
}
