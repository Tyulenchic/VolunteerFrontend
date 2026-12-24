import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  siteContentApi, siteContentConflict, SITE_CONTENT_RENEW_SECONDS, type SiteContentLock, type SiteContentState,
} from '../../api/siteContent';
import { ContentEditor } from '../../components/admin/ContentEditor';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/PageStates';
import { Segmented } from '../../components/ui/Segmented';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useNotification } from '../../context/NotificationContext';
import { useSiteContent } from '../../context/SiteContentContext';
import { CONTENT_GROUPS, parseStored, serialize, type ContentEntry } from '../../content/registry';
import { adminErrorMessage } from '../../utils/adminErrors';

/** Сколько без правки, и блок освобождается (черновик остаётся). */
const IDLE_MS = 15 * 60 * 1000;
const LOCKS_POLL_MS = 15 * 1000;

/**
 * Состояние правки одного блока в этой вкладке:
 * editing — блок занят, можно править; idle — освобождён из-за бездействия; lost — блокировка истекла;
 * taken — блок занят другим человеком или другой вкладкой. Во всех случаях черновик сохраняется.
 * conflict — на сайте уже другой текст (версия изменилась): показываем оба варианта.
 */
interface Session {
  phase: 'editing' | 'idle' | 'lost' | 'taken';
  baseVersion: string;
  baseValue: string | null;
  conflict: SiteContentState | null;
  lock: SiteContentLock | null;
}

const newLockKey = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

const ENTRY_BY_KEY = new Map(CONTENT_GROUPS.flatMap(g => g.entries.map(e => [e.key, { entry: e, group: g }] as const)));

const lockedText = (lock: SiteContentLock | null | undefined) =>
  lock?.isMe ? 'Вы редактируете этот текст в другой вкладке.' : `Сейчас редактирует ${lock?.editorName ?? 'другой администратор'}.`;

const authorText = (name: string | null | undefined, at: string | null | undefined) => {
  const who = name ?? 'Другой администратор';
  if (!at) return who;
  const when = new Date(at);
  return Number.isNaN(when.getTime()) ? who : `${who}, ${when.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}`;
};

/**
 * «Тексты сайта»: администратор правит содержимое главной, подвала и статических страниц без обращения к коду.
 * Перед правкой блок занимается («Редактировать»): второй администратор видит, кто правит, и не может затереть чужой текст.
 * Сервер дополнительно проверяет версию при сохранении. Черновик хранится отдельно от списка, поэтому не теряется
 * при переключении страницы и при обновлении текстов.
 */
export function AdminContentPage() {
  const { notify } = useNotification();
  const confirm = useConfirm();
  const { overrides, reload, status, retry } = useSiteContent();
  const [groupId, setGroupId] = useState(CONTENT_GROUPS[0].id);
  const group = CONTENT_GROUPS.find(g => g.id === groupId) ?? CONTENT_GROUPS[0];
  const [lockKey] = useState(newLockKey);
  const [sessions, setSessions] = useState<Map<string, Session>>(() => new Map());
  const [drafts, setDrafts] = useState<Map<string, unknown>>(() => new Map());
  const [locks, setLocks] = useState<SiteContentLock[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  // Сохранённое только что: показываем его, пока список текстов не обновился (если обновить не удалось).
  // Привязано к списку, на котором сделано сохранение: после успешного обновления список новый и запись не применяется.
  const [saved, setSaved] = useState<{ base: ReadonlyMap<string, string>; values: Map<string, string | null> } | null>(null);
  const sessionsRef = useRef(sessions);
  const lastActivity = useRef(0);

  useEffect(() => { sessionsRef.current = sessions; }, [sessions]);
  useEffect(() => { lastActivity.current = Date.now(); }, []);

  const touch = useCallback(() => { lastActivity.current = Date.now(); }, []);

  const patchSession = useCallback((key: string, patch: Partial<Session>) => {
    setSessions(prev => {
      const cur = prev.get(key);
      if (!cur) return prev;
      return new Map(prev).set(key, { ...cur, ...patch });
    });
  }, []);

  const rememberSaved = useCallback((key: string, value: string | null) => {
    setSaved(prev => {
      const values = new Map(prev && prev.base === overrides ? prev.values : undefined);
      values.set(key, value);
      return { base: overrides, values };
    });
  }, [overrides]);

  const storedOf = (key: string): string | undefined => {
    const v = saved && saved.base === overrides ? saved.values.get(key) : undefined;
    return v !== undefined ? v ?? undefined : overrides.get(key);
  };

  const removeSession = useCallback((key: string) => {
    setSessions(prev => { const next = new Map(prev); next.delete(key); return next; });
    setDrafts(prev => { const next = new Map(prev); next.delete(key); return next; });
  }, []);

  const setDraft = useCallback((key: string, value: unknown) => {
    touch();
    setDrafts(prev => new Map(prev).set(key, value));
  }, [touch]);

  const refreshLocks = useCallback(async () => {
    try { setLocks(await siteContentApi.locks()); } catch { /* список необязательный: без него правка всё равно защищена на сервере */ }
  }, []);

  // Кто что правит: обновляем раз в 15 секунд и сразу при возврате на вкладку.
  useEffect(() => {
    if (status !== 'ready') return;
    let alive = true;
    const load = () => { siteContentApi.locks().then(l => { if (alive) setLocks(l); }).catch(() => undefined); };
    load();
    const timer = setInterval(load, LOCKS_POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [status]);

  // Продление занятых блоков; при бездействии — освобождение.
  useEffect(() => {
    const timer = setInterval(() => {
      const idle = Date.now() - lastActivity.current > IDLE_MS;
      sessionsRef.current.forEach((s, key) => {
        if (s.phase !== 'editing') return;
        if (idle) {
          siteContentApi.release(key, lockKey).catch(() => undefined);
          patchSession(key, { phase: 'idle' });
          return;
        }
        siteContentApi.renew(key, lockKey).catch((err: unknown) => {
          const c = siteContentConflict(err);
          if (c?.code === 'SiteContentLockLost') patchSession(key, { phase: 'lost' });
          else if (c?.code === 'SiteContentLocked') patchSession(key, { phase: 'taken', lock: c.lock });
        });
      });
    }, SITE_CONTENT_RENEW_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [lockKey, patchSession]);

  // Закрыли вкладку или ушли со страницы: отдаём все занятые блоки.
  useEffect(() => {
    const leave = () => sessionsRef.current.forEach((s, key) => { if (s.phase === 'editing') siteContentApi.releaseOnLeave(key, lockKey); });
    window.addEventListener('pagehide', leave);
    return () => { window.removeEventListener('pagehide', leave); leave(); };
  }, [lockKey]);

  const draftOf = (entry: ContentEntry, session: Session | undefined): unknown =>
    drafts.has(entry.key) ? drafts.get(entry.key) : parseStored(entry, session?.baseValue ?? undefined);

  /** Занять блок. takeOver — забрать свой блок из другой вкладки. */
  const startEdit = async (entry: ContentEntry, takeOver = false): Promise<Session | null> => {
    const key = entry.key;
    const cur = sessionsRef.current.get(key);
    touch();
    setPending(`${key}:edit`);
    try {
      const res = await siteContentApi.lock(key, lockKey, takeOver);
      void refreshLocks();
      if (cur) {
        // Продолжение: если за время простоя текст на сайте изменился, сначала показываем оба варианта.
        const next: Session = res.version === cur.baseVersion
          ? { ...cur, phase: 'editing', conflict: null, lock: null }
          : { ...cur, phase: 'editing', conflict: res, lock: null };
        patchSession(key, next);
        return next;
      }
      const next: Session = { phase: 'editing', baseVersion: res.version, baseValue: res.value, conflict: null, lock: null };
      setSessions(prev => new Map(prev).set(key, next));
      setDrafts(prev => new Map(prev).set(key, parseStored(entry, res.value ?? undefined)));
      return next;
    } catch (err) {
      const c = siteContentConflict(err);
      if (c?.code === 'SiteContentLocked') {
        notify(lockedText(c.lock), 'error');
        if (cur) patchSession(key, { phase: 'taken', lock: c.lock });
        void refreshLocks();
      } else {
        notify(adminErrorMessage(err, 'Не удалось занять блок для правки.'), 'error');
      }
      return null;
    } finally {
      setPending(null);
    }
  };

  /** Сохранить текст. version — по умолчанию версия, с которой начата правка. */
  const save = async (entry: ContentEntry, version?: string) => {
    const key = entry.key;
    const cur = sessionsRef.current.get(key);
    if (!cur || cur.phase !== 'editing') return;
    touch();
    setPending(`${key}:save`);
    try {
      const text = serialize(entry, draftOf(entry, cur));
      await siteContentApi.save(key, text, version ?? cur.baseVersion, lockKey);
      rememberSaved(key, text);
      removeSession(key);
      notify('Текст сохранён и уже виден на сайте');
      await reload();
      void refreshLocks();
    } catch (err) {
      const c = siteContentConflict(err);
      if (c?.code === 'SiteContentChanged' && c.current) {
        patchSession(key, { conflict: c.current });
        notify('Текст на сайте уже изменил другой администратор. Посмотрите оба варианта.', 'error');
      } else if (c?.code === 'SiteContentLocked') {
        patchSession(key, { phase: 'taken', lock: c.lock });
        notify(lockedText(c.lock), 'error');
      } else if (c?.code === 'SiteContentLockLost') {
        patchSession(key, { phase: 'lost' });
        notify('Блокировка истекла. Черновик сохранён: нажмите «Продолжить», чтобы сохранить его.', 'error');
      } else {
        notify(adminErrorMessage(err, 'Не удалось сохранить текст.'), 'error');
      }
    } finally {
      setPending(null);
    }
  };

  const cancelEdit = (entry: ContentEntry) => {
    const key = entry.key;
    const cur = sessionsRef.current.get(key);
    touch();
    if (cur?.phase === 'editing') siteContentApi.release(key, lockKey).catch(() => undefined);
    removeSession(key);
    void refreshLocks();
  };

  const resolveTakeSite = (entry: ContentEntry) => {
    const key = entry.key;
    const cur = sessionsRef.current.get(key);
    if (!cur?.conflict) return;
    const site = cur.conflict;
    setDrafts(prev => new Map(prev).set(key, parseStored(entry, site.value ?? undefined)));
    patchSession(key, { baseVersion: site.version, baseValue: site.value, conflict: null });
  };

  const resolveKeepMine = (entry: ContentEntry) => {
    const key = entry.key;
    const cur = sessionsRef.current.get(key);
    if (!cur?.conflict) return;
    const site = cur.conflict;
    patchSession(key, { baseVersion: site.version, baseValue: site.value, conflict: null });
    void save(entry, site.version);
  };

  const reset = async (entry: ContentEntry) => {
    const key = entry.key;
    touch();
    const current = sessionsRef.current.get(key);
    const acquired = !(current?.phase === 'editing');
    const held = acquired ? await startEdit(entry) : current;
    if (!held || held.phase !== 'editing') return;
    const ok = await confirm({ title: 'Вернуть исходный текст?', message: 'Ваши изменения этого блока будут потеряны, на сайте снова появится исходный текст.', confirmLabel: 'Вернуть исходный' });
    if (!ok) {
      if (acquired) {
        siteContentApi.release(key, lockKey).catch(() => undefined);
        removeSession(key);
      }
      return;
    }
    const version = held.baseVersion;
    setPending(`${key}:reset`);
    try {
      await siteContentApi.reset(key, version, lockKey);
      rememberSaved(key, null);
      removeSession(key);
      notify('Исходный текст возвращён', 'info');
      await reload();
      void refreshLocks();
    } catch (err) {
      const c = siteContentConflict(err);
      if (c?.code === 'SiteContentChanged' && c.current) {
        patchSession(key, { conflict: c.current });
        notify('Текст на сайте уже изменил другой администратор. Посмотрите оба варианта.', 'error');
      } else if (c?.code === 'SiteContentLocked') {
        patchSession(key, { phase: 'taken', lock: c.lock });
        notify(lockedText(c.lock), 'error');
      } else {
        notify(adminErrorMessage(err, 'Не удалось вернуть исходный текст.'), 'error');
      }
    } finally {
      setPending(null);
    }
  };

  const lockOf = (key: string) => locks.find(l => l.key === key);
  const editingKeys = new Set([...sessions].filter(([, s]) => s.phase === 'editing').map(([k]) => k));
  const otherLocks = locks.filter(l => !editingKeys.has(l.key));
  const countInGroup = (id: string) => otherLocks.filter(l => ENTRY_BY_KEY.get(l.key)?.group.id === id).length;

  const header = (
    <PageHeader title="Тексты сайта"
      description="Правьте тексты главной страницы, подвала, «О нас», FAQ, правил и политики конфиденциальности. Изменения сразу видны посетителям; исходный текст всегда можно вернуть." />
  );

  // Без сохранённых текстов редактор показал бы исходные как действующие, и «Сохранить» затёрло бы прежнюю правку.
  if (status !== 'ready') {
    return (
      <div className="space-y-5">
        {header}
        <Card>
          {status === 'loading' ? <LoadingState />
            : <ErrorState message="Не удалось загрузить сохранённые тексты. Править их можно будет после загрузки." onRetry={() => void retry()} />}
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5" onPointerDown={touch} onKeyDown={touch}>
      {header}

      {otherLocks.length > 0 && (
        <div className="p-3 rounded-control bg-warning-50 border border-warning-200 text-[13px] text-ink-700 space-y-1.5">
          <p className="font-medium">Сейчас редактируют:</p>
          <ul className="space-y-1">
            {otherLocks.map(l => {
              const found = ENTRY_BY_KEY.get(l.key);
              return (
                <li key={l.key} className="break-words">
                  <span className="font-medium">{l.isMe ? 'Вы, в другой вкладке' : (l.editorName ?? 'Другой администратор')}</span>
                  {found && <> · {found.group.title}, {found.entry.label}</>}
                  {found && <> — <button type="button" className="text-brand-700 underline" onClick={() => setGroupId(found.group.id)}>открыть</button></>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <Segmented label="Страница" value={groupId} onChange={setGroupId}
        options={CONTENT_GROUPS.map(g => ({
          value: g.id, label: g.title, icon: g.icon,
          count: countInGroup(g.id), countTone: 'action', countLabel: 'Есть правка или занятый блок',
        }))} />

      <div className="flex items-center justify-between gap-3">
        <h2 className="section-title">{group.title}</h2>
        <Link to={group.path} target="_blank" className="text-sm text-brand-700 hover:underline no-underline">
          Открыть страницу <i className="fas fa-arrow-up-right-from-square text-[11px]" aria-hidden />
        </Link>
      </div>

      <div className="space-y-4">
        {group.entries.map(entry => {
          const session = sessions.get(entry.key);
          return (
            <EntryCard key={`${group.id}:${entry.key}`} entry={entry}
              stored={storedOf(entry.key)}
              value={session || drafts.has(entry.key) ? draftOf(entry, session) : parseStored(entry, storedOf(entry.key))}
              session={session}
              lock={lockOf(entry.key)}
              busy={pending?.startsWith(`${entry.key}:`) ?? false}
              anyBusy={pending !== null}
              onChange={v => setDraft(entry.key, v)}
              onEdit={takeOver => void startEdit(entry, takeOver)}
              onSave={() => void save(entry)}
              onCancel={() => cancelEdit(entry)}
              onReset={() => void reset(entry)}
              onTakeSite={() => resolveTakeSite(entry)}
              onKeepMine={() => resolveKeepMine(entry)} />
          );
        })}
      </div>
    </div>
  );
}

interface EntryCardProps {
  entry: ContentEntry;
  stored: string | undefined;
  value: unknown;
  session: Session | undefined;
  lock: SiteContentLock | undefined;
  busy: boolean;
  anyBusy: boolean;
  onChange: (v: unknown) => void;
  onEdit: (takeOver: boolean) => void;
  onSave: () => void;
  onCancel: () => void;
  onReset: () => void;
  onTakeSite: () => void;
  onKeepMine: () => void;
}

function EntryCard({ entry, stored, value, session, lock, busy, anyBusy, onChange, onEdit, onSave, onCancel, onReset, onTakeSite, onKeepMine }: EntryCardProps) {
  const editing = session?.phase === 'editing';
  const changed = stored !== undefined;
  // Чужой блок: другой администратор или этот же администратор в другой вкладке.
  const otherEditor = !editing && lock && !lock.isMe ? (lock.editorName ?? 'Другой администратор') : null;
  const otherTab = !editing && lock?.isMe === true;
  const dirty = !!session && serialize(entry, value) !== serialize(entry, parseStored(entry, session.baseValue ?? undefined));
  const conflict = session?.conflict ?? null;
  const showText = (raw: string | null) => (raw === null ? 'Исходный текст (изменений нет)' : raw);

  return (
    <Card className="p-5 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-ink-900 break-words min-w-0">{entry.label}</h3>
        {changed ? <StatusBadge tone="brand">Изменён</StatusBadge> : <StatusBadge tone="neutral">Исходный</StatusBadge>}
        {dirty && <StatusBadge tone="pending">Не сохранено</StatusBadge>}
        {otherEditor && <StatusBadge tone="warning">Редактирует {otherEditor}</StatusBadge>}
        {otherTab && <StatusBadge tone="warning">Вы редактируете в другой вкладке</StatusBadge>}
      </div>
      {entry.hint && <p className="meta">{entry.hint}</p>}

      {session && session.phase !== 'editing' && (
        <div role="status" className="p-3 rounded-control bg-surface-2 border border-line text-[13px] text-ink-700">
          {session.phase === 'idle' && 'Вы давно не правили блок, он освобождён. Черновик сохранён.'}
          {session.phase === 'lost' && 'Блокировка истекла, блок свободен. Черновик сохранён.'}
          {session.phase === 'taken' && `${lockedText(session.lock)} Черновик сохранён.`}
        </div>
      )}

      {conflict && (
        <div role="alert" className="p-3 rounded-control bg-warning-50 border border-warning-200 space-y-3 text-[13px]">
          <p className="font-medium text-ink-900">Текст на сайте изменил {authorText(conflict.updatedByName, conflict.updatedAt)}. Выберите, какой оставить.</p>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="min-w-0">
              <p className="font-medium text-ink-700 mb-1">Ваш текст</p>
              <pre className="whitespace-pre-wrap break-words max-h-48 overflow-auto p-2 rounded bg-surface-3 text-ink-800 font-sans">{serialize(entry, value)}</pre>
            </div>
            <div className="min-w-0">
              <p className="font-medium text-ink-700 mb-1">Сейчас на сайте</p>
              <pre className="whitespace-pre-wrap break-words max-h-48 overflow-auto p-2 rounded bg-surface-3 text-ink-800 font-sans">{showText(conflict.value)}</pre>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={onKeepMine} loading={busy} disabled={anyBusy}>Сохранить мой текст</Button>
            <Button size="sm" variant="secondary" onClick={onTakeSite} disabled={anyBusy}>Взять текст с сайта (мой заменится)</Button>
          </div>
        </div>
      )}

      <fieldset disabled={!editing} className="contents">
        <ContentEditor schema={entry} value={value} onChange={onChange} />
      </fieldset>

      <div className="flex flex-wrap gap-2 pt-1">
        {editing ? (
          <>
            <Button onClick={onSave} loading={busy && !conflict} disabled={!dirty || anyBusy || !!conflict}>Сохранить</Button>
            <Button variant="ghost" onClick={onCancel} disabled={anyBusy}>Отменить правки</Button>
          </>
        ) : session ? (
          <>
            <Button onClick={() => onEdit(false)} loading={busy} disabled={anyBusy || !!otherEditor}>Продолжить</Button>
            <Button variant="ghost" onClick={onCancel} disabled={anyBusy}>Отменить правки</Button>
          </>
        ) : otherTab ? (
          <Button onClick={() => onEdit(true)} loading={busy} disabled={anyBusy}>Продолжить здесь</Button>
        ) : (
          <Button onClick={() => onEdit(false)} loading={busy} disabled={anyBusy || !!otherEditor}>Редактировать</Button>
        )}
        {changed && (
          <Button variant="secondary" onClick={onReset} loading={busy && !editing} disabled={anyBusy || !!otherEditor || !!session?.conflict || otherTab}>
            <i className="fas fa-rotate-left" aria-hidden /> Вернуть исходный
          </Button>
        )}
      </div>
    </Card>
  );
}
