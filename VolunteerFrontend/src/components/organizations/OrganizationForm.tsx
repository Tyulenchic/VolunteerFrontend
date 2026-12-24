import { useEffect, useImperativeHandle, useState, type Ref } from 'react';
import { useAuth } from '../../context/AuthContext';
import { organizationsApi } from '../../api/organizations';
import { PhotoField, stagePhoto, type PhotoSelection } from '../PhotoField';
import { Button } from '../ui/Button';
import { FormError } from '../ui/FormError';
import { useFormDirty } from '../../hooks/useCloseGuard';
import { adminErrorMessage } from '../../utils/adminErrors';
import { checkPhone, PHONE_HINT, PHONE_PLACEHOLDER } from '../../utils/phone';
import {
  ALL_CATEGORIES, ALL_DIRECTIONS, ALL_LEVELS, CATEGORY_LABEL, DIRECTION_LABEL, LEVEL_LABEL,
  type CustomOrganizationCategory, type MovementDirection, type MovementInput, type OrganizationCategory, type OrganizationDetails, type OrganizationLevel,
} from '../../types/organization';

const CITIES = ['Тирасполь', 'Бендеры', 'Рыбница', 'Дубоссары', 'Слободзея', 'Григориополь', 'Каменка'];
const MAX_MOVEMENTS = 20;

interface Props {
  /** Редактируемая организация; без неё — создание (только администратор). */
  initial?: OrganizationDetails | null;
  onSaved: (org: OrganizationDetails) => void;
  onCancel?: () => void;
  /** Есть ли несохранённое: окно, в котором открыта форма, спрашивает об этом перед закрытием. */
  dirtyRef?: Ref<boolean>;
}

/** Нормализованный номер («+37377712345») или null; формат уже проверен в validate(). */
const phoneValue = (raw: string | null | undefined): string | null => {
  const r = checkPhone(raw);
  return r.ok && r.value ? r.value : null;
};

const emptyMovement = (): MovementInput => ({ name: '', directions: [], leaderName: '', phone: '', email: '' });
const isEmail = (v: string) => /^\S+@\S+$/.test(v);
const isHttp = (v: string) => { try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; } };

/**
 * Форма организации: название и описание, тип и направления, контакты, волонтёрские движения, логотип и обложка.
 * Используется администратором (создание/изменение) и организатором (изменение своей организации).
 * Фото выбираются сразу и отправляются при сохранении — для новой организации тоже, без «сначала сохраните».
 */
export function OrganizationForm({ initial, onSaved, onCancel, dirtyRef }: Props) {
  const editing = !!initial;
  const { isAdmin } = useAuth();
  const [name, setName] = useState(initial?.name ?? '');
  const [shortName, setShortName] = useState(initial?.shortName ?? '');
  const [level, setLevel] = useState<OrganizationLevel>(initial?.level ?? 'School');
  const [categories, setCategories] = useState<OrganizationCategory[]>(initial?.categories ?? []);
  const [customOptions, setCustomOptions] = useState<CustomOrganizationCategory[]>(initial?.customCategories ?? []);
  const [customCodes, setCustomCodes] = useState<string[]>(initial?.customCategories.map(c => c.code) ?? []);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [city, setCity] = useState(initial?.city ?? '');
  const [phone, setPhone] = useState(initial?.contactPhone ?? '');
  const [email, setEmail] = useState(initial?.contactEmail ?? '');
  const [website, setWebsite] = useState(initial?.website ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [facebookUrl, setFacebookUrl] = useState(initial?.facebookUrl ?? '');
  const [telegramUrl, setTelegramUrl] = useState(initial?.telegramUrl ?? '');
  const [instagramUrl, setInstagramUrl] = useState(initial?.instagramUrl ?? '');
  const [vkUrl, setVkUrl] = useState(initial?.vkUrl ?? '');
  const [joinFormUrl, setJoinFormUrl] = useState(initial?.joinFormUrl ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [movements, setMovements] = useState<MovementInput[]>(
    initial?.movements.map(m => ({ name: m.name, directions: m.directions, leaderName: m.leaderName, phone: m.phone ?? '', email: m.email ?? '' })) ?? [],
  );
  const [logo, setLogo] = useState<PhotoSelection | null>(null);
  const [cover, setCover] = useState<PhotoSelection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = useFormDirty([name, shortName, level, categories, customCodes, city, phone, email, website, address,
    facebookUrl, telegramUrl, instagramUrl, vkUrl, joinFormUrl, description, movements, !!logo, !!cover]);
  useImperativeHandle(dirtyRef, () => dirty, [dirty]);

  // Список добавленных направлений: все, что есть на сервере, плюс уже выбранные у этой организации.
  useEffect(() => {
    let alive = true;
    organizationsApi.customCategories()
      .then(list => { if (alive) setCustomOptions(prev => [...list, ...prev.filter(p => !list.some(l => l.code === p.code))]); })
      .catch(() => { /* остаются выбранные у организации */ });
    return () => { alive = false; };
  }, []);

  const createCategory = async () => {
    const value = newCategory.trim().replace(/\s+/g, ' ');
    if (value.length < 2) { setCategoryError('Название направления — не короче 2 символов'); return; }
    setCategoryBusy(true);
    setCategoryError(null);
    try {
      const created = await organizationsApi.createCategory(value);
      setCustomOptions(list => [...list.filter(c => c.code !== created.code), created].sort((a, b) => a.name.localeCompare(b.name, 'ru')));
      setCustomCodes(codes => [...codes, created.code]);
      setNewCategory('');
      setAddingCategory(false);
    } catch (err) {
      setCategoryError(adminErrorMessage(err, 'Не удалось добавить направление. Попробуйте ещё раз.'));
    } finally {
      setCategoryBusy(false);
    }
  };

  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter(v => v !== value) : [...list, value]);
  const patchMovement = (i: number, patch: Partial<MovementInput>) =>
    setMovements(list => list.map((m, k) => (k === i ? { ...m, ...patch } : m)));

  const validate = (): string | null => {
    if (addingCategory && newCategory.trim()) return `Направление «${newCategory.trim()}» не добавлено: нажмите «Добавить» рядом с ним или очистите поле.`;
    if (!name.trim()) return 'Укажите название организации';
    if (!description.trim()) return 'Добавьте описание организации';
    if (email.trim() && !isEmail(email.trim())) return 'Контактный email указан неверно';
    if (website.trim() && !isHttp(website.trim())) return 'Адрес сайта должен начинаться с http:// или https://';
    for (const [title, value, allowHandle] of [['Facebook', facebookUrl, false], ['Telegram', telegramUrl, true], ['Instagram', instagramUrl, false], ['ВКонтакте', vkUrl, false], ['Форма вступления', joinFormUrl, false]] as const) {
      const v = value.trim();
      if (v && !isHttp(v) && !(allowHandle && /^@[A-Za-z0-9_]{4,32}$/.test(v))) return `${title}: ссылка должна начинаться с http:// или https://${allowHandle ? ' (или @имя)' : ''}`;
    }
    const orgPhone = checkPhone(phone);
    if (!orgPhone.ok) return `Телефон организации: ${orgPhone.error}`;
    for (const [i, m] of movements.entries()) {
      if (!m.name.trim()) return `Движение ${i + 1}: укажите название`;
      if (!m.leaderName.trim()) return `Движение ${i + 1}: укажите руководителя`;
      const movementPhone = checkPhone(m.phone);
      if (!movementPhone.ok) return `Движение ${i + 1}: ${movementPhone.error}`;
      if (m.email && m.email.trim() && !isEmail(m.email.trim())) return `Движение ${i + 1}: email указан неверно`;
    }
    return null;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) { setError(problem); return; }
    setError(null);
    setBusy(true);

    const base = {
      name: name.trim(), description: description.trim(),
      city: city.trim() || null, contactEmail: email.trim() || null, website: website.trim() || null,
      address: address.trim() || null, facebookUrl: facebookUrl.trim() || null, telegramUrl: telegramUrl.trim() || null,
      instagramUrl: instagramUrl.trim() || null, vkUrl: vkUrl.trim() || null, joinFormUrl: joinFormUrl.trim() || null,
      shortName: shortName.trim() || null, level, categories, customCategories: customCodes, contactPhone: phoneValue(phone),
      movements: movements.map(m => ({ ...m, name: m.name.trim(), leaderName: m.leaderName.trim(), phone: phoneValue(m.phone), email: m.email?.trim() || null })),
    };

    try {
      let saved: OrganizationDetails;
      if (initial) {
        saved = await organizationsApi.update(initial.id, base);
        // Логотип и обложка: новый файл, только кадр или удаление.
        for (const [kind, sel, existing] of [['logo', logo, initial.logoUrl], ['cover', cover, initial.coverUrl]] as const) {
          if (sel?.file) {
            const staged = await stagePhoto(sel);
            if (staged) saved = await organizationsApi.setImage(initial.id, kind, staged.imageId, staged.crop);
          } else if (sel?.removed) {
            saved = await organizationsApi.clearImage(initial.id, kind);
          } else if (sel?.crop && existing) {
            saved = await organizationsApi.setImageCrop(initial.id, kind, sel.crop);
          }
        }
      } else {
        const [stagedLogo, stagedCover] = [await stagePhoto(logo), await stagePhoto(cover)];
        saved = await organizationsApi.create({
          ...base,
          ...(stagedLogo && { logoImageId: stagedLogo.imageId, logoCrop: stagedLogo.crop }),
          ...(stagedCover && { coverImageId: stagedCover.imageId, coverCrop: stagedCover.crop }),
        });
      }
      onSaved(saved);
    } catch (err) {
      setError(adminErrorMessage(err, 'Не удалось сохранить организацию. Проверьте данные и попробуйте ещё раз.'));
    } finally {
      setBusy(false);
    }
  };

  const label = 'block text-[13px] font-medium text-ink-700 mb-1.5';
  const chip = (on: boolean) =>
    `px-3 py-1.5 rounded-full text-[13px] border transition ${on ? 'bg-brand-600 text-white border-brand-600' : 'border-line-strong text-ink-500 hover:bg-surface-3'}`;

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid sm:grid-cols-2 gap-5">
        <PhotoField purpose="orgLogo" label="Логотип" selection={logo} onChange={setLogo}
          existingUrl={initial?.logoUrl} existingCrop={initial?.logoCrop} disabled={busy} />
        <PhotoField purpose="orgCover" label="Обложка страницы" selection={cover} onChange={setCover}
          existingUrl={initial?.coverUrl} existingCrop={initial?.coverCrop} disabled={busy} />
      </div>

      <div>
        <label className={label} htmlFor="org-name">Полное название <span className="text-danger-700">*</span></label>
        <input id="org-name" value={name} onChange={e => setName(e.target.value)} maxLength={150} className="w-full px-3 py-2 text-sm" required />
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className={label} htmlFor="org-short">Короткое название</label>
          <input id="org-short" value={shortName} onChange={e => setShortName(e.target.value)} maxLength={100} placeholder="Для карточек и заголовков" className="w-full px-3 py-2 text-sm" />
        </div>
        <div>
          <label className={label} htmlFor="org-level">Тип организации</label>
          <select id="org-level" value={level} onChange={e => setLevel(e.target.value as OrganizationLevel)} className="w-full px-3 py-2 text-sm">
            {ALL_LEVELS.map(l => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </select>
        </div>
      </div>

      <div>
        <span className={label}>Направления деятельности</span>
        <div className="flex flex-wrap gap-2">
          {ALL_CATEGORIES.map(c => (
            <button key={c} type="button" aria-pressed={categories.includes(c)} onClick={() => setCategories(toggle(categories, c))} className={chip(categories.includes(c))}>
              {CATEGORY_LABEL[c]}
            </button>
          ))}
          {customOptions.map(c => (
            <button key={c.code} type="button" aria-pressed={customCodes.includes(c.code)} onClick={() => setCustomCodes(toggle(customCodes, c.code))} className={chip(customCodes.includes(c.code))}>
              {c.name}
            </button>
          ))}
          {isAdmin && (
            <button type="button" aria-expanded={addingCategory} aria-label="Добавить своё направление" title="Добавить своё направление"
              onClick={() => { setAddingCategory(v => !v); setCategoryError(null); }}
              className="px-3 py-1.5 rounded-full text-[13px] border border-dashed border-line-strong text-ink-500 hover:bg-surface-3">
              <i className="fas fa-plus" aria-hidden />
            </button>
          )}
        </div>
        {addingCategory && (
          <div className="mt-2 space-y-1.5">
            <div className="flex gap-2">
              <input type="text" value={newCategory} maxLength={40} onChange={e => setNewCategory(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void createCategory(); } }}
                placeholder="Название нового направления" aria-label="Название нового направления" className="flex-1 px-3 py-2 text-sm" autoFocus />
              <Button type="button" onClick={() => void createCategory()} loading={categoryBusy}>Добавить</Button>
            </div>
            {categoryError && <p className="text-xs text-danger-700">{categoryError}</p>}
          </div>
        )}
      </div>

      <div>
        <label className={label} htmlFor="org-desc">Описание <span className="text-danger-700">*</span></label>
        <textarea id="org-desc" value={description} onChange={e => setDescription(e.target.value)} rows={5} maxLength={4000}
          className="w-full px-3 py-2 text-sm bg-surface-2 border border-line-strong rounded-lg" required />
        <p className="text-xs text-ink-400 mt-1">{description.length}/4000</p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className={label} htmlFor="org-city">Город</label>
          <input id="org-city" list="org-cities" value={city} onChange={e => setCity(e.target.value)} maxLength={100} className="w-full px-3 py-2 text-sm" />
          <datalist id="org-cities">{CITIES.map(c => <option key={c} value={c} />)}</datalist>
        </div>
        <div>
          <label className={label} htmlFor="org-phone">Телефон</label>
          <input id="org-phone" type="tel" value={phone} onChange={e => setPhone(e.target.value)} maxLength={32} placeholder={PHONE_PLACEHOLDER} autoComplete="off"
            aria-describedby="org-phone-hint" className="w-full px-3 py-2 text-sm" />
          <p id="org-phone-hint" className="text-xs text-ink-400 mt-1">{PHONE_HINT}</p>
        </div>
        <div>
          <label className={label} htmlFor="org-email">Email</label>
          <input id="org-email" type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={254} className="w-full px-3 py-2 text-sm" />
        </div>
        <div>
          <label className={label} htmlFor="org-site">Сайт</label>
          <input id="org-site" value={website} onChange={e => setWebsite(e.target.value)} maxLength={300} placeholder="https://" className="w-full px-3 py-2 text-sm" />
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor="org-address">Адрес</label>
          <input id="org-address" value={address} onChange={e => setAddress(e.target.value)} maxLength={300} placeholder="Улица, дом, офис" className="w-full px-3 py-2 text-sm" />
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className={label}>Социальные сети и вступление</legend>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={label} htmlFor="org-telegram">Telegram</label>
            <input id="org-telegram" value={telegramUrl} onChange={e => setTelegramUrl(e.target.value)} maxLength={300} placeholder="https://t.me/… или @имя" className="w-full px-3 py-2 text-sm" />
          </div>
          <div>
            <label className={label} htmlFor="org-instagram">Instagram</label>
            <input id="org-instagram" value={instagramUrl} onChange={e => setInstagramUrl(e.target.value)} maxLength={300} placeholder="https://instagram.com/…" className="w-full px-3 py-2 text-sm" />
          </div>
          <div>
            <label className={label} htmlFor="org-facebook">Facebook</label>
            <input id="org-facebook" value={facebookUrl} onChange={e => setFacebookUrl(e.target.value)} maxLength={300} placeholder="https://facebook.com/…" className="w-full px-3 py-2 text-sm" />
          </div>
          <div>
            <label className={label} htmlFor="org-vk">ВКонтакте</label>
            <input id="org-vk" value={vkUrl} onChange={e => setVkUrl(e.target.value)} maxLength={300} placeholder="https://vk.com/…" className="w-full px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="org-join">Ссылка на форму вступления</label>
            <input id="org-join" value={joinFormUrl} onChange={e => setJoinFormUrl(e.target.value)} maxLength={300} placeholder="https://forms.gle/… (Google Форма)" aria-describedby="org-join-hint" className="w-full px-3 py-2 text-sm" />
            <p id="org-join-hint" className="text-xs text-ink-400 mt-1">Необязательно. Человек сможет вступить и через сайт, и по этой анкете.</p>
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className={label}>Волонтёрские движения</legend>
        {movements.map((m, i) => (
          <div key={i} className="border border-line rounded-lg p-3 space-y-3 bg-surface-3/40">
            <div className="flex gap-2">
              <input value={m.name} onChange={e => patchMovement(i, { name: e.target.value })} placeholder="Название движения" aria-label={`Движение ${i + 1}: название`} maxLength={200} className="flex-1 px-3 py-2 text-sm" />
              <button type="button" className="icon-btn is-danger" aria-label={`Удалить движение ${i + 1}`} onClick={() => setMovements(list => list.filter((_, k) => k !== i))}><i className="fas fa-trash" /></button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_DIRECTIONS.map((d: MovementDirection) => (
                <button key={d} type="button" aria-pressed={m.directions.includes(d)} onClick={() => patchMovement(i, { directions: toggle(m.directions, d) })}
                  className={`px-2.5 py-1 rounded-full text-xs border transition ${m.directions.includes(d) ? 'bg-brand-100 text-brand-700 border-brand-500' : 'border-line text-ink-400 hover:bg-surface-3'}`}>
                  {DIRECTION_LABEL[d]}
                </button>
              ))}
            </div>
            <div className="grid sm:grid-cols-3 gap-2">
              <input value={m.leaderName} onChange={e => patchMovement(i, { leaderName: e.target.value })} placeholder="Руководитель" aria-label={`Движение ${i + 1}: руководитель`} maxLength={300} className="px-3 py-2 text-sm" />
              <input value={m.phone ?? ''} onChange={e => patchMovement(i, { phone: e.target.value })} type="tel" maxLength={32} placeholder="Телефон, +373 777 12345" aria-label={`Движение ${i + 1}: телефон`} className="px-3 py-2 text-sm" />
              <input value={m.email ?? ''} onChange={e => patchMovement(i, { email: e.target.value })} placeholder="Email" aria-label={`Движение ${i + 1}: email`} maxLength={254} className="px-3 py-2 text-sm" />
            </div>
          </div>
        ))}
        {movements.length < MAX_MOVEMENTS && (
          <Button type="button" variant="secondary" size="sm" onClick={() => setMovements(list => [...list, emptyMovement()])}>
            <i className="fas fa-plus" aria-hidden /> Добавить движение
          </Button>
        )}
      </fieldset>

      <FormError>{error}</FormError>

      <div className="flex gap-2 pt-2">
        <Button type="submit" loading={busy} className="flex-1">{editing ? 'Сохранить изменения' : 'Создать организацию'}</Button>
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel} className="flex-1" disabled={busy}>Отмена</Button>}
      </div>
    </form>
  );
}
