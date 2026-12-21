import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { myCoordinationApi } from '../../api/coordination';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { useAuth } from '../../context/AuthContext';
import { PublicEmpty, PublicError } from '../../components/PublicStates';
import { LoadingState } from '../../components/ui/PageStates';
import { PublicStatus } from '../../components/PublicStatus';
import { useNotification } from '../../context/NotificationContext';
import type { HelpCategory, HelpRequest, HelpRequestForm } from '../../types/coordination';
import { adminErrorMessage } from '../../utils/adminErrors';
import { loginState } from '../../utils/redirect';
import { HELP_CATEGORIES, HELP_LOOK, formatDate } from '../../utils/coordination';

const control = 'w-full px-3.5 py-2.5 text-body-sm bg-vol-surface border border-vol-ctrl rounded-control focus:ring-2 focus:ring-primary/40 focus:border-primary outline-none';

const EMPTY: HelpRequestForm = {
  title: '', description: '', category: 'Household', city: '', address: '', contactName: '', contactPhone: '', contactEmail: '', neededBy: '', consent: false,
};

type Errors = Partial<Record<keyof HelpRequestForm, string>>;

/** Проверка до отправки: те же обязательные поля, что требует сервер. */
function check(form: HelpRequestForm): Errors {
  const errors: Errors = {};
  if (!form.title.trim()) errors.title = 'Кратко напишите, какая нужна помощь.';
  if (!form.description.trim()) errors.description = 'Опишите, что нужно сделать.';
  if (!form.city.trim()) errors.city = 'Укажите город или село.';
  if (!form.contactName.trim()) errors.contactName = 'Укажите, к кому обращаться.';
  const email = form.contactEmail?.trim() ?? '';
  if (email !== '' && !/^\S+@\S+\.\S+$/.test(email)) errors.contactEmail = 'Проверьте адрес электронной почты.';
  if (!/^\+?[0-9\s\-()]{5,32}$/.test(form.contactPhone.trim()) || form.contactPhone.replace(/\D/g, '').length < 5) errors.contactPhone = 'Укажите телефон: цифры, пробелы, скобки, дефис и «+» в начале.';
  if (!form.consent) errors.consent = 'Без согласия на обработку данных заявку принять нельзя.';
  return errors;
}

/** Ответ сервера «Validation failed» называет поля с большой буквы. */
function serverErrors(err: unknown): Errors {
  if (!axios.isAxiosError(err)) return {};
  const raw = (err.response?.data as { errors?: Record<string, string[]> } | undefined)?.errors ?? {};
  return Object.fromEntries(Object.entries(raw).map(([key, messages]) => [key.charAt(0).toLowerCase() + key.slice(1), messages[0]]));
}

export function HelpPage() {
  const { user, loading } = useAuth();
  return (
    <div className="wrap py-8 sm:py-12 space-y-8">
      <header className="space-y-2">
        <h1 className="vol-h1">Нужна помощь?</h1>
        <p className="vol-lead">Оставьте заявку — регистрироваться не обязательно. Волонтёрская организация возьмёт её в работу. Ваши контакты увидят только администратор и та организация, которая взяла заявку.</p>
      </header>
      {loading ? <LoadingState /> : <Requests signedIn={!!user} />}
    </div>
  );
}

/** Форма заявки для всех; рядом — свои заявки (вошедшему) или объяснение, что будет дальше (гостю). */
function Requests({ signedIn }: { signedIn: boolean }) {
  const { notify } = useNotification();
  const [items, setItems] = useState<HelpRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<HelpRequestForm>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ email: boolean } | null>(null);
  const confirm = useConfirm();
  // Заявка, отмена которой уже отправлена: кнопки отмены заблокированы до ответа.
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!signedIn) return;
    setError(null);
    try {
      setItems((await myCoordinationApi.helpRequests(0, 100)).items);
    } catch (err) {
      setError(adminErrorMessage(err, 'Не удалось загрузить ваши заявки.'));
    }
  }, [signedIn]);
  useEffect(() => { void load(); }, [load]);

  const set = <K extends keyof HelpRequestForm>(key: K, value: HelpRequestForm[K]) => setForm(f => ({ ...f, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found = check(form);
    setErrors(found);
    if (Object.keys(found).length > 0 || busy) return;
    setBusy(true);
    setSent(null);
    try {
      const email = signedIn ? null : form.contactEmail?.trim() || null;
      await myCoordinationApi.createHelpRequest({ ...form, address: form.address?.trim() || null, neededBy: form.neededBy || null, contactEmail: email });
      notify('Заявка отправлена');
      setSent({ email: email !== null });
      setForm(EMPTY);
      await load();
    } catch (err) {
      setErrors(serverErrors(err));
      notify(adminErrorMessage(err, 'Не удалось отправить заявку.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (request: HelpRequest) => {
    if (cancellingId) return;
    if (!(await confirm({ title: 'Отменить заявку?', message: `Отменить заявку «${request.title}»?`, confirmLabel: 'Отменить заявку', danger: true }))) return;
    setCancellingId(request.id);
    try {
      await myCoordinationApi.cancelHelpRequest(request.id);
      notify('Заявка отменена');
    } catch (err) {
      notify(adminErrorMessage(err, 'Не удалось отменить заявку.'), 'error');
    }
    try { await load(); } finally { setCancellingId(null); }
  };

  return (
    <div className="grid lg:grid-cols-2 gap-8 items-start">
      <Card tone="public" padding="lg">
        <h2 className="vol-compact mb-4">Новая заявка</h2>
        {sent && !signedIn && (
          <p role="status" className="mb-4 rounded-card border border-green-200 bg-green-50 px-4 py-3 text-body-sm text-green-900">
            Заявка принята. Мы свяжемся с вами по телефону{sent.email ? ', а об изменениях напишем на вашу почту' : ''}.
          </p>
        )}
        <form onSubmit={submit} noValidate className="space-y-4">
          <Row label="Какая нужна помощь" error={errors.title}>
            <input className={control} value={form.title} onChange={e => set('title', e.target.value)} maxLength={200} />
          </Row>
          <Row label="Вид помощи">
            <select className={control} value={form.category} onChange={e => set('category', e.target.value as HelpCategory)}>
              {Object.entries(HELP_CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Row>
          <Row label="Подробности" error={errors.description}>
            <textarea className={control} rows={4} value={form.description} onChange={e => set('description', e.target.value)} maxLength={2000} />
          </Row>
          <div className="grid sm:grid-cols-2 gap-4">
            <Row label="Город или село" error={errors.city}>
              <input className={control} value={form.city} onChange={e => set('city', e.target.value)} maxLength={100} />
            </Row>
            <Row label="Нужно к (необязательно)" error={errors.neededBy}>
              <input type="date" className={control} value={form.neededBy ?? ''} onChange={e => set('neededBy', e.target.value)} />
            </Row>
          </div>
          <Row label="Адрес (необязательно)" error={errors.address}>
            <input className={control} value={form.address ?? ''} onChange={e => set('address', e.target.value)} maxLength={300} autoComplete="street-address" />
          </Row>
          <div className="grid sm:grid-cols-2 gap-4">
            <Row label="Контактное лицо" error={errors.contactName}>
              <input className={control} value={form.contactName} onChange={e => set('contactName', e.target.value)} maxLength={150} autoComplete="name" />
            </Row>
            <Row label="Телефон" error={errors.contactPhone}>
              <input type="tel" className={control} value={form.contactPhone} onChange={e => set('contactPhone', e.target.value)} maxLength={32} autoComplete="tel" />
            </Row>
          </div>
          {!signedIn && (
            <Row label="E-mail (необязательно)" error={errors.contactEmail}>
              <input type="email" className={control} value={form.contactEmail ?? ''} onChange={e => set('contactEmail', e.target.value)} maxLength={256} autoComplete="email" />
              <span className="vol-meta block mt-1 font-normal">Напишем на этот адрес, возьмут ли заявку в работу или откажут.</span>
            </Row>
          )}
          <div>
            <label className="flex items-start gap-2 text-body-sm">
              <input type="checkbox" className="mt-1" checked={form.consent} onChange={e => set('consent', e.target.checked)} />
              <span>Согласен(на) на обработку персональных данных в соответствии с <Link to="/privacy" className="underline">политикой конфиденциальности</Link>.</span>
            </label>
            {errors.consent && <p role="alert" className="text-meta text-danger-700 mt-1">{errors.consent}</p>}
          </div>
          <Button type="submit" size="lg" full loading={busy}>Отправить заявку</Button>
        </form>
      </Card>

      {!signedIn ? (
        <Card tone="public" padding="lg" className="space-y-3">
          <h2 className="vol-compact">Что будет дальше</h2>
          <p className="vol-text-sm">Организация позвонит по указанному телефону. Если оставите e-mail, мы напишем, взяли ли заявку, а при отказе — объясним причину.</p>
          <p className="vol-text-sm">Чтобы видеть состояние заявки на сайте и отменить её самому, войдите до отправки.</p>
          <div className="flex flex-wrap gap-2">
            <Link to="/login" state={loginState('/help')} className="btn btn-secondary no-underline">Войти</Link>
            <Link to="/register" className="btn btn-secondary no-underline">Регистрация</Link>
          </div>
        </Card>
      ) : (
      <section aria-labelledby="mine-title" className="space-y-4">
        <h2 id="mine-title" className="vol-compact">Мои заявки</h2>
        {error ? <PublicError message={error} onRetry={load} /> : !items ? <LoadingState /> : items.length === 0 ? (
          <PublicEmpty icon="fa-hand-holding-heart" title="Заявок пока нет" />
        ) : items.map(r => (
          <Card key={r.id} tone="public" padding="md" as="article" className="space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="vol-h3">{r.title}</h3>
              <PublicStatus tone={HELP_LOOK[r.status].tone}>{HELP_LOOK[r.status].label}</PublicStatus>
            </div>
            <p className="vol-meta">{HELP_CATEGORIES[r.category]} · {r.city} · подана {formatDate(r.createdAt)}</p>
            <p className="vol-text-sm whitespace-pre-line break-words">{r.description}</p>
            {r.organizationName && <p className="vol-text-sm">Взяла в работу: {r.organizationName}{r.responsibleName && <> · ответственный: {r.responsibleName}</>}</p>}
            {r.resolutionComment && <p className="vol-text-sm">Комментарий: {r.resolutionComment}</p>}
            {(r.status === 'New' || r.status === 'Accepted' || r.status === 'InProgress') && (
              <Button variant="secondary" size="sm" loading={cancellingId === r.id} disabled={cancellingId !== null} onClick={() => cancel(r)}>Отменить заявку</Button>
            )}
          </Card>
        ))}
      </section>
      )}
    </div>
  );
}

function Row({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label className="block text-ctrl font-medium text-vol-fg">
        <span className="block mb-1.5">{label}</span>
        {children}
      </label>
      {error && <p role="alert" className="text-meta text-danger-700 mt-1">{error}</p>}
    </div>
  );
}
